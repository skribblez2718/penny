import { describe, it, expect } from "vitest";
import { duplexPair } from "node:stream";
import { createEventBus } from "@earendil-works/pi-coding-agent";
import {
  BrowserCaller,
  runWithBrowserCaller,
  currentBrowserCaller as compiledCaller,
} from "../dist/browser-caller.js";
import {
  serveBrowserOwnerChild,
  receiveBrowserOwnerChild,
  type BrowserChildJoin,
} from "../dist/browser-child-handshake.js";
import { BrowserOwnerFrames } from "../dist/browser-owner-wire.js";
import {
  requestBrowserDispatcher,
  acceptBrowserDispatcherRequest,
  BROWSER_DISPATCHER_EVENT,
  validateBrowserCatalogDispatch,
} from "../dist/browser-dispatcher.js";
const policy = { maxFrameBytes: 8192, maxNesting: 16, idleMs: 1000, requestMs: 500 };
const output = { maxFileBytes: 1024, maxRetainedBytes: 2048, chunkBytes: 256 };
const tools = ["browser_navigate"];
function isCallerModule(
  value: unknown
): value is { currentBrowserCaller(): BrowserCaller | undefined } {
  return (
    typeof value === "object" &&
    value !== null &&
    "currentBrowserCaller" in value &&
    typeof value.currentBrowserCaller === "function"
  );
}
function isJoin(value: unknown): value is BrowserChildJoin {
  return (
    typeof value === "object" &&
    value !== null &&
    "caller" in value &&
    "ready" in value &&
    typeof value.ready === "function" &&
    "close" in value &&
    typeof value.close === "function"
  );
}
function prelude(): Buffer {
  const result = Buffer.alloc(16);
  [policy.maxFrameBytes, policy.maxNesting, policy.idleMs, policy.requestMs].forEach(
    (value, index) => result.writeUInt32BE(value, index * 4)
  );
  return result;
}
describe("direct private browser join boundary", () => {
  it("shares the actual caller carrier across independent shipping module identities (freshly built source)", async () => {
    const url = new URL("../dist/browser-caller.js", import.meta.url);
    url.searchParams.set("identity", "independent");
    const independent: unknown = await import(url.href);
    if (!isCallerModule(independent))
      throw new Error("Independent compiled module missing caller API");
    const caller = BrowserCaller.failed("BROWSER_HOST_NOT_READY", tools, output);
    expect(compiledCaller()).toBeUndefined();
    await runWithBrowserCaller(caller, async () => {
      await Promise.resolve();
      expect(compiledCaller()).toBe(caller);
      expect(independent.currentBrowserCaller()).toBe(caller);
      expect(JSON.stringify(Object.values(caller))).not.toContain("bootstrap");
    });
    expect(compiledCaller()).toBeUndefined();
    await caller.close();
  });
  it("keeps failed backing service captured with typed calls and completes ready/ack without EOF", async () => {
    const [parent, child] = duplexPair();
    try {
      const receiving = receiveBrowserOwnerChild(child);
      const serving = serveBrowserOwnerChild({
        channel: parent,
        policy,
        output,
        tools,
        prepared: null,
        failure: "BROWSER_HOST_NOT_READY",
        signal: new AbortController().signal,
        assertCurrent() {},
      });
      const join = await receiving;
      await expect(join.caller.execute("browser_navigate", {})).rejects.toMatchObject({
        code: "BROWSER_HOST_NOT_READY",
      });
      await join.ready(tools);
      await serving;
      await join.close();
      await expect(join.caller.execute("browser_navigate", {})).rejects.toMatchObject({
        code: "BROWSER_CALLER_CONTEXT_NOT_ACTIVE",
      });
    } finally {
      parent.destroy();
      child.destroy();
    }
  });
  it("denies a changed selected set before sending ready", async () => {
    const [parent, child] = duplexPair();
    try {
      const receiving = receiveBrowserOwnerChild(child);
      const serving = serveBrowserOwnerChild({
        channel: parent,
        policy,
        output,
        tools,
        prepared: null,
        failure: "BROWSER_HOST_NOT_READY",
        signal: new AbortController().signal,
        assertCurrent() {},
      }).catch((error: unknown) => error);
      const join = await receiving;
      await expect(join.ready([...tools, "read"])).rejects.toMatchObject({
        code: "BROWSER_CHILD_HANDSHAKE_FAILED",
      });
      parent.destroy();
      expect(await serving).toMatchObject({ code: "BROWSER_CHILD_HANDSHAKE_FAILED" });
      await join.close();
    } finally {
      parent.destroy();
      child.destroy();
    }
  });
  it.each(["duplicate", "unknown-field", "wrong-policy"])(
    "rejects %s bootstrap input before connection",
    async (mode) => {
      const [parent, child] = duplexPair();
      try {
        const receiving = receiveBrowserOwnerChild(child).catch((error: unknown) => error);
        parent.write(prelude());
        const frames = new BrowserOwnerFrames(
          parent,
          policy,
          () => {},
          () => {}
        );
        const bootstrap = {
          type: "bootstrap",
          tools,
          output,
          worker:
            mode === "wrong-policy"
              ? {
                  version: 1,
                  endpoint: "/synthetic.sock",
                  token: "a".repeat(64),
                  policy: { ...policy, requestMs: 1 },
                }
              : null,
          failure: mode === "wrong-policy" ? null : "BROWSER_HOST_NOT_READY",
          ...(mode === "unknown-field" ? { controller: "forbidden" } : {}),
        };
        frames.send(bootstrap);
        if (mode === "duplicate") frames.send(bootstrap);
        const result = await receiving;
        if (mode === "duplicate" && isJoin(result)) {
          // First complete bootstrap may be captured, but the duplicate must retire it before readiness.
          await new Promise<void>((resolve) => setImmediate(resolve));
          await expect(result.ready(tools)).rejects.toMatchObject({
            code: "BROWSER_CHILD_HANDSHAKE_FAILED",
          });
          await expect(result.caller.execute("browser_navigate", {})).rejects.toMatchObject({
            code: "BROWSER_CALLER_CONTEXT_NOT_ACTIVE",
          });
          await result.close();
        } else expect(result).toMatchObject({ code: "BROWSER_CHILD_HANDSHAKE_FAILED" });
        frames.close();
      } finally {
        parent.destroy();
        child.destroy();
      }
    }
  );
  it("uses actual session object custody, not an event name or copied session label", async () => {
    const bus = createEventBus();
    const owner = { getSessionId: () => "same-label" };
    bus.on(BROWSER_DISPATCHER_EVENT, (value) =>
      acceptBrowserDispatcherRequest(value, owner, async () => null)
    );
    expect(requestBrowserDispatcher(bus, { getSessionId: () => "same-label" })).toBeUndefined();
    const port = requestBrowserDispatcher(bus, owner);
    if (port === undefined) throw new Error("Missing owned port");
    expect(
      await port({
        callerId: "c",
        invocationId: "i",
        name: "role",
        catalogFile: "fixture.md",
        tools,
      })
    ).toBeNull();
    for (const value of [
      {},
      {
        name: "role",
        tools,
        callerId: "c",
        invocationId: "i",
        catalogFile: "fixture.md",
        role: "primary",
      },
    ])
      expect(() => validateBrowserCatalogDispatch(value)).toThrow("BROWSER_DISPATCH_INVALID");
    let invoked = false;
    bus.emit(BROWSER_DISPATCHER_EVENT, {
      version: 1,
      session: owner,
      get accept() {
        invoked = true;
        return () => {};
      },
    });
    expect(invoked).toBe(false);
  });
});
