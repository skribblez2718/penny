import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { OrchestrationService } from "../../../../../apps/orchestration/dist/index.js";
import { PreparedBrowserOwnerDispatch } from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import { BrowserOwnerClientError } from "../../../../../apps/orchestration/dist/browser-owner-wire.js";
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import {
  registeredFixture,
  registeredObservations,
  registeredTools,
} from "../helpers/registered-caller-fixture.js";

const native = vi.hoisted(
  (): { created?: (session: AgentSession) => void | Promise<void> } => ({})
);
// Instrument only native creation. All sessions, model requests, tools and teardown are real.
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return {
    ...actual,
    createAgentSession: async (...args: Parameters<typeof actual.createAgentSession>) => {
      const result = await actual.createAgentSession(...args);
      await native.created?.(result.session);
      return result;
    },
  };
});
afterEach(() => {
  native.created = undefined;
  vi.restoreAllMocks();
});
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const Cleanup = Type.Array(
  Type.Object(
    {
      worker_id: Type.String(),
      state_id: Type.String(),
      branch_id: Type.Union([Type.String(), Type.Null()]),
      caller_scope_id: Type.Union([Type.String(), Type.Null()]),
      status: Type.Union([Type.Literal("confirmed"), Type.Literal("unresolved")]),
      reason: Type.Union([
        Type.Literal("settled"),
        Type.Literal("pending"),
        Type.Literal("failed"),
      ]),
    },
    { additionalProperties: false }
  )
);
function cleanupFrom(terminal: Awaited<ReturnType<OrchestrationService["execute"]>>) {
  if (!("result" in terminal) || !Value.Check(Cleanup, terminal.result.browser_cleanup))
    throw new Error("Canonical browser cleanup diagnostic missing");
  return terminal.result.browser_cleanup;
}
function accelerateInactivity(service: OrchestrationService) {
  const original = service.engine.liveness.workerInactivityLease.bind(service.engine.liveness);
  // Accelerate only the worker lease clock in this controlled fixture, not transport/owner
  // limits or the production cancellation grace. Native SDK/model/browser work is unchanged.
  return vi
    .spyOn(service.engine.liveness, "workerInactivityLease")
    .mockImplementation((...args) => ({
      ...original(...args),
      remainingMs: 3000,
    }));
}
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
browserDescribe("REGISTERED-SETTLEMENT real execution-owner boundary", () => {
  it.each([
    { mode: "cancel", failure: false, within: false },
    { mode: "inactivity", failure: false, within: false },
    { mode: "cancel", failure: true, within: false },
    { mode: "inactivity", failure: true, within: false },
    { mode: "cancel", failure: false, within: true },
    { mode: "inactivity", failure: false, within: true },
  ] as const)(
    "fences a non-cooperative native prompt and retains exact $mode cleanup (failure=$failure, within=$within)",
    async ({ mode, failure, within }) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f);
        const promptEntered = deferred();
        const promptRelease = deferred();
        const cleanupEntered = deferred();
        const cleanupRelease = deferred();
        const abort = new AbortController();
        const service = h.service();
        const request = h.request("ordinary");
        const revokeOriginal = PreparedBrowserOwnerDispatch.prototype.revoke;
        const retained = new Set<PreparedBrowserOwnerDispatch>();
        const revoke = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke")
          .mockImplementation(async function (this: PreparedBrowserOwnerDispatch) {
            if (retained.size === 0) retained.add(this);
            if (retained.has(this)) {
              cleanupEntered.resolve();
              if (!failure) await cleanupRelease.promise;
              else
                throw new BrowserOwnerClientError(
                  "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED",
                  "ambiguous"
                );
            }
            return revokeOriginal.call(this);
          });
        let worker: AgentSession | undefined;
        native.created = (session) => {
          worker = session;
          const prompt = session.prompt.bind(session);
          session.prompt = async (...args) => {
            await prompt(...args); // real model declarations, owner callbacks and Chromium effects
            promptEntered.resolve();
            await promptRelease.promise; // intentionally ignores abort; Pi finally cannot run yet
          };
        };
        const leaseClock = mode === "inactivity" ? accelerateInactivity(service) : undefined;
        await h.start();
        const pending = service.execute(request, abort.signal);
        try {
          await fixtureWithin(promptEntered.promise, "actual native prompt completion");
          native.created = undefined;
          leaseClock?.mockRestore();
          const caller = h.joins[0]?.caller;
          if (caller === undefined || worker === undefined)
            throw new Error("Actual registered caller/session missing");
          const disposed = vi.spyOn(worker, "dispose");
          expect(caller.retired).toBe(false);
          expect(f.hits).toContain("allowed:/page");
          if (mode === "cancel") abort.abort();
          await fixtureWithin(cleanupEntered.promise, "actual lease revocation entry");
          expect(caller.retired).toBe(true); // before grace, regardless of held revoke/model
          const hits = [...f.hits];
          await expect(
            caller.execute("browser_navigate", { url: `${f.origin}/premature` })
          ).rejects.toThrow();
          const tool = worker.agent.state.tools.find((entry) => entry.name === "browser_navigate");
          if (tool === undefined) throw new Error("Native captured browser callback missing");
          await expect(
            tool.execute("late-callback", { url: `${f.origin}/premature` })
          ).rejects.toThrow("BROWSER_CALLER_RETIRED");
          expect(f.hits).toEqual(hits);
          if (within) cleanupRelease.resolve();
          const terminal = await pending;
          expect(terminal).toMatchObject({
            action: mode === "cancel" ? "cancelled" : "incomplete",
            met: false,
          });
          if (!("unresolved" in terminal)) throw new Error("Expected canonical terminal");
          expect(terminal.unresolved.join(" ")).toContain(
            mode === "cancel" ? "cancelled by caller" : "worker_inactivity_lease_expired"
          );
          expect(terminal.unresolved.join(" ").includes("cleanup-unresolved")).toBe(!within);
          const [observation] = cleanupFrom(terminal);
          if (observation === undefined) throw new Error("Exact cleanup owner missing");
          expect(observation).toMatchObject({
            caller_scope_id: caller.scopeId,
            status: within ? "confirmed" : "unresolved",
            reason: within ? "settled" : failure ? "failed" : "pending",
          });
          expect((await h.run("ordinary")).action).toBe("complete"); // same role, same real browser
          const frozen = JSON.stringify(terminal);
          cleanupRelease.resolve();
          promptRelease.resolve();
          const observed = await fixtureWithin(
            service.workers.observeBrowserCleanup(observation.worker_id),
            "retained exact cleanup observation"
          );
          expect(observed.status).toBe(failure ? "unresolved" : "confirmed");
          expect(observed.reason).toBe(failure ? "failed" : "settled");
          if (failure) {
            revoke.mockRestore();
            await h.management.reconcile("synthetic-browsing");
          }
          await vi.waitFor(() => expect(disposed).toHaveBeenCalledTimes(1));
          expect(
            service.handle({ schema_version: 2, action: "recover", identity: request.identity })
          ).toEqual(terminal);
          expect(JSON.stringify(terminal)).toBe(frozen);
          expect(service.checkpointer.loadRun(terminal.identity).selectedArtifacts).toHaveLength(0);
        } finally {
          native.created = undefined;
          leaseClock?.mockRestore();
          promptRelease.resolve();
          cleanupRelease.resolve();
          await pending.catch(() => {});
          revoke.mockRestore();
          // The root deliberately retains a failed lease and must report it, not hide it.
          if (failure) await expect(h.close()).rejects.toThrow();
          else await h.close();
        }
      });
    }
  );

  it.each(["remote-unknown", "assistant-terminal"] as const)(
    "preserves the typed %s cause when actual prompt and lease cleanup both fail",
    async (mode) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(
          f,
          true,
          mode === "assistant-terminal" ? "prompt" : undefined
        );
        await h.start();
        if (mode === "remote-unknown")
          native.created = (session) => {
            const prompt = session.prompt.bind(session);
            session.prompt = async (...args) => {
              await prompt(...args);
              throw new Error("Controlled prompt-result observation loss");
            };
          };
        const revoke = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke")
          .mockRejectedValue(
            new BrowserOwnerClientError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED", "ambiguous")
          );
        try {
          const service = h.service();
          const request = h.request("ordinary");
          const terminal = await service.execute(request);
          expect(terminal).toMatchObject({ action: "cancelled", met: false });
          if (!("unresolved" in terminal)) throw new Error("Canonical negative terminal missing");
          expect(terminal.unresolved.join(" ")).toContain(
            mode === "remote-unknown" ? "model call outcome remote_unknown" : "agent_terminal_error"
          );
          if (mode === "assistant-terminal")
            expect(terminal.unresolved.join(" ")).toContain("stop reason: error");
          expect(terminal.unresolved.join(" ")).toContain("automatic replay");
          expect(cleanupFrom(terminal)[0]).toMatchObject({
            status: "unresolved",
            reason: "failed",
          });
          expect(
            service.handle({ schema_version: 2, action: "recover", identity: request.identity })
          ).toEqual(terminal);
        } finally {
          native.created = undefined;
          revoke.mockRestore();
          await h.management.reconcile("synthetic-browsing");
          await expect(h.close()).rejects.toThrow();
        }
      });
    }
  );

  it.each(["cancel", "inactivity"] as const)(
    "retains a held acquisition on %s without late loading or activation",
    async (mode) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f);
        const acquired = deferred();
        const release = deferred();
        const abort = new AbortController();
        const service = h.service({
          dispatcher: async (request, signal) => {
            const lease = await h.port(request, signal);
            acquired.resolve();
            await release.promise;
            return lease;
          },
        });
        await h.start();
        const clock = mode === "inactivity" ? accelerateInactivity(service) : undefined;
        const request = h.request("ordinary");
        const pending = service.execute(request, abort.signal);
        try {
          await fixtureWithin(acquired.promise, "real owner acquisition");
          clock?.mockRestore();
          if (mode === "cancel") abort.abort();
          const terminal = await pending;
          expect(terminal.action).toBe(mode === "cancel" ? "cancelled" : "incomplete");
          const observation = cleanupFrom(terminal)[0];
          if (observation === undefined) throw new Error("Acquisition custody missing");
          expect(observation).toMatchObject({
            caller_scope_id: null,
            status: "unresolved",
            reason: "pending",
          });
          expect(registeredObservations(h.observations)).toEqual([]);
          release.resolve();
          expect((await service.workers.observeBrowserCleanup(observation.worker_id)).status).toBe(
            "confirmed"
          );
          expect(registeredObservations(h.observations)).toEqual([]);
          expect(
            service.handle({ schema_version: 2, action: "recover", identity: request.identity })
          ).toEqual(terminal);
          expect((await h.run("ordinary")).action).toBe("complete");
        } finally {
          clock?.mockRestore();
          release.resolve();
          await pending.catch(() => {});
          await h.close();
        }
      });
    }
  );

  it.each(["cancel", "inactivity"] as const)(
    "fences pending SDK setup immediately on %s and observes held lease cleanup",
    async (mode) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f);
        await h.start();
        const setup = deferred();
        const releaseSetup = deferred();
        const cleanup = deferred();
        const releaseCleanup = deferred();
        const abort = new AbortController();
        let disposed: ReturnType<typeof vi.spyOn> | undefined;
        native.created = async (session) => {
          disposed = vi.spyOn(session, "dispose");
          setup.resolve();
          await releaseSetup.promise;
        };
        const original = PreparedBrowserOwnerDispatch.prototype.revoke;
        const revoke = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke")
          .mockImplementation(async function (this: PreparedBrowserOwnerDispatch) {
            cleanup.resolve();
            await releaseCleanup.promise;
            return original.call(this);
          });
        const service = h.service();
        const request = h.request("ordinary");
        const clock = mode === "inactivity" ? accelerateInactivity(service) : undefined;
        const pending = service.execute(request, abort.signal);
        try {
          await fixtureWithin(setup.promise, "native SDK setup");
          clock?.mockRestore();
          const caller = h.joins[0]?.caller;
          if (caller === undefined) throw new Error("Pending registered caller missing");
          expect(caller.retired).toBe(false);
          if (mode === "cancel") abort.abort();
          await fixtureWithin(cleanup.promise, "pending caller revocation");
          expect(caller.retired).toBe(true);
          await expect(
            caller.execute("browser_navigate", { url: `${f.origin}/premature` })
          ).rejects.toThrow();
          const terminal = await pending;
          expect(terminal.action).toBe(mode === "cancel" ? "cancelled" : "incomplete");
          const observation = cleanupFrom(terminal)[0];
          if (observation === undefined) throw new Error("Setup cleanup custody missing");
          expect(observation).toMatchObject({
            caller_scope_id: caller.scopeId,
            status: "unresolved",
            reason: "pending",
          });
          native.created = undefined;
          releaseCleanup.resolve();
          releaseSetup.resolve();
          expect((await service.workers.observeBrowserCleanup(observation.worker_id)).status).toBe(
            "confirmed"
          );
          await vi.waitFor(() => expect(disposed).toHaveBeenCalledTimes(1));
          expect(
            registeredObservations(h.observations).filter((row) => row.event === "provider")
          ).toEqual([]);
          expect(f.hits).not.toContain("allowed:/premature");
          expect(
            service.handle({ schema_version: 2, action: "recover", identity: request.identity })
          ).toEqual(terminal);
          expect((await h.run("ordinary")).action).toBe("complete");
        } finally {
          native.created = undefined;
          clock?.mockRestore();
          releaseSetup.resolve();
          releaseCleanup.resolve();
          await pending.catch(() => {});
          revoke.mockRestore();
          await h.close();
        }
      });
    }
  );

  it("qualifies registered native bug-report/compaction/branch summaries without activation and refuses empty ordinary declarations", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      await h.start();
      const activate = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
      let summaryFailure: unknown;
      native.created = (session) => {
        const prompt = session.prompt.bind(session);
        session.prompt = async (...args) => {
          try {
            for (let index = 0; index < 4; index++) {
              session.sessionManager.appendMessage({
                role: "user",
                content: `Prior ${index}: ${"controlled history ".repeat(120)}`,
                timestamp: Date.now(),
              });
              session.sessionManager.appendMessage(
                fauxAssistantMessage(`Prior response ${index}.`)
              );
            }
            session.refreshContext();
            expect(
              await session.summarizeForBugReport({ signal: new AbortController().signal })
            ).toContain("Controlled native summary");
            expect((await session.compact()).summary).toContain("Controlled native summary");
            const root = session.sessionManager.getBranch()[0];
            if (root === undefined) throw new Error("Native branch root missing");
            const beforeBranch = registeredObservations(h.observations).filter(
              (row) => row.event === "provider"
            ).length;
            expect((await session.navigateTree(root.id, { summarize: true })).cancelled).toBe(
              false
            );
            expect(
              registeredObservations(h.observations).filter((row) => row.event === "provider")
                .length
            ).toBeGreaterThan(beforeBranch);
            expect(activate).not.toHaveBeenCalled();
            expect(
              registeredObservations(h.observations)
                .filter((row) => row.event === "provider")
                .every((row) => Array.isArray(row.tools) && row.tools.length === 0)
            ).toBe(true);
            await prompt(...args);
            expect(activate).toHaveBeenCalledTimes(1);
            const calls = registeredObservations(h.observations).filter(
              (row) => row.event === "provider"
            ).length;
            const transform = session.agent.transformContext;
            session.agent.transformContext = async (messages, signal) =>
              ((await transform?.(messages, signal)) ?? messages).map((message) =>
                message.role === "system"
                  ? { ...message, toolsAdded: [], toolsRemoved: [] }
                  : message
              );
            await prompt("Empty ordinary declaration must refuse");
            expect(
              [...session.messages].reverse().find((message) => message.role === "assistant")
            ).toMatchObject({
              stopReason: "error",
              errorMessage:
                "registered agent provider declaration mismatch before model invocation",
            });
            expect(
              registeredObservations(h.observations).filter((row) => row.event === "provider")
            ).toHaveLength(calls);
            session.agent.transformContext = transform;
            await prompt("Final ordinary declaration remains exact");
            expect(
              registeredObservations(h.observations)
                .filter((row) => row.event === "provider")
                .at(-1)?.tools
            ).toEqual(registeredTools);
          } catch (error) {
            summaryFailure = error;
            throw error;
          }
        };
      };
      try {
        const result = await h.run("ordinary");
        expect(summaryFailure).toBeUndefined();
        expect(result.action).toBe("complete");
      } finally {
        native.created = undefined;
        activate.mockRestore();
        await h.close();
      }
    });
  });
});
