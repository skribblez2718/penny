import { describe, expect, it, vi } from "vitest";
import { BrowserCaller } from "../dist/browser-caller.js";
import {
  acceptBrowserDispatcherRequest,
  requestBrowserDispatcher,
  validateBrowserCatalogDispatch,
  type BrowserCatalogDispatch,
  type BrowserDispatchLease,
  type BrowserDispatcher,
} from "../dist/browser-dispatcher.js";
import {
  canonicalBrowserNetworkAllowlist,
  currentRegisteredBrowserPolicyCarrier,
  runWithRegisteredBrowserPolicy,
} from "../dist/browser-policy-carrier.js";

const direct: BrowserCatalogDispatch = {
  callerId: "owner",
  invocationId: "worker",
  name: "synthetic",
  catalogFile: "catalog/synthetic.md",
  tools: ["browser_navigate"],
};
const scope = {
  ownerScopeId: "owner",
  invocationId: "worker",
  registrationName: "fixture",
  stateId: "planning",
  allowlist: canonicalBrowserNetworkAllowlist(["https://example.invalid"]),
};

describe("session-owned browser dispatcher", () => {
  it("accepts unchanged DIRECT and explicit absent registered-policy requests", () => {
    expect(() => validateBrowserCatalogDispatch(direct)).not.toThrow();
    expect(() =>
      validateBrowserCatalogDispatch({ ...direct, registered: { browserPolicy: null } })
    ).not.toThrow();
  });
  it("requires the actual current carrier and its owner/invocation identity", () => {
    const policy = runWithRegisteredBrowserPolicy(scope, () => {
      const current = currentRegisteredBrowserPolicyCarrier();
      if (current === undefined) throw new Error("Actual carrier missing");
      expect(() =>
        validateBrowserCatalogDispatch({ ...direct, registered: { browserPolicy: current } })
      ).not.toThrow();
      for (const request of [
        direct,
        { ...direct, registered: { browserPolicy: null } },
        { ...direct, callerId: "foreign", registered: { browserPolicy: current } },
        { ...direct, invocationId: "foreign", registered: { browserPolicy: current } },
      ])
        expect(() => validateBrowserCatalogDispatch(request)).toThrow("BROWSER_POLICY_MISMATCH");
      return current;
    });
    expect(() =>
      validateBrowserCatalogDispatch({ ...direct, registered: { browserPolicy: policy } })
    ).toThrow("BROWSER_POLICY_MISMATCH");
  });
  it("does not let copied session labels retrieve a port", () => {
    const actualSession = { label: "same" };
    const dispatch = vi.fn<BrowserDispatcher>(async () => null);
    const events = {
      emit(_event: string, value: unknown) {
        acceptBrowserDispatcherRequest(value, actualSession, dispatch);
      },
    };
    expect(requestBrowserDispatcher(events, { label: "same" })).toBeUndefined();
    expect(requestBrowserDispatcher(events, actualSession)).toBeTypeOf("function");
    expect(dispatch).not.toHaveBeenCalled();
  });
  it("preserves the additive in-process join without changing DIRECT lease custody", async () => {
    const caller = BrowserCaller.disposable();
    const joined = { caller, ready: vi.fn(async () => {}) };
    const lease: BrowserDispatchLease = {
      channel: { maxFrameBytes: 4096, maxNesting: 16, requestMs: 1000, idleMs: 1000 },
      join: () => joined,
      serve: vi.fn(async () => {}),
      close: vi.fn(async () => caller.close()),
    };
    const session = {};
    const events = {
      emit(_event: string, value: unknown) {
        acceptBrowserDispatcherRequest(value, session, async () => lease);
      },
    };
    const port = requestBrowserDispatcher(events, session);
    if (port === undefined) throw new Error("Validated dispatcher missing");
    const result = await port(direct);
    if (result === null || result.join === undefined) throw new Error("Validated join missing");
    expect(result.channel).toBe(lease.channel);
    expect(result.join()).toBe(joined);
    await result.close();
    expect(lease.close).toHaveBeenCalledOnce();
    expect(caller.retired).toBe(true);
  });
});
