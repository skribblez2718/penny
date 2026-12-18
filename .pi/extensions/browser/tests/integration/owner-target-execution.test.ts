import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import type { BrowserToolSink } from "../../tools/definition.js";
import { registerNavigationTools } from "../../tools/navigate.js";
import { createOwnerToolExecutor, type OwnerExecutionResult } from "../../owner-execution.js";
import { listenProfileOwner, requestProfileOwner } from "../../owner-transport.js";
import { ownerFixtureTransportPolicy } from "../helpers/owner-host-fixture.js";
import {
  targetOwnerFixture,
  targetFixturePolicy,
  targetFixtureTools,
  type TargetOwnerFixture,
} from "../helpers/owner-target-fixture.js";
import { fixtureWithin, persistentFixture } from "../helpers/persistent-fixture.js";
const enabled = isBrowserTestEnabled(process.env);
function caller(host: TargetOwnerFixture, index: number) {
  const authority = host.authorities[index],
    lease = host.leases[index];
  if (authority === undefined || lease === undefined) throw new Error("Missing controlled caller");
  return { authority, lease };
}
function request(
  host: TargetOwnerFixture,
  index: number,
  operation: string,
  targetId: string | null = null
) {
  return {
    operation,
    correlationId: randomUUID(),
    attachmentId: caller(host, index).lease.attachmentId,
    targetId,
  };
}
async function call(
  host: TargetOwnerFixture,
  index: number,
  operation: string,
  targetId: string | null,
  params: unknown = {},
  signal?: AbortSignal
) {
  return host.executor.execute(
    caller(host, index).authority,
    request(host, index, operation, targetId),
    params,
    signal
  );
}
function detail<T extends TSchema>(schema: T, result: OwnerExecutionResult): Static<T> {
  if (
    result.code !== "OK" ||
    result.result === undefined ||
    !Value.Check(schema, result.result.details)
  )
    throw new Error(`Unexpected callback result: ${JSON.stringify(result)}`);
  return result.result.details;
}
async function newPage(host: TargetOwnerFixture, index: number, url?: string): Promise<string> {
  return detail(
    Type.Object({ pageId: Type.String() }),
    await call(host, index, "browser_new_page", null, url === undefined ? {} : { url })
  ).pageId;
}
async function pageFor(host: TargetOwnerFixture, index: number, targetId: string) {
  return host.registry.run(
    caller(host, index).authority,
    request(host, index, "browser_get_title", targetId),
    () => host.registry.view(host.config.outputDir, "unrestricted").getPage()
  );
}
const Tabs = Type.Object({
  tabs: Type.Array(Type.Object({ pageId: Type.String(), isActive: Type.Boolean() })),
  activePageId: Type.Union([Type.String(), Type.Null()]),
});
async function tabs(host: TargetOwnerFixture, index: number) {
  return detail(Tabs, await call(host, index, "browser_list_tabs", null));
}
async function gateServer() {
  const sockets = new Set<Socket>(),
    waiting: Array<() => void> = [];
  let arrivals = 0;
  const server = createServer((_req, res) => {
    arrivals++;
    res.setHeader("Access-Control-Allow-Origin", "*");
    waiting.push(() => res.end("overlap-observed"));
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Missing gate port");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    async entered(count: number) {
      await fixtureWithin(
        (async () => {
          while (arrivals !== count) await new Promise((resolve) => setTimeout(resolve, 10));
        })(),
        "independent overlap oracle"
      );
    },
    release() {
      for (const finish of waiting) finish();
    },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error === undefined ? resolve() : reject(error)))
      );
    },
  };
}

describe.skipIf(!enabled)(
  "real owner target custody and reused tool execution (component only)",
  () => {
    it.each([4, 6])(
      "%i compatible attachment views overlap on shared auth, never global-active tabs",
      async (count) => {
        await persistentFixture(async (f) => {
          const host = await targetOwnerFixture(f, count),
            gate = await gateServer();
          try {
            const ids = await Promise.all(
              Array.from({ length: count }, (_, i) => newPage(host, i))
            );
            const first = ids[0];
            if (first === undefined) throw new Error("Missing first page");
            await call(host, 0, "browser_navigate", first, { url: `${f.origin}/login` });
            for (let i = 0; i < count; i++) {
              const id = ids[i];
              if (id === undefined) throw new Error("Missing target");
              const nav = detail(
                Type.Object({ result: Type.Object({ status: Type.Number() }) }),
                await call(host, i, "browser_navigate", id, { url: `${f.origin}/auth` })
              );
              expect(nav.result.status).toBe(200);
              await call(host, i, "browser_evaluate", id, {
                expression: `document.title='worker-${i}'`,
              });
            }
            const work = ids.map((id, i) =>
              call(host, i, "browser_evaluate", id, {
                expression: `fetch('${gate.origin}/held-${i}').then(r=>r.text())`,
              })
            );
            try {
              await gate.entered(count);
            } finally {
              gate.release();
            }
            const results = await Promise.all(work);
            expect(results.every((result) => result.code === "OK")).toBe(true);
            for (let i = 0; i < count; i++) {
              const own = await tabs(host, i);
              expect(own.tabs.map((tab) => tab.pageId)).toEqual([ids[i]]);
              expect(own.activePageId).toBe(ids[i]);
              expect(
                detail(
                  Type.Object({ title: Type.String() }),
                  await call(host, i, "browser_get_title", ids[i] ?? null)
                ).title
              ).toBe(`worker-${i}`);
            }
            expect(new Set(ids).size).toBe(count);
          } finally {
            await gate.close();
            await host.dispose();
          }
        });
      },
      60000
    );

    it("pins explicit handles across reordered replies, popup/open/close/switch, and last-page close", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          expect(host.registry.attach(caller(host, 0).authority)).toBe(caller(host, 0).lease);
          const a = await newPage(host, 0, `${f.origin}/a`),
            b = await newPage(host, 1, `${f.origin}/b`);
          const second = await newPage(host, 0, `${f.origin}/second`);
          expect((await tabs(host, 0)).activePageId).toBe(second);
          const older = call(host, 0, "browser_evaluate", a, {
            expression: "new Promise(r=>setTimeout(()=>r(document.URL),100))",
          });
          const newer = await call(host, 0, "browser_get_current_url", second);
          expect(newer.code).toBe("OK");
          expect((await older).code).toBe("OK");
          const popupEvent = (await pageFor(host, 0, a)).waitForEvent("popup");
          await call(host, 0, "browser_evaluate", a, {
            expression: `() => { window.open('${f.origin}/popup'); return 'opened'; }`,
          });
          const popup = await popupEvent;
          const own = await tabs(host, 0),
            popupId = own.tabs.find((tab) => tab.pageId !== a && tab.pageId !== second)?.pageId;
          if (popupId === undefined) throw new Error("Own popup not admitted");
          expect(await pageFor(host, 0, popupId)).toBe(popup);
          expect((await tabs(host, 1)).tabs.map((tab) => tab.pageId)).toEqual([b]);
          expect(
            (await call(host, 1, "browser_switch_tab", popupId, { pageId: popupId })).outcome
          ).toBe("known-not-applied");
          expect((await call(host, 0, "browser_switch_tab", a, { pageId: second })).code).toBe(
            "BROWSER_TOOL_REPORTED_ERROR"
          );
          expect((await call(host, 0, "browser_close_page", a, { pageId: a })).code).toBe("OK");
          expect((await tabs(host, 0)).activePageId).toBe(second);
          expect((await call(host, 0, "browser_get_title", a)).outcome).toBe("known-not-applied");
          expect((await call(host, 0, "browser_get_title", "0")).outcome).toBe("known-not-applied");
          await call(host, 0, "browser_close", second);
          expect((await tabs(host, 0)).activePageId).toBeNull(); // no implicit replacement with the popup
          expect((await call(host, 0, "browser_get_title", null)).code).toBe(
            "BROWSER_TARGET_REQUIRED"
          );
          expect((await call(host, 0, "browser_close", popupId)).code).toBe("OK");
          expect((await tabs(host, 0)).tabs).toHaveLength(0);
          expect((await pageFor(host, 1, b)).isClosed()).toBe(false);
          expect(host.owner.status().phase).toBe("ready");
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("retires an opener and its own nested popups without closing or rebinding any sibling target", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          const a = await newPage(host, 0, `${f.origin}/opener`),
            b = await newPage(host, 1, `${f.origin}/sibling`);
          const parent = await pageFor(host, 0, a),
            sibling = await pageFor(host, 1, b);
          await call(host, 1, "browser_evaluate", b, {
            expression: "window.name='synthetic-known-sibling-name'",
          });
          const popupEvent = parent.waitForEvent("popup");
          expect(
            (
              await call(host, 0, "browser_evaluate", a, {
                expression: `() => { window.open('${f.origin}/owned-popup','synthetic-known-sibling-name'); return 'opened'; }`,
              })
            ).code
          ).toBe("OK");
          const popup = await popupEvent;
          const popupId = (await tabs(host, 0)).tabs.find((tab) => tab.pageId !== a)?.pageId;
          if (popupId === undefined) throw new Error("Missing owned popup handle");
          const nestedEvent = popup.waitForEvent("popup");
          await call(host, 0, "browser_evaluate", popupId, {
            expression: `() => { window.open('${f.origin}/nested-popup'); return 'opened'; }`,
          });
          const nested = await nestedEvent;
          expect((await tabs(host, 0)).tabs).toHaveLength(3);
          expect((await caller(host, 0).lease.retire("complete")).cleanup).toBe("confirmed");
          expect(parent.isClosed()).toBe(true);
          expect(popup.isClosed()).toBe(true);
          expect(nested.isClosed()).toBe(true);
          expect(sibling.isClosed()).toBe(false);
          expect((await tabs(host, 1)).tabs.map((tab) => tab.pageId)).toEqual([b]);
          const replacement = host.registry.attach(caller(host, 0).authority);
          expect(replacement.attachmentId).not.toBe(caller(host, 0).lease.attachmentId);
          expect((await call(host, 0, "browser_get_title", popupId)).outcome).toBe(
            "known-not-applied"
          );
          await replacement.retire("complete");
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("late popup publication after opener retirement never creates an accessible replacement or leaks an owned page", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4),
          gate = await gateServer();
        try {
          const a = await newPage(host, 0, `${f.origin}/opener`),
            b = await newPage(host, 1, `${f.origin}/sibling`);
          const context = host.owner.browserFor(caller(host, 0).authority).context;
          const parent = await pageFor(host, 0, a),
            sibling = await pageFor(host, 1, b);
          const parentSession = await context.newCDPSession(parent);
          const parentNative = (await parentSession.send("Target.getTargetInfo")).targetInfo
            .targetId;
          await parentSession.detach();
          const browser = context.browser();
          if (browser === null) throw new Error("Fixture browser missing");
          const observer = await browser.newBrowserCDPSession();
          await call(host, 0, "browser_evaluate", a, {
            expression: `() => { window.open('${gate.origin}/late-popup'); return 'opened'; }`,
          });
          await gate.entered(1);
          const descendants = (await observer.send("Target.getTargets")).targetInfos.filter(
            (info) => info.openerId === parentNative
          );
          expect(descendants).toHaveLength(1);
          const cleanup = await caller(host, 0).lease.retire("complete");
          gate.release();
          const remaining = (await observer.send("Target.getTargets")).targetInfos.map(
            (info) => info.targetId
          );
          for (const info of descendants) expect(remaining).not.toContain(info.targetId);
          await observer.detach();
          expect(sibling.isClosed()).toBe(false);
          expect(cleanup.cleanup).toBe("confirmed");
          expect((await pageFor(host, 1, b)).isClosed()).toBe(false);
        } finally {
          gate.release();
          await gate.close();
          await host.dispose();
        }
      });
    }, 60000);

    it("executes real navigation/snapshot/interaction/evaluation/assertion/screenshot/storage/error callbacks with original schemas", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          expect(host.executor.definitions.map((d) => d.name).sort()).toEqual(
            [...targetFixtureTools].sort()
          );
          const schemas = new Map<string, TSchema>();
          const sink: BrowserToolSink = {
            registerBrowserTool(tool) {
              schemas.set(tool.name, tool.parameters);
            },
          };
          registerNavigationTools(
            sink,
            host.config,
            host.registry.view(host.config.outputDir, "unrestricted")
          );
          for (const [name, schema] of schemas)
            expect(host.executor.definitions.find((d) => d.name === name)?.parameters).toEqual(
              schema
            );
          const id = await newPage(host, 0);
          expect(
            (await call(host, 0, "browser_navigate", id, { url: `${f.origin}/work` })).code
          ).toBe("OK");
          expect(
            (
              await call(host, 0, "browser_evaluate", id, {
                expression:
                  "() => { document.body.innerHTML='<input id=field><button id=go onclick=\"this.textContent=String(1)\">Go</button>'; return 'ready'; }",
              })
            ).code
          ).toBe("OK");
          expect((await call(host, 0, "browser_snapshot", id, { depth: 3 })).code).toBe("OK");
          expect(
            (
              await call(host, 0, "browser_fill", id, {
                selector: "#field",
                value: "synthetic-entry",
              })
            ).code
          ).toBe("OK");
          expect((await call(host, 0, "browser_click", id, { selector: "#go" })).code).toBe("OK");
          expect(
            (
              await call(host, 0, "browser_verify_value", id, {
                selector: "#field",
                expectedValue: "synthetic-entry",
              })
            ).code
          ).toBe("OK");
          const shot = detail(
            Type.Object({ filePath: Type.String(), fileSizeBytes: Type.Number() }),
            await call(host, 0, "browser_screenshot", id)
          );
          expect(existsSync(shot.filePath)).toBe(true);
          expect(shot.fileSizeBytes).toBeGreaterThan(0);
          rmSync(dirname(shot.filePath), { recursive: true });
          expect(
            (
              await call(host, 0, "browser_local_storage", id, {
                action: "set",
                key: "preference",
                value: "synthetic-value",
              })
            ).code
          ).toBe("OK");
          const storage = await call(host, 0, "browser_local_storage", id, {
            action: "get",
            key: "preference",
          });
          expect(JSON.stringify(storage.result?.content)).toContain("synthetic-value");
          expect(
            (
              await call(host, 0, "browser_cookies", id, {
                action: "set",
                name: "shared-test",
                value: "synthetic-cookie",
              })
            ).code
          ).toBe("OK");
          const sibling = await newPage(host, 1, `${f.origin}/sibling`);
          expect(
            JSON.stringify(
              (
                await call(host, 1, "browser_cookies", sibling, {
                  action: "get",
                  name: "shared-test",
                })
              ).result?.content
            )
          ).toContain("synthetic-cookie");
          const error = await call(host, 0, "browser_evaluate", id, {
            expression: "() => { throw new Error('synthetic-secret-must-not-escape'); }",
          });
          expect(error.outcome).toBe("ambiguous");
          expect(error.result?.isError).toBe(true);
          expect(JSON.stringify(error)).not.toContain("synthetic-secret-must-not-escape");
          const definition = host.executor.definitions.find((d) => d.name === "browser_navigate");
          if (definition === undefined) throw new Error("Missing callback");
          expect(
            (
              await definition.execute(
                caller(host, 0).authority,
                request(host, 0, definition.name, id),
                { url: 7 }
              )
            ).code
          ).toBe("BROWSER_TOOL_ARGUMENTS_INVALID");
          expect(
            (
              await definition.execute({}, request(host, 0, definition.name, id), {
                url: f.forbiddenOrigin,
              })
            ).outcome
          ).toBe("known-not-applied");
          const deniedRequest = request(host, 2, "browser_new_page", null);
          host.changeGrants(2, ["browser_get_title"]);
          expect(
            (await host.executor.execute(caller(host, 2).authority, deniedRequest, {})).outcome
          ).toBe("known-not-applied");
          const countBefore = host.owner
            .browserFor(caller(host, 0).authority)
            .context.pages().length;
          await expect(
            host.registry.run(
              caller(host, 0).authority,
              request(host, 0, "browser_get_title", id),
              () => host.registry.view(host.config.outputDir, "unrestricted").newPage()
            )
          ).rejects.toThrow("BROWSER_OPERATION_DENIED");
          expect(host.owner.browserFor(caller(host, 0).authority).context.pages()).toHaveLength(
            countBefore
          );
          const limited = host.issueWithGrants(3, ["browser_get_title"]);
          const limitedLease = host.registry.attach(limited);
          const denied = await definition.execute(
            limited,
            { ...request(host, 3, definition.name, null), attachmentId: limitedLease.attachmentId },
            { url: f.forbiddenOrigin }
          );
          expect(denied.code).toBe("BROWSER_OPERATION_DENIED");
          expect(denied.outcome).toBe("known-not-applied");
          await limitedLease.retire("complete");
          const getter = vi.fn(() => f.forbiddenOrigin),
            malformed = {
              get url() {
                return getter();
              },
            };
          expect(
            (
              await definition.execute(
                caller(host, 0).authority,
                request(host, 0, definition.name, id),
                malformed
              )
            ).code
          ).toBe("BROWSER_TOOL_ARGUMENTS_INVALID");
          expect(getter).not.toHaveBeenCalled();
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("refuses owner file authority from paths before effects but still produces private screenshots and PDFs", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 2);
        const outputs = new Set<string>();
        try {
          const id = await newPage(host, 0, `${f.origin}/files`);
          const page = await pageFor(host, 0, id);
          await page.setContent('<input type="file" id="upload"><p>synthetic output</p>');
          const secret = join(f.root, "owner-secret.txt"),
            link = join(f.root, "file-link"),
            foreign = join(f.root, "foreign");
          writeFileSync(secret, "synthetic-owner-private", { mode: 0o600 });
          symlinkSync(secret, link);
          mkdirSync(foreign, { mode: 0o700 });
          // Even the configured output path is not an owner file grant; do not follow it.
          symlinkSync(foreign, host.config.outputDir);
          const screenshot = vi.spyOn(page, "screenshot"),
            pdf = vi.spyOn(page, "pdf"),
            locator = vi.spyOn(page, "locator");
          for (const path of [
            secret,
            link,
            join(f.root, "missing"),
            "../owner-secret.txt",
            "%2e%2e/secret",
            "",
          ]) {
            const upload = await call(host, 0, "browser_file_upload", id, {
              selector: "#upload",
              filePaths: [path],
            });
            expect(upload).toMatchObject({
              code: "BROWSER_OWNER_FILE_GRANT_REQUIRED",
              outcome: "known-not-applied",
            });
            expect(JSON.stringify(upload)).not.toContain(f.root);
            for (const operation of ["browser_screenshot", "browser_pdf"]) {
              const denied = await call(host, 0, operation, id, { path });
              expect(denied).toMatchObject({
                code: "BROWSER_OWNER_OUTPUT_PATH_DENIED",
                outcome: "known-not-applied",
              });
              expect(JSON.stringify(denied)).not.toContain(f.root);
            }
          }
          expect(locator).not.toHaveBeenCalled();
          expect(screenshot).not.toHaveBeenCalled();
          expect(pdf).not.toHaveBeenCalled();
          expect(readFileSync(secret, "utf8")).toBe("synthetic-owner-private");
          expect(
            await page.$eval("#upload", (el) =>
              el instanceof HTMLInputElement ? el.files?.length : -1
            )
          ).toBe(0);
          for (const [operation, params, signature] of [
            ["browser_screenshot", {}, "89504e47"],
            ["browser_screenshot", { selector: "p", type: "jpeg" }, "ffd8ff"],
            ["browser_pdf", { format: "A4", printBackground: true }, "25504446"],
          ] as const) {
            const output = detail(
              Type.Object({ filePath: Type.String(), fileSizeBytes: Type.Number() }),
              await call(host, 0, operation, id, params)
            );
            outputs.add(dirname(output.filePath));
            expect(output.filePath.startsWith(f.root)).toBe(false);
            expect(statSync(dirname(output.filePath)).mode & 0o777).toBe(0o700);
            expect(statSync(output.filePath).mode & 0o777).toBe(0o600);
            expect(readFileSync(output.filePath).toString("hex").startsWith(signature)).toBe(true);
            expect(output.fileSizeBytes).toBeGreaterThan(0);
          }
        } finally {
          for (const output of outputs) rmSync(output, { recursive: true });
          await host.dispose();
        }
      });
    }, 60000);

    it.each(["retire", "cancel", "timeout"] as const)(
      "%s cannot confirm retirement while captured shared-context work is held, even after the response returns",
      async (mode) => {
        await persistentFixture(async (f) => {
          const host = await targetOwnerFixture(f, 2);
          let release = () => {};
          const held = new Promise<void>((resolve) => {
            release = resolve;
          });
          let entered = () => {};
          const entry = new Promise<void>((resolve) => {
            entered = resolve;
          });
          let pending: Promise<OwnerExecutionResult> | undefined;
          try {
            const a = await newPage(host, 0, `${f.origin}/login`),
              b = await newPage(host, 1, `${f.origin}/sibling`),
              page = await pageFor(host, 0, a),
              sibling = await pageFor(host, 1, b),
              context = page.context();
            const clear = context.clearCookies.bind(context);
            const captured = vi
              .spyOn(context, "clearCookies")
              .mockImplementation(async (...args) => {
                entered();
                await held;
                await clear(...args);
              });
            const executor = createOwnerToolExecutor(host.registry, host.config, {
              ...targetFixturePolicy,
              operationMs: mode === "timeout" ? 100 : 10000,
            });
            const control = request(host, 0, "browser_cookies", a),
              params = { action: "clear" },
              cancel = new AbortController();
            pending = executor.execute(caller(host, 0).authority, control, params, cancel.signal);
            await fixtureWithin(entry, "captured clearCookies entry");
            expect(
              (await context.cookies()).some((cookie) => cookie.name === "syntheticSession")
            ).toBe(true);
            if (mode === "retire") {
              expect((await caller(host, 0).lease.retire("complete")).cleanup).toBe("unresolved");
            } else {
              if (mode === "cancel") cancel.abort();
              const response = await pending;
              expect(response).toMatchObject({
                code:
                  mode === "cancel" ? "BROWSER_EXECUTION_CANCELLED" : "BROWSER_EXECUTION_TIMEOUT",
                outcome: "ambiguous",
                retirement: { cleanup: "unresolved" },
              });
            }
            expect(page.isClosed()).toBe(true);
            expect(sibling.isClosed()).toBe(false);
            // The registry still holds correlation after a raced wrapper has already returned.
            const duplicate = await host.executor.execute(
              caller(host, 0).authority,
              control,
              params
            );
            expect(duplicate).toMatchObject({
              code: "BROWSER_EXECUTION_DUPLICATE",
              outcome: "ambiguous",
              correlationId: control.correlationId,
            });
            expect(captured).toHaveBeenCalledTimes(1);
            expect((await caller(host, 0).lease.retire("cancel")).cleanup).toBe("unresolved");
            expect(
              (await context.cookies()).some((cookie) => cookie.name === "syntheticSession")
            ).toBe(true);
            release();
            expect((await caller(host, 0).lease.retire("complete")).cleanup).toBe("confirmed");
            await fixtureWithin(pending, "actual cookies callback settlement");
            expect(
              (await context.cookies()).some((cookie) => cookie.name === "syntheticSession")
            ).toBe(false);
            expect(sibling.isClosed()).toBe(false);
            expect((await call(host, 1, "browser_get_title", b)).code).toBe("OK");
            captured.mockRestore();
          } finally {
            release();
            if (pending !== undefined) await pending;
            await host.dispose();
          }
        });
      },
      60000
    );

    it("refuses every persistent unsafe/proxy/trace category before effects even through direct callbacks", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          const id = await newPage(host, 0, `${f.origin}/work`);
          const cases: [string, unknown][] = [
            ["browser_run_code_unsafe", { code: "globalThis.__syntheticOwnerEscape = true" }],
            ["browser_get_proxy_info", {}],
            ["browser_check_proxy_reachable", {}],
            ["browser_set_proxy", { request: { action: "off" } }],
            ["browser_start_tracing", {}],
            ["browser_stop_tracing", {}],
          ];
          for (const [name, params] of cases) {
            const definition = host.executor.definitions.find((d) => d.name === name);
            if (definition === undefined) throw new Error("Missing definition");
            const result = await definition.execute(
              caller(host, 0).authority,
              request(host, 0, name, id),
              params
            );
            expect(result.code).toBe("BROWSER_PERSISTENT_OPERATION_UNSUPPORTED");
            expect(result.outcome).toBe("known-not-applied");
            const malformed = await definition.execute(
              caller(host, 0).authority,
              request(host, 0, name, id),
              null
            );
            expect(malformed.code).toBe("BROWSER_TOOL_ARGUMENTS_INVALID");
          }
          expect(Reflect.has(globalThis, "__syntheticOwnerEscape")).toBe(false);
          expect((await pageFor(host, 0, id)).isClosed()).toBe(false);
          expect(host.owner.status().phase).toBe("ready");
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("cancellation after application is ambiguous without replay; pre-cancel has no application; siblings survive", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4),
          gate = await gateServer();
        try {
          const a = await newPage(host, 0, `${f.origin}/a`),
            b = await newPage(host, 1, `${f.origin}/b`);
          const controller = new AbortController();
          controller.abort();
          const before = await call(
            host,
            0,
            "browser_evaluate",
            a,
            { expression: "localStorage.setItem('counter','pre-cancel-applied')" },
            controller.signal
          );
          expect(before.outcome).toBe("known-not-applied");
          expect(
            await (await pageFor(host, 1, b)).evaluate(() => localStorage.getItem("counter"))
          ).toBeNull();
          const cancel = new AbortController();
          const pending = call(
            host,
            0,
            "browser_evaluate",
            a,
            {
              expression: `() => { localStorage.setItem('counter',String(Number(localStorage.getItem('counter')||0)+1)); return fetch('${gate.origin}/after-application').then(r=>r.text()); }`,
            },
            cancel.signal
          );
          await gate.entered(1);
          cancel.abort();
          const result = await pending;
          expect(result.outcome).toBe("ambiguous");
          expect(result.retirement?.cleanup).toBe("confirmed");
          expect((await pageFor(host, 1, b)).isClosed()).toBe(false);
          expect(
            await (await pageFor(host, 1, b)).evaluate(() => localStorage.getItem("counter"))
          ).toBe("1");
          expect((await call(host, 0, "browser_get_title", a)).outcome).toBe("known-not-applied");
          expect(
            await caller(host, 0)
              .lease.retire("cancel")
              .catch(() => null)
          ).toBeNull();
          gate.release();

          // Retiring a cancelled close must wait for its underlying work, not its own wrapper.
          const closingId = await newPage(host, 2),
            closingPage = await pageFor(host, 2, closingId);
          let closeEntered = () => {};
          const entry = new Promise<void>((resolve) => {
            closeEntered = resolve;
          });
          const closed = closingPage.waitForEvent("close");
          const close = vi.spyOn(closingPage, "close").mockImplementationOnce(async () => {
            closeEntered();
            await closed;
          });
          const closingCancel = new AbortController();
          const closing = call(host, 2, "browser_close", closingId, {}, closingCancel.signal);
          await fixtureWithin(entry, "close callback entry");
          closingCancel.abort();
          const closedResult = await fixtureWithin(
            closing,
            "retirement must not await its own close wrapper"
          );
          expect(closedResult).toMatchObject({
            outcome: "ambiguous",
            retirement: { cleanup: "confirmed" },
          });
          expect(closingPage.isClosed()).toBe(true);
          expect((await pageFor(host, 1, b)).isClosed()).toBe(false);
          close.mockRestore();
        } finally {
          await gate.close();
          await host.dispose();
        }
      });
    }, 60000);

    it("rejects in-flight duplicate correlation and malformed/foreign controls without additional application", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4),
          gate = await gateServer();
        try {
          const a = await newPage(host, 0, `${f.origin}/a`),
            b = await newPage(host, 1, `${f.origin}/b`);
          const control = request(host, 0, "browser_evaluate", a);
          const params = {
            expression: `() => { localStorage.setItem('duplicate-counter',String(Number(localStorage.getItem('duplicate-counter')||0)+1)); return fetch('${gate.origin}/effect').then(r=>r.text()); }`,
          };
          const pending = host.executor.execute(caller(host, 0).authority, control, params);
          await gate.entered(1);
          const secondExecutor = createOwnerToolExecutor(
            host.registry,
            host.config,
            targetFixturePolicy
          );
          for (const executor of [host.executor, secondExecutor]) {
            const duplicate = await executor.execute(caller(host, 0).authority, control, params);
            expect(duplicate).toMatchObject({
              code: "BROWSER_EXECUTION_DUPLICATE",
              outcome: "ambiguous",
              correlationId: control.correlationId,
            });
          }
          expect(
            (await host.executor.execute(caller(host, 1).authority, control, params)).outcome
          ).toBe("known-not-applied");
          expect(
            (
              await host.executor.execute(
                caller(host, 0).authority,
                { ...control, role: "primary" },
                params
              )
            ).code
          ).toBe("BROWSER_CONTEXT_INVALID");
          expect(
            await (
              await pageFor(host, 1, b)
            ).evaluate(() => localStorage.getItem("duplicate-counter"))
          ).toBe("1");
          gate.release();
          expect((await pending).code).toBe("OK");
          // Explicit sequential reuse is not durable deduplication. Never auto-replay mutations.
          const replay = await secondExecutor.execute(caller(host, 0).authority, control, {
            expression:
              "localStorage.setItem('duplicate-counter',String(Number(localStorage.getItem('duplicate-counter'))+1))",
          });
          expect(replay.code).toBe("OK");
          expect(
            await (
              await pageFor(host, 1, b)
            ).evaluate(() => localStorage.getItem("duplicate-counter"))
          ).toBe("2");
        } finally {
          gate.release();
          await gate.close();
          await host.dispose();
        }
      });
    }, 60000);

    it("retains the exact attention page across worker exit and transfers only fresh handles, never resumed-access claims", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          const a = await newPage(host, 0, `${f.origin}/attention`),
            b = await newPage(host, 1, `${f.origin}/sibling`);
          const retainedPage = await pageFor(host, 0, a);
          const popupEvent = retainedPage.waitForEvent("popup");
          await call(host, 0, "browser_evaluate", a, {
            expression: `() => { window.open('${f.origin}/attention-popup'); return 'opened'; }`,
          });
          const retainedPopup = await popupEvent;
          expect((await tabs(host, 0)).tabs).toHaveLength(2);
          await host.registry.run(
            caller(host, 0).authority,
            request(host, 0, "browser_snapshot", a),
            async () => {
              await expect(
                host.registry.retain(
                  caller(host, 0).authority,
                  request(host, 0, "browser_snapshot", a)
                )
              ).rejects.toThrow("BROWSER_RETENTION_BUSY");
            }
          );
          const retention = await host.registry.retain(
            caller(host, 0).authority,
            request(host, 0, "browser_snapshot", a)
          );
          host.revoke(0);
          expect((await caller(host, 0).lease.retire("disconnect")).cleanup).toBe("confirmed");
          expect(retainedPage.isClosed()).toBe(false);
          expect(retainedPopup.isClosed()).toBe(false);
          const fresh = host.registry.transfer(
            retention,
            caller(host, 2).authority,
            caller(host, 2).lease.attachmentId
          );
          expect(fresh).toHaveLength(2);
          const target = fresh[0];
          if (target === undefined) throw new Error("Missing transferred target");
          expect(target).not.toBe(a);
          expect(await pageFor(host, 2, target)).toBe(retainedPage);
          expect((await call(host, 2, "browser_get_title", a)).outcome).toBe("known-not-applied");
          expect(() =>
            host.registry.transfer(
              retention,
              caller(host, 2).authority,
              caller(host, 2).lease.attachmentId
            )
          ).toThrow("BROWSER_RETENTION_DENIED");
          expect((await call(host, 2, "browser_snapshot", target)).code).toBe("OK"); // fresh observation, not auth verification
          expect((await pageFor(host, 1, b)).isClosed()).toBe(false);
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("transport attaches resolve in the real boundary; detach/revoke/exposure close retire only those targets", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4),
          transport = await listenProfileOwner(host.owner, ownerFixtureTransportPolicy);
        try {
          const authority = caller(host, 0).authority,
            credential = transport.grant(authority);
          const reply = await requestProfileOwner(
            host.options,
            credential,
            ownerFixtureTransportPolicy,
            "attach"
          );
          if (reply.attachmentId === null) throw new Error("Missing wire attachment");
          const attachmentId = reply.attachmentId;
          expect(
            (
              await requestProfileOwner(
                host.options,
                credential,
                ownerFixtureTransportPolicy,
                "attach"
              )
            ).attachmentId
          ).toBe(attachmentId);
          expect(host.registry.resolveAttachment(attachmentId)?.authority).toBe(authority);
          const run = (operation: string, targetId: string | null, params: unknown = {}) =>
            host.executor.execute(
              authority,
              { operation, correlationId: randomUUID(), attachmentId, targetId },
              params
            );
          const id = detail(
            Type.Object({ pageId: Type.String() }),
            await run("browser_new_page", null)
          ).pageId;
          const sibling = await newPage(host, 1, `${f.origin}/sibling`);
          await requestProfileOwner(
            host.options,
            credential,
            ownerFixtureTransportPolicy,
            "detach",
            attachmentId
          );
          expect(host.registry.resolveAttachment(attachmentId)).toBeNull();
          expect((await run("browser_get_title", id)).outcome).toBe("known-not-applied");
          await expect(
            requestProfileOwner(
              host.options,
              credential,
              ownerFixtureTransportPolicy,
              "detach",
              attachmentId
            )
          ).rejects.toThrow("BROWSER_ATTACHMENT_DENIED");
          const next = await requestProfileOwner(
            host.options,
            credential,
            ownerFixtureTransportPolicy,
            "attach"
          );
          expect(next.attachmentId).not.toBe(attachmentId);
          host.revoke(0);
          await transport.revoke(credential);
          expect(
            next.attachmentId === null ? null : host.registry.resolveAttachment(next.attachmentId)
          ).toBeNull();
          expect((await pageFor(host, 1, sibling)).isClosed()).toBe(false);
          await transport.close();
          expect(host.owner.status().phase).toBe("ready");
        } finally {
          await transport.close();
          await host.dispose();
        }
      });
    }, 60000);

    it("reports missing cleanup acknowledgment as unresolved, fences stale IDs, and reconciles only exact owned pages", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4);
        try {
          const id = await newPage(host, 0),
            sibling = await newPage(host, 1),
            page = await pageFor(host, 0, id);
          const close = vi
            .spyOn(page, "close")
            .mockImplementation(async () => new Promise<void>(() => {}));
          try {
            const retirement = await caller(host, 0).lease.retire("complete");
            expect(retirement.cleanup).toBe("unresolved");
            expect(page.isClosed()).toBe(false);
            expect((await call(host, 0, "browser_get_title", id)).outcome).toBe(
              "known-not-applied"
            );
            expect((await pageFor(host, 1, sibling)).isClosed()).toBe(false);
          } finally {
            close.mockRestore();
          }
          expect((await caller(host, 0).lease.retire("complete")).cleanup).toBe("confirmed");
          expect(page.isClosed()).toBe(true);
        } finally {
          await host.dispose();
        }
      });
    }, 60000);

    it("keeps existing restricted guards and handles policy denial, operation timeout and input/output bounds", async () => {
      await persistentFixture(async (f) => {
        const host = await targetOwnerFixture(f, 4, [new URL(f.origin).host]);
        try {
          const id = await newPage(host, 0, `${f.origin}/work`),
            sibling = await newPage(host, 1, `${f.origin}/sibling`);
          const before = f.hits.length;
          expect(
            (await call(host, 0, "browser_navigate", id, { url: f.forbiddenOrigin })).code
          ).not.toBe("OK");
          expect(f.hits.slice(before).some((hit) => hit.startsWith("forbidden:"))).toBe(false);
          expect(
            (await call(host, 0, "browser_route", id, { urlPattern: "**/*", action: "abort" }))
              .result?.isError
          ).toBe(true);
          const bounded = createOwnerToolExecutor(host.registry, host.config, {
            ...targetFixturePolicy,
            operationMs: 100,
            maxOutputBytes: 128,
            maxInputBytes: 128,
          });
          const run = (params: unknown) =>
            bounded.execute(
              caller(host, 0).authority,
              request(host, 0, "browser_evaluate", id),
              params
            );
          expect((await run({ expression: "x".repeat(200) })).outcome).toBe("known-not-applied");
          expect((await run({ expression: "'x'.repeat(500)" })).code).toBe(
            "BROWSER_TOOL_RESULT_TOO_LARGE"
          );
          const timed = await run({ expression: "new Promise(()=>{})" });
          expect(timed.code).toBe("BROWSER_EXECUTION_TIMEOUT");
          expect(timed.outcome).toBe("ambiguous");
          expect(timed.retirement?.cleanup).toBe("confirmed");
          expect((await pageFor(host, 1, sibling)).isClosed()).toBe(false);
        } finally {
          await host.dispose();
        }
      });
    }, 60000);
  }
);
