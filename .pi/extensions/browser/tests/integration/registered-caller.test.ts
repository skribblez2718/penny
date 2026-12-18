import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, expect, it, vi, afterEach } from "vitest";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
const nativeSessions = vi.hoisted((): AgentSession[] => []);
// Instrument creation only: return the actual native SDK session without replacing any behavior.
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return {
    ...actual,
    createAgentSession: async (...args: Parameters<typeof actual.createAgentSession>) => {
      const created = await actual.createAgentSession(...args);
      nativeSessions.push(created.session);
      return created;
    },
  };
});
afterEach(() => {
  nativeSessions.length = 0;
});
import { Type } from "typebox";
import { Value } from "typebox/value";
import { parseJson } from "../../../../lib/tests/test-narrowers.js";

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const Tabs = Type.Object(
  { tabs: Type.Array(Type.Object({ pageId: Type.String() }, { additionalProperties: true })) },
  { additionalProperties: true }
);
function tabIds(directory: string): string[] {
  return registeredToolBodies(directory, "browser_list_tabs").flatMap((body) => {
    if (!Value.Check(Tabs, body)) throw new Error("Invalid tabs result");
    return body.tabs.map((tab) => tab.pageId);
  });
}
async function primaryTool(
  h: Awaited<ReturnType<typeof registeredFixture>>,
  name: string,
  args: Record<string, unknown>
) {
  const tool = h.session.agent.state.tools.find((entry) => entry.name === name);
  if (tool === undefined) throw new Error("Primary fixture tool missing");
  return tool.execute(`root-${name}`, args);
}
import { persistentFixture, fixtureWithin } from "../helpers/persistent-fixture.js";
import {
  registeredFixture,
  registeredObservations,
  registeredTools,
  registeredToolBodies,
  registeredToolResults,
} from "../helpers/registered-caller-fixture.js";
import { PreparedBrowserOwnerDispatch } from "../../../../../apps/orchestration/dist/browser-owner-client.js";
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;
browserDescribe("REGISTERED-JOIN actual service, default client, native SDK and Chromium", () => {
  it("pins native reload to its retired caller even outside the original async chain", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      const pending: Promise<unknown>[] = [];
      try {
        await h.start();
        pending.push(h.run("block").catch((error: unknown) => error));
        await vi.waitFor(() => expect(f.hits).toContain("allowed:/block"), { timeout: 30000 });
        const worker = nativeSessions.find((session) => session !== h.session);
        if (worker === undefined) throw new Error("Actual default-client native session missing");
        await worker.reload();
        f.releaseBlocked();
        expect(await pending[0]).toBeInstanceOf(Error);
        expect(h.joins).toHaveLength(1);
        expect(h.joins[0]?.caller.retired).toBe(true);
        const loads = registeredObservations(h.observations).filter(
          (row) => row.event === "loading"
        );
        expect(loads).toHaveLength(2);
        expect(loads.every((row) => row.captured === true && row.disposable === false)).toBe(true);
        expect((await h.run("ordinary")).action).toBe("complete");
      } finally {
        f.releaseBlocked();
        await Promise.allSettled(pending);
        await h.close();
      }
    });
  });

  it("keeps unrestricted proxy restart and override local to the captured callback scope", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f, false, undefined, true);
      const pending: Promise<unknown>[] = [];
      try {
        h.session.setActiveToolsByName([...registeredTools, "browser_set_proxy"]);
        pending.push(h.run("block"));
        pending.push(h.run("block"));
        await vi.waitFor(
          () => expect(f.hits.filter((hit) => hit === "allowed:/block")).toHaveLength(2),
          { timeout: 30000 }
        );
        await primaryTool(h, "browser_set_proxy", { request: { action: "off" } });
        f.releaseBlocked();
        for (const result of await Promise.all(pending))
          expect(result).toMatchObject({ action: "complete" });
        expect(registeredToolResults(h.observations).every((result) => !result.isError)).toBe(true);
      } finally {
        f.releaseBlocked();
        await Promise.allSettled(pending);
        await h.close();
      }
    });
  });

  it("retains deferred callable capability and exact projected declarations", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f, true, "deferred");
      try {
        await h.start();
        expect((await h.run("ordinary")).action).toBe("complete");
        expect(registeredToolResults(h.observations)).toEqual([
          expect.objectContaining({
            toolName: "fixture_loadout",
            isError: false,
            content: [{ type: "text", text: "deferred-ok" }],
          }),
        ]);
        for (const row of registeredObservations(h.observations).filter(
          (r) => r.event === "provider"
        ))
          expect(row.tools).toEqual([...registeredTools, "fixture_loadout", "fixture_deferred"]);
      } finally {
        await h.close();
      }
    });
  });

  it.each(["loader", "model", "prompt"] as const)(
    "retires the actual join after %s failure",
    async (stage) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f, true, stage);
        const revoke = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "revoke");
        try {
          await h.start();
          await expect(h.run("ordinary")).rejects.toThrow();
          expect(h.joins).toHaveLength(1);
          expect(h.joins.every((join) => join.caller.retired)).toBe(true);
          expect(revoke).toHaveBeenCalled();
          expect(await h.management.status("synthetic-browsing")).toMatchObject({
            body: { unresolvedDispatches: 0 },
          });
        } finally {
          revoke.mockRestore();
          await h.close();
        }
      });
    }
  );

  it.each(["cancel", "root-retire"] as const)(
    "fences held activation on %s without provider dispatch or mutation replay",
    async (mode) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f);
        const entered = deferred();
        const release = deferred();
        const abort = new AbortController();
        const original = PreparedBrowserOwnerDispatch.prototype.activate;
        const activation = vi
          .spyOn(PreparedBrowserOwnerDispatch.prototype, "activate")
          .mockImplementation(async function (this: PreparedBrowserOwnerDispatch, tools) {
            const reply = await original.call(this, tools);
            entered.resolve();
            await release.promise;
            return reply;
          });
        const pending: Promise<unknown>[] = [];
        try {
          await h.start();
          pending.push(h.run("ordinary", {}, abort.signal).catch((error: unknown) => error));
          await fixtureWithin(entered.promise, "held activation");
          if (mode === "cancel") abort.abort();
          else
            await fixtureWithin(
              h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }),
              "root retirement"
            );
          release.resolve();
          const terminal = await pending[0];
          if (mode === "cancel")
            expect(terminal).toMatchObject({ action: "cancelled", met: false });
          else expect(terminal).toBeInstanceOf(Error);
          expect(
            registeredObservations(h.observations).filter((r) => r.event === "provider")
          ).toEqual([]);
          expect(f.hits).not.toContain("allowed:/page");
          expect(h.joins.every((join) => join.caller.retired)).toBe(true);
          activation.mockRestore();
          if (mode === "cancel") expect((await h.run("ordinary")).action).toBe("complete");
          else await expect(h.run("ordinary")).rejects.toThrow("BROWSER_CALLER_RETIRED");
        } finally {
          release.resolve();
          await Promise.allSettled(pending);
          activation.mockRestore();
          await h.close();
        }
      });
    }
  );

  it("keeps worker-owned targets/popups private and retires only its own attachment", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      const pending: Promise<unknown>[] = [];
      try {
        await h.start();
        pending.push(h.run("block").catch((e: unknown) => e));
        pending.push(h.run("block").catch((e: unknown) => e));
        await vi.waitFor(
          () => expect(f.hits.filter((hit) => hit === "allowed:/block")).toHaveLength(2),
          { timeout: 30000 }
        );
        const [left, right] = h.joins;
        if (left === undefined || right === undefined) throw new Error("Native joins missing");
        const tabs = parseJson(
          (await left.caller.execute("browser_list_tabs", {})).content
            .map((part) => part.text)
            .join("\n")
        );
        if (!Value.Check(Tabs, tabs) || tabs.tabs[0] === undefined)
          throw new Error("Native owned tab missing");
        const target = tabs.tabs[0].pageId;
        await expect(
          right.caller.execute("browser_switch_tab", { pageId: target })
        ).rejects.toThrow("BROWSER_TARGET_DENIED");
        await left.caller.close();
        await expect(
          left.caller.execute("browser_navigate", { url: `${f.origin}/page` })
        ).rejects.toThrow();
        await right.caller.execute("browser_evaluate", {
          expression: "() => window.open('/page') !== null",
        });
        await vi.waitFor(async () => {
          const own = parseJson(
            (await right.caller.execute("browser_list_tabs", {})).content
              .map((part) => part.text)
              .join("\n")
          );
          if (!Value.Check(Tabs, own)) throw new Error("Native sibling tabs missing");
          expect(own.tabs).toHaveLength(2);
          expect(own.tabs.every((tab) => tab.pageId !== target)).toBe(true);
        });
        await h.select("disposable");
        await primaryTool(h, "browser_navigate", { url: `${f.origin}/login` });
        f.releaseBlocked();
        await Promise.all(pending);
        const ordinaryPrimary = await primaryTool(h, "browser_evaluate", {
          expression: "async () => ({auth: (await fetch('/auth')).status})",
        });
        expect(
          ordinaryPrimary.content.map((part) => (part.type === "text" ? part.text : "")).join("\n")
        ).toContain('"auth": 200');
        expect((await h.run("ordinary")).action).toBe("complete");
      } finally {
        f.releaseBlocked();
        await Promise.allSettled(pending);
        await h.close();
      }
    });
  });

  it("keeps roles and authenticated-test state separate, accepts exact strict subsets, and denies foreign/stale targets", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      try {
        await h.start();
        await h.start("other-browsing");
        await h.start("synthetic-application-test");
        await h.start("primary-test");
        await h.run("login");
        const stale = tabIds(h.observations)[0];
        if (stale === undefined) throw new Error("Missing retired target");
        await h.run("ordinary", { role: "other" });
        expect(registeredToolBodies(h.observations, "browser_evaluate")).toEqual([
          { auth: 200 },
          { auth: 401 },
        ]);
        await h.run(`target=${stale}`);
        const denied = registeredToolResults(h.observations).filter(
          (r) => r.toolName === "browser_switch_tab"
        );
        expect(denied).toHaveLength(1);
        expect(denied[0]?.isError).toBe(true);
        expect(denied[0]?.content.map((part) => part.text).join("\n")).toContain(
          "BROWSER_TARGET_DENIED"
        );
        const subset = ["browser_navigate", "browser_list_tabs"];
        await h.run("ordinary", { subset });
        const declarations = registeredObservations(h.observations)
          .filter((r) => r.event === "provider")
          .slice(-3);
        for (const row of declarations) expect(row.tools).toEqual(subset);
        await h.select("test");
        await h.run("ordinary");
        expect(registeredToolBodies(h.observations, "browser_evaluate").at(-1)).toEqual({
          auth: 401,
        });
        await h.run("login");
        await h.select("check");
        await h.run("ordinary");
        expect(registeredToolBodies(h.observations, "browser_evaluate").at(-1)).toEqual({
          auth: 401,
        });
      } finally {
        await h.close();
      }
    });
  });

  it("intersects immutable process/registration policies, refuses incompatible/absent/deny-all persistent joins", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f, true, undefined, true);
      try {
        await h.start();
        await h.run("login", { policy: [f.origin] });
        expect(registeredToolBodies(h.observations, "browser_evaluate")).toEqual([{ auth: 200 }]);
        await expect(h.run("ordinary")).rejects.toThrow("BROWSER_POLICY_MISMATCH");
        await expect(h.run("ordinary", { policy: [f.forbiddenOrigin] })).rejects.toThrow(
          "BROWSER_POLICY_MISMATCH"
        );
        await expect(h.run("ordinary", { policy: [] })).rejects.toThrow(
          "BROWSER_PERSISTENT_DENY_ALL_UNSUPPORTED"
        );
        await h.select("check");
        await h.run("ordinary", { policy: [] });
        const results = registeredToolResults(h.observations).filter(
          (r) => r.toolName === "browser_navigate"
        );
        expect(results.at(-1)).toMatchObject({ isError: true });
        expect(f.hits.filter((hit) => hit === "allowed:/page")).toHaveLength(0);
      } finally {
        await h.close();
      }
    });
  });

  it("keeps YAML tools and typed call errors with an unavailable host, never falling back", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      try {
        expect((await h.run("ordinary")).action).toBe("complete");
        const results = registeredToolResults(h.observations);
        expect(results.length).toBeGreaterThan(0);
        expect(results.every((r) => r.isError)).toBe(true);
        expect(JSON.stringify(results)).toContain("BROWSER_HOST_NOT_READY");
        expect(f.hits).not.toContain("allowed:/page");
        for (const row of registeredObservations(h.observations).filter(
          (r) => r.event === "provider"
        ))
          expect(row.tools).toEqual(registeredTools);
      } finally {
        await h.close();
      }
    });
  });

  it.each(["ordinary", "disposable", "check", "independent"] as const)(
    "isolates native local callbacks and shutdown from siblings and PRIMARY (%s)",
    async (mode) => {
      const independent = mode === "independent";
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f, mode === "disposable" || mode === "check");
        if (mode === "disposable" || mode === "check") await h.select(mode);
        const pending: Promise<unknown>[] = [];
        const abort = new AbortController();
        try {
          await primaryTool(h, "browser_navigate", { url: `${f.origin}/login` });
          pending.push(h.run("block", { independent }, abort.signal).catch((e: unknown) => e));
          pending.push(h.run("block", { independent }));
          await vi.waitFor(
            () => expect(f.hits.filter((hit) => hit === "allowed:/block")).toHaveLength(2),
            { timeout: 30000 }
          );
          await h.run("login", { independent });
          abort.abort();
          await fixtureWithin(Promise.resolve(pending[0]), "local cancellation");
          const primary = await primaryTool(h, "browser_evaluate", {
            expression: "async () => ({auth: (await fetch('/auth')).status})",
          });
          expect(
            primary.content.map((part) => (part.type === "text" ? part.text : "")).join("\n")
          ).toContain('"auth": 200');
          f.releaseBlocked();
          await Promise.all(pending);
          expect(registeredToolBodies(h.observations, "browser_evaluate")).toEqual(
            expect.arrayContaining([{ auth: 200 }, { auth: 401, progress: "released" }])
          );
          expect(
            registeredObservations(h.observations)
              .filter((r) => r.event === "loading")
              .every((r) => r.disposable === true)
          ).toBe(true);
        } finally {
          f.releaseBlocked();
          await Promise.allSettled(pending);
          await h.close();
        }
      });
    }
  );

  it.each(
    [[], registeredTools, ["browser_navigate", "browser_navigate"], ["read"]].map((subset) => ({
      subset,
    }))
  )("refuses invalid registered subset %j before loader", async ({ subset }) => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      try {
        await expect(h.run("ordinary", { subset })).rejects.toThrow();
        expect(registeredObservations(h.observations)).toEqual([]);
      } finally {
        await h.close();
      }
    });
  });

  it("completes real engine capture with first navigation, exact declarations and pending caller capture", async () => {
    await persistentFixture(async (f) => {
      const h = await registeredFixture(f);
      try {
        await h.start();
        const result = await h.run("login");
        expect(result.action).toBe("complete");
        const observations = registeredObservations(h.observations);
        const loading = observations.filter((r) => r.event === "loading");
        expect(loading).toHaveLength(1);
        expect(loading[0]).toMatchObject({ captured: true, disposable: false });
        expect(loading[0]?.pending).toContain("BROWSER_CALLER_CONTEXT_NOT_ACTIVE");
        for (const row of observations.filter((r) => r.event === "provider"))
          expect(row.tools).toEqual(registeredTools);
        expect(registeredToolBodies(h.observations, "browser_evaluate")).toEqual([{ auth: 200 }]);
        expect(registeredToolResults(h.observations).every((row) => !row.isError)).toBe(true);
        expect(tabIds(h.observations)).toHaveLength(1);
        expect(f.hits).not.toContain("allowed:/premature");
      } finally {
        await h.close();
      }
    });
  });
  it.each([4, 6])(
    "overlaps %i same-role workers while own cancellation leaves siblings alive",
    async (count) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f);
        const abort = new AbortController();
        const pending: Promise<unknown>[] = [];
        try {
          await h.start();
          await h.run("login");
          for (let i = 0; i < count; i++)
            pending.push(
              h
                .run("block", {}, i === 0 ? abort.signal : undefined)
                .catch((error: unknown) => error)
            );
          await vi.waitFor(
            () => expect(f.hits.filter((hit) => hit === "allowed:/block")).toHaveLength(count),
            { timeout: 30000 }
          );
          const status = await h.management.status("synthetic-browsing");
          const statusSchema = Type.Object(
            {
              body: Type.Object(
                { browserPid: Type.Integer({ minimum: 1 }), unresolvedDispatches: Type.Literal(0) },
                { additionalProperties: true }
              ),
            },
            { additionalProperties: true }
          );
          expect(Value.Check(statusSchema, status)).toBe(true);
          abort.abort();
          await fixtureWithin(Promise.resolve(pending[0]), "own cancellation");
          f.releaseBlocked();
          const settled = await Promise.all(pending);
          for (const sibling of settled.slice(1))
            expect(sibling).toMatchObject({ action: "complete" });
          expect((await h.run("ordinary")).action).toBe("complete");
          const ids = tabIds(h.observations);
          expect(new Set(ids).size).toBe(ids.length);
          expect(registeredToolBodies(h.observations, "browser_evaluate")).toEqual(
            expect.arrayContaining([{ auth: 200 }, { auth: 200, progress: "released" }])
          );
        } finally {
          f.releaseBlocked();
          await Promise.all(pending);
          await h.close();
        }
      });
    }
  );
  it.each(["transformed", "hidden", "startup"] as const)(
    "refuses %s declaration/active drift before activation or provider",
    async (projection) => {
      await persistentFixture(async (f) => {
        const h = await registeredFixture(f, true, projection);
        const activate = vi.spyOn(PreparedBrowserOwnerDispatch.prototype, "activate");
        try {
          await h.start();
          await expect(h.run("ordinary")).rejects.toThrow();
          expect(
            registeredObservations(h.observations).filter((r) => r.event === "loading")
          ).toHaveLength(1);
          expect(activate).not.toHaveBeenCalled();
          expect(
            registeredObservations(h.observations).filter((r) => r.event === "provider")
          ).toEqual([]);
        } finally {
          activate.mockRestore();
          await h.close();
        }
      });
    }
  );
});
