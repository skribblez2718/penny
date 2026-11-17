import { AsyncLocalStorage } from "node:async_hooks";
import type { Duplex } from "node:stream";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { BrowserOwnerChannelPolicy } from "./browser-owner-wire.js";
import { BrowserCaller } from "./browser-caller.js";
import { currentRegisteredBrowserPolicyCarrier } from "./browser-policy-carrier.js";
import { validateRegisteredBrowserPolicyCarrierV1 } from "./browser-policy-contract.js";
import { BrowserOwnerClientError, BrowserOwnerChannelPolicySchema } from "./browser-owner-wire.js";

export const BROWSER_DISPATCHER_EVENT = "penny:browser-dispatcher:v1";
const Id = Type.String({ minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$" });
export const BrowserCatalogDispatchSchema = Type.Object(
  {
    callerId: Id,
    invocationId: Id,
    name: Id,
    catalogFile: Type.String({ minLength: 1 }),
    tools: Type.Array(Id, { minItems: 1, uniqueItems: true }),
    registered: Type.Optional(
      Type.Object({ browserPolicy: Type.Unknown() }, { additionalProperties: false })
    ),
  },
  { additionalProperties: false }
);
export type BrowserCatalogDispatch = Static<typeof BrowserCatalogDispatchSchema>;
export interface BrowserInProcessJoin {
  readonly caller: BrowserCaller;
  ready(tools: readonly string[], signal?: AbortSignal): Promise<void>;
}
/** Host-only, nonserializable lease. The execution owner must close on every exit.
 * The child gets only the scoped bootstrap through serve(), never this lease/controller. */
export interface BrowserDispatchLease {
  readonly channel: BrowserOwnerChannelPolicy;
  serve(channel: Duplex, signal: AbortSignal): Promise<void>;
  /** Same-process worker authority only; activation and controller remain in the dispatcher. */
  join?(): BrowserInProcessJoin;
  close(): Promise<void>;
}
export type BrowserDispatcher = (
  request: BrowserCatalogDispatch,
  signal?: AbortSignal
) => Promise<BrowserDispatchLease | null>;
/** Path/credential-free observation, not a resource grant or a promise of rollback. */
export interface BrowserCleanupObservation {
  readonly worker_id: string;
  readonly state_id: string;
  readonly branch_id: string | null;
  readonly caller_scope_id: string | null;
  readonly status: "confirmed" | "unresolved";
  readonly reason: "settled" | "pending" | "failed";
}

/** One registered execution's browser lifetime. Held by WorkerExecutor, never invocation
 * metadata. Acquisition and closure remain observable even if the model never settles. */
export class BrowserExecutionCleanup {
  #acquisition: Promise<void> | undefined;
  #lease: BrowserDispatchLease | null = null;
  #join: BrowserInProcessJoin | undefined;
  #closing: Promise<void> | undefined;
  #stopped = false;
  #status: "pending" | "settled" | "failed" = "pending";

  get enrolled(): boolean {
    return this.#acquisition !== undefined;
  }

  async acquire(
    dispatch: () => Promise<BrowserDispatchLease | null>
  ): Promise<BrowserInProcessJoin> {
    if (this.#stopped || this.enrolled)
      throw new BrowserOwnerClientError("BROWSER_DISPATCH_REVOKED");
    this.#acquisition = (async () => {
      this.#lease = await dispatch();
      if (this.#stopped) return; // never join/activate a late acquisition
      if (this.#lease === null) {
        this.#join = { caller: BrowserCaller.disposable(), ready: async () => {} };
      } else {
        if (this.#lease.join === undefined)
          throw new BrowserOwnerClientError("BROWSER_IN_PROCESS_JOIN_UNAVAILABLE");
        this.#join = this.#lease.join();
      }
    })();
    await this.#acquisition;
    if (this.#stopped || this.#join === undefined)
      throw new BrowserOwnerClientError("BROWSER_DISPATCH_REVOKED");
    return this.#join;
  }

  /** Synchronous caller fence precedes every await, including a held lease.close(). */
  close(): Promise<void> {
    this.#stopped = true;
    if (this.#closing !== undefined) return this.#closing;
    const fenced = this.#join?.caller.close();
    // Attach rejection observers immediately, not after acquisition or lease cleanup.
    const callerCleanup = Promise.allSettled(fenced === undefined ? [] : [fenced]);
    this.#closing = (async () => {
      const errors: unknown[] = [];
      try {
        await this.#acquisition;
      } catch (error) {
        // An acquisition refusal is not itself a cleanup failure. The dispatcher owns
        // partial acquisition; its explicit unresolved error must not be hidden.
        if (
          error instanceof Error &&
          error.message.includes("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED")
        )
          errors.push(error);
      }
      const results = await Promise.allSettled([
        ...(this.#lease === null ? [] : [this.#lease.close()]),
      ]);
      for (const result of [...(await callerCleanup), ...results])
        if (result.status === "rejected") errors.push(result.reason);
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1)
        throw new AggregateError(errors, "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    })();
    void this.#closing.then(
      () => {
        this.#status = "settled";
      },
      () => {
        this.#status = "failed";
      }
    );
    return this.#closing;
  }

  observation(
    coordinate: Pick<BrowserCleanupObservation, "worker_id" | "state_id" | "branch_id">
  ): BrowserCleanupObservation {
    return {
      ...coordinate,
      caller_scope_id: this.#join?.caller.scopeId ?? null,
      status: this.#status === "settled" ? "confirmed" : "unresolved",
      reason: this.#status,
    };
  }

  /** Explicit observation of retained work, not retry/replay. Never rewrites a terminal. */
  async observe(): Promise<void> {
    try {
      await this.close();
    } catch {
      /* observation() retains failed cleanup */
    }
  }
}
const executionCleanup = new AsyncLocalStorage<BrowserExecutionCleanup>();
export function runWithBrowserExecutionCleanup<T>(
  cleanup: BrowserExecutionCleanup,
  operation: () => T
): T {
  return executionCleanup.run(cleanup, operation);
}
export function currentBrowserExecutionCleanup(): BrowserExecutionCleanup | undefined {
  return executionCleanup.getStore();
}

export interface BrowserDispatcherEvents {
  emit(event: string, value: unknown): void;
}
export function validateBrowserCatalogDispatch(
  value: unknown
): asserts value is BrowserCatalogDispatch {
  if (!plainData(value) || !Value.Check(BrowserCatalogDispatchSchema, value))
    throw new BrowserOwnerClientError("BROWSER_DISPATCH_INVALID");
  const current = currentRegisteredBrowserPolicyCarrier();
  if (value.registered === undefined) {
    if (current !== undefined) throw new BrowserOwnerClientError("BROWSER_POLICY_MISMATCH");
    return;
  }
  const policy =
    value.registered.browserPolicy === null
      ? null
      : validateRegisteredBrowserPolicyCarrierV1(value.registered.browserPolicy);
  if (
    JSON.stringify(policy) !== JSON.stringify(current ?? null) ||
    (policy !== null &&
      (policy.owner_scope_id !== value.callerId || policy.invocation_id !== value.invocationId))
  )
    throw new BrowserOwnerClientError("BROWSER_POLICY_MISMATCH");
}
function plainData(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return typeof key === "string" && descriptor?.enumerable === true && "value" in descriptor;
    })
  );
}
/** In-process plugin request, NOT an authentication protocol. The owner compares the actual
 * session-manager object captured from its SDK context, never a caller-selected label. */
export function acceptBrowserDispatcherRequest(
  value: unknown,
  session: object,
  dispatcher: BrowserDispatcher
): void {
  if (
    !plainData(value) ||
    Object.keys(value).sort().join(",") !== "accept,session,version" ||
    value.version !== 1 ||
    value.session !== session ||
    typeof value.accept !== "function"
  )
    return;
  if (isAccept(value.accept)) value.accept(dispatcher);
}
function isAccept(value: unknown): value is (port: BrowserDispatcher) => void {
  return typeof value === "function";
}
function isDispatcher(value: unknown): value is BrowserDispatcher {
  return typeof value === "function";
}
function invalidJoin(): never {
  throw new BrowserOwnerClientError("BROWSER_DISPATCHER_INVALID");
}
function isLease(value: unknown): value is BrowserDispatchLease {
  return (
    typeof value === "object" &&
    value !== null &&
    "channel" in value &&
    Value.Check(BrowserOwnerChannelPolicySchema, value.channel) &&
    "serve" in value &&
    typeof value.serve === "function" &&
    (!("join" in value) || value.join === undefined || typeof value.join === "function") &&
    "close" in value &&
    typeof value.close === "function"
  );
}
export function requestBrowserDispatcher(
  events: BrowserDispatcherEvents,
  session: object
): BrowserDispatcher | undefined {
  let selected: BrowserDispatcher | undefined;
  let duplicate = false;
  events.emit(BROWSER_DISPATCHER_EVENT, {
    version: 1,
    session,
    accept(value: unknown) {
      if (selected !== undefined || !isDispatcher(value)) {
        duplicate = true;
        return;
      }
      // A callable plugin value is not yet trusted data; validate every result at use time.
      selected = async (request, signal) => {
        const lease: unknown = await value(request, signal);
        if (lease === null) return null;
        if (!isLease(lease)) throw new BrowserOwnerClientError("BROWSER_DISPATCHER_INVALID");
        return {
          channel: lease.channel,
          ...(lease.join === undefined ? {} : { join: () => lease.join?.() ?? invalidJoin() }),
          async serve(channel, cancellation) {
            await lease.serve(channel, cancellation);
          },
          async close() {
            await lease.close();
          },
        };
      };
    },
  });
  if (duplicate) throw new BrowserOwnerClientError("BROWSER_DISPATCHER_AMBIGUOUS");
  return selected;
}
