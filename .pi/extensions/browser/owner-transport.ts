import type { OwnerAttachmentLease } from "./owner-targets.js";
import { OwnerTargetError } from "./owner-targets.js";
import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, lstatSync } from "node:fs";
import { createConnection, createServer, type Socket, type Server } from "node:net";
import { Type, type Static } from "typebox";
import { BrowserContextRefusal } from "./trusted-context.js";
import {
  ownerData,
  OwnerId,
  ProfileOwnerError,
  ProfileOwnerStore,
  assertPrivateDirectory,
  type ProfileStoreOptions,
} from "./owner-state.js";
import type { PersistentProfileOwner, ProfileOwnerStatus } from "./profile-owner.js";

/** Required host/operator policy, not defaults or a browser-worker limit. Connections are one request long. */
export interface OwnerTransportPolicy {
  readonly maxFrameBytes: number;
  readonly maxConnections: number;
  readonly idleMs: number;
  readonly requestMs: number;
}
const TransportBudget = Type.Integer({ minimum: 1, maximum: 2147483647 });
const TransportPolicySchema = Type.Object(
  {
    maxFrameBytes: TransportBudget,
    maxConnections: TransportBudget,
    idleMs: TransportBudget,
    requestMs: TransportBudget,
  },
  { additionalProperties: false }
);
export function validateOwnerTransportPolicy(
  policy: unknown
): asserts policy is OwnerTransportPolicy {
  if (!ownerData(TransportPolicySchema, policy))
    throw new ProfileOwnerError("BROWSER_TRANSPORT_POLICY_INVALID");
}
const Secret = Type.String({ pattern: "^[a-f0-9]{64}$" });
const WireRequest = Type.Object(
  {
    version: Type.Literal(1),
    generation: OwnerId,
    requestId: OwnerId,
    serverKey: Secret,
    credential: Secret,
    operation: Type.Union([Type.Literal("status"), Type.Literal("attach"), Type.Literal("detach")]),
    attachmentId: Type.Union([OwnerId, Type.Null()]),
  },
  { additionalProperties: false }
);
type OwnerRequest = Static<typeof WireRequest>;
const StatusSchema = Type.Object(
  {
    generation: OwnerId,
    phase: Type.Union([
      Type.Literal("stopped"),
      Type.Literal("starting"),
      Type.Literal("ready"),
      Type.Literal("stopping"),
      Type.Literal("quarantined"),
    ]),
    browserPid: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
    browserVersion: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
    exit: Type.Union([
      Type.Object(
        {
          pid: Type.Integer({ minimum: 1 }),
          exitCode: Type.Union([Type.Integer(), Type.Null()]),
          signalCode: Type.Union([Type.String({ maxLength: 32 }), Type.Null()]),
        },
        { additionalProperties: false }
      ),
      Type.Null(),
    ]),
    reason: Type.Union([OwnerId, Type.Null()]),
  },
  { additionalProperties: false }
);
const WireResponse = Type.Object(
  {
    version: Type.Literal(1),
    generation: OwnerId,
    requestId: OwnerId,
    code: OwnerId,
    attachmentId: Type.Union([OwnerId, Type.Null()]),
    status: Type.Union([StatusSchema, Type.Null()]),
  },
  { additionalProperties: false }
);
export type OwnerResponse = Static<typeof WireResponse>;
export interface OwnerClientCredential {
  readonly generation: string;
  readonly token: string;
}
interface Grant {
  readonly authority: object;
  lease: OwnerAttachmentLease | null;
}
function failureCode(error: unknown): string {
  return error instanceof ProfileOwnerError ||
    error instanceof BrowserContextRefusal ||
    error instanceof OwnerTargetError
    ? error.code
    : "BROWSER_OWNER_REQUEST_REFUSED";
}
/** EOF admits exactly one bounded canonical line. Buffer fragments once; never dispatch a prefix. */
function receiveFrame(
  socket: Socket,
  maxBytes: number,
  accept: (value: unknown) => void,
  refuse: () => void
): void {
  const chunks: Buffer[] = [];
  let bytes = 0,
    done = false;
  socket.on("data", (chunk: Buffer) => {
    if (done || socket.destroyed) return;
    if (bytes + chunk.length > maxBytes) {
      done = true;
      refuse();
      return;
    }
    chunks.push(chunk);
    bytes += chunk.length;
  });
  socket.once("end", () => {
    if (done || socket.destroyed) return;
    done = true;
    const buffer = Buffer.concat(chunks, bytes);
    const newline = buffer.indexOf(10);
    if (newline < 0 || newline !== buffer.length - 1) {
      refuse();
      return;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, newline));
      const value: unknown = JSON.parse(text);
      // Canonical encoding also refuses duplicate keys/ambiguous representations.
      if (JSON.stringify(value) !== text) {
        refuse();
        return;
      }
      accept(value);
    } catch {
      refuse();
    }
  });
}
function assertSocket(endpoint: string): void {
  const stat = lstatSync(endpoint);
  if (
    !stat.isSocket() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o777) !== 0o600
  )
    throw new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_INVALID");
}

export interface OwnerTransport {
  /** Host-only delegation, after exact dispatch admission. Caller never supplies a role/profile in JSON. */
  grant(authority: object): OwnerClientCredential;
  revoke(credential: OwnerClientCredential): Promise<void>;
  /** Close exposure only; does NOT stop the browser/release its durable claim. Reload-safe. */
  close(): Promise<void>;
}
export async function listenProfileOwner(
  owner: PersistentProfileOwner,
  policy: OwnerTransportPolicy
): Promise<OwnerTransport> {
  validateOwnerTransportPolicy(policy);
  policy = Object.freeze({ ...policy });
  const discovery = owner.discovery();
  const grants = new Map<string, Grant>();
  const leases = new Set<OwnerAttachmentLease>();
  async function retire(
    lease: OwnerAttachmentLease,
    reason: "detach" | "disconnect"
  ): Promise<void> {
    if (lease.status() === "retired") {
      leases.delete(lease);
      return;
    }
    const result = await lease.retire(reason);
    if (result.cleanup !== "confirmed")
      throw new ProfileOwnerError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    leases.delete(lease);
  }
  const sockets = new Set<Socket>();
  let closed = false;
  // Keep the reply side open after the caller's mandatory write-half-close.
  const server: Server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.setTimeout(policy.idleMs, () => socket.destroy());
    const timer = setTimeout(() => socket.destroy(), policy.requestMs);
    socket.once("close", () => clearTimeout(timer));
    receiveFrame(
      socket,
      policy.maxFrameBytes,
      (value) => {
        if (!ownerData(WireRequest, value)) {
          socket.destroy();
          return;
        }
        const response = (
          code: string,
          attachmentId: string | null = null,
          status: ProfileOwnerStatus | null = null
        ): void => {
          const result: OwnerResponse = {
            version: 1,
            generation: discovery.generation,
            requestId: value.requestId,
            code,
            attachmentId,
            status,
          };
          const encoded = JSON.stringify(result) + "\n";
          if (Buffer.byteLength(encoded) > policy.maxFrameBytes) {
            socket.destroy();
            return;
          }
          socket.end(encoded);
        };
        void (async () => {
          try {
            if (
              value.generation !== discovery.generation ||
              value.serverKey !== discovery.serverKey
            )
              throw new ProfileOwnerError("BROWSER_TRANSPORT_AUTH_DENIED");
            const grant = grants.get(value.credential);
            if (grant === undefined) throw new ProfileOwnerError("BROWSER_TRANSPORT_AUTH_DENIED");
            owner.admit(grant.authority); // Never turn the parsed message into a capability.
            if (value.operation === "status") {
              if (value.attachmentId !== null)
                throw new ProfileOwnerError("BROWSER_OWNER_REQUEST_INVALID");
              response(
                "OK",
                grant.lease?.status() === "active" ? grant.lease.attachmentId : null,
                owner.status()
              );
            } else if (value.operation === "attach") {
              if (value.attachmentId !== null)
                throw new ProfileOwnerError("BROWSER_OWNER_REQUEST_INVALID");
              if (grant.lease === null) {
                grant.lease = owner.targets.attach(grant.authority);
                leases.add(grant.lease);
              }
              if (grant.lease.status() !== "active")
                throw new ProfileOwnerError("BROWSER_ATTACHMENT_DENIED");
              response("OK", grant.lease.attachmentId, owner.status());
            } else {
              if (
                value.attachmentId === null ||
                grant.lease === null ||
                grant.lease.attachmentId !== value.attachmentId
              )
                throw new ProfileOwnerError("BROWSER_ATTACHMENT_DENIED");
              const lease = grant.lease;
              grant.lease = null; // Fence duplicate detach before asynchronous page closure.
              await retire(lease, "detach");
              response("OK");
            }
          } catch (error) {
            response(failureCode(error));
          }
        })();
      },
      () => socket.destroy()
    );
  });
  server.maxConnections = policy.maxConnections;
  try {
    // No pre-bind unlink or stale socket deletion. EADDRINUSE is a refusal, not recovery authority.
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ path: discovery.endpoint, exclusive: true }, resolve);
    });
    chmodSync(discovery.endpoint, 0o600);
    assertSocket(discovery.endpoint);
  } catch {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_UNAVAILABLE");
  }
  server.on("error", () => {
    for (const socket of sockets) socket.destroy();
  });
  return Object.freeze({
    grant(authority: object): OwnerClientCredential {
      if (closed) throw new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_UNAVAILABLE");
      owner.admit(authority);
      const token = randomBytes(32).toString("hex");
      grants.set(token, { authority, lease: null });
      return Object.freeze({ generation: discovery.generation, token });
    },
    async revoke(credential: OwnerClientCredential): Promise<void> {
      if (credential.generation !== discovery.generation)
        throw new ProfileOwnerError("BROWSER_TRANSPORT_AUTH_DENIED");
      const grant = grants.get(credential.token);
      grants.delete(credential.token);
      if (grant?.lease !== undefined && grant.lease !== null)
        await retire(grant.lease, "disconnect");
    },
    async close(): Promise<void> {
      if (closed && leases.size === 0 && !server.listening) return;
      closed = true;
      grants.clear();
      for (const socket of sockets) socket.destroy();
      const cleanup = await Promise.allSettled(
        [...leases].map((lease) => retire(lease, "disconnect"))
      );
      if (server.listening)
        await new Promise<void>((resolve, reject) =>
          server.close((error) =>
            error === undefined
              ? resolve()
              : reject(new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_CLOSE_UNCONFIRMED"))
          )
        );
      if (cleanup.some((result) => result.status === "rejected"))
        throw new ProfileOwnerError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    },
  });
}

/** Private client primitive for future admitted adapters; no endpoint/path/role selector on the wire. */
export async function requestProfileOwner(
  options: ProfileStoreOptions,
  credential: OwnerClientCredential,
  policy: OwnerTransportPolicy,
  operation: OwnerRequest["operation"],
  attachmentId: string | null = null,
  signal?: AbortSignal
): Promise<OwnerResponse> {
  validateOwnerTransportPolicy(policy);
  policy = Object.freeze({ ...policy });
  if (signal?.aborted) throw new ProfileOwnerError("BROWSER_OWNER_REQUEST_CANCELLED");
  let endpoint: string, request: OwnerRequest;
  try {
    using store = new ProfileOwnerStore(options);
    const record = store.read();
    if (record.generation !== credential.generation || record.phase !== "ready")
      throw new ProfileOwnerError("BROWSER_OWNER_NOT_READY");
    endpoint = store.endpoint(record);
    assertPrivateDirectory(store.root);
    assertSocket(endpoint);
    request = {
      version: 1,
      generation: record.generation,
      requestId: randomUUID(),
      serverKey: record.serverKey,
      credential: credential.token,
      operation,
      attachmentId,
    };
    if (!ownerData(WireRequest, request))
      throw new ProfileOwnerError("BROWSER_OWNER_REQUEST_INVALID");
  } catch (error) {
    if (error instanceof ProfileOwnerError) throw error;
    throw new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_INVALID");
  }
  const encoded = JSON.stringify(request) + "\n";
  if (Buffer.byteLength(encoded) > policy.maxFrameBytes)
    throw new ProfileOwnerError("BROWSER_OWNER_REQUEST_TOO_LARGE");
  return new Promise<OwnerResponse>((resolve, reject) => {
    const socket = createConnection({ path: endpoint });
    let settled = false;
    const finish = (error: ProfileOwnerError | null, result?: OwnerResponse): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      socket.destroy();
      if (error !== null) reject(error);
      else if (result !== undefined) resolve(result);
    };
    const abort = (): void => finish(new ProfileOwnerError("BROWSER_OWNER_REQUEST_CANCELLED"));
    const timer = setTimeout(
      () => finish(new ProfileOwnerError("BROWSER_OWNER_UNREACHABLE_CUSTODY_RETAINED")),
      policy.requestMs
    );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    socket.setTimeout(policy.idleMs, () =>
      finish(new ProfileOwnerError("BROWSER_OWNER_UNREACHABLE_CUSTODY_RETAINED"))
    );
    socket.once("connect", () => socket.end(encoded));
    socket.once("error", () =>
      finish(new ProfileOwnerError("BROWSER_OWNER_UNREACHABLE_CUSTODY_RETAINED"))
    );
    socket.once("close", () => {
      if (!settled) finish(new ProfileOwnerError("BROWSER_OWNER_RESPONSE_UNCONFIRMED"));
    });
    receiveFrame(
      socket,
      policy.maxFrameBytes,
      (value) => {
        if (
          !ownerData(WireResponse, value) ||
          value.generation !== request.generation ||
          value.requestId !== request.requestId
        ) {
          finish(new ProfileOwnerError("BROWSER_OWNER_RESPONSE_INVALID"));
          return;
        }
        if (value.code !== "OK") finish(new ProfileOwnerError(value.code));
        else finish(null, value);
      },
      () => finish(new ProfileOwnerError("BROWSER_OWNER_RESPONSE_INVALID"))
    );
  });
}
