/** Owned synthetic pages only; never a production network-policy or OS sandbox. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { test } from "vitest";

const pages = new Map([
  [
    "/first",
    `<!doctype html><html lang="en"><head><title>Fixture Home</title></head>
    <body><main><h1>Fixture Home</h1><p>Deterministic browser regression.</p>
    <a href="/second" aria-label="Next fixture">Continue</a></main></body></html>`,
  ],
  [
    "/second",
    `<!doctype html><html lang="en"><head><title>Fixture Details</title></head>
    <body><main><h1>Fixture Details</h1><a href="/first">Return home</a></main></body></html>`,
  ],
  ["/allowed", "allowed response"],
  ["/blocked", "blocked sink reached"],
]);
const paths = new Set([...pages.keys(), "/favicon.ico", "/navigation-error"]);

interface LocalBrowserFixture {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly origin: string;
  readonly screenshotPath: string;
  readonly requests: string[];
  url(path: string): string;
  close(): Promise<void>;
}

async function createLocalBrowserFixture(): Promise<LocalBrowserFixture> {
  const directory = await mkdtemp(join(tmpdir(), "penny-local-browser-"));
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let origin = "";
  const requests: string[] = [];
  const unexpectedRequests: string[] = [];
  // This server doubles as a rejecting HTTP proxy. It NEVER forwards a request:
  // only its own exact origin/paths are served; CONNECT and upgrades are denied.
  const server = createServer((request, response) => {
    if (!request.url || !URL.canParse(request.url, origin)) {
      response.writeHead(403).end("Destination denied");
      return;
    }
    const target = new URL(request.url, origin);
    if (
      request.method !== "GET" ||
      request.headers.host !== new URL(origin).host ||
      target.origin !== origin ||
      target.username ||
      target.password ||
      target.search ||
      !paths.has(target.pathname)
    ) {
      response.writeHead(403).end("Destination denied");
      return;
    }
    requests.push(target.pathname);
    if (target.pathname === "/navigation-error") {
      request.socket.destroy();
      return;
    }
    if (target.pathname === "/favicon.ico") {
      response.writeHead(204).end();
      return;
    }
    response.writeHead(200, {
      "Content-Type":
        target.pathname === "/first" || target.pathname === "/second"
          ? "text/html; charset=utf-8"
          : "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    response.end(pages.get(target.pathname));
  });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());

  async function close(): Promise<void> {
    const errors: unknown[] = [];
    const ownedPages = context?.pages() ?? [];
    // Attempt every release, including after partial initialization or test failure.
    for (const release of [
      async () => {
        await context?.close();
        assert(
          ownedPages.every((page) => page.isClosed()),
          "fixture pages leaked"
        );
        assert.equal(browser?.contexts().length ?? 0, 0, "fixture context leaked");
      },
      async () => {
        await browser?.close();
        assert(!browser?.isConnected(), "fixture browser still connected");
      },
      async () => {
        if (server.listening) {
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          });
        }
        assert(!server.listening, "fixture server still listening");
      },
      async () => {
        await rm(directory, { recursive: true, force: true });
        assert(!existsSync(directory), "fixture screenshots/temp directory leaked");
      },
    ]) {
      try {
        await release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (unexpectedRequests.length) {
      errors.push(new Error(`Unexpected browser requests: ${unexpectedRequests.join(", ")}`));
    }
    if (errors.length) throw new AggregateError(errors, "Local browser fixture cleanup failed");
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("No loopback port");
    origin = `http://127.0.0.1:${address.port}`;
    browser = await chromium.launch({
      headless: true,
      // Force even loopback through the non-forwarding fixture proxy. Suppress
      // Chromium background channels too; this is not an OS-level egress sandbox.
      proxy: { server: origin, bypass: "<-loopback>" },
      args: [
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-domain-reliability",
        "--disable-sync",
        "--no-pings",
        "--disable-quic",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ],
    });
    context = await browser.newContext({ serviceWorkers: "block" });
    context.setDefaultTimeout(5000);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (
        target.origin === origin &&
        !target.username &&
        !target.password &&
        !target.search &&
        paths.has(target.pathname) &&
        request.method() === "GET"
      ) {
        await route.continue();
      } else {
        unexpectedRequests.push(request.url());
        await route.abort("blockedbyclient");
      }
    });
    await context.routeWebSocket("**/*", async (socket) => {
      unexpectedRequests.push(socket.url());
      await socket.close();
    });
    const page = await context.newPage();
    return {
      context,
      page,
      origin,
      requests,
      screenshotPath: join(directory, "evidence.png"),
      url(path) {
        if (!paths.has(path)) throw new Error(`Unknown fixture path: ${path}`);
        return new URL(path, origin).href;
      },
      close,
    };
  } catch (error) {
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Fixture acquisition and cleanup failed");
    }
    throw error;
  }
}

/** Each test owns its browser, disposable context, server and screenshot directory. */
export const localBrowserTest = test.extend<{
  fixture: LocalBrowserFixture;
  page: Page;
}>({
  fixture: async ({ task: _task }, use) => {
    const fixture = await createLocalBrowserFixture();
    try {
      await use(fixture);
    } finally {
      await fixture.close();
    }
  },
  page: async ({ fixture }, use) => {
    await use(fixture.page);
  },
});
