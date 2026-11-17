import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { isAbsolute } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import {
  BrowserOwnerControlSchema,
  BrowserOwnerDispatchSchema,
  BrowserOwnerHelloSchema,
  BrowserOwnerWorkerSchema,
  BrowserOwnerFrames,
  BrowserOwnerChannelPolicySchema,
  OwnerSecretSchema,
  type BrowserOwnerDispatch,
  type BrowserOwnerReply,
} from "../../../apps/orchestration/dist/browser-owner-wire.js";
import { runWithRegisteredBrowserPolicy } from "../../../apps/orchestration/dist/browser-policy-carrier.js";
import { validateRegisteredBrowserPolicyCarrierV1 } from "../../../apps/orchestration/dist/browser-policy-contract.js";
import {
  createBrowserContextBoundary,
  BrowserContextRefusal,
  type BrowserContextBoundary,
  type BrowserDispatch,
} from "./trusted-context.js";
import {
  ProfileOwnerStore,
  ProfileIdentitySchema,
  ProfileOwnerError,
  ownerData,
} from "./owner-state.js";
import { BrowserRoleBindings } from "./owner-provisioning.js";
import {
  OwnerTargetRegistry,
  OwnerTargetError,
  type OwnerAttachmentLease,
} from "./owner-targets.js";
import { createOwnerToolExecutor, type OwnerExecutionResult } from "./owner-execution.js";
import { OwnerOutputCustody, OwnerOutputPolicySchema } from "./owner-output.js";
import {
  startOrReconnectProfileOwner,
  ProfileOwnerStartError,
  type PersistentProfileOwner,
} from "./profile-owner.js";
import { networkPolicySignature, parseConfiguredNetworkPolicy } from "./network-policy.js";
import type { BrowserConfig } from "./types.js";

const Budget = Type.Integer({ minimum: 1, maximum: 2147483647 });
const Proxy = Type.Object(
  {
    server: Type.String({ minLength: 1 }),
    username: Type.Optional(Type.String()),
    password: Type.Optional(Type.String()),
    bypass: Type.Optional(Type.String()),
  },
  { additionalProperties: false }
);
export const BrowserOwnerHostConfigSchema = Type.Object(
  {
    version: Type.Literal(1),
    stateRoot: Type.String({ minLength: 1 }),
    catalogCwd: Type.String({ minLength: 1 }),
    identity: ProfileIdentitySchema,
    primaryTools: Type.Array(Type.String({ minLength: 1 }), { uniqueItems: true }),
    config: Type.Object(
      {
        headless: Type.Boolean(),
        timeout: Type.Integer({ minimum: 0, maximum: 2147483647 }),
        browserPath: Type.Optional(Type.String({ minLength: 1 })),
        ignoreHTTPSErrors: Type.Boolean(),
        proxy: Type.Optional(Proxy),
        networkAllowlist: Type.Array(Type.String()),
        downloadDir: Type.String(),
        outputDir: Type.String(),
        enableVision: Type.Boolean(),
        enableDevtools: Type.Boolean(),
        enableNetwork: Type.Boolean(),
        enableStorage: Type.Boolean(),
        allowUnsafe: Type.Boolean(),
      },
      { additionalProperties: false }
    ),
    channel: BrowserOwnerChannelPolicySchema,
    execution: Type.Object(
      { operationMs: Budget, maxInputBytes: Budget, maxOutputBytes: Budget },
      { additionalProperties: false }
    ),
    output: OwnerOutputPolicySchema,
    retirementMs: Budget,
    maxConnections: Budget,
    maxInFlightBytes: Budget,
    maxDispatchBytes: Budget,
    maxCorrelationBytes: Budget,
  },
  { additionalProperties: false }
);
export type BrowserOwnerHostConfig = Static<typeof BrowserOwnerHostConfigSchema>;
/** Derived from actual immutable settings, not a worker-selected compatibility label. */
export function browserOwnerSettingsId(config: BrowserConfig): string {
  return `settings-${createHash("sha256")
    .update(
      JSON.stringify([
        config.headless,
        config.timeout,
        config.browserPath ?? null,
        config.ignoreHTTPSErrors,
        config.proxy === undefined
          ? null
          : [
              config.proxy.server,
              config.proxy.username ?? null,
              config.proxy.password ?? null,
              config.proxy.bypass ?? null,
            ],
        config.enableVision,
        config.enableDevtools,
        config.enableNetwork,
        config.enableStorage,
        config.allowUnsafe,
        config.downloadDir,
        config.outputDir,
      ])
    )
    .digest("hex")}`;
}
export function validateBrowserOwnerHostConfig(
  value: unknown
): asserts value is BrowserOwnerHostConfig {
  if (
    !ownerData(BrowserOwnerHostConfigSchema, value) ||
    value.channel.requestMs <= value.execution.operationMs + value.retirementMs ||
    value.execution.maxInputBytes >= value.channel.maxFrameBytes ||
    value.execution.maxOutputBytes >= value.channel.maxFrameBytes ||
    value.output.chunkBytes * 2 >= value.channel.maxFrameBytes ||
    value.output.maxFileBytes > value.output.maxRetainedBytes ||
    value.output.chunkBytes > value.output.maxFileBytes
  )
    throw new ProfileOwnerError("BROWSER_HOST_CONFIG_INVALID");
  if (
    ![
      value.stateRoot,
      value.catalogCwd,
      value.config.downloadDir,
      value.config.outputDir,
      ...(value.config.browserPath === undefined ? [] : [value.config.browserPath]),
    ].every(isAbsolute)
  )
    throw new ProfileOwnerError("BROWSER_HOST_CONFIG_INVALID");
  parseConfiguredNetworkPolicy(value.config.networkAllowlist, "owner host process policy");
}
interface DispatchRecord {
  readonly id: string;
  readonly controller: object;
  readonly handle: object;
  snapshot: BrowserOwnerDispatch;
  dispatch: BrowserDispatch;
  readonly token: string;
  bytes: number;
  phase: "prepared" | "active" | "revoked" | "retired";
  authority: object | null;
  lease: OwnerAttachmentLease | null;
  channel: BrowserOwnerFrames | null;
  cleanup: Promise<boolean> | null;
  readonly actions: Map<string, AbortController>;
  readonly used: Set<string>;
  readonly primaryActions: Map<string, string>;
  correlationBytes: number;
}
function codeFor(error: unknown): string {
  return error instanceof ProfileOwnerError ||
    error instanceof BrowserContextRefusal ||
    error instanceof OwnerTargetError
    ? error.code
    : "BROWSER_HOST_REQUEST_REFUSED";
}
function sameTools(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((tool) => right.includes(tool));
}
function carrierFor(value: unknown) {
  if (value === null) return null;
  if (
    typeof value !== "object" ||
    value === null ||
    !("allowlist" in value) ||
    !Array.isArray(value.allowlist)
  )
    throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
  return validateRegisteredBrowserPolicyCarrierV1({
    ...value,
    allowlist: Object.freeze(value.allowlist.map((item: unknown) => item)),
  });
}
/** One browser host, not a scheduler. No Pi factory, .env loading, tool registration or automatic provisioning. */
export class BrowserOwnerHost {
  private readonly config: BrowserOwnerHostConfig;
  private readonly bindings: BrowserRoleBindings;
  private readonly profile: ProfileOwnerStore;
  private readonly targets: OwnerTargetRegistry;
  private readonly boundary: BrowserContextBoundary;
  private readonly outputs: OwnerOutputCustody;
  private readonly executor;
  private owner: PersistentProfileOwner | null = null;
  private server: Server | null = null;
  private readonly records = new Map<string, DispatchRecord>();
  private readonly tokens = new Map<string, DispatchRecord>();
  private readonly handles = new Map<object, BrowserDispatch>();
  private readonly channels = new Set<BrowserOwnerFrames>();
  private inFlightBytes = 0;
  private dispatchBytes = 0;
  private correlationBytes = 0;
  private lifecycle: "new" | "starting" | "ready" | "retained" | "stopping" | "stopped" = "new";
  private startup: Promise<void> | null = null;
  private shutdown: Promise<void> | null = null;
  #controllerSecret: string;
  constructor(raw: unknown, controllerSecret: string) {
    validateBrowserOwnerHostConfig(raw);
    if (!Value.Check(OwnerSecretSchema, controllerSecret))
      throw new ProfileOwnerError("BROWSER_HOST_CREDENTIAL_INVALID");
    this.config = structuredClone(raw);
    this.#controllerSecret = controllerSecret;
    const options = {
      stateRoot: raw.stateRoot,
      namespace: raw.identity.namespace,
      catalogCwd: raw.catalogCwd,
      primaryTools: raw.primaryTools,
    };
    this.bindings = new BrowserRoleBindings(options);
    try {
      this.bindings.resolve(raw.identity.role);
      this.profile = new ProfileOwnerStore({ stateRoot: raw.stateRoot, identity: raw.identity });
    } catch (error) {
      this.bindings.close();
      throw error;
    }
    this.targets = new OwnerTargetRegistry(raw.retirementMs);
    this.outputs = new OwnerOutputCustody(raw.output);
    this.boundary = createBrowserContextBoundary({
      settingsId: browserOwnerSettingsId(raw.config),
      processNetworkAllowlist: raw.config.networkAllowlist,
      resolveDispatch: (handle) => this.handles.get(handle) ?? null,
      resolveRole: (role) => this.bindings.resolve(role),
      resolveProfile: () => {
        const record = this.profile.read();
        return {
          id: record.identity.profileId,
          role: record.identity.role,
          purpose: record.identity.purpose,
          status: "ready",
          policySignature: record.policySignature,
          settingsId: record.settingsId,
        };
      },
      resolveAttachment: (id) => this.targets.resolveAttachment(id),
      resolveTarget: (id) => this.targets.resolveTarget(id),
    });
    this.executor = createOwnerToolExecutor(
      this.targets,
      this.config.config,
      this.config.execution
    );
  }
  start(): Promise<void> {
    if (this.lifecycle !== "new")
      return Promise.reject(new ProfileOwnerError("BROWSER_HOST_ALREADY_STARTED"));
    // Fence synchronously, before any acquisition or second start can enter.
    this.lifecycle = "starting";
    this.startup = Promise.resolve().then(() => this.startOwned());
    return this.startup;
  }
  private assertStarting(): void {
    if (this.lifecycle !== "starting") throw new ProfileOwnerError("BROWSER_HOST_NOT_READY");
  }
  private assertReady(): void {
    if (this.lifecycle !== "ready") throw new ProfileOwnerError("BROWSER_HOST_NOT_READY");
  }
  private async startOwned(): Promise<void> {
    this.assertStarting();
    const role = this.config.identity.role;
    const tools = this.bindings.resolve(role).tools;
    const handle = Object.freeze({});
    this.handles.set(handle, {
      callerId: "owner-host",
      invocationId: "owner-launch",
      role,
      tools,
      browserPolicy: null,
    });
    const selection =
      this.config.identity.purpose === "browsing"
        ? { purpose: "browsing" }
        : { purpose: "application-check", testProfileId: this.config.identity.profileId };
    try {
      const authority = this.boundary.issue(handle, selection);
      const result = await startOrReconnectProfileOwner({
        stateRoot: this.config.stateRoot,
        identity: this.config.identity,
        boundary: this.boundary,
        authority,
        settings: this.config.config,
        targets: this.targets,
      });
      if (result.kind !== "owner")
        throw new ProfileOwnerError("BROWSER_HOST_EXISTING_CUSTODY_RETAINED");
      this.owner = result.owner;
      this.assertStarting(); // Stop owns any acquisition that settled after its fence.
      const server = createServer((socket) => {
        let controller: object | null = null;
        let worker: DispatchRecord | null = null;
        let authenticated = false;
        let authenticating = false;
        const channel = new BrowserOwnerFrames(
          socket,
          this.config.channel,
          (value) => {
            if (!authenticated) {
              if (authenticating) {
                channel.close();
                return;
              }
              if (!ownerData(BrowserOwnerHelloSchema, value)) {
                channel.close();
                return;
              }
              if (
                value.audience === "controller" &&
                timingSafeEqual(Buffer.from(value.token), Buffer.from(this.#controllerSecret)) &&
                this.lifecycle !== "stopped"
              ) {
                controller = Object.freeze({});
                authenticated = true;
              } else if (value.audience === "worker") {
                const record = this.tokens.get(value.token);
                if (
                  record === undefined ||
                  record.phase !== "active" ||
                  record.authority === null ||
                  this.lifecycle !== "ready"
                ) {
                  channel.close();
                  return;
                }
                this.tokens.delete(value.token); // single-use bootstrap, no silent reconnect/rebind
                try {
                  this.requiredOwner().admit(record.authority);
                  record.lease = this.targets.attach(record.authority);
                  record.channel = channel;
                  worker = record;
                  if (
                    record.snapshot.caller === "primary" ||
                    record.snapshot.caller === "direct" ||
                    record.snapshot.caller === "registered"
                  ) {
                    authenticating = true;
                    void this.targets.initialize(record.authority, record.lease.attachmentId).then(
                      () => {
                        if (record.phase !== "active" || channel.stream.destroyed) {
                          void this.retire(record);
                          return;
                        }
                        authenticated = true;
                        this.reply(channel, "hello", "OK", null, record, null);
                      },
                      () => {
                        channel.close();
                        void this.retire(record);
                      }
                    );
                    return;
                  }
                  authenticated = true;
                } catch {
                  channel.close();
                  void this.retire(record);
                  return;
                }
              } else {
                channel.close();
                return;
              }
              this.reply(channel, "hello", "OK", null, worker, null);
              return;
            }
            if (controller !== null) {
              if (!ownerData(BrowserOwnerControlSchema, value)) {
                channel.close();
                return;
              }
              const identity = controller;
              if (value.command === "stop-host") {
                if (this.shutdown !== null) {
                  this.reply(channel, value.id, "BROWSER_HOST_STOP_IN_PROGRESS", null, null, null);
                  return;
                }
                // Preserve only this authenticated response channel until exact-resource stop
                // completes. All worker/controller grants are fenced by stop().
                this.channels.delete(channel);
                void this.stop(() => {
                  this.reply(channel, value.id, "OK", null, null, { stopped: true });
                  channel.stream.end();
                }).then(
                  () => {},
                  (error: unknown) => {
                    this.channels.add(channel);
                    this.reply(channel, value.id, codeFor(error), null, null, null);
                  }
                );
                return;
              }
              void this.control(identity, value).then(
                (body) => this.reply(channel, value.id, "OK", null, null, body),
                (error: unknown) => this.reply(channel, value.id, codeFor(error), null, null, null)
              );
            } else if (worker !== null) {
              if (!ownerData(BrowserOwnerWorkerSchema, value)) {
                channel.close();
                return;
              }
              const record = worker;
              void this.work(record, value).then(
                (reply) =>
                  this.reply(channel, value.id, reply.code, reply.outcome, record, reply.body),
                (error: unknown) =>
                  this.reply(channel, value.id, codeFor(error), "known-not-applied", record, null)
              );
            }
          },
          () => {
            this.channels.delete(channel);
            if (controller !== null)
              for (const record of this.records.values())
                if (record.controller === controller) void this.retire(record);
            if (worker !== null) void this.retire(worker);
          }
        );
        this.channels.add(channel);
      });
      server.maxConnections = this.config.maxConnections;
      this.server = server;
      const endpoint = this.owner.discovery().endpoint;
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen({ path: endpoint, exclusive: true }, resolve);
      });
      this.assertStarting(); // A listening socket alone is not published readiness.
      chmodSync(endpoint, 0o600);
      server.on("error", () => {
        for (const channel of this.channels) channel.close();
      });
      this.lifecycle = "ready";
    } catch (error) {
      if (this.lifecycle === "starting") this.lifecycle = "retained";
      if (error instanceof ProfileOwnerStartError) this.owner = error.owner;
      // Caller retains this host object on failure; never drop an unresolved owner's resources.
      throw new ProfileOwnerError(codeFor(error));
    } finally {
      this.handles.delete(handle);
    }
  }
  private requiredOwner(): PersistentProfileOwner {
    if (this.owner === null) throw new ProfileOwnerError("BROWSER_HOST_NOT_READY");
    return this.owner;
  }
  status() {
    this.assertReady();
    return {
      ...this.requiredOwner().status(),
      unresolvedDispatches: [...this.records.values()].filter(
        (record) => record.phase === "revoked"
      ).length,
    };
  }
  endpoint(): string {
    this.assertReady();
    return this.requiredOwner().discovery().endpoint;
  }
  private reply(
    channel: BrowserOwnerFrames,
    id: string,
    code: string,
    outcome: BrowserOwnerReply["outcome"],
    record: DispatchRecord | null,
    body: unknown
  ): void {
    let activeTargetId: string | null = null;
    if (
      record?.authority !== null &&
      record?.authority !== undefined &&
      record.lease !== null &&
      record.phase === "active"
    ) {
      try {
        activeTargetId = this.targets.activeTarget(record.authority, record.lease.attachmentId);
      } catch {
        /* Refusal never substitutes a guessed target. */
      }
    }
    try {
      channel.send({ id, code, outcome, activeTargetId, body } satisfies BrowserOwnerReply);
    } catch {
      channel.close();
    }
  }
  private record(controller: object, id: string): DispatchRecord {
    const record = this.records.get(id);
    if (record === undefined || record.controller !== controller)
      throw new ProfileOwnerError("BROWSER_DISPATCH_DENIED");
    return record;
  }
  private async control(
    controller: object,
    request: Static<typeof BrowserOwnerControlSchema>
  ): Promise<unknown> {
    if (request.command === "reconcile-host") return this.reconcileRetired();
    this.assertReady();
    if (request.command === "status") return this.status();
    if (request.command === "stop-host")
      throw new ProfileOwnerError("BROWSER_HOST_REQUEST_REFUSED");
    if (request.command === "prepare") {
      const snapshot = request.dispatch;
      if (!ownerData(BrowserOwnerDispatchSchema, snapshot))
        throw new ProfileOwnerError("BROWSER_DISPATCH_INVALID");
      const role = this.config.identity.role;
      if (
        snapshot.role.kind !== role.kind ||
        (role.kind === "catalog" &&
          (snapshot.role.kind !== "catalog" || snapshot.role.name !== role.name)) ||
        (snapshot.caller === "primary") !== (role.kind === "primary")
      )
        throw new ProfileOwnerError("BROWSER_PROFILE_FOREIGN");
      const maximum = this.bindings.resolve(role).tools;
      if (
        (snapshot.caller === "direct" && !sameTools(snapshot.tools, maximum)) ||
        snapshot.tools.some((tool) => !maximum.includes(tool))
      )
        throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
      const browserPolicy = carrierFor(snapshot.browserPolicy);
      if (
        (snapshot.caller !== "registered" && browserPolicy !== null) ||
        (browserPolicy !== null &&
          (browserPolicy.owner_scope_id !== snapshot.callerId ||
            browserPolicy.invocation_id !== snapshot.invocationId))
      )
        throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
      const bytes = Buffer.byteLength(JSON.stringify(snapshot));
      if (this.dispatchBytes + bytes > this.config.maxDispatchBytes)
        throw new ProfileOwnerError("BROWSER_HOST_BACKPRESSURE");
      const record: DispatchRecord = {
        id: randomUUID(),
        controller,
        handle: Object.freeze({}),
        snapshot: structuredClone(snapshot),
        token: randomBytes(32).toString("hex"),
        bytes,
        dispatch: {
          callerId: snapshot.callerId,
          invocationId: snapshot.invocationId,
          role,
          tools: Object.freeze([...snapshot.tools]),
          browserPolicy,
        },
        phase: "prepared",
        authority: null,
        lease: null,
        channel: null,
        cleanup: null,
        actions: new Map(),
        used: new Set(),
        primaryActions: new Map(),
        correlationBytes: 0,
      };
      // Publication is private and inactive. Activation checks actual caller equality separately.
      this.records.set(record.id, record);
      this.dispatchBytes += bytes;
      return {
        dispatchId: record.id,
        bootstrap: {
          version: 1,
          endpoint: this.endpoint(),
          token: record.token,
          policy: this.config.channel,
        },
      };
    }
    if (!("dispatchId" in request)) throw new ProfileOwnerError("BROWSER_HOST_REQUEST_REFUSED");
    if (request.command === "release-primary-action") {
      const record = this.records.get(request.dispatchId);
      // A fully retired/absent record has no executable authority. This also makes
      // cleanup safe after close won the race; no tombstone/budget is retained.
      if (record === undefined) return { cleanup: "confirmed" };
      if (record.controller !== controller || record.snapshot.caller !== "primary")
        throw new ProfileOwnerError("BROWSER_DISPATCH_DENIED");
      if (record.used.has(request.actionId) || record.actions.has(request.actionId))
        throw new ProfileOwnerError("BROWSER_PRIMARY_ACTION_ALREADY_DISPATCHED");
      const operation = record.primaryActions.get(request.actionId);
      if (operation !== undefined) {
        if (operation !== request.operation) throw new ProfileOwnerError("BROWSER_ACTION_DENIED");
        record.primaryActions.delete(request.actionId);
        const bytes = Buffer.byteLength(request.actionId) + Buffer.byteLength(operation);
        record.correlationBytes -= bytes;
        this.correlationBytes -= bytes;
      }
      return { cleanup: "confirmed" };
    }
    const record = this.record(controller, request.dispatchId);
    if (request.command === "refresh-primary" || request.command === "admit-primary-action") {
      if (
        record.snapshot.caller !== "primary" ||
        record.phase !== "active" ||
        record.authority === null
      )
        throw new ProfileOwnerError("BROWSER_DISPATCH_ACTIVATION_DENIED");
      const maximum = this.bindings.resolve(record.dispatch.role).tools;
      if (request.tools.some((tool) => !maximum.includes(tool)))
        throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
      const snapshot = { ...record.snapshot, tools: [...request.tools] };
      const bytes = Buffer.byteLength(JSON.stringify(snapshot));
      if (this.dispatchBytes - record.bytes + bytes > this.config.maxDispatchBytes)
        throw new ProfileOwnerError("BROWSER_HOST_BACKPRESSURE");
      let ticketBytes = 0;
      if (request.command === "admit-primary-action") {
        if (!request.tools.includes(request.operation))
          throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
        if (record.used.has(request.actionId) || record.primaryActions.has(request.actionId))
          throw new ProfileOwnerError("BROWSER_EXECUTION_DUPLICATE");
        ticketBytes = Buffer.byteLength(request.actionId) + Buffer.byteLength(request.operation);
        if (this.correlationBytes + ticketBytes > this.config.maxCorrelationBytes)
          throw new ProfileOwnerError("BROWSER_HOST_BACKPRESSURE");
      }
      const previous = record.dispatch;
      record.dispatch = { ...previous, tools: Object.freeze([...request.tools]) };
      this.handles.set(record.handle, record.dispatch);
      try {
        this.boundary.refreshPrimary(record.authority);
      } catch (error) {
        record.dispatch = previous;
        this.handles.set(record.handle, previous);
        throw error;
      }
      this.dispatchBytes += bytes - record.bytes;
      record.bytes = bytes;
      record.snapshot = snapshot;
      if (request.command === "admit-primary-action") {
        record.primaryActions.set(request.actionId, request.operation);
        this.correlationBytes += ticketBytes;
        record.correlationBytes += ticketBytes;
      }
      return { dispatchId: record.id };
    }
    if (request.command === "activate") {
      if (record.phase !== "prepared" || !sameTools(record.snapshot.tools, request.tools))
        throw new ProfileOwnerError("BROWSER_DISPATCH_ACTIVATION_DENIED");
      this.handles.set(record.handle, record.dispatch);
      try {
        const policy = record.dispatch.browserPolicy;
        record.authority =
          policy === null
            ? this.boundary.issue(record.handle, record.snapshot.selection)
            : runWithRegisteredBrowserPolicy(
                {
                  ownerScopeId: policy.owner_scope_id,
                  invocationId: policy.invocation_id,
                  registrationName: policy.registration_name,
                  stateId: policy.state_id,
                  allowlist: policy.allowlist,
                },
                () => this.boundary.issue(record.handle, record.snapshot.selection)
              );
        // This component hosts only persistent selections. Clean/disposable decisions remain caller-local.
        if (this.boundary.context(record.authority).profile.kind !== "persistent")
          throw new ProfileOwnerError("BROWSER_HOST_DISPOSABLE_CALLER_REQUIRED");
        this.requiredOwner().admit(record.authority);
        record.phase = "active";
        this.tokens.set(record.token, record);
        return { dispatchId: record.id };
      } catch (error) {
        await this.retire(record);
        throw error;
      }
    }
    const confirmed = await this.retire(record);
    return { dispatchId: record.id, cleanup: confirmed ? "confirmed" : "unresolved" };
  }
  private async work(
    record: DispatchRecord,
    request: Static<typeof BrowserOwnerWorkerSchema>
  ): Promise<{ code: string; outcome: BrowserOwnerReply["outcome"]; body: unknown }> {
    this.assertReady();
    if (record.phase !== "active" || record.authority === null || record.lease === null)
      throw new ProfileOwnerError("BROWSER_DISPATCH_REVOKED");
    this.requiredOwner().admit(record.authority);
    if (request.command === "status")
      return { code: "OK", outcome: null, body: { attachmentId: record.lease.attachmentId } };
    if (request.command === "detach")
      return {
        code: "OK",
        outcome: null,
        body: { cleanup: (await this.retire(record)) ? "confirmed" : "unresolved" },
      };
    if (request.command === "cancel") {
      const action = record.actions.get(request.actionId);
      if (action === undefined) throw new ProfileOwnerError("BROWSER_ACTION_DENIED");
      action.abort();
      return { code: "OK", outcome: null, body: null };
    }
    if (request.command === "output")
      return {
        code: "OK",
        outcome: null,
        body: this.outputs.read(record.handle, request.outputId, request.offset, request.length),
      };
    if (request.command === "deliver-output")
      return {
        code: "OK",
        outcome: null,
        body: this.outputs.delivery(record.handle, request.outputId),
      };
    if (request.command === "release-output") {
      this.outputs.release(record.handle, request.outputId);
      return { code: "OK", outcome: null, body: null };
    }
    if (request.command !== "execute") throw new ProfileOwnerError("BROWSER_HOST_REQUEST_INVALID");
    if (record.used.has(request.id))
      return { code: "BROWSER_EXECUTION_DUPLICATE", outcome: "ambiguous", body: null };
    if (record.snapshot.caller === "primary") {
      if (record.primaryActions.get(request.id) !== request.operation)
        throw new ProfileOwnerError("BROWSER_PRIMARY_ACTION_NOT_ADMITTED");
      record.primaryActions.delete(request.id);
      const reserved = Buffer.byteLength(request.id) + Buffer.byteLength(request.operation);
      this.correlationBytes -= reserved;
      record.correlationBytes -= reserved;
    }
    const bytes = Buffer.byteLength(JSON.stringify(request));
    const correlationBytes = Buffer.byteLength(request.id);
    if (
      this.inFlightBytes + bytes > this.config.maxInFlightBytes ||
      this.correlationBytes + correlationBytes > this.config.maxCorrelationBytes
    )
      throw new ProfileOwnerError("BROWSER_HOST_BACKPRESSURE");
    record.used.add(request.id);
    record.correlationBytes += correlationBytes;
    this.correlationBytes += correlationBytes;
    this.inFlightBytes += bytes;
    const abort = new AbortController();
    record.actions.set(request.id, abort);
    try {
      const result: OwnerExecutionResult = await this.outputs.run(record.handle, request.id, () =>
        this.executor.execute(
          record.authority ?? Object.freeze({}),
          {
            operation: request.operation,
            correlationId: request.id,
            attachmentId: record.lease?.attachmentId,
            targetId: request.targetId,
          },
          request.params,
          abort.signal
        )
      );
      let body: unknown = result.code === "OK" ? (result.result ?? null) : null;
      if (
        result.code === "OK" &&
        (request.operation === "browser_screenshot" || request.operation === "browser_pdf")
      )
        body = { outputs: this.outputs.descriptors(record.handle, request.id) };
      if (result.retirement !== undefined) {
        void this.retire(record);
        body = { retirement: result.retirement };
      }
      return { code: result.code, outcome: result.outcome, body };
    } finally {
      record.actions.delete(request.id);
      this.inFlightBytes -= bytes;
    }
  }
  private retire(record: DispatchRecord): Promise<boolean> {
    if (record.phase === "retired") return Promise.resolve(true);
    if (record.cleanup !== null) return record.cleanup;
    record.phase = "revoked";
    this.tokens.delete(record.token);
    this.handles.delete(record.handle);
    if (record.authority !== null) this.boundary.revoke(record.authority);
    for (const action of record.actions.values()) action.abort();
    record.cleanup = (async () => {
      let confirmed = true;
      try {
        if (record.lease !== null && record.lease.status() !== "retired")
          confirmed = (await record.lease.retire("disconnect")).cleanup === "confirmed";
      } catch {
        confirmed = false;
      }
      confirmed = this.outputs.retire(record.handle) && confirmed;
      // A raced response is not work settlement. Keep exact lease + correlation custody.
      if (record.actions.size !== 0) confirmed = false;
      if (confirmed) {
        // A channel still captures this record after deletion. Latch accounting release
        // before returning so close/reconcile/stop cannot release the same bytes again.
        record.phase = "retired";
        this.records.delete(record.id);
        this.dispatchBytes -= record.bytes;
        this.correlationBytes -= record.correlationBytes;
      }
      return confirmed;
    })().finally(() => {
      record.cleanup = null;
    });
    return record.cleanup;
  }
  /** Operator-only reconciliation after a dispatcher disappeared; never grants fresh work. */
  async reconcileRetired(): Promise<{ cleanup: "confirmed" | "unresolved" }> {
    const results = await Promise.all(
      [...this.records.values()]
        .filter((record) => record.phase === "revoked")
        .map((record) => this.retire(record))
    );
    return { cleanup: results.every(Boolean) ? "confirmed" : "unresolved" };
  }
  /** Operator-only, exact owned resource stop. Controller/worker channel loss never calls this. */
  stop(stopped?: () => void): Promise<void> {
    if (this.shutdown !== null) return this.shutdown;
    if (this.lifecycle === "stopped") return Promise.resolve();
    this.lifecycle = "stopping"; // Latches admission/readiness even on cleanup failure.
    for (const channel of this.channels) channel.close();
    this.shutdown = Promise.resolve()
      .then(() => this.stopOwned(stopped))
      .catch((error: unknown) => {
        this.shutdown = null; // Retain exact resources and permit explicit cleanup retry only.
        throw error;
      });
    return this.shutdown;
  }
  private async stopOwned(stopped?: () => void): Promise<void> {
    // Startup failure is not cleanup evidence. Wait for its exact acquisition/listen
    // continuation, including one outliving a launcher timeout, before inspecting custody.
    try {
      await this.startup;
    } catch {
      // startOwned retained any unresolved owner; stop must reconcile it below.
    }
    for (const channel of this.channels) channel.close();
    const cleanup = await Promise.all(
      [...this.records.values()].map((record) => this.retire(record))
    );
    if (cleanup.some((confirmed) => !confirmed))
      throw new ProfileOwnerError("BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED");
    // Retain the authenticated management listener if exact browser stop fails, so a
    // recovered operator can retry without the launching lifecycle pipe.
    if (this.owner !== null) {
      await this.owner.stop();
      this.owner.disposeStopped();
      this.owner = null;
    }
    this.profile.close();
    this.bindings.close();
    this.lifecycle = "stopped";
    const server = this.server;
    const closed = server?.listening
      ? new Promise<void>((resolve, reject) =>
          server.close((error) =>
            error === undefined
              ? resolve()
              : reject(new ProfileOwnerError("BROWSER_HOST_CLOSE_UNCONFIRMED"))
          )
        )
      : Promise.resolve();
    // Browser exit + durable stopped state are now confirmed. Send the final management
    // reply before waiting for that very response socket to drain and close.
    stopped?.();
    await closed;
    this.server = null;
  }
}
export function browserOwnerProfileBinding(config: BrowserOwnerHostConfig) {
  validateBrowserOwnerHostConfig(config);
  return {
    settingsId: browserOwnerSettingsId(config.config),
    policySignature: networkPolicySignature(
      parseConfiguredNetworkPolicy(config.config.networkAllowlist, "owner host process policy")
    ),
  };
}
