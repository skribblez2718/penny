import { AsyncLocalStorage } from "node:async_hooks";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

import {
  MAX_POLICY_SCOPE_ID_CHARS,
  MAX_NETWORK_POLICY_PATTERNS,
  MAX_NETWORK_POLICY_TOTAL_CHARS,
  effectiveBrowserPolicyBinding,
  networkPolicySignature,
  parseConfiguredNetworkPolicy,
  type EffectiveBrowserPolicyBinding,
} from "./network-policy.js";
import { BROWSER_CORE_TOOLS, BROWSER_TOOL_GROUPS } from "./tool-loading.js";
import {
  validateRegisteredBrowserPolicyCarrierV1,
  type RegisteredBrowserPolicyCarrierV1,
} from "../../../apps/orchestration/dist/browser-policy-contract.js";
import { assertRegisteredBrowserPolicyCarrier } from "../../../apps/orchestration/dist/browser-policy-carrier.js";

// Reuse the canonical policy identity bound; these are logical identifiers, never paths.
const Id = Type.String({
  minLength: 1,
  maxLength: MAX_POLICY_SCOPE_ID_CHARS,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
});
const ToolName = Type.String({
  minLength: 1,
  maxLength: MAX_POLICY_SCOPE_ID_CHARS,
  pattern: "^[A-Za-z0-9_]+$",
});
export const BrowserRoleSchema = Type.Union([
  Type.Object({ kind: Type.Literal("primary"), bindingId: Id }, { additionalProperties: false }),
  Type.Object(
    { kind: Type.Literal("catalog"), name: Id, bindingId: Id },
    { additionalProperties: false }
  ),
]);
export type BrowserRole = Static<typeof BrowserRoleSchema>;

/** Exact host dispatch snapshot, not a model parameter or an environment role claim. */
export const BrowserDispatchSchema = Type.Object(
  {
    callerId: Id,
    invocationId: Id,
    role: BrowserRoleSchema,
    tools: Type.Array(ToolName, { uniqueItems: true }),
    // Validated by the canonical policy contract, not a second carrier schema.
    browserPolicy: Type.Unknown(),
  },
  { additionalProperties: false }
);
export type BrowserDispatch = Readonly<
  Omit<Static<typeof BrowserDispatchSchema>, "tools" | "role" | "browserPolicy">
> & {
  readonly role: Readonly<BrowserRole>;
  readonly tools: readonly string[];
  /** Null is actual absence; an explicit empty registered allowlist is NOT absence. */
  readonly browserPolicy: RegisteredBrowserPolicyCarrierV1 | null;
};
export const BrowserRoleAuthoritySchema = Type.Object(
  { role: BrowserRoleSchema, tools: Type.Array(ToolName, { uniqueItems: true }) },
  { additionalProperties: false }
);

/** Omission means durable browsing or clean checks respectively; no path/role selector exists. */
export const BrowserProfileSelectionSchema = Type.Union([
  Type.Object(
    {
      purpose: Type.Literal("browsing"),
      mode: Type.Optional(Type.Union([Type.Literal("persistent"), Type.Literal("disposable")])),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { purpose: Type.Literal("application-check"), testProfileId: Type.Optional(Id) },
    { additionalProperties: false }
  ),
]);
export type BrowserRoleAuthority = Static<typeof BrowserRoleAuthoritySchema>;
export type BrowserProfileSelection = Static<typeof BrowserProfileSelectionSchema>;
export type BrowserProfile =
  | {
      readonly kind: "persistent";
      readonly id: string;
      readonly purpose: "browsing" | "application-test";
    }
  | { readonly kind: "disposable"; readonly purpose: "browsing" | "application-check" };

const ProfileSchema = Type.Object(
  {
    id: Id,
    role: BrowserRoleSchema,
    purpose: Type.Union([Type.Literal("browsing"), Type.Literal("application-test")]),
    status: Type.Union([
      Type.Literal("ready"),
      Type.Literal("missing"),
      Type.Literal("corrupt"),
      Type.Literal("unavailable"),
    ]),
    policySignature: Type.String({
      maxLength: MAX_NETWORK_POLICY_TOTAL_CHARS + MAX_NETWORK_POLICY_PATTERNS + "allow:".length,
    }),
    settingsId: Id,
  },
  { additionalProperties: false }
);
export type BrowserProfileRecord = Static<typeof ProfileSchema>;

/** Closed control metadata only. Tool arguments retain their existing exact registered schemas. */
export const BrowserContextRequestSchema = Type.Object(
  {
    operation: ToolName,
    correlationId: Id,
    attachmentId: Id,
    targetId: Type.Union([Id, Type.Null()]),
  },
  { additionalProperties: false }
);
export type BrowserContextRequest = Static<typeof BrowserContextRequestSchema>;
export const BrowserAttachmentRecordSchema = Type.Object(
  {
    authority: Type.Unknown(),
    status: Type.Union([Type.Literal("active"), Type.Literal("stale")]),
  },
  { additionalProperties: false }
);
export const BrowserTargetRecordSchema = Type.Object(
  { attachmentId: Id, status: Type.Union([Type.Literal("active"), Type.Literal("stale")]) },
  { additionalProperties: false }
);

export type BrowserAttachmentRecord = Static<typeof BrowserAttachmentRecordSchema>;
export type BrowserTargetRecord = Static<typeof BrowserTargetRecordSchema>;

export type BrowserContextRefusalCode =
  | "BROWSER_CONTEXT_INVALID"
  | "BROWSER_AUTHORITY_INVALID"
  | "BROWSER_AUTHORITY_STALE"
  | "BROWSER_ROLE_UNAVAILABLE"
  | "BROWSER_ROLE_INELIGIBLE"
  | "BROWSER_OPERATION_DENIED"
  | "BROWSER_PROFILE_UNAVAILABLE"
  | "BROWSER_PROFILE_FOREIGN"
  | "BROWSER_PROFILE_PURPOSE"
  | "BROWSER_POLICY_MISMATCH"
  | "BROWSER_ATTACHMENT_DENIED"
  | "BROWSER_TARGET_DENIED";
export class BrowserContextRefusal extends Error {
  constructor(
    readonly code: BrowserContextRefusalCode,
    message: string
  ) {
    super(message);
    this.name = "BrowserContextRefusal";
  }
}
function refuse(code: BrowserContextRefusalCode, message: string): never {
  throw new BrowserContextRefusal(code, message);
}
// TypeBox accepts inherited fields. Control records must instead be own, enumerable data;
// accessors/prototypes are executable host behavior, not part of this data contract.
function isDataRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && descriptor.enumerable === true && "value" in descriptor;
  });
}
function checkRecord<T extends TSchema>(schema: T, value: unknown): value is Static<T> {
  return isDataRecord(value) && Value.Check(schema, value);
}
function readHost(lookup: () => unknown, code: BrowserContextRefusalCode): unknown {
  try {
    return lookup();
  } catch {
    return refuse(
      code,
      "Authoritative browser context lookup failed; repair the host binding. No fallback was selected."
    );
  }
}

export interface TrustedBrowserContext {
  readonly callerId: string;
  readonly invocationId: string;
  readonly role: Readonly<BrowserRole>;
  readonly profile: BrowserProfile;
  readonly policy: EffectiveBrowserPolicyBinding;
  /** Host-issued opaque compatibility identity; never proxy credentials or serialized settings. */
  readonly settingsId: string;
}
export interface ValidatedBrowserContextRequest {
  readonly context: TrustedBrowserContext;
  readonly request: Readonly<BrowserContextRequest>;
}
interface IssuedAuthority {
  readonly dispatchHandle: object;
  readonly dispatch: Readonly<BrowserDispatch>;
  readonly context: TrustedBrowserContext;
}

/**
 * Host-only composition inputs. Lookups must read authoritative dispatch/catalog/profile state,
 * not task, page, tool, environment claims or a caller's `trusted` boolean. A role bindingId is
 * explicitly provisioned host identity: renames/removals must not transfer an old binding/state.
 * No filesystem, browser, IPC, provisioning or registration side effects occur in this module.
 */
export interface BrowserContextHost {
  readonly processNetworkAllowlist: readonly string[];
  readonly settingsId: string;
  resolveDispatch(handle: object): unknown;
  resolveRole(role: Readonly<BrowserRole>): unknown;
  resolveProfile(
    role: Readonly<BrowserRole>,
    selection: Readonly<BrowserProfileSelection>
  ): unknown;
  /** Attachment/target IDs are owner-issued, non-reusable identities, never array indexes. */
  resolveAttachment(id: string): unknown;
  resolveTarget(id: string): unknown;
}

const operations = new Set([...BROWSER_CORE_TOOLS, ...Object.values(BROWSER_TOOL_GROUPS).flat()]);
function sameRole(left: BrowserRole, right: BrowserRole): boolean {
  return (
    left.kind === right.kind &&
    left.bindingId === right.bindingId &&
    (left.kind === "primary" || (right.kind === "catalog" && left.name === right.name))
  );
}
function sameDispatch(left: BrowserDispatch, right: BrowserDispatch): boolean {
  return (
    left.callerId === right.callerId &&
    left.invocationId === right.invocationId &&
    sameRole(left.role, right.role) &&
    JSON.stringify(left.browserPolicy) === JSON.stringify(right.browserPolicy) &&
    left.tools.length === right.tools.length &&
    left.tools.every((tool) => right.tools.includes(tool))
  );
}
function freezeDispatch(value: Static<typeof BrowserDispatchSchema>): BrowserDispatch {
  let browserPolicy: RegisteredBrowserPolicyCarrierV1 | null;
  try {
    browserPolicy =
      value.browserPolicy === null
        ? null
        : validateRegisteredBrowserPolicyCarrierV1(value.browserPolicy);
  } catch {
    return refuse(
      "BROWSER_POLICY_MISMATCH",
      "Host dispatch has no valid immutable registered-policy binding."
    );
  }
  return Object.freeze({
    ...value,
    browserPolicy,
    role: Object.freeze({ ...value.role }),
    tools: Object.freeze([...value.tools]),
  });
}

/**
 * The issuer and owner share a private WeakMap, not a claim-bearing wire object. Capability
 * possession is necessary but insufficient: the owner rechecks dispatch, current eligibility,
 * profile custody/purpose and attachment/target ownership on EVERY decision. Copying/serializing
 * a capability cannot grant access. revoke() invalidates captured asynchronous carriers too.
 *
 * This is the in-host carrier/owner contract for later primary/direct/registered adapters.
 * A cross-process owner must authenticate its local transport and resolve credentials to these
 * host-issued records; JSON role claims must never be imported as capabilities. Existing full-
 * host extension/shell code is not contained. Do not expose issuer methods as model tools.
 */
export function createBrowserContextBoundary(host: BrowserContextHost) {
  const ceiling = parseConfiguredNetworkPolicy(
    host.processNetworkAllowlist,
    "browser context process ceiling"
  );
  if (!Value.Check(Id, host.settingsId))
    refuse("BROWSER_CONTEXT_INVALID", "Host browser settings identity is invalid.");
  const settingsId = host.settingsId;
  const issued = new WeakMap<object, IssuedAuthority>();
  const carrier = new AsyncLocalStorage<object>();

  function dispatch(handle: object): Readonly<BrowserDispatch> {
    const raw = readHost(() => host.resolveDispatch(handle), "BROWSER_AUTHORITY_INVALID");
    if (
      !isDataRecord(raw) ||
      !checkRecord(BrowserRoleSchema, raw.role) ||
      !checkRecord(BrowserDispatchSchema, raw)
    )
      refuse(
        "BROWSER_AUTHORITY_INVALID",
        "A current host dispatch is required; redispatch through the supported caller."
      );
    return freezeDispatch(raw);
  }
  function roleAuthority(value: BrowserDispatch) {
    const raw = readHost(() => host.resolveRole(value.role), "BROWSER_ROLE_UNAVAILABLE");
    if (
      !isDataRecord(raw) ||
      !checkRecord(BrowserRoleSchema, raw.role) ||
      !checkRecord(BrowserRoleAuthoritySchema, raw) ||
      !sameRole(raw.role, value.role)
    ) {
      refuse(
        "BROWSER_ROLE_UNAVAILABLE",
        "Role is unknown, removed or rebound; validate the current catalog and provision its own binding."
      );
    }
    if (!raw.tools.some((tool) => operations.has(tool)))
      refuse(
        "BROWSER_ROLE_INELIGIBLE",
        "Role has no browser operation grant; profile availability grants no tools."
      );
    if (value.tools.some((tool) => !raw.tools.includes(tool)))
      refuse(
        "BROWSER_OPERATION_DENIED",
        "Dispatch tools exceed current role authority; redispatch without widening."
      );
    return raw;
  }
  function profile(
    role: BrowserRole,
    selection: BrowserProfileSelection,
    policy: EffectiveBrowserPolicyBinding
  ): BrowserProfile {
    if (
      (selection.purpose === "browsing" && selection.mode === "disposable") ||
      (selection.purpose === "application-check" && selection.testProfileId === undefined)
    ) {
      return Object.freeze({ kind: "disposable", purpose: selection.purpose });
    }
    const raw = readHost(() => host.resolveProfile(role, selection), "BROWSER_PROFILE_UNAVAILABLE");
    if (
      !isDataRecord(raw) ||
      !checkRecord(BrowserRoleSchema, raw.role) ||
      !checkRecord(ProfileSchema, raw) ||
      raw.status !== "ready"
    )
      refuse(
        "BROWSER_PROFILE_UNAVAILABLE",
        "Owned profile is missing, corrupt or unavailable; provision/repair that profile explicitly. No fallback was selected."
      );
    if (!sameRole(role, raw.role))
      refuse(
        "BROWSER_PROFILE_FOREIGN",
        "Profile belongs to another role; select only the caller's own profile."
      );
    const purpose = selection.purpose === "browsing" ? "browsing" : "application-test";
    if (
      raw.purpose !== purpose ||
      (selection.purpose === "application-check" && raw.id !== selection.testProfileId)
    )
      refuse(
        "BROWSER_PROFILE_PURPOSE",
        "Select an explicitly provisioned own-role profile for the requested purpose."
      );
    if (
      raw.policySignature !== networkPolicySignature(policy.policy) ||
      raw.settingsId !== settingsId
    )
      refuse(
        "BROWSER_POLICY_MISMATCH",
        "Profile policy/settings are incompatible; do not widen or substitute another profile."
      );
    return Object.freeze({ kind: "persistent", id: raw.id, purpose });
  }
  function selectionFor(value: BrowserProfile): BrowserProfileSelection {
    if (value.kind === "persistent")
      return value.purpose === "browsing"
        ? { purpose: "browsing" }
        : { purpose: "application-check", testProfileId: value.id };
    return value.purpose === "browsing"
      ? { purpose: "browsing", mode: "disposable" }
      : { purpose: "application-check" };
  }
  function resolve(authority: unknown): IssuedAuthority {
    if (typeof authority !== "object" || authority === null)
      refuse("BROWSER_AUTHORITY_INVALID", "A host-issued browser capability is required.");
    const value = issued.get(authority);
    if (value === undefined)
      refuse(
        "BROWSER_AUTHORITY_INVALID",
        "Browser capability is forged, foreign or revoked; redispatch through the supported caller."
      );
    const current = dispatch(value.dispatchHandle);
    if (!sameDispatch(current, value.dispatch))
      refuse(
        "BROWSER_AUTHORITY_STALE",
        "Dispatch identity or tool grant changed; redispatch rather than rebinding state."
      );
    roleAuthority(current);
    const selected = profile(
      current.role,
      selectionFor(value.context.profile),
      value.context.policy
    );
    if (
      selected.kind !== value.context.profile.kind ||
      (selected.kind === "persistent" &&
        value.context.profile.kind === "persistent" &&
        selected.id !== value.context.profile.id)
    )
      refuse(
        "BROWSER_AUTHORITY_STALE",
        "Owned profile binding changed; explicit reprovisioning is required."
      );
    return value;
  }

  return Object.freeze({
    /** Host dispatcher only, after exact selected-tool admission. No names or paths from task text. */
    issue(dispatchHandle: object, rawSelection: unknown): object {
      if (!checkRecord(BrowserProfileSelectionSchema, rawSelection))
        refuse("BROWSER_CONTEXT_INVALID", "Browser purpose/selection is malformed or unsupported.");
      const selectedDispatch = dispatch(dispatchHandle);
      roleAuthority(selectedDispatch);
      if (!selectedDispatch.tools.some((tool) => operations.has(tool)))
        refuse(
          "BROWSER_ROLE_INELIGIBLE",
          "This invocation has no selected browser operation; no tool grant was added."
        );
      // Independently require the exact host-expected carrier (including expected absence).
      // A lost restricted carrier must not turn a registered [] into an ordinary ceiling.
      const expected = selectedDispatch.browserPolicy;
      readHost(() => {
        assertRegisteredBrowserPolicyCarrier(
          expected === null
            ? {
                registrationName: "ordinary",
                stateId: "ordinary",
              }
            : {
                registrationName: expected.registration_name,
                stateId: expected.state_id,
                ownerScopeId: expected.owner_scope_id,
                invocationId: expected.invocation_id,
                allowlist: expected.allowlist,
              }
        );
        return null;
      }, "BROWSER_POLICY_MISMATCH");
      // Capture the existing process x immutable registered-invocation intersection, including [].
      const policy = effectiveBrowserPolicyBinding(ceiling, selectedDispatch.callerId);
      if (
        policy.invocationPolicyPresent &&
        (policy.ownerScopeId !== selectedDispatch.callerId ||
          policy.invocationId !== selectedDispatch.invocationId)
      )
        refuse(
          "BROWSER_POLICY_MISMATCH",
          "Registered policy does not match the host dispatch identity."
        );
      const context: TrustedBrowserContext = Object.freeze({
        callerId: selectedDispatch.callerId,
        invocationId: selectedDispatch.invocationId,
        role: selectedDispatch.role,
        profile: profile(selectedDispatch.role, rawSelection, policy),
        policy,
        settingsId,
      });
      const authority = Object.freeze({});
      issued.set(authority, { dispatchHandle, dispatch: selectedDispatch, context });
      return authority;
    },
    /** Host-only PRIMARY staged-grant refresh. Identity/profile/policy cannot change, and the
     * opaque authority stays pinned to its existing attachment. Never exposed on worker RPC. */
    refreshPrimary(authority: object): void {
      const previous = issued.get(authority);
      if (previous === undefined || previous.dispatch.role.kind !== "primary")
        refuse("BROWSER_AUTHORITY_INVALID", "An existing primary authority is required.");
      const current = dispatch(previous.dispatchHandle);
      if (!sameDispatch({ ...previous.dispatch, tools: current.tools }, current))
        refuse("BROWSER_AUTHORITY_STALE", "Only primary tool grants may be refreshed.");
      roleAuthority(current);
      issued.set(authority, { ...previous, dispatch: current });
      try {
        resolve(authority);
      } catch (error) {
        issued.set(authority, previous);
        throw error;
      }
    },
    revoke(authority: object): void {
      issued.delete(authority);
    },
    /** Revalidate before attachment allocation; this does not authorize a browser operation. */
    context(authority: unknown): TrustedBrowserContext {
      return resolve(authority).context;
    },
    /**
     * Context authorization, not tool execution or argument/policy-guard bypass. Null target
     * authorizes no page: attachment-local consumers must never substitute a global active tab.
     * Page operations must require a non-null validated target before dispatching to Playwright.
     */
    authorize(authority: unknown, rawRequest: unknown): ValidatedBrowserContextRequest {
      if (!checkRecord(BrowserContextRequestSchema, rawRequest))
        refuse("BROWSER_CONTEXT_INVALID", "Browser control metadata is malformed or unsupported.");
      const value = resolve(authority);
      if (
        !operations.has(rawRequest.operation) ||
        !value.dispatch.tools.includes(rawRequest.operation)
      )
        refuse(
          "BROWSER_OPERATION_DENIED",
          "Operation was not granted to this invocation; profile access cannot widen it."
        );
      const attachment = readHost(
        () => host.resolveAttachment(rawRequest.attachmentId),
        "BROWSER_ATTACHMENT_DENIED"
      );
      if (
        !checkRecord(BrowserAttachmentRecordSchema, attachment) ||
        attachment.status !== "active" ||
        attachment.authority !== authority
      )
        refuse(
          "BROWSER_ATTACHMENT_DENIED",
          "Attachment is stale, unknown or foreign; obtain the caller's own attachment."
        );
      if (rawRequest.targetId !== null) {
        const targetId = rawRequest.targetId;
        const target = readHost(() => host.resolveTarget(targetId), "BROWSER_TARGET_DENIED");
        if (
          !checkRecord(BrowserTargetRecordSchema, target) ||
          target.status !== "active" ||
          target.attachmentId !== rawRequest.attachmentId
        )
          refuse(
            "BROWSER_TARGET_DENIED",
            "Target is stale, unknown or foreign; obtain a fresh owned target."
          );
      }
      return Object.freeze({ context: value.context, request: Object.freeze({ ...rawRequest }) });
    },
    run<T>(authority: unknown, operation: () => T): T {
      resolve(authority);
      // resolve() validated identity against our private WeakMap; no structural type assertion.
      if (typeof authority !== "object" || authority === null)
        refuse("BROWSER_AUTHORITY_INVALID", "Host capability required.");
      return carrier.run(authority, operation);
    },
    /** An opaque carrier is never proof: pass it to context()/authorize() for fresh owner checks. */
    current(): object | undefined {
      return carrier.getStore();
    },
  });
}
export type BrowserContextBoundary = ReturnType<typeof createBrowserContextBoundary>;
