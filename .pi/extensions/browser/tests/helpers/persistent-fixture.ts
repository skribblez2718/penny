import { EventEmitter } from "node:events";
import { execFileSync } from "node:child_process";
import { createServer, request as httpRequest, type Server } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import { chromium } from "playwright";
import {
  launchGuardedPersistentContext,
  PersistentLaunchError,
  type PersistentBrowserResources,
  type GuardedPersistentBrowser,
  type PersistentLaunchSettings,
} from "../../persistent-launch.js";
import { unrestrictedNetworkPolicy, type NetworkPolicy } from "../../network-policy.js";

/** Dependency-failure bound for this controlled local fixture, not a production liveness cap. */
export async function fixtureWithin<T>(operation: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Fixture timed out: ${label}`)), 5000);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
export async function persistentFixture(
  run: (fixture: PersistentFixture) => Promise<void>
): Promise<void> {
  const fixture = await createFixture();
  let passed = false;
  try {
    await run(fixture);
    passed = true;
  } finally {
    await fixture.dispose(passed);
  }
}
export interface PersistentFixture {
  readonly root: string;
  readonly profile: string;
  readonly origin: string;
  readonly forbiddenOrigin: string;
  readonly httpsOrigin: string;
  readonly proxyOrigin: string;
  readonly hits: string[];
  readonly proxyHits: string[];
  readonly settings: PersistentLaunchSettings;
  waitForHit(hit: string): Promise<void>;
  releaseBlocked(): void;
  readonly versionCalls: string;
  launch(
    policy?: NetworkPolicy,
    settings?: Partial<PersistentLaunchSettings>
  ): Promise<GuardedPersistentBrowser>;
  seed(options?: { worker?: boolean; restore?: boolean }): Promise<void>;
  dispose(passed: boolean): Promise<void>;
}
async function listen(server: Server): Promise<string> {
  await fixtureWithin(
    new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    }),
    "loopback listener readiness"
  );
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Missing fixture port");
  return `http://127.0.0.1:${address.port}`;
}
function quote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}
async function createFixture(): Promise<PersistentFixture> {
  const root = mkdtempSync(join(tmpdir(), "persistent-launch-browser-"));
  const profile = join(root, "profile");
  const hits: string[] = [],
    proxyHits: string[] = [],
    sockets = new Set<Duplex>();
  const servers: Server[] = [];
  const resources: PersistentBrowserResources[] = [];
  const events = new EventEmitter();
  const blocked = new Set<import("node:http").ServerResponse>();
  const releaseBlocked = () => {
    for (const response of blocked) response.end("released");
    blocked.clear();
  };
  function hit(value: string): void {
    hits.push(value);
    events.emit("hit", value);
  }
  async function waitForHit(value: string): Promise<void> {
    if (hits.includes(value)) return;
    let listener: (observed: string) => void = () => {};
    try {
      await fixtureWithin(
        new Promise<void>((resolve) => {
          listener = (observed) => {
            if (observed === value) resolve();
          };
          events.on("hit", listener);
        }),
        `sink ${value}`
      );
    } finally {
      events.off("hit", listener);
    }
  }
  function own(server: Server): void {
    servers.push(server);
    server.on("connection", (socket) => {
      socket.on("error", () => {});
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
  }
  async function dispose(passed: boolean): Promise<void> {
    releaseBlocked();
    let cleanupFailed = false;
    for (const lease of resources) {
      try {
        await lease.close();
      } catch {
        cleanupFailed = true;
      }
    }
    for (const socket of sockets) socket.destroy();
    try {
      await fixtureWithin(
        Promise.all(
          servers
            .filter((server) => server.listening)
            .map(
              (server) =>
                new Promise<void>((resolve, reject) =>
                  server.close((error) => (error === undefined ? resolve() : reject(error)))
                )
            )
        ),
        "owned server shutdown"
      );
    } catch {
      cleanupFailed = true;
    }
    events.removeAllListeners();
    if (passed && !cleanupFailed) rmSync(root, { recursive: true });
    else
      process.stderr.write(
        `Synthetic fixture retained for diagnosis: ${root}; cleanupFailed=${cleanupFailed}\n`
      );
    if (cleanupFailed) throw new Error("Fixture process exit or server shutdown unconfirmed");
  }
  try {
    mkdirSync(profile, { mode: 0o700 });
    const sink = createServer((req, res) => {
      hit(`allowed:${req.url}`);
      res.setHeader("Cache-Control", "no-store");
      if (req.url === "/block") {
        blocked.add(res);
        res.once("close", () => blocked.delete(res));
      } else if (req.url?.startsWith("/snapshot-")) {
        res.setHeader("Content-Type", "text/html");
        const large = req.url.startsWith("/snapshot-large"),
          invalid = req.url.startsWith("/snapshot-invalid");
        const button = (n: number) => `<button>Snapshot action ${n}</button>`;
        const body = invalid
          ? Array.from({ length: 16000 }, (_, n) => button(n)).join("")
          : large
            ? Array.from(
                { length: 25 },
                (_, group) =>
                  `<section role="group" aria-label="Group ${group}">${Array.from(
                    { length: 25 },
                    (_, n) => button(group * 25 + n)
                  ).join("")}</section>`
              ).join("")
            : button(0);
        res.end(`<!doctype html><title>Snapshot status fixture</title><body>${body}</body>`);
      } else if (req.url === "/sw.js") {
        res.setHeader("Content-Type", "application/javascript");
        res.end(
          `fetch('/worker-start').catch(()=>{}); self.addEventListener('install',e=>e.waitUntil(self.skipWaiting())); self.addEventListener('activate',e=>e.waitUntil(self.clients.claim())); self.addEventListener('fetch',e=>{if(new URL(e.request.url).pathname==='/worker-probe') e.waitUntil(fetch('${forbiddenOrigin}/worker-escape',{mode:'no-cors'}));});`
        );
      } else if (req.url === "/login") {
        res.setHeader(
          "Set-Cookie",
          "syntheticSession=fixture-only; Max-Age=3600; HttpOnly; SameSite=Lax; Path=/"
        );
        res.setHeader("Content-Type", "text/html");
        res.end("<title>synthetic-login</title>");
      } else if (req.url === "/auth") {
        res.writeHead(req.headers.cookie?.includes("syntheticSession=fixture-only") ? 200 : 401);
        res.end("synthetic auth");
      } else if (req.url === "/logout") {
        res.setHeader("Set-Cookie", "syntheticSession=; Max-Age=0; Path=/");
        res.end("synthetic logout");
      } else {
        res.setHeader("Content-Type", "text/html");
        res.end("<title>synthetic</title>");
      }
    });
    own(sink);
    const origin = await listen(sink);
    const forbidden = createServer((req, res) => {
      hit(`forbidden:${req.url}`);
      res.setHeader("Content-Type", "text/html");
      res.end(
        `<title>retained</title><script>fetch('/forbidden-fetch').catch(()=>{});new WebSocket(location.origin.replace('http','ws')+'/forbidden-ws');</script>`
      );
    });
    forbidden.on("upgrade", (req, socket) => {
      hit(`forbidden:${req.url}`);
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    });
    own(forbidden);
    const forbiddenOrigin = await listen(forbidden);
    // These generated TLS keys are disposable fixture data, never an installed CA or real account.
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(root, "key.pem"),
        "-out",
        join(root, "cert.pem"),
        "-subj",
        "/CN=localhost",
        "-days",
        "1",
      ],
      { stdio: "ignore", timeout: 5000 }
    );
    const tls = createHttpsServer(
      { key: readFileSync(join(root, "key.pem")), cert: readFileSync(join(root, "cert.pem")) },
      (req, res) => {
        hit(`tls:${req.url}`);
        res.end("local tls");
      }
    );
    own(tls);
    const httpsOrigin = (await listen(tls)).replace("http:", "https:");
    const proxy = createServer((req, res) => {
      proxyHits.push(req.url ?? "missing");
      // A real authenticated forward proxy for owned loopback sinks; NEVER forward other authorities.
      const auth = `Basic ${Buffer.from("synthetic-user:synthetic-password").toString("base64")}`;
      if (req.headers["proxy-authorization"] !== auth) {
        res.writeHead(407, { "Proxy-Authenticate": 'Basic realm="synthetic"' });
        res.end();
        return;
      }
      let url: URL;
      try {
        url = new URL(req.url ?? "");
      } catch {
        res.writeHead(403);
        res.end();
        return;
      }
      if (url.origin !== origin && url.origin !== forbiddenOrigin) {
        res.writeHead(403);
        res.end();
        return;
      }
      const outgoing = httpRequest(
        url,
        { method: req.method, headers: { host: url.host, "x-synthetic-proxy": "used" } },
        (upstream) => {
          res.writeHead(upstream.statusCode ?? 502, upstream.headers);
          upstream.pipe(res);
        }
      );
      outgoing.setTimeout(5000, () =>
        outgoing.destroy(new Error("Fixture proxy upstream timeout"))
      );
      req.once("aborted", () => outgoing.destroy());
      outgoing.on("error", () => {
        res.writeHead(502);
        res.end();
      });
      req.pipe(outgoing);
    });
    proxy.on("connect", (_req, socket) => {
      socket.on("error", () => {});
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    });
    own(proxy);
    const proxyOrigin = await listen(proxy);
    const reject = createServer((_req, res) => {
      res.writeHead(403);
      res.end();
    });
    reject.on("connect", (_req, socket) => {
      socket.on("error", () => {});
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    });
    own(reject);
    const rejectOrigin = await listen(reject);
    // Explicit test containment wrapper around the installed full Chromium, not a hidden calibration
    // launch. Production has no argument override hook. Real configured proxy args win last.
    const wrapper = join(root, "chromium-fixture");
    const versionCalls = join(root, "version-calls");
    writeFileSync(
      wrapper,
      `#!/bin/sh\nif [ "$1" = "--version" ]; then printf 'version\\n' >> ${quote(versionCalls)}; fi\nexec ${quote(chromium.executablePath())} ${quote(`--proxy-server=${rejectOrigin}`)} '--proxy-bypass-list=127.0.0.1' '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1' "$@"\n`,
      { mode: 0o700 }
    );
    const settings: PersistentLaunchSettings = {
      browserPath: wrapper,
      headless: true,
      timeout: 5000,
      ignoreHTTPSErrors: false,
    };
    // Test-host custody record, bound to this fixture's one exact profile directory.
    let previousBrowserVersion: string | undefined;
    async function launch(
      policy: NetworkPolicy = unrestrictedNetworkPolicy(),
      patch: Partial<PersistentLaunchSettings> = {}
    ): Promise<GuardedPersistentBrowser> {
      try {
        const lease = await launchGuardedPersistentContext({
          directory: profile,
          policy,
          settings: { ...settings, ...patch },
          previousBrowserVersion,
        });
        previousBrowserVersion = lease.browserVersion;
        resources.push(lease);
        lease.context.setDefaultTimeout(settings.timeout);
        lease.context.setDefaultNavigationTimeout(settings.timeout);
        return lease;
      } catch (error) {
        if (error instanceof PersistentLaunchError && error.resources !== null)
          resources.push(error.resources);
        throw error;
      }
    }
    return {
      root,
      profile,
      origin,
      forbiddenOrigin,
      httpsOrigin,
      proxyOrigin,
      hits,
      proxyHits,
      settings,
      waitForHit,
      releaseBlocked,
      versionCalls,
      launch,
      async seed(options = {}) {
        const lease = await launch();
        await lease.initialPage.goto(
          options.restore ? `${forbiddenOrigin}/retained` : `${origin}/login`
        );
        await lease.initialPage.evaluate(() =>
          localStorage.setItem("sitePreference", "synthetic-dark")
        );
        if (options.worker)
          await fixtureWithin(
            lease.initialPage.evaluate(async () => {
              const registration = await navigator.serviceWorker.register("/sw.js");
              const worker = registration.active ?? registration.waiting ?? registration.installing;
              if (worker === null) throw new Error("Seed registration has no worker");
              if (worker.state !== "activated")
                await new Promise<void>((resolve, reject) => {
                  worker.addEventListener("statechange", () => {
                    if (worker.state === "activated") resolve();
                    if (worker.state === "redundant")
                      reject(new Error("Seed worker became redundant"));
                  });
                });
            }),
            "seed service-worker activation"
          );
        await lease.close();
        if (options.restore) {
          const file = join(profile, "Default", "Preferences");
          const data: unknown = JSON.parse(readFileSync(file, "utf8"));
          if (typeof data !== "object" || data === null || Array.isArray(data))
            throw new Error("Invalid seed preferences");
          writeFileSync(file, JSON.stringify({ ...data, session: { restore_on_startup: 1 } }));
        }
        hits.length = 0;
        proxyHits.length = 0;
      },
      dispose,
    };
  } catch (error) {
    await dispose(false);
    throw error;
  }
}
