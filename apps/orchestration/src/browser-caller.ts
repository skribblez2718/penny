import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { BrowserOwnerClient, type PreparedBrowserOwnerDispatch } from "./browser-owner-client.js";
import {
  BrowserOwnerClientError,
  type BrowserOwnerReply,
  type BrowserOwnerBootstrap,
} from "./browser-owner-wire.js";

export interface BrowserCallerOutputPolicy {
  readonly maxFileBytes: number;
  readonly maxRetainedBytes: number;
  readonly chunkBytes: number;
}
export interface BrowserCallerResult {
  readonly content: { type: "text"; text: string }[];
}
const Result = Type.Object(
  {
    content: Type.Array(
      Type.Object(
        { type: Type.Literal("text"), text: Type.String() },
        { additionalProperties: false }
      )
    ),
    details: Type.Optional(Type.Unknown()),
    isError: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false }
);
const Outputs = Type.Object(
  {
    outputs: Type.Array(
      Type.Object(
        { id: Type.String(), bytes: Type.Integer({ minimum: 1 }) },
        { additionalProperties: false }
      ),
      { minItems: 1, maxItems: 1 }
    ),
  },
  { additionalProperties: false }
);
const Delivery = Type.Object(
  { filePath: Type.String({ minLength: 1 }), bytes: Type.Integer({ minimum: 1 }) },
  { additionalProperties: false }
);
const Chunk = Type.Object(
  { data: Type.String(), nextOffset: Type.Integer({ minimum: 0 }), complete: Type.Boolean() },
  { additionalProperties: false }
);
function accepted(reply: BrowserOwnerReply): void {
  if (reply.code !== "OK")
    throw new BrowserOwnerClientError(
      reply.code,
      reply.outcome === "known-not-applied" ? "known-not-applied" : "ambiguous"
    );
}
function sameTools(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    new Set(right).size === right.length &&
    left.every((tool) => right.includes(tool))
  );
}
function callerStorage(): AsyncLocalStorage<unknown> {
  const key = Symbol.for("penny.browser-caller.storage.v1");
  const existing: unknown = Reflect.get(globalThis, key);
  if (existing instanceof AsyncLocalStorage) return existing;
  const created = new AsyncLocalStorage<unknown>();
  Reflect.set(globalThis, key, created);
  return created;
}
const carrier = callerStorage();
/** Independent of the registered network-policy carrier. Establish BEFORE resource loading;
 * a captured pending/retired scope refuses and can never fall back to an ordinary browser. */
export function runWithBrowserCaller<T>(caller: BrowserCaller, operation: () => T): T {
  return carrier.run(caller, operation);
}
function isCaller(value: unknown): value is BrowserCaller {
  // The carrier is host-only; structural recognition preserves source/dist/Jiti identity.
  return (
    typeof value === "object" &&
    value !== null &&
    "execute" in value &&
    typeof value.execute === "function" &&
    "activate" in value &&
    typeof value.activate === "function" &&
    "close" in value &&
    typeof value.close === "function"
  );
}
export function currentBrowserCaller(): BrowserCaller | undefined {
  const value = carrier.getStore();
  if (value === undefined) return undefined;
  if (!isCaller(value)) throw new BrowserOwnerClientError("BROWSER_CALLER_CONTEXT_INVALID");
  return value;
}

type CallerAuthority =
  | { kind: "controller"; prepared: PreparedBrowserOwnerDispatch }
  | { kind: "worker"; bootstrap: BrowserOwnerBootstrap }
  | { kind: "failed"; code: string }
  | { kind: "local" };
/** Captured private caller. Worker authority has no parent controller or activation/revocation API. */
export class BrowserCaller {
  readonly scopeId = randomUUID();
  #cleanups: (() => Promise<void>)[] = [];
  get isDisposable(): boolean {
    return this.#authority.kind === "local";
  }
  get retired(): boolean {
    return this.#phase === "retired";
  }
  onClose(cleanup: () => Promise<void>): void {
    if (this.retired) throw new BrowserOwnerClientError("BROWSER_DISPATCH_REVOKED");
    this.#cleanups.push(cleanup);
  }
  static disposable(): BrowserCaller {
    return new BrowserCaller({ kind: "local" }, [], null, false);
  }
  #client: BrowserOwnerClient | null = null;
  #phase: "pending" | "active" | "retired" = "pending";
  #activeTarget: string | null = null;
  #retainedBytes = 0;
  #closing: Promise<void> | null = null;
  #expected: readonly string[];
  #authority: CallerAuthority;
  private constructor(
    authority: CallerAuthority,
    expected: readonly string[],
    private readonly output: BrowserCallerOutputPolicy | null,
    private readonly primary: boolean
  ) {
    this.#authority = authority;
    this.#expected = Object.freeze([...expected]);
    if (
      output !== null &&
      (![output.maxFileBytes, output.maxRetainedBytes, output.chunkBytes].every(
        (value) => Number.isSafeInteger(value) && value > 0
      ) ||
        output.maxFileBytes > output.maxRetainedBytes ||
        output.chunkBytes > output.maxFileBytes)
    )
      throw new BrowserOwnerClientError("BROWSER_OUTPUT_POLICY_INVALID");
  }
  static pending(
    prepared: PreparedBrowserOwnerDispatch,
    expected: readonly string[],
    output: BrowserCallerOutputPolicy,
    caller: "primary" | "catalog"
  ): BrowserCaller {
    return new BrowserCaller(
      { kind: "controller", prepared },
      expected,
      Object.freeze({ ...output }),
      caller === "primary"
    );
  }
  static scopedPending(
    bootstrap: BrowserOwnerBootstrap,
    expected: readonly string[],
    output: BrowserCallerOutputPolicy
  ): BrowserCaller {
    return new BrowserCaller(
      { kind: "worker", bootstrap },
      expected,
      Object.freeze({ ...output }),
      false
    );
  }
  static failed(
    code: string,
    expected: readonly string[],
    output: BrowserCallerOutputPolicy
  ): BrowserCaller {
    return new BrowserCaller(
      { kind: "failed", code },
      expected,
      Object.freeze({ ...output }),
      false
    );
  }
  private get prepared(): PreparedBrowserOwnerDispatch {
    if (this.#authority.kind !== "controller")
      throw new BrowserOwnerClientError("BROWSER_CONTROLLER_REQUIRED");
    return this.#authority.prepared;
  }
  /** For a scoped child this must be called only AFTER its parent activation acknowledgement. */
  async activate(actual: readonly string[]): Promise<void> {
    if (this.#phase !== "pending" || !sameTools(this.#expected, actual))
      throw new BrowserOwnerClientError("BROWSER_DISPATCH_ACTIVATION_DENIED");
    try {
      const authority = this.#authority;
      if (authority.kind === "local")
        throw new BrowserOwnerClientError("BROWSER_CONTROLLER_REQUIRED");
      if (authority.kind === "failed") throw new BrowserOwnerClientError(authority.code);
      if (authority.kind === "controller") accepted(await authority.prepared.activate(actual));
      const client = await (authority.kind === "controller"
        ? authority.prepared.connect()
        : BrowserOwnerClient.connect(authority.bootstrap));
      this.#client = client;
      if (this.#phase !== "pending") {
        client.close();
        throw new BrowserOwnerClientError("BROWSER_DISPATCH_REVOKED");
      }
      const status = await client.request({ command: "status" });
      accepted(status);
      // Retirement may finish while an already accepted status reply is in flight.
      // That reply must not reactivate this caller or revive its target selection.
      if (this.#phase !== "pending") throw new BrowserOwnerClientError("BROWSER_DISPATCH_REVOKED");
      this.#activeTarget = status.activeTargetId;
      this.#phase = "active";
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  /** Called with the real current SDK set, never params supplied by the model. */
  async refreshPrimary(actual: readonly string[]): Promise<void> {
    if (!this.primary || this.#phase !== "active")
      throw new BrowserOwnerClientError("BROWSER_DISPATCH_ACTIVATION_DENIED");
    accepted(await this.prepared.refreshPrimary(actual));
    this.#expected = Object.freeze([...actual]);
  }
  async execute(
    operation: string,
    params: unknown,
    signal?: AbortSignal,
    actualPrimaryTools?: () => readonly string[]
  ): Promise<BrowserCallerResult> {
    const client = this.#client;
    if (this.#phase !== "retired" && this.#authority.kind === "failed")
      throw new BrowserOwnerClientError(this.#authority.code);
    if (this.#phase !== "active" || client === null)
      throw new BrowserOwnerClientError("BROWSER_CALLER_CONTEXT_NOT_ACTIVE");
    if (signal?.aborted) throw new BrowserOwnerClientError("BROWSER_EXECUTION_CANCELLED");
    const id = randomUUID();
    let pinned: string | null;
    let admissionAttempted = false;
    try {
      if (this.primary) {
        if (actualPrimaryTools === undefined)
          throw new BrowserOwnerClientError("BROWSER_PRIMARY_GRANT_REQUIRED");
        const tools = [...actualPrimaryTools()];
        admissionAttempted = true;
        accepted(await this.prepared.admitPrimaryAction(tools, id, operation));
        this.#expected = Object.freeze(tools);
        // Admission is a snapshot, not instantaneous distributed revocation. A locally
        // observed removal before dispatch must discard this still-unused ticket.
        if (!actualPrimaryTools().includes(operation))
          throw new BrowserOwnerClientError("BROWSER_OPERATION_DENIED");
      } else if (!this.#expected.includes(operation))
        throw new BrowserOwnerClientError("BROWSER_OPERATION_DENIED");
      pinned = this.#activeTarget;
      if (operation === "browser_new_page" || operation === "browser_list_tabs") pinned = null;
      if (operation === "browser_switch_tab" || operation === "browser_close_page") {
        if (
          typeof params !== "object" ||
          params === null ||
          !("pageId" in params) ||
          typeof params.pageId !== "string"
        )
          throw new BrowserOwnerClientError("BROWSER_TOOL_ARGUMENTS_INVALID");
        pinned = params.pageId;
      }
      if (this.#phase !== "active" || this.#client !== client)
        throw new BrowserOwnerClientError("BROWSER_CALLER_CONTEXT_NOT_ACTIVE");
      if (signal?.aborted) throw new BrowserOwnerClientError("BROWSER_EXECUTION_CANCELLED");
    } catch (error) {
      if (!admissionAttempted) throw error;
      let cleanup: "confirmed" | "unresolved" = "unresolved";
      try {
        const reply = await this.prepared.releasePrimaryAction(id, operation);
        accepted(reply);
        if (
          typeof reply.body === "object" &&
          reply.body !== null &&
          "cleanup" in reply.body &&
          reply.body.cleanup === "confirmed"
        )
          cleanup = "confirmed";
      } catch {
        // No execute was entered: requested effect is known-not-applied even if
        // exact-ticket reconciliation failed. Do not conflate the two outcomes.
      }
      throw new BrowserOwnerClientError(
        error instanceof BrowserOwnerClientError ? error.code : "BROWSER_PRIMARY_GRANT_REQUIRED",
        "known-not-applied",
        cleanup
      );
    }
    const cancel = () => {
      void client.cancel(id).catch(() => client.close());
    };
    // No awaits between the final local fence above and synchronous frame submission.
    // Later grant changes/aborts cannot recall a dispatched callback; cancellation
    // retains its existing conservative outcome and attachment-retirement rules.
    const work = client.execute(operation, pinned, params, id);
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    try {
      const reply = await work;
      accepted(reply);
      if (operation === "browser_new_page" || operation === "browser_switch_tab")
        this.#activeTarget = reply.activeTargetId;
      if (
        (operation === "browser_close" || operation === "browser_close_page") &&
        this.#activeTarget === pinned
      )
        this.#activeTarget = null;
      if (operation === "browser_screenshot" || operation === "browser_pdf")
        return await this.deliver(client, reply, operation);
      if (!Value.Check(Result, reply.body))
        throw new BrowserOwnerClientError("BROWSER_HOST_RESPONSE_INVALID", "ambiguous");
      return { content: reply.body.content };
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }
  private async deliver(
    client: BrowserOwnerClient,
    reply: BrowserOwnerReply,
    operation: string
  ): Promise<BrowserCallerResult> {
    if (this.output === null) throw new BrowserOwnerClientError("BROWSER_OUTPUT_POLICY_INVALID");
    if (!Value.Check(Outputs, reply.body))
      throw new BrowserOwnerClientError("BROWSER_OUTPUT_INVALID", "ambiguous");
    const descriptor = reply.body.outputs[0];
    if (
      descriptor === undefined ||
      descriptor.bytes > this.output.maxFileBytes ||
      this.#retainedBytes + descriptor.bytes > this.output.maxRetainedBytes
    )
      throw new BrowserOwnerClientError("BROWSER_OUTPUT_BUDGET_EXCEEDED", "ambiguous");
    const data = Buffer.alloc(descriptor.bytes);
    let offset = 0;
    let delivered = false;
    try {
      while (offset < data.length) {
        const length = Math.min(this.output.chunkBytes, data.length - offset);
        const chunk = await client.request({
          command: "output",
          outputId: descriptor.id,
          offset,
          length,
        });
        accepted(chunk);
        if (!Value.Check(Chunk, chunk.body))
          throw new BrowserOwnerClientError("BROWSER_OUTPUT_INVALID", "ambiguous");
        const bytes = Buffer.from(chunk.body.data, "base64");
        if (
          bytes.toString("base64") !== chunk.body.data ||
          bytes.length !== length ||
          chunk.body.nextOffset !== offset + length ||
          chunk.body.complete !== (offset + length === data.length)
        )
          throw new BrowserOwnerClientError("BROWSER_OUTPUT_INVALID", "ambiguous");
        bytes.copy(data, offset);
        offset += length;
      }
      const extension =
        operation === "browser_pdf" && data.subarray(0, 5).toString() === "%PDF-"
          ? "pdf"
          : operation === "browser_screenshot" &&
              data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
            ? "png"
            : operation === "browser_screenshot" && data.subarray(0, 3).toString("hex") === "ffd8ff"
              ? "jpeg"
              : null;
      if (extension === null || this.#phase !== "active")
        throw new BrowserOwnerClientError("BROWSER_OUTPUT_INVALID", "ambiguous");
      const delivery = await client.request({ command: "deliver-output", outputId: descriptor.id });
      accepted(delivery);
      if (!Value.Check(Delivery, delivery.body) || delivery.body.bytes !== data.length)
        throw new BrowserOwnerClientError("BROWSER_OUTPUT_INVALID", "ambiguous");
      // Same-host private output, not a general path/file service. The host retains exact
      // inode custody and bounded retention through caller death; no orphan caller copy.
      this.#retainedBytes += data.length;
      delivered = true;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              filePath: delivery.body.filePath,
              fileSizeBytes: data.length,
              format: extension,
            }),
          },
        ],
      };
    } finally {
      if (!delivered)
        accepted(await client.request({ command: "release-output", outputId: descriptor.id }));
    }
  }
  close(): Promise<void> {
    if (this.#closing !== null) return this.#closing;
    this.#phase = "retired";
    const client = this.#client;
    this.#client = null;
    this.#closing = (async () => {
      const failures: unknown[] = [];
      try {
        if (client !== null) {
          const reply = await client.request({ command: "detach" });
          if (reply.code !== "BROWSER_DISPATCH_REVOKED") {
            accepted(reply);
            if (
              typeof reply.body !== "object" ||
              reply.body === null ||
              !("cleanup" in reply.body) ||
              reply.body.cleanup !== "confirmed"
            )
              throw new BrowserOwnerClientError(
                "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED",
                "ambiguous"
              );
          }
        }
      } catch (error) {
        failures.push(error);
      }
      try {
        client?.close();
      } catch (error) {
        failures.push(error);
      }
      try {
        const reply =
          this.#authority.kind === "controller" ? await this.#authority.prepared.revoke() : null;
        if (reply !== null && reply.code !== "BROWSER_DISPATCH_DENIED") {
          accepted(reply);
          if (
            typeof reply.body !== "object" ||
            reply.body === null ||
            !("cleanup" in reply.body) ||
            reply.body.cleanup !== "confirmed"
          )
            throw new BrowserOwnerClientError(
              "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED",
              "ambiguous"
            );
        }
      } catch (error) {
        failures.push(error);
      }
      const cleanups = await Promise.allSettled(this.#cleanups.map((cleanup) => cleanup()));
      for (const result of cleanups) if (result.status === "rejected") failures.push(result.reason);
      this.#retainedBytes = 0;
      if (failures.length === 1) throw failures[0];
      if (failures.length > 1)
        throw new AggregateError(failures, "BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    })();
    return this.#closing;
  }
  toJSON(): object {
    return { boundary: "private-browser-caller", phase: this.#phase };
  }
}
