import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, normalize, parse, sep, dirname } from "node:path";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import { OwnerSqliteDatabase } from "../../../apps/orchestration/dist/state/owner-sqlite.js";
import { resolvePennyStateRoot } from "../../../apps/orchestration/dist/state/paths.js";
import { MAX_NETWORK_POLICY_TOTAL_CHARS, MAX_NETWORK_POLICY_PATTERNS } from "./network-policy.js";
import { BrowserRoleSchema } from "./trusted-context.js";

export class ProfileOwnerError extends Error {
  constructor(readonly code: string) {
    super(
      `${code}: Persistent profile unavailable; retain state and resolve owner custody. No fallback or deletion was performed.`
    );
    this.name = "ProfileOwnerError";
  }
}
export const OwnerId = Type.String({
  minLength: 1,
  maxLength: 256,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
});
export const ProfileIdentitySchema = Type.Object(
  {
    namespace: OwnerId,
    role: BrowserRoleSchema,
    purpose: Type.Union([Type.Literal("browsing"), Type.Literal("application-test")]),
    profileId: OwnerId,
  },
  { additionalProperties: false }
);
export type ProfileIdentity = Static<typeof ProfileIdentitySchema>;
export const ProfileBindingSchema = Type.Object(
  {
    policySignature: Type.String({
      maxLength: MAX_NETWORK_POLICY_TOTAL_CHARS + MAX_NETWORK_POLICY_PATTERNS + "allow:".length,
    }),
    settingsId: OwnerId,
  },
  { additionalProperties: false }
);
export function sameProfileIdentity(left: ProfileIdentity, right: ProfileIdentity): boolean {
  return (
    left.namespace === right.namespace &&
    left.profileId === right.profileId &&
    left.purpose === right.purpose &&
    left.role.kind === right.role.kind &&
    left.role.bindingId === right.role.bindingId &&
    (left.role.kind === "primary" ||
      (right.role.kind === "catalog" && left.role.name === right.role.name))
  );
}
const PhaseSchema = Type.Union([
  Type.Literal("stopped"),
  Type.Literal("starting"),
  Type.Literal("ready"),
  Type.Literal("stopping"),
  Type.Literal("quarantined"),
]);
const ExitSchema = Type.Object(
  {
    pid: Type.Integer({ minimum: 1 }),
    exitCode: Type.Union([Type.Integer(), Type.Null()]),
    signalCode: Type.Union([Type.String({ maxLength: 32 }), Type.Null()]),
  },
  { additionalProperties: false }
);
export const OwnerRecordSchema = Type.Object(
  {
    version: Type.Literal(1),
    identity: ProfileIdentitySchema,
    directoryDevice: Type.String({ maxLength: 32 }),
    directoryInode: Type.String({ maxLength: 32 }),
    policySignature: Type.String({
      maxLength: MAX_NETWORK_POLICY_TOTAL_CHARS + MAX_NETWORK_POLICY_PATTERNS + "allow:".length,
    }),
    settingsId: OwnerId,
    phase: PhaseSchema,
    generation: OwnerId,
    serverKey: Type.String({ pattern: "^[a-f0-9]{64}$" }),
    browserVersion: Type.Union([Type.String({ maxLength: 64 }), Type.Null()]),
    exit: Type.Union([ExitSchema, Type.Null()]),
    reason: Type.Union([OwnerId, Type.Null()]),
  },
  { additionalProperties: false }
);
export type OwnerRecord = Static<typeof OwnerRecordSchema>;

/** Reject executable records even at host composition seams; JSON remains data, never a capability. */
function ownRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) return false;
  if (
    !Reflect.ownKeys(value).every(
      (key) =>
        typeof key === "string" &&
        Object.getOwnPropertyDescriptor(value, key)?.enumerable === true &&
        "value" in (Object.getOwnPropertyDescriptor(value, key) ?? {})
    )
  )
    return false;
  return true;
}
export function ownerData<T extends TSchema>(schema: T, value: unknown): value is Static<T> {
  return ownRecord(value) && Value.Check(schema, value);
}
export function profileKey(identity: unknown): string {
  if (!ownerData(ProfileIdentitySchema, identity) || !ownerData(BrowserRoleSchema, identity.role))
    throw new ProfileOwnerError("BROWSER_PROFILE_IDENTITY_INVALID");
  return createHash("sha256")
    .update(
      JSON.stringify([
        identity.namespace,
        identity.role.bindingId,
        identity.purpose,
        identity.profileId,
      ])
    )
    .digest("hex");
}
export function assertPrivateDirectory(directory: string): void {
  if (!isAbsolute(directory) || normalize(directory) !== directory)
    throw new ProfileOwnerError("BROWSER_PRIVATE_STATE_INVALID");
  let cursor = parse(directory).root;
  for (const part of directory.slice(cursor.length).split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    const stat = lstatSync(cursor);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new ProfileOwnerError("BROWSER_PRIVATE_STATE_INVALID");
  }
  const stat = lstatSync(directory);
  if (
    realpathSync(directory) !== directory ||
    (stat.mode & 0o777) !== 0o700 ||
    stat.uid !== process.getuid?.()
  )
    throw new ProfileOwnerError("BROWSER_PRIVATE_STATE_INVALID");
}
function makePrivateDirectory(directory: string): void {
  // Check existing ancestors before creation; never write through a symlink.
  const parent = dirname(directory);
  if (realpathSync(parent) !== parent) throw new ProfileOwnerError("BROWSER_PRIVATE_STATE_INVALID");
  try {
    mkdirSync(directory, { mode: 0o700 });
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== "EEXIST"
    )
      throw error;
  }
  assertPrivateDirectory(directory);
}
export interface ProfileStoreOptions {
  /** Host configuration only. Omit to use Penny's canonical state root. Never a tool/wire path. */
  readonly stateRoot?: string;
  readonly identity: ProfileIdentity;
}
/** One SQLite row is the durable launch fence. No timeout/PID probe can clear an uncertain claim. */
export class ProfileOwnerStore implements Disposable {
  readonly directory: string;
  readonly root: string;
  private readonly sql: OwnerSqliteDatabase;
  private readonly identity: ProfileIdentity;
  constructor(options: ProfileStoreOptions, mode: "provision" | "existing" = "existing") {
    const key = profileKey(options.identity);
    this.identity = structuredClone(options.identity);
    try {
      const stateRoot = options.stateRoot ?? resolvePennyStateRoot();
      // Provisioning is explicit and shallow: the configured parent must already exist.
      if (mode === "provision") makePrivateDirectory(stateRoot);
      assertPrivateDirectory(stateRoot);
      const profiles = join(stateRoot, "browser-profiles");
      if (mode === "provision") makePrivateDirectory(profiles);
      assertPrivateDirectory(profiles);
      this.root = join(profiles, key);
      if (mode === "provision") makePrivateDirectory(this.root);
      assertPrivateDirectory(this.root);
      this.directory = join(this.root, "data");
      // Existing provision records never recreate a missing data directory.
      this.sql = new OwnerSqliteDatabase({
        directory: this.root,
        databaseName: "owner.db",
        label: "Browser profile owner",
        mode,
      });
      if (mode === "provision")
        this.sql.db.exec(
          "CREATE TABLE IF NOT EXISTS profile_owner (singleton INTEGER PRIMARY KEY CHECK(singleton=1), record TEXT NOT NULL) STRICT"
        );
    } catch {
      throw new ProfileOwnerError("BROWSER_PRIVATE_STATE_INVALID");
    }
  }
  provision(policySignature: string, settingsId: string): void {
    try {
      this.sql.transaction(() => {
        const existing = this.sql.db
          .prepare("SELECT record FROM profile_owner WHERE singleton=1")
          .get();
        if (existing !== undefined) {
          const current = this.read();
          if (current.policySignature !== policySignature || current.settingsId !== settingsId)
            throw new ProfileOwnerError("BROWSER_POLICY_MISMATCH");
          return;
        }
        mkdirSync(this.directory, { mode: 0o700 });
        assertPrivateDirectory(this.directory);
        const stat = lstatSync(this.directory);
        const record: OwnerRecord = {
          version: 1,
          identity: this.identity,
          directoryDevice: String(stat.dev),
          directoryInode: String(stat.ino),
          policySignature,
          settingsId,
          phase: "stopped",
          generation: randomUUID(),
          serverKey: "0".repeat(64),
          browserVersion: null,
          exit: null,
          reason: null,
        };
        this.validate(record);
        this.sql.db.prepare("INSERT INTO profile_owner VALUES (1, ?)").run(JSON.stringify(record));
      });
    } catch (error) {
      if (error instanceof ProfileOwnerError) throw error;
      throw new ProfileOwnerError("BROWSER_PROFILE_PROVISIONING_REFUSED");
    }
  }
  private validate(value: unknown): asserts value is OwnerRecord {
    if (!ownerData(OwnerRecordSchema, value) || !sameProfileIdentity(value.identity, this.identity))
      throw new ProfileOwnerError("BROWSER_PROFILE_STATE_INVALID");
  }
  read(): OwnerRecord {
    try {
      this.sql.assertCustody();
      const row = this.sql.db.prepare("SELECT record FROM profile_owner WHERE singleton=1").get();
      if (typeof row?.record !== "string") throw new Error("Missing profile");
      const value: unknown = JSON.parse(row.record);
      this.validate(value);
      assertPrivateDirectory(this.directory);
      const stat = lstatSync(this.directory);
      if (String(stat.dev) !== value.directoryDevice || String(stat.ino) !== value.directoryInode)
        throw new Error("Directory replaced");
      return value;
    } catch {
      throw new ProfileOwnerError("BROWSER_PROFILE_STATE_INVALID");
    }
  }
  update(operation: (record: OwnerRecord) => OwnerRecord): OwnerRecord {
    try {
      return this.sql.transaction(() => {
        const value = operation(this.read());
        this.validate(value);
        this.sql.db
          .prepare("UPDATE profile_owner SET record=? WHERE singleton=1")
          .run(JSON.stringify(value));
        return value;
      });
    } catch (error) {
      if (error instanceof ProfileOwnerError) throw error;
      throw new ProfileOwnerError("BROWSER_PROFILE_STATE_INVALID");
    }
  }
  endpoint(record: OwnerRecord): string {
    // Linux sockaddr_un filesystem limit, not a worker/resource-policy guess.
    const name = createHash("sha256")
      .update(this.root + record.generation)
      .digest("hex")
      .slice(0, 32);
    const endpoint = join(dirname(this.root), `o-${name}.sock`);
    if (Buffer.byteLength(endpoint) > 107)
      throw new ProfileOwnerError("BROWSER_OWNER_ENDPOINT_TOO_LONG");
    return endpoint;
  }
  close(): void {
    this.sql.close();
  }
  [Symbol.dispose](): void {
    this.close();
  }
}
