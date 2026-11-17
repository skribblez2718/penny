import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { Duplex } from "node:stream";

const Id = Type.String({ minLength: 1, maxLength: 128, pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$" });
export const OwnerSecretSchema = Type.String({ pattern: "^[a-f0-9]{64}$" });
const Budget = Type.Integer({ minimum: 1, maximum: 2147483647 });
export const BrowserOwnerChannelPolicySchema = Type.Object(
  {
    maxFrameBytes: Type.Integer({ minimum: 5, maximum: 2147483647 }),
    maxNesting: Budget,
    idleMs: Budget,
    requestMs: Budget,
  },
  { additionalProperties: false }
);
export type BrowserOwnerChannelPolicy = Static<typeof BrowserOwnerChannelPolicySchema>;
export const BrowserOwnerBootstrapSchema = Type.Object(
  {
    version: Type.Literal(1),
    endpoint: Type.String({ minLength: 1, maxLength: 107 }),
    token: OwnerSecretSchema,
    policy: BrowserOwnerChannelPolicySchema,
  },
  { additionalProperties: false }
);
export type BrowserOwnerBootstrap = Static<typeof BrowserOwnerBootstrapSchema>;
export const BrowserOwnerHelloSchema = Type.Object(
  {
    version: Type.Literal(1),
    audience: Type.Union([Type.Literal("controller"), Type.Literal("worker")]),
    token: OwnerSecretSchema,
  },
  { additionalProperties: false }
);
export const BrowserOwnerSelectionSchema = Type.Union([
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
export const BrowserOwnerDispatchSchema = Type.Object(
  {
    caller: Type.Union([
      Type.Literal("primary"),
      Type.Literal("direct"),
      Type.Literal("registered"),
    ]),
    callerId: Id,
    invocationId: Id,
    role: Type.Union([
      Type.Object({ kind: Type.Literal("primary") }, { additionalProperties: false }),
      Type.Object({ kind: Type.Literal("catalog"), name: Id }, { additionalProperties: false }),
    ]),
    tools: Type.Array(Id, { minItems: 1, uniqueItems: true }),
    selection: BrowserOwnerSelectionSchema,
    // Accepted ONLY on an authenticated dispatcher channel. Never a worker proof.
    browserPolicy: Type.Unknown(),
  },
  { additionalProperties: false }
);
export type BrowserOwnerDispatch = Static<typeof BrowserOwnerDispatchSchema>;
export const BrowserOwnerControlSchema = Type.Union([
  Type.Object(
    {
      id: Id,
      command: Type.Literal("release-primary-action"),
      dispatchId: Id,
      actionId: Id,
      operation: Id,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Literal("admit-primary-action"),
      dispatchId: Id,
      tools: Type.Array(Id, { minItems: 1, uniqueItems: true }),
      actionId: Id,
      operation: Id,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { id: Id, command: Type.Literal("prepare"), dispatch: BrowserOwnerDispatchSchema },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Union([Type.Literal("activate"), Type.Literal("refresh-primary")]),
      dispatchId: Id,
      tools: Type.Array(Id, { minItems: 1, uniqueItems: true }),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Union([Type.Literal("revoke"), Type.Literal("reconcile")]),
      dispatchId: Id,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Union([
        Type.Literal("status"),
        Type.Literal("stop-host"),
        Type.Literal("reconcile-host"),
      ]),
    },
    { additionalProperties: false }
  ),
]);
export const BrowserOwnerWorkerSchema = Type.Union([
  Type.Object(
    {
      id: Id,
      command: Type.Literal("execute"),
      operation: Id,
      targetId: Type.Union([Id, Type.Null()]),
      params: Type.Unknown(),
    },
    { additionalProperties: false }
  ),
  Type.Object(
    { id: Id, command: Type.Literal("cancel"), actionId: Id },
    { additionalProperties: false }
  ),
  Type.Object(
    { id: Id, command: Type.Union([Type.Literal("status"), Type.Literal("detach")]) },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Literal("output"),
      outputId: Id,
      offset: Type.Integer({ minimum: 0 }),
      length: Budget,
    },
    { additionalProperties: false }
  ),
  Type.Object(
    {
      id: Id,
      command: Type.Union([Type.Literal("release-output"), Type.Literal("deliver-output")]),
      outputId: Id,
    },
    { additionalProperties: false }
  ),
]);
export const BrowserOwnerReplySchema = Type.Object(
  {
    id: Id,
    code: Id,
    outcome: Type.Union([
      Type.Literal("known-not-applied"),
      Type.Literal("applied"),
      Type.Literal("ambiguous"),
      Type.Null(),
    ]),
    activeTargetId: Type.Union([Id, Type.Null()]),
    body: Type.Unknown(),
  },
  { additionalProperties: false }
);
export type BrowserOwnerReply = Static<typeof BrowserOwnerReplySchema>;
export class BrowserOwnerClientError extends Error {
  constructor(
    readonly code: string,
    readonly outcome: "known-not-applied" | "ambiguous" = "known-not-applied",
    /** Exact unused-ticket cleanup only; independent of the requested operation's outcome. */
    readonly cleanup?: "confirmed" | "unresolved"
  ) {
    super(
      `${code}: Browser owner request refused or unconfirmed. Observe before further mutation; never blindly replay.`
    );
    this.name = "BrowserOwnerClientError";
  }
}
export function validateBrowserOwnerChannelPolicy(
  value: unknown
): asserts value is BrowserOwnerChannelPolicy {
  if (!Value.Check(BrowserOwnerChannelPolicySchema, value))
    throw new BrowserOwnerClientError("BROWSER_HOST_POLICY_INVALID");
}
function assertNesting(text: string, maximum: number): void {
  let depth = 0,
    quoted = false,
    escaped = false;
  for (const character of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{" || character === "[") {
      if (++depth > maximum) throw new BrowserOwnerClientError("BROWSER_HOST_FRAME_INVALID");
    } else if (character === "}" || character === "]") depth--;
  }
}
export type BrowserOwnerChannelEnd =
  | "clean-eof"
  | "truncated"
  | "invalid-frame"
  | "assembly-timeout"
  | "idle-timeout"
  | "stream-error"
  | "channel-lost"
  | "local-close";
/** Persistent execution framing does not require EOF; one-shot consumers must require clean-eof. */
export class BrowserOwnerFrames {
  private header = Buffer.alloc(4);
  private headerBytes = 0;
  private payload: Buffer | null = null;
  private payloadBytes = 0;
  private assembly: ReturnType<typeof setTimeout> | undefined;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private termination: BrowserOwnerChannelEnd | null = null;
  constructor(
    readonly stream: Duplex,
    readonly policy: BrowserOwnerChannelPolicy,
    accept: (value: unknown) => void,
    lost: (reason: BrowserOwnerChannelEnd) => void
  ) {
    validateBrowserOwnerChannelPolicy(policy);
    const renew = () => {
      if (this.idle !== undefined) clearTimeout(this.idle);
      this.idle = setTimeout(() => this.finish("idle-timeout"), policy.idleMs);
      this.idle.unref();
    };
    stream.on("error", () => this.finish("stream-error"));
    stream.once("end", () =>
      this.finish(this.headerBytes === 0 && this.payload === null ? "clean-eof" : "truncated")
    );
    stream.once("close", () => {
      this.closed = true;
      this.clearTimers();
      lost(this.termination ?? "channel-lost");
    });
    stream.on("data", (chunk: Buffer) => {
      if (this.closed) return;
      renew();
      let cursor = 0;
      try {
        while (cursor < chunk.length && !this.closed) {
          if (this.headerBytes === 0 && this.payload === null) {
            this.assembly = setTimeout(() => this.finish("assembly-timeout"), policy.requestMs);
            this.assembly.unref();
          }
          if (this.payload === null) {
            const count = Math.min(4 - this.headerBytes, chunk.length - cursor);
            chunk.copy(this.header, this.headerBytes, cursor, cursor + count);
            cursor += count;
            this.headerBytes += count;
            if (this.headerBytes !== 4) continue;
            const length = this.header.readUInt32BE();
            if (length < 1 || length + 4 > policy.maxFrameBytes)
              throw new BrowserOwnerClientError("BROWSER_HOST_FRAME_INVALID");
            this.payload = Buffer.alloc(length);
          }
          const count = Math.min(this.payload.length - this.payloadBytes, chunk.length - cursor);
          chunk.copy(this.payload, this.payloadBytes, cursor, cursor + count);
          cursor += count;
          this.payloadBytes += count;
          if (this.payloadBytes !== this.payload.length) continue;
          const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
            this.payload
          );
          assertNesting(text, policy.maxNesting);
          const value: unknown = JSON.parse(text);
          if (JSON.stringify(value) !== text)
            throw new BrowserOwnerClientError("BROWSER_HOST_FRAME_INVALID");
          this.headerBytes = 0;
          this.payloadBytes = 0;
          this.payload = null;
          clearTimeout(this.assembly);
          this.assembly = undefined;
          accept(value);
        }
      } catch {
        this.finish("invalid-frame");
      }
    });
    renew();
  }
  send(value: unknown): void {
    if (this.closed || this.stream.destroyed)
      throw new BrowserOwnerClientError("BROWSER_HOST_CHANNEL_LOST", "ambiguous");
    const text = JSON.stringify(value);
    const payload = Buffer.from(text);
    assertNesting(text, this.policy.maxNesting);
    if (
      payload.length + 4 > this.policy.maxFrameBytes ||
      this.stream.writableLength + payload.length + 4 > this.policy.maxFrameBytes
    )
      throw new BrowserOwnerClientError("BROWSER_HOST_BACKPRESSURE", "ambiguous");
    const header = Buffer.alloc(4);
    header.writeUInt32BE(payload.length);
    this.stream.write(Buffer.concat([header, payload]));
  }
  private clearTimers(): void {
    if (this.assembly !== undefined) clearTimeout(this.assembly);
    if (this.idle !== undefined) clearTimeout(this.idle);
  }
  private finish(reason: BrowserOwnerChannelEnd): void {
    if (this.closed) return;
    this.closed = true;
    this.termination = reason;
    this.clearTimers();
    this.stream.destroy();
  }
  close(): void {
    this.finish("local-close");
  }
}
