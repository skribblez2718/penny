import { describe, expect, it, vi } from "vitest";
import {
  canonicalBrowserNetworkAllowlist,
  currentRegisteredBrowserPolicyCarrier,
  runWithRegisteredBrowserPolicy,
} from "../../../../../apps/orchestration/dist/browser-policy-carrier.js";
import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import { registerTool } from "../../../../lib/pi-tool-registration.js";
import {
  authorizeNetworkUrl,
  networkPolicySignature,
  parseConfiguredNetworkPolicy,
} from "../../network-policy.js";
import {
  BrowserContextRefusal,
  BrowserContextRequestSchema,
  createBrowserContextBoundary,
  type BrowserContextRefusalCode,
  type BrowserContextRequest,
  type BrowserDispatch,
  type BrowserProfileRecord,
  type BrowserRole,
} from "../../trusted-context.js";

const roleA: BrowserRole = { kind: "catalog", name: "fixture-a", bindingId: "role-a-v1" };
const roleB: BrowserRole = { kind: "catalog", name: "fixture-b", bindingId: "role-b-v1" };
const primary: BrowserRole = { kind: "primary", bindingId: "primary-v1" };
const tools = ["read", "browser_navigate", "browser_screenshot", "browser_list_tabs"];
const request: BrowserContextRequest = {
  operation: "browser_navigate",
  correlationId: "command:1",
  attachmentId: "attachment-a",
  targetId: "target-a",
};

function fixture(processAllowlist: readonly string[] = []) {
  const dispatches = new WeakMap<object, unknown>();
  const roles = new Map<string, unknown>();
  const profiles = new Map<string, unknown>();
  const attachments = new Map<string, unknown>();
  const targets = new Map<string, unknown>();
  const lookupProfile = vi.fn(
    (
      role: Readonly<BrowserRole>,
      selection:
        | { purpose: "browsing"; mode?: "persistent" | "disposable" }
        | { purpose: "application-check"; testProfileId?: string }
    ) =>
      profiles.get(
        selection.purpose === "browsing"
          ? `${role.bindingId}-ordinary`
          : (selection.testProfileId ?? "missing")
      )
  );
  const host = {
    processNetworkAllowlist: processAllowlist,
    settingsId: "settings-v1",
    resolveDispatch: (handle: object): unknown => dispatches.get(handle),
    resolveRole: (role: Readonly<BrowserRole>): unknown => roles.get(role.bindingId),
    resolveProfile: lookupProfile,
    resolveAttachment: (id: string): unknown => attachments.get(id),
    resolveTarget: (id: string): unknown => targets.get(id),
  };
  const boundary = createBrowserContextBoundary(host);
  function provision(
    role: BrowserRole,
    id = `${role.bindingId}-ordinary`,
    purpose: BrowserProfileRecord["purpose"] = "browsing",
    policySignature = networkPolicySignature(parseConfiguredNetworkPolicy(processAllowlist))
  ) {
    const profile: BrowserProfileRecord = {
      id,
      role,
      purpose,
      status: "ready",
      policySignature,
      settingsId: "settings-v1",
    };
    profiles.set(id, profile);
    return profile;
  }
  function dispatch(
    role: BrowserRole = roleA,
    selectedTools: readonly string[] = tools,
    invocationId = "worker:1"
  ) {
    const handle = Object.freeze({});
    const value: BrowserDispatch = {
      callerId: "caller-1",
      invocationId,
      role,
      tools: selectedTools,
      browserPolicy: null,
    };
    dispatches.set(handle, value);
    return { handle, value };
  }
  function attach(authority: object, attachmentId = "attachment-a", targetId = "target-a") {
    attachments.set(attachmentId, { authority, status: "active" });
    targets.set(targetId, { attachmentId, status: "active" });
  }
  for (const role of [roleA, roleB, primary]) {
    roles.set(role.bindingId, { role, tools: [...tools] });
    provision(role);
  }
  const caller = dispatch();
  const effect = vi.fn();
  function act(authority: unknown, input: unknown = request) {
    const result = boundary.authorize(authority, input);
    effect();
    return result;
  }
  return {
    boundary,
    host,
    dispatches,
    roles,
    profiles,
    attachments,
    targets,
    caller,
    dispatch,
    attach,
    provision,
    lookupProfile,
    effect,
    act,
  };
}
function expectCode(operation: () => unknown, code: BrowserContextRefusalCode) {
  try {
    operation();
  } catch (error) {
    if (!(error instanceof BrowserContextRefusal)) throw error;
    expect(error.code).toBe(code);
    expect(error.message.length).toBeGreaterThan(0);
    return error;
  }
  throw new Error(`Expected refusal ${code}`);
}

function ordinary() {
  const f = fixture();
  const authority = f.boundary.issue(f.caller.handle, { purpose: "browsing" });
  f.attach(authority);
  return { ...f, authority };
}

describe("host-issued browser context identity and grant", () => {
  it("resolves distinct durable primary and catalog defaults, stable across workers", () => {
    const f = fixture();
    const contexts = [primary, roleA, roleB].map((role) => {
      const first = f.boundary.context(
        f.boundary.issue(f.dispatch(role).handle, { purpose: "browsing" })
      );
      const second = f.boundary.context(
        f.boundary.issue(f.dispatch(role, tools, "worker:2").handle, { purpose: "browsing" })
      );
      expect(first.profile).toEqual(second.profile);
      expect(first.invocationId).not.toBe(second.invocationId);
      expect(Object.isFrozen(first)).toBe(true);
      expect(Object.isFrozen(first.role)).toBe(true);
      expect(Object.isFrozen(first.profile)).toBe(true);
      expect(Object.isFrozen(first.policy.policy.patterns)).toBe(true);
      return first.profile;
    });
    expect(contexts).toEqual(
      ["primary-v1-ordinary", "role-a-v1-ordinary", "role-b-v1-ordinary"].map((id) => ({
        kind: "persistent",
        id,
        purpose: "browsing",
      }))
    );
  });
  it("admits a newly eligible provisioned role without a frozen roster or new grant", () => {
    const f = fixture();
    const role: BrowserRole = { kind: "catalog", name: "new-fixture", bindingId: "new-binding" };
    const caller = f.dispatch(role);
    expectCode(
      () => f.boundary.issue(caller.handle, { purpose: "browsing" }),
      "BROWSER_ROLE_UNAVAILABLE"
    );
    f.roles.set(role.bindingId, { role, tools: ["read"] });
    expectCode(
      () => f.boundary.issue(caller.handle, { purpose: "browsing" }),
      "BROWSER_ROLE_INELIGIBLE"
    );
    f.roles.set(role.bindingId, { role, tools });
    f.provision(role);
    const authority = f.boundary.issue(caller.handle, { purpose: "browsing" });
    f.attach(authority);
    expect(f.act(authority).context.role).toEqual(role);
    expectCode(
      () => f.act(authority, { ...request, operation: "browser_click" }),
      "BROWSER_OPERATION_DENIED"
    );
  });
  it.each([undefined, null, {}, { trusted: true, role: roleA }, "role-a-v1"])(
    "rejects forged/missing credential %j before activity",
    (credential) => {
      const f = ordinary();
      expectCode(() => f.act(credential), "BROWSER_AUTHORITY_INVALID");
      expect(f.effect).not.toHaveBeenCalled();
    }
  );
  it("rejects forged dispatch, transient identities and unknown host fields", () => {
    const f = fixture();
    expectCode(() => f.boundary.issue({}, { purpose: "browsing" }), "BROWSER_AUTHORITY_INVALID");
    for (const role of [
      undefined,
      { kind: "worker", name: "fixture-a" },
      { ...roleA, trusted: true },
    ]) {
      f.dispatches.set(f.caller.handle, { ...f.caller.value, role });
      expectCode(
        () => f.boundary.issue(f.caller.handle, { purpose: "browsing" }),
        "BROWSER_AUTHORITY_INVALID"
      );
    }
  });
  it("rejects duplicate tool grants and detects dispatch widening or operation removal", () => {
    const f = fixture();
    expectCode(
      () =>
        f.boundary.issue(f.dispatch(roleA, ["browser_navigate", "browser_navigate"]).handle, {
          purpose: "browsing",
        }),
      "BROWSER_AUTHORITY_INVALID"
    );
    const authority = f.boundary.issue(f.caller.handle, { purpose: "browsing" });
    f.attach(authority);
    f.roles.set(roleA.bindingId, { role: roleA, tools: ["read", "browser_navigate"] });
    expectCode(() => f.act(authority), "BROWSER_OPERATION_DENIED");
    f.roles.set(roleA.bindingId, { role: roleA, tools: [...tools, "browser_click"] });
    f.dispatches.set(f.caller.handle, { ...f.caller.value, tools: [...tools, "browser_click"] });
    expectCode(
      () => f.act(authority, { ...request, operation: "browser_click" }),
      "BROWSER_AUTHORITY_STALE"
    );
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("requires invocation selection and never widens it when catalog grants grow", () => {
    const f = fixture();
    expectCode(
      () => f.boundary.issue(f.dispatch(roleA, ["read"]).handle, { purpose: "browsing" }),
      "BROWSER_ROLE_INELIGIBLE"
    );
    expectCode(
      () =>
        f.boundary.issue(f.dispatch(roleA, [...tools, "browser_click"]).handle, {
          purpose: "browsing",
        }),
      "BROWSER_OPERATION_DENIED"
    );
    const authority = f.boundary.issue(f.dispatch(roleA, ["browser_navigate"]).handle, {
      purpose: "browsing",
    });
    f.attach(authority);
    f.roles.set(roleA.bindingId, { role: roleA, tools: [...tools, "browser_click"] });
    expectCode(
      () => f.act(authority, { ...request, operation: "browser_screenshot" }),
      "BROWSER_OPERATION_DENIED"
    );
    expectCode(
      () => f.act(authority, { ...request, operation: "browser_click" }),
      "BROWSER_OPERATION_DENIED"
    );
    expectCode(
      () => f.act(authority, { ...request, operation: "browser_not_registered" }),
      "BROWSER_OPERATION_DENIED"
    );
    expect(f.effect).not.toHaveBeenCalled();
    expect(f.act(authority).request.operation).toBe("browser_navigate");
  });
  it.each(["removed", "ineligible", "renamed", "rebound", "dispatch-removed", "dispatch-rebound"])(
    "revalidates %s at owner use, preserving stored profiles",
    (change) => {
      const f = ordinary();
      const before = [...f.profiles.entries()];
      const code: BrowserContextRefusalCode =
        change === "ineligible"
          ? "BROWSER_ROLE_INELIGIBLE"
          : change === "dispatch-removed"
            ? "BROWSER_AUTHORITY_INVALID"
            : change === "dispatch-rebound"
              ? "BROWSER_AUTHORITY_STALE"
              : "BROWSER_ROLE_UNAVAILABLE";
      if (change === "removed") f.roles.delete(roleA.bindingId);
      else if (change === "ineligible")
        f.roles.set(roleA.bindingId, { role: roleA, tools: ["read"] });
      else if (change === "renamed")
        f.roles.set(roleA.bindingId, { role: { ...roleA, name: "renamed" }, tools });
      else if (change === "rebound")
        f.roles.set(roleA.bindingId, { role: { ...roleA, bindingId: "replacement" }, tools });
      else if (change === "dispatch-removed") f.dispatches.delete(f.caller.handle);
      else f.dispatches.set(f.caller.handle, { ...f.caller.value, invocationId: "different" });
      expectCode(() => f.act(f.authority), code);
      expect(f.effect).not.toHaveBeenCalled();
      expect([...f.profiles.entries()]).toEqual(before);
    }
  );
});

describe("canonical browser profile and purpose separation", () => {
  it("keeps ordinary persistent, explicit disposable, clean checks and explicit dedicated test state distinct", () => {
    const f = fixture();
    f.provision(roleA, "own-test", "application-test");
    const selections = [
      { purpose: "browsing" },
      { purpose: "browsing", mode: "persistent" },
      { purpose: "browsing", mode: "disposable" },
      { purpose: "application-check" },
      { purpose: "application-check", testProfileId: "own-test" },
    ];
    const profiles = selections.map(
      (selection) => f.boundary.context(f.boundary.issue(f.caller.handle, selection)).profile
    );
    expect(profiles).toEqual([
      { kind: "persistent", id: "role-a-v1-ordinary", purpose: "browsing" },
      { kind: "persistent", id: "role-a-v1-ordinary", purpose: "browsing" },
      { kind: "disposable", purpose: "browsing" },
      { kind: "disposable", purpose: "application-check" },
      { kind: "persistent", id: "own-test", purpose: "application-test" },
    ]);
    expect(f.lookupProfile).toHaveBeenCalledTimes(6); // issue + owner revalidation for persistent selections only
  });
  it.each([
    {},
    { purpose: "ordinary" },
    { purpose: "browsing", role: roleB },
    { purpose: "browsing", profilePath: "/private/synthetic" },
    { purpose: "browsing", testProfileId: "own-test" },
    { purpose: "application-check", mode: "persistent" },
    { purpose: "application-check", testProfileId: "../foreign" },
    { purpose: "application-check", testProfileId: ".." },
    { purpose: "application-check", testProfileId: "a".repeat(129) },
  ])("rejects unsupported/path/purpose selector %j", (selection) => {
    const f = fixture();
    expectCode(() => f.boundary.issue(f.caller.handle, selection), "BROWSER_CONTEXT_INVALID");
    expect(f.lookupProfile).not.toHaveBeenCalled();
  });
  it.each(["missing", "corrupt", "unavailable"] as const)(
    "refuses %s persistent and test state without a second lookup/fallback",
    (status) => {
      const f = fixture();
      const ordinaryProfile = f.provision(roleA);
      const test = f.provision(roleA, "own-test", "application-test");
      f.profiles.set(ordinaryProfile.id, { ...ordinaryProfile, status });
      f.profiles.set(test.id, { ...test, status });
      for (const selection of [
        { purpose: "browsing" },
        { purpose: "application-check", testProfileId: "own-test" },
      ])
        expectCode(
          () => f.boundary.issue(f.caller.handle, selection),
          "BROWSER_PROFILE_UNAVAILABLE"
        );
      expect(f.lookupProfile).toHaveBeenCalledTimes(2);
    }
  );
  it("refuses absent profiles and a resolver substituting another test identity", () => {
    const f = fixture();
    f.profiles.delete("role-a-v1-ordinary");
    expectCode(
      () => f.boundary.issue(f.caller.handle, { purpose: "browsing" }),
      "BROWSER_PROFILE_UNAVAILABLE"
    );
    expectCode(
      () =>
        f.boundary.issue(f.caller.handle, {
          purpose: "application-check",
          testProfileId: "missing-test",
        }),
      "BROWSER_PROFILE_UNAVAILABLE"
    );
    f.profiles.set("selected-test", f.provision(roleA, "different-test", "application-test"));
    expectCode(
      () =>
        f.boundary.issue(f.caller.handle, {
          purpose: "application-check",
          testProfileId: "selected-test",
        }),
      "BROWSER_PROFILE_PURPOSE"
    );
    expect(f.lookupProfile).toHaveBeenCalledTimes(3);
  });
  it("rejects foreign ownership and wrong-purpose ordinary/test reuse", () => {
    const f = fixture();
    const foreign = f.provision(roleB, "foreign-test", "application-test");
    expectCode(
      () =>
        f.boundary.issue(f.caller.handle, {
          purpose: "application-check",
          testProfileId: foreign.id,
        }),
      "BROWSER_PROFILE_FOREIGN"
    );
    expectCode(
      () =>
        f.boundary.issue(f.caller.handle, {
          purpose: "application-check",
          testProfileId: "role-a-v1-ordinary",
        }),
      "BROWSER_PROFILE_PURPOSE"
    );
    f.profiles.set("role-a-v1-ordinary", { ...f.provision(roleA), purpose: "application-test" });
    expectCode(
      () => f.boundary.issue(f.caller.handle, { purpose: "browsing" }),
      "BROWSER_PROFILE_PURPOSE"
    );
  });
  it("revalidates profile availability, identity, purpose, policy and settings at execution", () => {
    const f = ordinary();
    const profile = f.provision(roleA);
    for (const [patch, code] of [
      [{ status: "corrupt" }, "BROWSER_PROFILE_UNAVAILABLE"],
      [{ role: roleB }, "BROWSER_PROFILE_FOREIGN"],
      [{ purpose: "application-test" }, "BROWSER_PROFILE_PURPOSE"],
      [{ policySignature: "deny-all" }, "BROWSER_POLICY_MISMATCH"],
      [{ settingsId: "other-settings" }, "BROWSER_POLICY_MISMATCH"],
      [{ id: "replacement" }, "BROWSER_AUTHORITY_STALE"],
    ] satisfies [object, BrowserContextRefusalCode][]) {
      f.profiles.set(profile.id, { ...profile, ...patch });
      expectCode(() => f.act(f.authority), code);
    }
    expect(f.effect).not.toHaveBeenCalled();
  });
});

describe("immutable canonical process and invocation policy", () => {
  function runCarrier<T>(allowlist: readonly string[], operation: () => T) {
    return runWithRegisteredBrowserPolicy(
      {
        ownerScopeId: "caller-1",
        invocationId: "worker:1",
        registrationName: "synthetic",
        stateId: "fixture",
        allowlist: canonicalBrowserNetworkAllowlist(allowlist),
      },
      operation
    );
  }
  function registered<T>(
    f: ReturnType<typeof fixture>,
    allowlist: readonly string[],
    operation: () => T
  ) {
    return runCarrier(allowlist, () => {
      const expected = currentRegisteredBrowserPolicyCarrier();
      if (expected === undefined) throw new Error("Expected canonical host carrier");
      f.dispatches.set(f.caller.handle, { ...f.caller.value, browserPolicy: expected });
      return operation();
    });
  }
  it("refuses lost, unexpected and mismatched registered policies independently of the caller", () => {
    const f = fixture();
    f.provision(roleA, undefined, undefined, "deny-all");
    expectCode(
      () => runCarrier([], () => f.boundary.issue(f.caller.handle, { purpose: "browsing" })),
      "BROWSER_POLICY_MISMATCH"
    );
    registered(f, [], () => undefined); // Host expects explicit deny-all from here onward.
    expectCode(
      () => f.boundary.issue(f.caller.handle, { purpose: "browsing" }),
      "BROWSER_POLICY_MISMATCH"
    );
    expectCode(
      () =>
        runCarrier(["example.com"], () =>
          f.boundary.issue(f.caller.handle, { purpose: "browsing" })
        ),
      "BROWSER_POLICY_MISMATCH"
    );
    const authority = registered(f, [], () =>
      f.boundary.issue(f.caller.handle, { purpose: "browsing" })
    );
    f.attach(authority);
    f.dispatches.set(f.caller.handle, { ...f.caller.value, browserPolicy: null });
    expectCode(() => f.act(authority), "BROWSER_AUTHORITY_STALE");
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("retains absent policy semantics and does not let later mutable inputs widen the ceiling", () => {
    const ceiling = ["https://allowed.example"];
    const f = fixture(ceiling);
    ceiling.push("https://outside.example");
    const profile = f.provision(roleA, undefined, undefined, "allow:https://allowed.example:443");
    const authority = f.boundary.issue(f.caller.handle, { purpose: "browsing" });
    const context = f.boundary.context(authority);
    expect(context.policy.invocationPolicyPresent).toBe(false);
    expect(profile.policySignature).toBe(networkPolicySignature(context.policy.policy));
    expect(authorizeNetworkUrl(context.policy.policy, "https://outside.example").allowed).toBe(
      false
    );
  });
  it("uses the real carrier intersection and retains it outside the carrier", () => {
    const f = fixture(["https://*.example.com"]);
    f.provision(roleA, undefined, undefined, "allow:https://api.example.com:443");
    const authority = registered(f, ["https://api.example.com", "https://outside.example"], () =>
      f.boundary.issue(f.caller.handle, { purpose: "browsing" })
    );
    const context = f.boundary.context(authority);
    expect(context.policy.invocationPolicyPresent).toBe(true);
    expect(networkPolicySignature(context.policy.policy)).toBe("allow:https://api.example.com:443");
    expect(authorizeNetworkUrl(context.policy.policy, "https://outside.example").allowed).toBe(
      false
    );
  });
  it("keeps explicit empty invocation policy deny-all, not absent/unrestricted", () => {
    const f = fixture();
    f.provision(roleA, undefined, undefined, "deny-all");
    const authority = registered(f, [], () =>
      f.boundary.issue(f.caller.handle, { purpose: "browsing" })
    );
    const context = f.boundary.context(authority);
    expect(context.policy.invocationPolicyPresent).toBe(true);
    expect(context.policy.policy.mode).toBe("deny-all");
    expect(authorizeNetworkUrl(context.policy.policy, "https://example.com").allowed).toBe(false);
  });
  it("refuses incompatible sharing and foreign invocation carriers instead of widening", () => {
    const f = fixture();
    expectCode(
      () => registered(f, [], () => f.boundary.issue(f.caller.handle, { purpose: "browsing" })),
      "BROWSER_POLICY_MISMATCH"
    );
    expectCode(
      () =>
        registered(f, [], () =>
          f.boundary.issue(f.dispatch(roleA, tools, "foreign-worker").handle, {
            purpose: "application-check",
          })
        ),
      "BROWSER_POLICY_MISMATCH"
    );
  });
});

describe("independent owner control validation and trusted carrier", () => {
  it.each([
    { ...request, trusted: true },
    { ...request, role: roleB },
    { ...request, policy: { mode: "unrestricted" } },
    { ...request, profilePath: "/synthetic/private" },
    { ...request, targetId: 0 },
    { ...request, correlationId: "a".repeat(129) },
    { ...request, attachmentId: "../foreign" },
    { ...request, schema_version: 99 },
  ])("refuses malformed/forged metadata %j", (input) => {
    const f = ordinary();
    expectCode(() => f.act(f.authority, input), "BROWSER_CONTEXT_INVALID");
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("rejects unknown, foreign, sibling and stale attachments/targets without substitution", () => {
    const f = ordinary();
    const sibling = f.boundary.issue(f.dispatch(roleA, tools, "worker:2").handle, {
      purpose: "browsing",
    });
    f.attach(sibling, "sibling-attachment", "sibling-target");
    const foreign = f.boundary.issue(f.dispatch(roleB, tools, "worker:3").handle, {
      purpose: "browsing",
    });
    f.attach(foreign, "foreign-attachment", "foreign-target");
    expectCode(
      () => f.act(f.authority, { ...request, attachmentId: "foreign-attachment" }),
      "BROWSER_ATTACHMENT_DENIED"
    );
    expectCode(
      () => f.act(f.authority, { ...request, targetId: "foreign-target" }),
      "BROWSER_TARGET_DENIED"
    );
    expectCode(
      () => f.act(f.authority, { ...request, attachmentId: "unknown" }),
      "BROWSER_ATTACHMENT_DENIED"
    );
    expectCode(
      () => f.act(f.authority, { ...request, attachmentId: "sibling-attachment" }),
      "BROWSER_ATTACHMENT_DENIED"
    );
    for (const targetId of ["unknown", "sibling-target"])
      expectCode(() => f.act(f.authority, { ...request, targetId }), "BROWSER_TARGET_DENIED");
    f.targets.set("target-a", { attachmentId: "attachment-a", status: "stale" });
    expectCode(() => f.act(f.authority), "BROWSER_TARGET_DENIED");
    f.attachments.set("attachment-a", { authority: f.authority, status: "stale" });
    expectCode(() => f.act(f.authority), "BROWSER_ATTACHMENT_DENIED");
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("rejects inherited/accessor/symbol controls without invoking executable fields", () => {
    const f = ordinary();
    const inherited: unknown = Object.create(request);
    expectCode(() => f.act(f.authority, inherited), "BROWSER_CONTEXT_INVALID");
    const getter = vi.fn(() => request.operation);
    const accessor = { ...request };
    Object.defineProperty(accessor, "operation", { enumerable: true, get: getter });
    expectCode(() => f.act(f.authority, accessor), "BROWSER_CONTEXT_INVALID");
    expectCode(
      () => f.act(f.authority, { ...request, [Symbol("claim")]: true }),
      "BROWSER_CONTEXT_INVALID"
    );
    const forgedRole = { ...roleA };
    Object.defineProperty(forgedRole, "kind", { enumerable: true, get: getter });
    f.dispatches.set(f.caller.handle, { ...f.caller.value, role: forgedRole });
    expectCode(() => f.act(f.authority), "BROWSER_AUTHORITY_INVALID");
    expect(getter).not.toHaveBeenCalled();
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("returns exact owned context/correlation and an explicit attachment-local null target", () => {
    const f = ordinary();
    const result = f.act(f.authority);
    expect(result.request).toEqual(request);
    expect(result.context.role).toEqual(roleA);
    expect(Object.isFrozen(result.request)).toBe(true);
    expect(
      f.act(f.authority, { ...request, operation: "browser_list_tabs", targetId: null }).request
        .targetId
    ).toBeNull();
  });
  it("isolates overlapping asynchronous carriers, refuses copies/other issuers, and revokes use", async () => {
    const f = ordinary();
    const other = f.boundary.issue(f.dispatch(roleB, tools, "worker:2").handle, {
      purpose: "browsing",
    });
    expectCode(() => f.act({ ...f.authority }), "BROWSER_AUTHORITY_INVALID");
    expectCode(() => fixture().boundary.context(f.authority), "BROWSER_AUTHORITY_INVALID");
    const seen = await Promise.all([
      f.boundary.run(f.authority, async () => {
        await Promise.resolve();
        return f.boundary.context(f.boundary.current()).role;
      }),
      f.boundary.run(other, async () => {
        await Promise.resolve();
        return f.boundary.context(f.boundary.current()).role;
      }),
    ]);
    expect(seen).toEqual([roleA, roleB]);
    expect(f.boundary.current()).toBeUndefined();
    await f.boundary.run(f.authority, async () => {
      f.boundary.revoke(f.authority);
      await Promise.resolve();
      expectCode(() => f.act(f.boundary.current()), "BROWSER_AUTHORITY_INVALID");
    });
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("contains synthetic sensitive host failures without fallback or automatic dumps", () => {
    const secret = "/synthetic/private/profile?cookie=fixture-secret";
    const f = ordinary();
    f.host.resolveProfile.mockImplementation(() => {
      throw new Error(secret);
    });
    const error = expectCode(() => f.act(f.authority), "BROWSER_PROFILE_UNAVAILABLE");
    expect(String(error)).not.toContain(secret);
    expect(String(error)).not.toContain("fixture-secret");
    expect(f.effect).not.toHaveBeenCalled();
  });
  it("uses the exact TypeBox registration and test-host seams, while owner validation remains independent", async () => {
    const f = ordinary();
    interface ControlTool {
      execute(id: string, params: unknown): Promise<unknown>;
    }
    function isControlTool(value: unknown): value is ControlTool {
      return isRecord(value) && typeof value.execute === "function";
    }
    let registered: ControlTool | undefined;
    const pi = createTestExtensionApi({
      onRegisterTool(tool) {
        if (
          !isRecord(tool) ||
          tool.parameters !== BrowserContextRequestSchema ||
          !isControlTool(tool)
        )
          throw new Error("Exact control schema was not registered");
        registered = tool;
      },
    });
    registerTool(pi, {
      name: "synthetic_browser_context",
      label: "Synthetic context",
      description: "Synthetic owner-boundary test only.",
      parameters: BrowserContextRequestSchema,
      async execute(_id, params) {
        f.act(f.authority, params);
        return { content: [{ type: "text", text: "validated" }] };
      },
    });
    if (registered === undefined) throw new Error("Missing registered synthetic tool");
    await registered.execute("call-1", request);
    expect(f.effect).toHaveBeenCalledTimes(1);
    f.effect.mockClear();
    // Invoke the callback directly (no Pi parser): the owner must still reject claims.
    await expect(
      registered.execute("call-2", { ...request, trusted: true, role: roleB })
    ).rejects.toMatchObject({ code: "BROWSER_CONTEXT_INVALID" });
    expect(f.effect).not.toHaveBeenCalled();
  });
});
