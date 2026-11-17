import { randomBytes } from "node:crypto";
import { Type } from "typebox";
import { OwnerSqliteDatabase } from "../../../apps/orchestration/dist/state/owner-sqlite.js";
import { resolvePennyStateRoot } from "../../../apps/orchestration/dist/state/paths.js";
import { BrowserOwnerClient } from "../../../apps/orchestration/dist/browser-owner-client.js";
import { OwnerSecretSchema } from "../../../apps/orchestration/dist/browser-owner-wire.js";
import {
  BrowserOwnerHostConfigSchema,
  validateBrowserOwnerHostConfig,
  browserOwnerSettingsId,
  type BrowserOwnerHostConfig,
} from "./owner-host.js";
import { BrowserOwnerHostProcess, type BrowserOwnerLaunchOptions } from "./owner-host-launcher.js";
import {
  ProfileOwnerStore,
  ProfileOwnerError,
  OwnerId,
  ownerData,
  assertPrivateDirectory,
} from "./owner-state.js";
import {
  networkPolicySignature,
  parseConfiguredNetworkPolicy,
  effectiveBrowserPolicyBinding,
} from "./network-policy.js";
import type { BrowserConfig } from "./types.js";
import { BrowserRoleBindings } from "./owner-provisioning.js";
import { browserConfigOrigin } from "./config.js";

const RecordSchema = Type.Object(
  {
    version: Type.Literal(1),
    id: OwnerId,
    originCwd: Type.String({ minLength: 1 }),
    originEnvFile: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
    config: BrowserOwnerHostConfigSchema,
    secret: OwnerSecretSchema,
  },
  { additionalProperties: false }
);
/** Browser infrastructure custody, not workflow state, a roster, memory, or PID adoption.
 * This object deliberately has no serializable credential/settings fields. */
export class BrowserOwnerManagement implements Disposable {
  #sql: OwnerSqliteDatabase;
  #root: string;
  constructor(stateRoot = resolvePennyStateRoot(), mode: "existing" | "provision" = "existing") {
    try {
      assertPrivateDirectory(stateRoot);
      this.#root = stateRoot;
      this.#sql = new OwnerSqliteDatabase({
        directory: stateRoot,
        databaseName: "browser-hosts.db",
        label: "Browser host management",
        mode,
      });
      if (mode === "provision")
        this.#sql.db.exec(
          "CREATE TABLE IF NOT EXISTS browser_hosts (id TEXT PRIMARY KEY, record TEXT NOT NULL) STRICT"
        );
    } catch {
      throw new ProfileOwnerError("BROWSER_MANAGEMENT_UNAVAILABLE");
    }
  }
  /** Explicit operator provisioning AFTER role + profile provisioning; never extension-load work. */
  provision(id: string, config: BrowserOwnerHostConfig, originCwd: string): void {
    validateBrowserOwnerHostConfig(config);
    const origin = this.origin(originCwd);
    const record = {
      version: 1,
      id,
      originCwd: origin.cwd,
      originEnvFile: origin.envFile,
      config,
      secret: randomBytes(32).toString("hex"),
    };
    if (!ownerData(RecordSchema, record) || config.stateRoot !== this.#root)
      throw new ProfileOwnerError("BROWSER_MANAGEMENT_CONFIG_INVALID");
    using roles = new BrowserRoleBindings({
      stateRoot: this.#root,
      namespace: config.identity.namespace,
      catalogCwd: config.catalogCwd,
      primaryTools: config.primaryTools,
    });
    roles.resolve(config.identity.role);
    using profile = new ProfileOwnerStore({ stateRoot: this.#root, identity: config.identity });
    const binding = profile.read();
    if (
      binding.settingsId !== browserOwnerSettingsId(config.config) ||
      binding.policySignature !== this.policy(config.config)
    )
      throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
    this.#sql.transaction(() => {
      const existing = this.#sql.db.prepare("SELECT record FROM browser_hosts WHERE id=?").get(id);
      if (existing !== undefined) {
        const old = this.read(id);
        if (
          JSON.stringify(old.config) !== JSON.stringify(config) ||
          old.originCwd !== record.originCwd ||
          old.originEnvFile !== record.originEnvFile
        )
          throw new ProfileOwnerError("BROWSER_MANAGEMENT_CONFIG_CHANGED");
        return;
      }
      this.#sql.db
        .prepare("INSERT INTO browser_hosts VALUES (?, ?)")
        .run(id, JSON.stringify(record));
    });
  }
  private origin(cwd: string) {
    try {
      return browserConfigOrigin(cwd);
    } catch {
      throw new ProfileOwnerError("BROWSER_PRIMARY_ADMISSION_DENIED");
    }
  }
  private policy(config: BrowserConfig): string {
    return networkPolicySignature(
      parseConfiguredNetworkPolicy(config.networkAllowlist, "browser management policy")
    );
  }
  private read(id: string) {
    try {
      this.#sql.assertCustody();
      const row = this.#sql.db.prepare("SELECT record FROM browser_hosts WHERE id=?").get(id);
      const value: unknown = typeof row?.record === "string" ? JSON.parse(row.record) : null;
      if (
        !ownerData(RecordSchema, value) ||
        value.id !== id ||
        value.config.stateRoot !== this.#root
      )
        throw new Error("Invalid management record");
      validateBrowserOwnerHostConfig(value.config);
      return value;
    } catch {
      throw new ProfileOwnerError("BROWSER_MANAGEMENT_UNAVAILABLE");
    }
  }
  /** Primary admission requires explicit provisioned credential custody and immutable config origin.
   * A role environment label (or its absence) is never identity proof. */
  primary(
    id: string,
    originCwd: string,
    actual: BrowserConfig
  ): {
    readonly output: BrowserOwnerHostConfig["output"];
    readonly maximum: readonly string[];
    readonly purpose: "browsing" | "application-test";
    readonly profileId: string;
  } {
    const record = this.read(id);
    const origin = this.origin(originCwd);
    if (
      record.config.identity.role.kind !== "primary" ||
      record.originCwd !== origin.cwd ||
      record.originEnvFile !== origin.envFile
    )
      throw new ProfileOwnerError("BROWSER_PRIMARY_ADMISSION_DENIED");
    if (
      browserOwnerSettingsId(record.config.config) !== browserOwnerSettingsId(actual) ||
      this.policy(record.config.config) !== this.policy(actual)
    )
      throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
    return {
      output: { ...record.config.output },
      maximum: [...record.config.primaryTools],
      purpose: record.config.identity.purpose,
      profileId: record.config.identity.profileId,
    };
  }
  /** Admit an explicit PRIMARY test pairing without transferring namespace or identity. */
  primaryTest(ordinaryId: string, testId: string, originCwd: string, actual: BrowserConfig) {
    const ordinary = this.primary(ordinaryId, originCwd, actual);
    const test = this.primary(testId, originCwd, actual);
    const left = this.read(ordinaryId).config;
    const right = this.read(testId).config;
    if (
      ordinary.purpose !== "browsing" ||
      test.purpose !== "application-test" ||
      left.identity.namespace !== right.identity.namespace ||
      left.identity.role.bindingId !== right.identity.role.bindingId ||
      left.catalogCwd !== right.catalogCwd
    )
      throw new ProfileOwnerError("BROWSER_PROFILE_FOREIGN");
    return test;
  }
  /** Resolve only an already provisioned own-role profile under this admitted PRIMARY anchor.
   * No default profile-name guess, provisioning, host start, or cross-origin search. */
  catalog(
    primaryId: string,
    originCwd: string,
    actual: BrowserConfig,
    name: string,
    tools: readonly string[],
    purpose: "browsing" | "application-test",
    catalogFile: string,
    registered = false
  ) {
    if (this.primary(primaryId, originCwd, actual).purpose !== "browsing")
      throw new ProfileOwnerError("BROWSER_PROFILE_PURPOSE");
    const anchor = this.read(primaryId);
    using roles = new BrowserRoleBindings({
      stateRoot: this.#root,
      namespace: anchor.config.identity.namespace,
      catalogCwd: anchor.config.catalogCwd,
      primaryTools: anchor.config.primaryTools,
    });
    const selected = roles.lookup({ kind: "catalog", name }, catalogFile);
    if (
      (!registered && selected.tools.length !== tools.length) ||
      new Set(tools).size !== tools.length ||
      (registered
        ? tools.some((tool) => !selected.tools.includes(tool))
        : selected.tools.some((tool) => !tools.includes(tool)))
    )
      throw new ProfileOwnerError("BROWSER_OPERATION_DENIED");
    this.#sql.assertCustody();
    const effective = effectiveBrowserPolicyBinding(
      parseConfiguredNetworkPolicy(actual.networkAllowlist),
      "catalog-lookup"
    ).policy;
    if (registered && effective.mode === "deny-all")
      throw new ProfileOwnerError("BROWSER_PERSISTENT_DENY_ALL_UNSUPPORTED");
    const candidates = this.#sql.db
      .prepare("SELECT id FROM browser_hosts")
      .all()
      .flatMap((row) => {
        if (typeof row.id !== "string")
          throw new ProfileOwnerError("BROWSER_MANAGEMENT_UNAVAILABLE");
        const record = this.read(row.id);
        const identity = record.config.identity;
        return identity.namespace === anchor.config.identity.namespace &&
          identity.role.kind === "catalog" &&
          identity.role.name === name &&
          identity.role.bindingId === selected.role.bindingId &&
          identity.purpose === purpose &&
          record.config.catalogCwd === anchor.config.catalogCwd &&
          record.originCwd === anchor.originCwd &&
          record.originEnvFile === anchor.originEnvFile
          ? [{ id: row.id, record }]
          : [];
      });
    const compatible = registered
      ? candidates.filter(
          ({ record }) =>
            browserOwnerSettingsId(record.config.config) === browserOwnerSettingsId(actual) &&
            this.policy(record.config.config) === networkPolicySignature(effective)
        )
      : candidates;
    if (registered && candidates.length > 0 && compatible.length === 0)
      throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
    if (compatible.length !== 1)
      throw new ProfileOwnerError(
        compatible.length === 0 ? "BROWSER_ROLE_PROFILE_MISSING" : "BROWSER_ROLE_PROFILE_AMBIGUOUS"
      );
    const candidate = compatible[0];
    if (candidate === undefined) throw new ProfileOwnerError("BROWSER_ROLE_PROFILE_MISSING");
    if (
      browserOwnerSettingsId(candidate.record.config.config) !== browserOwnerSettingsId(actual) ||
      this.policy(candidate.record.config.config) !==
        (registered ? networkPolicySignature(effective) : this.policy(actual))
    )
      throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
    return {
      id: candidate.id,
      profileId: candidate.record.config.identity.profileId,
      output: { ...candidate.record.config.output },
      channel: { ...candidate.record.config.channel },
    };
  }
  async connect(id: string): Promise<BrowserOwnerClient> {
    const record = this.read(id);
    using profile = new ProfileOwnerStore({
      stateRoot: this.#root,
      identity: record.config.identity,
    });
    const state = profile.read();
    // A durable phase is a fence, not liveness. Authenticate at this exact generation endpoint.
    if (state.phase === "stopped") throw new ProfileOwnerError("BROWSER_HOST_NOT_READY");
    try {
      return await BrowserOwnerClient.connect(
        {
          version: 1,
          endpoint: profile.endpoint(state),
          token: record.secret,
          policy: record.config.channel,
        },
        "controller"
      );
    } catch {
      throw new ProfileOwnerError("BROWSER_HOST_CUSTODY_UNRESOLVED");
    }
  }
  /** Explicit local operator start only; never automatically called by the extension. */
  async start(
    id: string,
    runtime: Omit<BrowserOwnerLaunchOptions, "config" | "controllerSecret">
  ): Promise<void> {
    const record = this.read(id);
    using profile = new ProfileOwnerStore({
      stateRoot: this.#root,
      identity: record.config.identity,
    });
    if (profile.read().phase !== "stopped")
      throw new ProfileOwnerError("BROWSER_HOST_CUSTODY_RETAINED");
    const host = await BrowserOwnerHostProcess.launch({
      ...runtime,
      config: record.config,
      controllerSecret: record.secret,
    });
    host.disconnect();
  }
  private stopped(id: string): boolean {
    const record = this.read(id);
    using profile = new ProfileOwnerStore({
      stateRoot: this.#root,
      identity: record.config.identity,
    });
    return profile.read().phase === "stopped";
  }
  async status(id: string): Promise<unknown> {
    if (this.stopped(id)) return { code: "BROWSER_HOST_STOPPED", live: false };
    const controller = await this.connect(id);
    try {
      return await controller.request({ command: "status" });
    } finally {
      controller.close();
    }
  }
  async reconcile(id: string): Promise<unknown> {
    const controller = await this.connect(id);
    try {
      return await controller.request({ command: "reconcile-host" });
    } finally {
      controller.close();
    }
  }
  /** Browser-wide stop is ONLY this explicit operator operation, never caller shutdown. */
  async stop(id: string): Promise<void> {
    if (this.stopped(id)) return;
    const controller = await this.connect(id);
    try {
      const result = await controller.request({ command: "stop-host" });
      if (result.code !== "OK") throw new ProfileOwnerError("BROWSER_HOST_STOP_UNCONFIRMED");
    } finally {
      controller.close();
    }
  }
  close(): void {
    this.#sql.close();
  }
  [Symbol.dispose](): void {
    this.close();
  }
  toJSON(): object {
    return { boundary: "private-browser-management" };
  }
}
