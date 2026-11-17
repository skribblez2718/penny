import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, it, expect, vi } from "vitest";
import { BrowserCaller } from "../../../../../apps/orchestration/dist/browser-caller.js";
import {
  prepareBrowserOwnerDispatch,
  type BrowserOwnerClient,
  type PreparedBrowserOwnerDispatch,
} from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import {
  BrowserOwnerClientError,
  BrowserOwnerFrames,
} from "../../../../../apps/orchestration/dist/browser-owner-wire.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import {
  provisionAdmissionFixture,
  launchAdmissionFixture,
  fixtureDispatch,
  admissionFixtureTools,
} from "../helpers/owner-admission-fixture.js";

function latch() {
  let resolve = () => {};
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}
function holdAdmission(prepared: PreparedBrowserOwnerDispatch) {
  const entered = latch(),
    release = latch();
  let actionId: string | null = null;
  const admit = prepared.admitPrimaryAction.bind(prepared);
  const spy = vi.spyOn(prepared, "admitPrimaryAction").mockImplementation(async (...args) => {
    const reply = await admit(...args);
    if (reply.code !== "OK") throw new Error(`Real admission failed: ${reply.code}`);
    actionId = args[1];
    entered.resolve();
    await release.promise;
    return reply;
  });
  return {
    entered: () => fixtureWithin(entered.promise, "real IPC admission reply"),
    release: release.resolve,
    restore: () => spy.mockRestore(),
    actionId: () => {
      if (actionId === null) throw new Error("No real admitted action");
      return actionId;
    },
  };
}
async function activate(
  controller: BrowserOwnerClient,
  output: { maxFileBytes: number; maxRetainedBytes: number; chunkBytes: number },
  index: number
) {
  const prepared = await prepareBrowserOwnerDispatch(controller, fixtureDispatch(index, "primary"));
  const caller = BrowserCaller.pending(prepared, admissionFixtureTools, output, "primary");
  let worker: BrowserOwnerClient | null = null;
  const connect = prepared.connect.bind(prepared);
  const spy = vi.spyOn(prepared, "connect").mockImplementation(async () => {
    worker = await connect();
    return worker;
  });
  await caller.activate(admissionFixtureTools);
  spy.mockRestore();
  if (worker === null) throw new Error("Missing actual IPC worker");
  const connected: BrowserOwnerClient = worker;
  return { prepared, caller, worker: connected };
}
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
browserDescribe("PRIMARY pre-dispatch admission fences (real IPC/Chromium)", () => {
  it.each(["abort", "close", "cleanup-failure"] as const)(
    "does not dispatch after %s during awaited admission; cleanup is independent of the requested outcome",
    async (scenario) => {
      await persistentFixture(async (f) => {
        const config = provisionAdmissionFixture(f, "primary");
        // Four unused tickets would exceed this actual fixture-host policy if leaked.
        config.maxCorrelationBytes = 160;
        const host = await launchAdmissionFixture(config);
        const controller = await host.connectController();
        const foreign = await host.connectController();
        const own = await activate(controller, config.output, 1);
        const sibling = await activate(controller, config.output, 2);
        const execute = vi.spyOn(own.worker, "execute");
        const initial = await own.worker.request({ command: "status" });
        const siblingInitial = await sibling.worker.request({ command: "status" });
        try {
          for (const iteration of scenario === "abort" ? [0, 1, 2, 3] : [0]) {
            const held = holdAdmission(own.prepared);
            const abort = new AbortController();
            const params = { url: `${f.origin}/must-not-mutate-${scenario}-${iteration}` };
            const result = own.caller
              .execute("browser_navigate", params, abort.signal, () => admissionFixtureTools)
              .then(
                () => ({ succeeded: true }),
                (error: unknown) => error
              );
            let failure: { mockRestore(): void } | undefined;
            try {
              await held.entered();
              const releaseCommand = {
                command: "release-primary-action",
                dispatchId: own.prepared.dispatchId,
                actionId: held.actionId(),
                operation: "browser_navigate",
              };
              expect((await foreign.request(releaseCommand)).code).toBe("BROWSER_DISPATCH_DENIED");
              expect(
                (await controller.request({ ...releaseCommand, operation: "browser_evaluate" }))
                  .code
              ).toBe("BROWSER_ACTION_DENIED");
              if (scenario === "close") await own.caller.close();
              else {
                abort.abort();
                if (scenario === "cleanup-failure") {
                  const request = controller.request.bind(controller);
                  failure = vi.spyOn(controller, "request").mockImplementation((command, id) => {
                    if (command.command === "release-primary-action")
                      return Promise.reject(
                        new BrowserOwnerClientError(
                          "BROWSER_HOST_RESPONSE_UNCONFIRMED",
                          "ambiguous"
                        )
                      );
                    return request(command, id);
                  });
                }
              }
              held.release();
              expect(await result).toMatchObject({
                code:
                  scenario === "close"
                    ? "BROWSER_CALLER_CONTEXT_NOT_ACTIVE"
                    : "BROWSER_EXECUTION_CANCELLED",
                outcome: "known-not-applied",
                cleanup: scenario === "cleanup-failure" ? "unresolved" : "confirmed",
              });
              expect(execute).not.toHaveBeenCalled();
              failure?.mockRestore();
              // An unresolved release needs explicit reconciliation. For normal abort,
              // test the raw old ticket BEFORE any test-initiated cleanup can mask a leak.
              if (scenario === "cleanup-failure")
                expect(await controller.request(releaseCommand)).toMatchObject({
                  code: "OK",
                  body: { cleanup: "confirmed" },
                });
              if (scenario !== "close") {
                expect(
                  await own.worker.execute(
                    "browser_navigate",
                    initial.activeTargetId,
                    params,
                    held.actionId()
                  )
                ).toMatchObject({
                  code: "BROWSER_PRIMARY_ACTION_NOT_ADMITTED",
                  outcome: "known-not-applied",
                });
                execute.mockClear();
                expect((await own.worker.request({ command: "status" })).activeTargetId).toBe(
                  initial.activeTargetId
                );
                expect(own.caller.toJSON()).toMatchObject({ phase: "active" });
              } else expect(own.caller.toJSON()).toMatchObject({ phase: "retired" });
              // Repeated exact cleanup neither adds tombstones nor double-releases budget.
              expect(await controller.request(releaseCommand)).toMatchObject({
                code: "OK",
                body: { cleanup: "confirmed" },
              });
              expect(await controller.request(releaseCommand)).toMatchObject({
                code: "OK",
                body: { cleanup: "confirmed" },
              });
            } finally {
              failure?.mockRestore();
              held.release();
              held.restore();
              await result;
            }
          }
          expect(f.hits.filter((hit) => hit.includes("/must-not-mutate-"))).toHaveLength(0);
          expect((await sibling.worker.request({ command: "status" })).activeTargetId).toBe(
            siblingInitial.activeTargetId
          );
          // Actual callbacks remain usable, not just status/heartbeats, within the same budget.
          await sibling.caller.execute(
            "browser_get_title",
            {},
            undefined,
            () => admissionFixtureTools
          );
          if (scenario !== "close") {
            const order: string[] = [];
            const send = BrowserOwnerFrames.prototype.send;
            const frames = vi
              .spyOn(BrowserOwnerFrames.prototype, "send")
              .mockImplementation(function (this: BrowserOwnerFrames, value) {
                if (
                  typeof value === "object" &&
                  value !== null &&
                  "command" in value &&
                  value.command === "execute"
                )
                  order.push("frame-submitted");
                return send.call(this, value);
              });
            let reads = 0;
            try {
              await own.caller.execute("browser_get_title", {}, undefined, () => {
                if (++reads === 2) queueMicrotask(() => order.push("after-final-fence"));
                return admissionFixtureTools;
              });
              expect(order).toEqual(["frame-submitted", "after-final-fence"]);
            } finally {
              frames.mockRestore();
            }
            const submitted = execute.mock.calls.at(-1);
            if (submitted === undefined || submitted[3] === undefined)
              throw new Error("Missing dispatched correlation");
            expect(
              await own.prepared.releasePrimaryAction(submitted[3], "browser_get_title")
            ).toMatchObject({ code: "BROWSER_PRIMARY_ACTION_ALREADY_DISPATCHED" });
          }
          expect(await controller.request({ command: "status" })).toMatchObject({
            code: "OK",
            body: { unresolvedDispatches: 0 },
          });
          const closing = own.caller.close();
          expect(own.caller.close()).toBe(closing);
          await closing;
        } finally {
          await Promise.all([own.caller.close(), sibling.caller.close()]);
          foreign.close();
          controller.close();
          await host.stop();
        }
      });
    },
    60000
  );
});
