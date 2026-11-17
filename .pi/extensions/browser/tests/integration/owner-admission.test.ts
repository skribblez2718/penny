import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, it, expect, vi } from "vitest";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Server, Socket } from "node:net";
import {
  BrowserOwnerClient,
  prepareBrowserOwnerDispatch,
} from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import {
  BrowserOwnerReplySchema,
  type BrowserOwnerReply,
} from "../../../../../apps/orchestration/dist/browser-owner-wire.js";
import { BrowserOwnerHost } from "../../owner-host.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import { OwnerTargetRegistry } from "../../owner-targets.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import {
  provisionAdmissionFixture,
  launchAdmissionFixture,
  fixtureDispatch,
  admissionFixtureTools,
} from "../helpers/owner-admission-fixture.js";
import { spawnAdmissionWorker, type AdmissionWorker } from "../helpers/admission-worker-driver.js";

const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
function evaluation(reply: BrowserOwnerReply): unknown {
  expect(reply.code).toBe("OK");
  expect(reply.outcome).toBe("applied");
  const body = reply.body;
  if (
    typeof body !== "object" ||
    body === null ||
    !("details" in body) ||
    typeof body.details !== "object" ||
    body.details === null ||
    !("result" in body.details)
  )
    throw new Error("Missing real evaluation result");
  return body.details.result;
}
function target(reply: BrowserOwnerReply): string {
  expect(reply.code).toBe("OK");
  if (reply.activeTargetId === null) throw new Error("Host did not publish an owned active target");
  return reply.activeTargetId;
}
function statusPid(value: unknown): number {
  if (
    typeof value !== "object" ||
    value === null ||
    !("status" in value) ||
    typeof value.status !== "object" ||
    value.status === null ||
    !("browserPid" in value.status) ||
    typeof value.status.browserPid !== "number"
  )
    throw new Error("Missing actual browser process observation");
  return value.status.browserPid;
}
async function workerExecute(
  worker: AdmissionWorker,
  operation: string,
  targetId: string | null,
  params: unknown,
  correlationId?: string
) {
  return worker.call(
    {
      command: "execute",
      operation,
      targetId,
      params,
      ...(correlationId === undefined ? {} : { correlationId }),
    },
    BrowserOwnerReplySchema
  );
}
browserDescribe(
  "private owner admission composition (synthetic fixtures, not caller hooks)",
  () => {
    it("keeps a separate host/browser across controller replacement; four FD-admitted processes share auth without target crossover", async () => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f);
        const host = await launchAdmissionFixture(config);
        const controller = await host.connectController();
        const workers: AdmissionWorker[] = [];
        try {
          const pid = statusPid(await host.status());
          const prepared = await Promise.all(
            Array.from({ length: 4 }, (_, index) =>
              prepareBrowserOwnerDispatch(controller, fixtureDispatch(index))
            )
          );
          expect(new Set(prepared.map((dispatch) => dispatch.dispatchId)).size).toBe(4);
          for (const dispatch of prepared) {
            expect((await dispatch.activate(admissionFixtureTools)).code).toBe("OK");
            const worker = spawnAdmissionWorker(dispatch);
            workers.push(worker);
            const metadata = await fixtureWithin(worker.ready, "private fd worker readiness");
            expect(JSON.stringify(metadata)).not.toMatch(/token|secret|profile|endpoint/iu);
            expect(JSON.stringify(dispatch)).not.toMatch(/token|secret|endpoint/iu);
          }
          const pages = await Promise.all(
            workers.map((worker, index) =>
              workerExecute(worker, "browser_new_page", null, {
                url: `${f.origin}/${index === 0 ? "login" : "auth"}`,
              })
            )
          );
          const targets = pages.map(target);
          expect(new Set(targets).size).toBe(4);
          await Promise.all(
            workers.map(async (worker, index) => {
              const id = targets[index];
              if (id === undefined) throw new Error("Missing target");
              await workerExecute(worker, "browser_navigate", id, { url: `${f.origin}/auth` });
              const auth = await workerExecute(worker, "browser_evaluate", id, {
                expression: "async () => (await fetch('/auth')).status",
              });
              expect(evaluation(auth)).toBe(200);
              const result = await workerExecute(worker, "browser_evaluate", id, {
                expression: `() => { document.title = 'worker-${index}'; return document.title; }`,
              });
              expect(evaluation(result)).toBe(`worker-${index}`);
            })
          );
          const first = workers[0],
            sibling = workers[1],
            firstTarget = targets[0],
            siblingTarget = targets[1];
          if (
            first === undefined ||
            sibling === undefined ||
            firstTarget === undefined ||
            siblingTarget === undefined
          )
            throw new Error("Missing independent workers");
          expect(
            (
              await workerExecute(first, "browser_evaluate", siblingTarget, {
                expression: "document.title='foreign'",
              })
            ).code
          ).toBe("BROWSER_TARGET_DENIED");
          const list = await workerExecute(first, "browser_list_tabs", null, {});
          expect(JSON.stringify(list.body)).toContain(firstTarget);
          expect(JSON.stringify(list.body)).not.toContain(siblingTarget);
          expect(
            evaluation(
              await workerExecute(sibling, "browser_evaluate", siblingTarget, {
                expression: "document.title",
              })
            )
          ).toBe("worker-1");
          // Own cancel cannot select a sibling action ID. A live wait is cancelled only on its worker.
          const held = workerExecute(
            first,
            "browser_evaluate",
            firstTarget,
            { expression: "() => new Promise(resolve => setTimeout(resolve, 10000))" },
            "held-action"
          );
          expect(
            (
              await sibling.call(
                { command: "cancel", actionId: "held-action" },
                BrowserOwnerReplySchema
              )
            ).code
          ).toBe("BROWSER_ACTION_DENIED");
          expect(
            (
              await first.call(
                { command: "cancel", actionId: "held-action" },
                BrowserOwnerReplySchema
              )
            ).code
          ).toBe("OK");
          expect((await held).outcome).toBe("ambiguous");
          expect(
            evaluation(
              await workerExecute(sibling, "browser_evaluate", siblingTarget, {
                expression: "async () => (await fetch('/auth')).status",
              })
            )
          ).toBe(200);
          // Worker disconnect is independent of controller disconnect and leaves sibling usable.
          const third = workers[2];
          if (third === undefined) throw new Error("Missing worker");
          await third.dispose();
          expect((await workerExecute(sibling, "browser_get_title", siblingTarget, {})).code).toBe(
            "OK"
          );
          controller.close();
          const replacement = await host.connectController();
          try {
            expect(statusPid(await host.status())).toBe(pid);
            const dispatch = await prepareBrowserOwnerDispatch(replacement, fixtureDispatch(10));
            expect((await dispatch.activate(admissionFixtureTools)).code).toBe("OK");
            const client = await dispatch.connect();
            try {
              const owned = target(
                await client.execute("browser_new_page", null, { url: `${f.origin}/auth` })
              );
              expect(
                evaluation(
                  await client.execute("browser_evaluate", owned, {
                    expression: "async () => (await fetch('/auth')).status",
                  })
                )
              ).toBe(200);
              expect(statusPid(await host.status())).toBe(pid);
            } finally {
              client.close();
            }
          } finally {
            replacement.close();
          }
        } finally {
          controller.close();
          await Promise.all(workers.map((worker) => worker.dispose()));
          await host.stop();
        }
      });
    }, 60000);

    it("refuses forged, inactive, cross-role, missing-binding, policy/grant/activation/catalog changes before browser actions", async () => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f);
        const host = await launchAdmissionFixture(config);
        const controller = await host.connectController();
        const liveClients: BrowserOwnerClient[] = [];
        try {
          using store = new ProfileOwnerStore({
            stateRoot: config.stateRoot,
            identity: config.identity,
          });
          const endpoint = store.endpoint(store.read());
          await expect(
            BrowserOwnerClient.connect({
              version: 1,
              endpoint,
              token: "f".repeat(64),
              policy: config.channel,
            })
          ).rejects.toThrow("BROWSER_HOST_RESPONSE_UNCONFIRMED");
          const inactive = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(0));
          await expect(inactive.connect()).rejects.toThrow();
          expect((await inactive.activate(["browser_new_page"])).code).toBe(
            "BROWSER_DISPATCH_ACTIVATION_DENIED"
          );
          const foreign = fixtureDispatch(1);
          foreign.role = { kind: "catalog", name: "foreign" };
          await expect(prepareBrowserOwnerDispatch(controller, foreign)).rejects.toThrow(
            "BROWSER_PROFILE_FOREIGN"
          );
          const extra = fixtureDispatch(2);
          extra.tools.push("browser_run_code_unsafe");
          await expect(prepareBrowserOwnerDispatch(controller, extra)).rejects.toThrow(
            "BROWSER_OPERATION_DENIED"
          );
          const mismatch = fixtureDispatch(3, "registered");
          mismatch.browserPolicy = {
            schema_version: 1,
            source: "orchestration-registration",
            owner_scope_id: mismatch.callerId,
            invocation_id: mismatch.invocationId,
            registration_name: "fixture",
            state_id: "phase",
            allowlist: [],
          };
          const incompatible = await prepareBrowserOwnerDispatch(controller, mismatch);
          expect((await incompatible.activate(mismatch.tools)).code).toBe(
            "BROWSER_POLICY_MISMATCH"
          );
          // Actual subset source is the authenticated fixture dispatcher, not worker JSON.
          const subset = fixtureDispatch(4, "registered");
          subset.tools = ["browser_new_page", "browser_get_title"];
          subset.browserPolicy = {
            schema_version: 1,
            source: "orchestration-registration",
            owner_scope_id: subset.callerId,
            invocation_id: subset.invocationId,
            registration_name: "fixture",
            state_id: "phase",
            allowlist: config.config.networkAllowlist,
          };
          const registered = await prepareBrowserOwnerDispatch(controller, subset);
          expect((await registered.activate(subset.tools)).code).toBe("OK");
          const client = await registered.connect();
          liveClients.push(client);
          const owned = target(
            await client.execute("browser_new_page", null, { url: `${f.origin}/subset` })
          );
          expect(
            (
              await client.execute("browser_evaluate", owned, {
                expression: "fetch('/must-not-run')",
              })
            ).code
          ).toBe("BROWSER_OPERATION_DENIED");
          expect(f.hits).not.toContain("allowed:/must-not-run");
          const retired = await registered.revoke();
          expect(retired.code).toBe("OK");
          expect((await client.execute("browser_get_title", owned, {})).code).toBe(
            "BROWSER_DISPATCH_REVOKED"
          );
          const current = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(5));
          expect((await current.activate(admissionFixtureTools)).code).toBe("OK");
          const stale = await current.connect();
          liveClients.push(stale);
          const selectedFile = join(config.catalogCwd, ".pi", "agents", "synthetic.md");
          const before = readFileSync(selectedFile, "utf8");
          writeFileSync(selectedFile, before + "Changed member generation.\n");
          expect(
            (
              await stale.execute("browser_new_page", null, {
                url: `${f.origin}/catalog-denied`,
              })
            ).code
          ).toBe("BROWSER_ROLE_UNAVAILABLE");
          expect(f.hits).not.toContain("allowed:/catalog-denied");
          unlinkSync(selectedFile);
          writeFileSync(selectedFile, before);
          await expect(prepareBrowserOwnerDispatch(controller, fixtureDispatch(6))).rejects.toThrow(
            "BROWSER_MEMBER_GENERATION_CHANGED"
          );
          const missing = {
            ...config,
            identity: {
              ...config.identity,
              role: { kind: "catalog", name: "synthetic", bindingId: "unprovisioned" },
            },
          };
          expect(() => new BrowserOwnerHost(missing, "a".repeat(64))).toThrow(
            "BROWSER_MEMBER_GENERATION_CHANGED"
          );
        } finally {
          for (const client of liveClients) client.close();
          controller.close();
          await host.stop();
        }
      });
    }, 60000);

    it("keeps lost mutation responses ambiguous, refuses sequential correlation replay and serves only budgeted owned output IDs", async () => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f);
        const host = await launchAdmissionFixture(config);
        const controller = await host.connectController();
        const clients: BrowserOwnerClient[] = [];
        try {
          const dispatch = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(0));
          await dispatch.activate(admissionFixtureTools);
          const client = await dispatch.connect();
          clients.push(client);
          const owned = target(
            await client.execute("browser_new_page", null, { url: `${f.origin}/login` })
          );
          const expression = "async () => { await fetch('/once'); return 1; }";
          expect(
            evaluation(await client.execute("browser_evaluate", owned, { expression }, "once"))
          ).toBe(1);
          const duplicate = await client.execute("browser_evaluate", owned, { expression }, "once");
          expect(duplicate.code).toBe("BROWSER_EXECUTION_DUPLICATE");
          expect(duplicate.outcome).toBe("ambiguous");
          expect(f.hits.filter((hit) => hit === "allowed:/once")).toHaveLength(1);
          const screenshot = await client.execute("browser_screenshot", owned, {});
          expect(screenshot.code).toBe("OK");
          const outputBody = screenshot.body;
          if (
            typeof outputBody !== "object" ||
            outputBody === null ||
            !("outputs" in outputBody) ||
            !Array.isArray(outputBody.outputs)
          )
            throw new Error("No private screenshot delivery descriptor");
          const output: unknown = outputBody.outputs[0];
          if (
            typeof output !== "object" ||
            output === null ||
            !("id" in output) ||
            typeof output.id !== "string"
          )
            throw new Error("Missing opaque output ID");
          expect(JSON.stringify(screenshot)).not.toMatch(/filePath|penny-browser-output|\/tmp\//u);
          const delivered = await client.request({
            command: "output",
            outputId: output.id,
            offset: 0,
            length: 65536,
          });
          expect(delivered.code).toBe("OK");
          const body = delivered.body;
          if (
            typeof body !== "object" ||
            body === null ||
            !("data" in body) ||
            typeof body.data !== "string"
          )
            throw new Error("No output bytes");
          expect(Buffer.from(body.data, "base64").subarray(0, 8).toString("hex")).toBe(
            "89504e470d0a1a0a"
          );
          expect(
            (
              await client.request({
                command: "output",
                outputId: output.id,
                offset: 0,
                length: 65537,
              })
            ).code
          ).toBe("BROWSER_OUTPUT_RANGE_INVALID");
          expect(
            (await client.request({ command: "release-output", outputId: output.id })).code
          ).toBe("OK");
          expect(
            (await client.request({ command: "output", outputId: output.id, offset: 0, length: 1 }))
              .code
          ).toBe("BROWSER_OUTPUT_DENIED");
          const lost = client.execute(
            "browser_evaluate",
            owned,
            {
              expression:
                "async () => { await fetch('/lost-once'); await new Promise(resolve => setTimeout(resolve, 10000)); return 2; }",
            },
            "lost-once"
          );
          const unconfirmed = expect(lost).rejects.toThrow("BROWSER_HOST_RESPONSE_UNCONFIRMED");
          await f.waitForHit("allowed:/lost-once");
          client.close();
          await unconfirmed;
          expect(f.hits.filter((hit) => hit === "allowed:/lost-once")).toHaveLength(1);
          const next = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(1));
          await next.activate(admissionFixtureTools);
          const sibling = await next.connect();
          clients.push(sibling);
          expect(
            (await sibling.execute("browser_new_page", null, { url: `${f.origin}/auth` })).code
          ).toBe("OK");
          expect(f.hits.filter((hit) => hit === "allowed:/lost-once")).toHaveLength(1);
        } finally {
          for (const client of clients) client.close();
          controller.close();
          await host.stop();
        }
      });
    }, 60000);

    it("binds primary explicitly and preserves clean-check/explicit same-role test-profile selection", async () => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f, "primary", "application-test");
        const host = await launchAdmissionFixture(config);
        const controller = await host.connectController();
        let client: BrowserOwnerClient | null = null;
        try {
          await expect(prepareBrowserOwnerDispatch(controller, fixtureDispatch(0))).rejects.toThrow(
            "BROWSER_PROFILE_FOREIGN"
          );
          const primary = fixtureDispatch(1, "primary");
          primary.selection = { purpose: "application-check" };
          const clean = await prepareBrowserOwnerDispatch(controller, primary);
          expect((await clean.activate(primary.tools)).code).toBe(
            "BROWSER_HOST_DISPOSABLE_CALLER_REQUIRED"
          );
          primary.selection = { purpose: "application-check", testProfileId: "foreign" };
          const foreign = await prepareBrowserOwnerDispatch(controller, primary);
          expect((await foreign.activate(primary.tools)).code).toBe("BROWSER_PROFILE_PURPOSE");
          primary.selection = {
            purpose: "application-check",
            testProfileId: config.identity.profileId,
          };
          const explicit = await prepareBrowserOwnerDispatch(controller, primary);
          expect((await explicit.activate(primary.tools)).code).toBe("OK");
          client = await explicit.connect();
          expect(
            (
              await explicit.admitPrimaryAction(
                primary.tools,
                "synthetic-test-action",
                "browser_new_page"
              )
            ).code
          ).toBe("OK");
          expect(
            (
              await client.execute(
                "browser_new_page",
                null,
                {
                  url: `${f.origin}/synthetic-test`,
                },
                "synthetic-test-action"
              )
            ).code
          ).toBe("OK");
          expect(await host.status()).toHaveProperty("code", "OK");
        } finally {
          client?.close();
          controller.close();
          await host.stop();
        }
      });
    }, 60000);

    it.each(["revoke", "detach"] as const)(
      "releases retirement budgets exactly once across private IPC %s, worker/controller close, reconciliation and stop",
      async (command) => {
        await persistentFixture(async (f) => {
          const config = provisionAdmissionFixture(f);
          const dispatchBytes = Buffer.byteLength(JSON.stringify(fixtureDispatch(0)));
          config.maxDispatchBytes = dispatchBytes * 2;
          config.maxCorrelationBytes = Buffer.byteLength("retired") + Buffer.byteLength("live-1");
          const secret = "c".repeat(64);
          const host = new BrowserOwnerHost(config, secret);
          await host.start();
          const connect = () =>
            BrowserOwnerClient.connect(
              { version: 1, endpoint: host.endpoint(), token: secret, policy: config.channel },
              "controller"
            );
          const controller = await connect(),
            siblingController = await connect();
          const clients: BrowserOwnerClient[] = [];
          const emit = Server.prototype.emit;
          let workerSocket: Socket | null = null;
          const connections = vi.spyOn(Server.prototype, "emit").mockImplementation(function (
            this: Server,
            event: string | symbol,
            ...args: unknown[]
          ) {
            if (event === "connection" && this.address() === host.endpoint()) {
              const socket = args[0];
              if (socket instanceof Socket) workerSocket = socket;
            }
            return emit.call(this, event, ...args);
          });
          try {
            const a = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(0));
            const b = await prepareBrowserOwnerDispatch(siblingController, fixtureDispatch(1));
            await a.activate(admissionFixtureTools);
            await b.activate(admissionFixtureTools);
            const first = await a.connect();
            clients.push(first);
            if (workerSocket === null) throw new Error("Missing actual worker socket");
            const firstSocket: Socket = workerSocket;
            connections.mockRestore();
            const sibling = await b.connect();
            clients.push(sibling);
            expect((await first.execute("browser_list_tabs", null, {}, "retired")).code).toBe("OK");
            expect((await sibling.execute("browser_list_tabs", null, {}, "live-1")).code).toBe(
              "OK"
            );
            const reply =
              command === "revoke" ? await a.revoke() : await first.request({ command: "detach" });
            expect(reply.code).toBe("OK");
            expect(reply.body).toMatchObject({ cleanup: "confirmed" });
            expect((await a.reconcile()).code).toBe("BROWSER_DISPATCH_DENIED");
            expect((await a.reconcile()).code).toBe("BROWSER_DISPATCH_DENIED");
            const closed = new Promise<void>((resolve) =>
              firstSocket.once("close", () => resolve())
            );
            first.close();
            await fixtureWithin(closed, "actual retired worker socket close");
            controller.close();
            expect(await host.reconcileRetired()).toEqual({ cleanup: "confirmed" });
            expect(await host.reconcileRetired()).toEqual({ cleanup: "confirmed" });
            const c = await prepareBrowserOwnerDispatch(siblingController, fixtureDispatch(2));
            await expect(
              prepareBrowserOwnerDispatch(siblingController, fixtureDispatch(3))
            ).rejects.toThrow("BROWSER_HOST_BACKPRESSURE");
            expect((await sibling.execute("browser_list_tabs", null, {}, "overflow")).code).toBe(
              "BROWSER_HOST_BACKPRESSURE"
            );
            expect((await c.revoke()).body).toMatchObject({ cleanup: "confirmed" });
            expect((await sibling.request({ command: "status" })).code).toBe("OK");
          } finally {
            connections.mockRestore();
            for (const client of clients) client.close();
            controller.close();
            siblingController.close();
            await host.stop();
            await host.stop();
          }
        });
      },
      60000
    );

    it("retains exact unresolved cleanup until real shared-context work settles; reconciliation never closes the sibling", async () => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f);
        let release = () => {},
          entered = () => {};
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        const started = new Promise<void>((resolve) => {
          entered = resolve;
        });
        const original = OwnerTargetRegistry.prototype.view;
        const intercept = vi
          .spyOn(OwnerTargetRegistry.prototype, "view")
          .mockImplementation(function (this: OwnerTargetRegistry, ...args) {
            const view = original.apply(this, args);
            const getPage = view.getPage;
            return {
              ...view,
              getPage: async () => {
                const page = await getPage();
                const context = page.context();
                const clear = context.clearCookies.bind(context);
                context.clearCookies = async (options) => {
                  entered();
                  await gate;
                  await clear(options);
                };
                return page;
              },
            };
          });
        const secret = "b".repeat(64);
        const host = new BrowserOwnerHost(config, secret);
        await host.start();
        intercept.mockRestore();
        const controller = await BrowserOwnerClient.connect(
          { version: 1, endpoint: host.endpoint(), token: secret, policy: config.channel },
          "controller"
        );
        const clients: BrowserOwnerClient[] = [];
        try {
          const a = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(0));
          const b = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(1));
          await a.activate(admissionFixtureTools);
          await b.activate(admissionFixtureTools);
          const first = await a.connect(),
            sibling = await b.connect();
          clients.push(first, sibling);
          const targetA = target(
            await first.execute("browser_new_page", null, { url: `${f.origin}/login` })
          );
          const targetB = target(
            await sibling.execute("browser_new_page", null, { url: `${f.origin}/auth` })
          );
          const action = first.execute("browser_cookies", targetA, { action: "clear" });
          await fixtureWithin(started, "actual clearCookies entry");
          const retirement = await a.revoke();
          expect(JSON.stringify(retirement.body)).toContain("unresolved");
          expect(host.status().unresolvedDispatches).toBe(1);
          expect((await sibling.execute("browser_get_title", targetB, {})).code).toBe("OK");
          release();
          await action;
          const reconciled = await a.reconcile();
          expect(JSON.stringify(reconciled.body)).toContain("confirmed");
          expect((await sibling.execute("browser_get_title", targetB, {})).code).toBe("OK");
        } finally {
          release();
          intercept.mockRestore();
          for (const client of clients) client.close();
          controller.close();
          await host.stop();
        }
      });
    }, 60000);
  }
);
