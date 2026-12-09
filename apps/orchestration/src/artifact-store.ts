import { assertSupportedSqliteVersion } from "./state/sqlite-runtime.js";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { canonicalJson, sha256 } from "./canonical-json.js";
import {
  ArtifactRefSchema,
  OutputArtifactMetadataSchema,
  type ArtifactRef,
  type CurrentArtifactRef,
  type OutputArtifactMetadata,
  validateContract,
} from "./contracts.js";
import {
  assertOwnerDirectory,
  assertOwnerFile,
  fsyncDirectory,
  pathExistsNoFollow,
} from "./state/custody.js";
import { PENNY_STATE_LAYOUT_VERSION, PROJECT_ID_PATTERN } from "./state/paths.js";
import {
  acquireCanonicalStoreAccess,
  assertProjectMaintenanceLease,
} from "./state/project-maintenance.js";
import { beginColdSqliteCutover, finishColdSqliteCutover } from "./state/sqlite-cutover.js";
import {
  assertSqliteHealthy,
  openReadOnlySqliteDatabase,
  SqliteHealthError,
} from "./state/sqlite-health.js";

export interface PersistArtifactInput {
  readonly metadata: OutputArtifactMetadata;
  readonly content: string | Uint8Array;
}

export interface ArtifactReader {
  refById(artifactId: string): ArtifactRef | undefined;
  readById(artifactId: string): Buffer;
}

export interface ArtifactRevisionLookup {
  lastVersion(
    runId: string,
    phase: string,
    branchId: string | null,
    kind: string,
    operationId: string
  ): number;
  refFor(
    runId: string,
    phase: string,
    branchId: string | null,
    kind: string,
    operationId: string,
    version: number
  ): ArtifactRef | null;
}

export interface ArtifactHostStore extends ArtifactReader, ArtifactRevisionLookup {
  persist(input: PersistArtifactInput): CurrentArtifactRef;
  select(ref: ArtifactRef): void;
  metadata(ref: ArtifactRef): OutputArtifactMetadata;
  /** Host-only opt-in; retained markers require re-binding after every store reopen. */
  writeAdmissionPartition?(): string;
  /** Read-only correspondence evidence; never adopts or reconstructs a missing guard. */
  writeAdmissionSnapshot?(
    legacyKinds?: readonly string[]
  ): readonly ArtifactWriteAdmissionSnapshot[];
  requireRunWriteAdmission?(runId: string): void;
  bindRunWriteAdmission?(
    runId: string,
    binding: string,
    admit: (ref: CurrentArtifactRef) => void
  ): void;
}

export interface ArtifactWriteAdmissionSnapshot {
  readonly run_id: string;
  readonly marker: CurrentArtifactRef | null;
  readonly objects: readonly CurrentArtifactRef[];
}

/** Body-free inventory over one verified, read-only manifest snapshot. */
export interface ArtifactCleanupManifestGroup {
  readonly runId: string;
  readonly digest: string;
  readonly bytes: number;
  readonly refs: number;
}

export interface ArtifactCleanupProtection {
  readonly protected_refs: number;
  readonly protected_digests: number;
  readonly protected_manifest_bytes: number;
  readonly unresolved_refs: number;
  readonly coverage_limited: boolean;
}

// Bound the read-only graph walk independently of the aggregate manifest scan.
const PROTECTION_EDGE_SCAN_LIMIT = 200_000;
const PI_RECOVERY_HOLD_RUN = "state:pi-recovery-holds";
const PI_RECOVERY_HOLD_KIND = "pi-recovery-hold";
const PI_RECOVERY_HOLD_CONTENT = '{"schema_version":1}';
// Handoff indexes are structured recovery input, not arbitrary prose. Bound indexing
// work independently from the body of the underlying artifact being recovered.
const PI_RECOVERY_INDEX_MAX_BYTES = 8 * 1024 * 1024;
const PI_RECOVERY_EDGE_LIMIT = 10_000;

export interface PiArtifactRecoveryRef {
  readonly artifact_id: string;
  readonly digest: string;
}

type CurrentOutputArtifactMetadata = Extract<OutputArtifactMetadata, { schema_version: 2 }>;

interface ArtifactRow {
  readonly artifact_id: string;
  readonly ref_json: string;
  readonly metadata_json: string;
}

interface ArtifactRefProjection {
  readonly artifact_id: string;
  readonly run_id: string;
  readonly phase: string;
  readonly branch_key: string;
  readonly kind: string;
  readonly operation_id: string;
  readonly version: number;
  readonly producer: string;
  readonly content_digest: string;
  readonly byte_length: number;
  readonly store_ref: string;
  readonly ref_json: string;
}

interface SqliteModule {
  readonly DatabaseSync: typeof import("node:sqlite").DatabaseSync;
}

const ARTIFACT_ID_PATTERN = /^art_[a-f0-9]{64}$/;
export const ARTIFACT_MANIFEST_SCHEMA_VERSION = 1 as const;
const CURRENT_MANIFEST_NAME = "manifest.db";
const RETIREMENT_MANIFEST_VERSION = 2;
const RETIREMENT_TABLE = "locked_artifacts";
const RETIREMENT_BATCH = 32;
const EXPIRATION_BATCH = 512;
const DIGEST_PATTERN = /^[a-f0-9]{64}$/u;
// Read conservatively before commit; this also bounds synchronous checksum work per pass.
const RETIREMENT_VERIFY_BYTES = 64 * 1024 * 1024;
const RETIREMENT_DDL = `
  CREATE TABLE artifact_release (
    artifact_id TEXT PRIMARY KEY NOT NULL REFERENCES locked_artifacts(artifact_id),
    status TEXT NOT NULL CHECK(status IN ('enrolled', 'released', 'pending', 'complete')),
    released_digest TEXT CHECK(released_digest IS NULL OR
      (length(released_digest) = 64 AND released_digest NOT GLOB '*[^0-9a-f]*')),
    released_at TEXT,
    CHECK((status = 'enrolled' AND released_digest IS NULL AND released_at IS NULL) OR
      (status <> 'enrolled' AND released_digest IS NOT NULL AND released_at IS NOT NULL))
  ) STRICT;
  CREATE INDEX artifact_release_status ON artifact_release(status, artifact_id);
  CREATE INDEX locked_artifacts_digest ON locked_artifacts(content_digest);
  CREATE TRIGGER artifact_retirement_enroll AFTER INSERT ON locked_artifacts BEGIN
    INSERT INTO artifact_release(artifact_id, status) VALUES(NEW.artifact_id, 'enrolled');
  END;
`;

export class ArtifactExpiredError extends Error {
  readonly code = "ARTIFACT_EXPIRED";
  constructor() {
    super("The exact artifact reference was deliberately retired.");
    this.name = "ArtifactExpiredError";
  }
}

interface RetirementRoots {
  readonly refs: Iterable<string | ArtifactRef>;
  readonly runIds: Iterable<string>;
}

interface RunArtifactExpirationScope extends RetirementRoots {
  /** Only validated terminal runs; map values are exact writes or conservative settlement bounds. */
  readonly candidates: ReadonlyMap<string, string>;
  readonly witnessedRunIds: ReadonlySet<string>;
  readonly individualRuns: ReadonlySet<string>;
}

export interface RunArtifactExpirationResult {
  readonly eligible_refs: number;
  readonly unclassified_refs: number;
  readonly batch_refs: number;
  readonly reclaimable_content_bytes: number;
  readonly retired_refs: number;
  readonly reclaimed_objects: number;
  readonly reclaimed_content_bytes: number;
}

/** Only shared-lock holders write here; neither exact reader nor legacy writers use it. */
export const ARTIFACT_WRITE_STAGING_DIRECTORY = ".penny-locked-writes-v1";
const REQUIRED_MANIFEST_TABLES = ["artifacts", "artifact_selections", "store_metadata"] as const;
const REQUIRED_MANIFEST_COLUMNS = {
  artifacts: [
    "artifact_id",
    "run_id",
    "phase",
    "branch_key",
    "kind",
    "operation_id",
    "version",
    "producer",
    "content_digest",
    "byte_length",
    "store_ref",
    "metadata_json",
    "ref_json",
    "created_at",
  ],
  artifact_selections: [
    "run_id",
    "phase",
    "branch_key",
    "kind",
    "artifact_id",
    "version",
    "selected_at",
  ],
  store_metadata: ["singleton", "project_id", "state_layout_version", "created_at"],
} as const;
const REQUIRED_MANIFEST_TRIGGERS = ["artifacts_no_delete", "artifacts_no_update"] as const;

type ArtifactStoreOpenMode = "provision" | "existing" | "verify" | "retirement" | "cutover";

export interface ArtifactStoreOptions {
  readonly projectId?: string;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSqliteModule(value: object | undefined): value is SqliteModule {
  return value !== undefined && "DatabaseSync" in value && typeof value.DatabaseSync === "function";
}

function sqliteModule(): SqliteModule {
  assertSupportedSqliteVersion(process.versions.sqlite);
  const module = process.getBuiltinModule("node:" + "sqlite");
  if (!isSqliteModule(module)) {
    throw new Error("Node.js runtime does not provide node:sqlite");
  }
  return module;
}

function sqliteRow(value: unknown, label: string): Record<string, unknown> {
  if (!isUnknownRecord(value)) throw new Error(`${label} is missing or is not a SQLite row`);
  return value;
}

function sqliteText(row: Record<string, unknown>, field: string, label: string): string {
  const value = row[field];
  if (typeof value !== "string") throw new Error(`${label}.${field} is not text`);
  return value;
}

function sqliteInteger(row: Record<string, unknown>, field: string, label: string): number {
  const value = row[field];
  if (typeof value !== "number" && typeof value !== "bigint") {
    throw new Error(`${label}.${field} is not an integer`);
  }
  const integer = Number(value);
  if (!Number.isSafeInteger(integer)) throw new Error(`${label}.${field} is not a safe integer`);
  return integer;
}

function artifactRefProjection(value: unknown, label: string): ArtifactRefProjection {
  const row = sqliteRow(value, label);
  return {
    artifact_id: sqliteText(row, "artifact_id", label),
    run_id: sqliteText(row, "run_id", label),
    phase: sqliteText(row, "phase", label),
    branch_key: sqliteText(row, "branch_key", label),
    kind: sqliteText(row, "kind", label),
    operation_id: sqliteText(row, "operation_id", label),
    version: sqliteInteger(row, "version", label),
    producer: sqliteText(row, "producer", label),
    content_digest: sqliteText(row, "content_digest", label),
    byte_length: sqliteInteger(row, "byte_length", label),
    store_ref: sqliteText(row, "store_ref", label),
    ref_json: sqliteText(row, "ref_json", label),
  };
}

function artifactRow(value: unknown, label: string): ArtifactRow | undefined {
  if (value === undefined) return undefined;
  const row = sqliteRow(value, label);
  return {
    artifact_id: sqliteText(row, "artifact_id", label),
    ref_json: sqliteText(row, "ref_json", label),
    metadata_json: sqliteText(row, "metadata_json", label),
  };
}

function optionalSqliteText(value: unknown, field: string, label: string): string | undefined {
  if (value === undefined) return undefined;
  return sqliteText(sqliteRow(value, label), field, label);
}

function artifactIdFor(metadata: {
  run_id: string;
  phase: string;
  branch_id: string | null;
  kind: string;
  operation_id: string;
  version: number;
}): string {
  const identity = {
    branch_id: metadata.branch_id,
    kind: metadata.kind,
    operation_id: metadata.operation_id,
    phase: metadata.phase,
    run_id: metadata.run_id,
    version: metadata.version,
  };
  return `art_${sha256(canonicalJson(identity))}`;
}

function branchKey(branchId: string | null): string {
  return branchId ?? "";
}

function isWithinRoot(root: string, candidate: string): boolean {
  const relativePath = path.relative(root, candidate);
  return (
    relativePath !== ".." &&
    !relativePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativePath)
  );
}

function errorHasCode(error: unknown, code: string): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code === code
  );
}

function provisionOwnerDirectory(directory: string): void {
  if (pathExistsNoFollow(directory)) {
    assertOwnerOnly(directory, "directory");
    return;
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  assertOwnerOnly(directory, "directory");
}

function assertOwnerOnly(candidate: string, type: "file" | "directory"): void {
  const stats = lstatSync(candidate);
  if (stats.isSymbolicLink()) {
    throw new Error(`artifact ${type} must not be a symbolic link`);
  }
  if ((type === "file" && !stats.isFile()) || (type === "directory" && !stats.isDirectory())) {
    throw new Error(`artifact path '${candidate}' has the wrong type`);
  }
  if ((stats.mode & 0o077) !== 0) {
    throw new Error(`artifact path '${candidate}' must be owner-only`);
  }
  if (typeof process.getuid === "function" && stats.uid !== process.getuid()) {
    throw new Error(`artifact path '${candidate}' has the wrong owner`);
  }
}

/** Validate one canonical schema-v2 artifact communication address. */
export function currentArtifactRef(value: unknown, label = "artifact ref"): CurrentArtifactRef {
  const ref = validateContract(ArtifactRefSchema, value, label);
  const normalized: CurrentArtifactRef = {
    schema_version: 2,
    artifact_id: ref.artifact_id,
    run_id: ref.run_id,
    phase: ref.phase,
    branch_id: ref.branch_id,
    kind: ref.kind,
    operation_id: ref.operation_id,
    version: ref.version,
    producer: ref.producer,
    media_type: ref.media_type,
    ...(ref.content_schema === undefined ? {} : { content_schema: ref.content_schema }),
    byte_length: ref.byte_length,
    content_digest: ref.content_digest,
    store_ref: ref.store_ref,
  };
  if (normalized.artifact_id !== artifactIdFor(normalized)) {
    throw new Error(`${label}.artifact_id does not match its canonical identity`);
  }
  if (normalized.store_ref !== `artifact://sha256/${normalized.content_digest}`) {
    throw new Error(`${label}.store_ref does not match content_digest`);
  }
  return normalized;
}

/** Validate canonical schema-v2 output metadata. */
export function currentOutputArtifactMetadata(value: unknown): CurrentOutputArtifactMetadata {
  const metadata = validateContract(
    OutputArtifactMetadataSchema,
    value,
    "output artifact metadata"
  );
  const parentRef = metadata.parent_ref === null ? null : currentArtifactRef(metadata.parent_ref);
  const domainRevisionParentRef =
    metadata.domain_revision_parent_ref === undefined
      ? undefined
      : metadata.domain_revision_parent_ref === null
        ? null
        : currentArtifactRef(metadata.domain_revision_parent_ref);
  const upstreamRefs = metadata.upstream_refs.map((ref) => currentArtifactRef(ref));
  const normalized: CurrentOutputArtifactMetadata = {
    schema_version: 2,
    run_id: metadata.run_id,
    phase: metadata.phase,
    branch_id: metadata.branch_id,
    kind: metadata.kind,
    operation_id: metadata.operation_id,
    version: metadata.version,
    producer: metadata.producer,
    media_type: metadata.media_type,
    ...(metadata.content_schema === undefined ? {} : { content_schema: metadata.content_schema }),
    parent_ref: parentRef,
    ...(domainRevisionParentRef === undefined
      ? {}
      : { domain_revision_parent_ref: domainRevisionParentRef }),
    upstream_refs: upstreamRefs,
  };
  if ((normalized.version === 1) !== (normalized.parent_ref === null)) {
    throw new Error("output artifact parent_ref does not match its version");
  }
  if (normalized.parent_ref !== null) {
    const parent = normalized.parent_ref;
    if (
      parent.run_id !== normalized.run_id ||
      parent.phase !== normalized.phase ||
      parent.branch_id !== normalized.branch_id ||
      parent.kind !== normalized.kind ||
      parent.operation_id !== normalized.operation_id ||
      parent.version !== normalized.version - 1 ||
      canonicalJson(parent.content_schema ?? null) !==
        canonicalJson(normalized.content_schema ?? null)
    ) {
      throw new Error("output artifact parent_ref is not the preceding revision");
    }
  }
  const ids = upstreamRefs.map((ref) => ref.artifact_id);
  if (new Set(ids).size !== ids.length) {
    throw new Error("output artifact upstream_refs contains duplicates");
  }
  if (
    domainRevisionParentRef !== undefined &&
    domainRevisionParentRef !== null &&
    !ids.includes(domainRevisionParentRef.artifact_id)
  ) {
    throw new Error("output artifact domain revision parent is not an upstream ref");
  }
  return normalized;
}

interface ArtifactPreview {
  readonly metadata: CurrentOutputArtifactMetadata;
  readonly bytes: Buffer;
  readonly ref: CurrentArtifactRef;
}

function previewArtifactInput(input: PersistArtifactInput): ArtifactPreview {
  const metadata = currentOutputArtifactMetadata(input.metadata);
  const bytes =
    typeof input.content === "string"
      ? Buffer.from(input.content, "utf8")
      : Buffer.from(input.content);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const ref = currentArtifactRef(
    {
      schema_version: 2,
      artifact_id: artifactIdFor(metadata),
      run_id: metadata.run_id,
      phase: metadata.phase,
      branch_id: metadata.branch_id,
      kind: metadata.kind,
      operation_id: metadata.operation_id,
      version: metadata.version,
      producer: metadata.producer,
      media_type: metadata.media_type,
      ...(metadata.content_schema === undefined ? {} : { content_schema: metadata.content_schema }),
      byte_length: bytes.length,
      content_digest: digest,
      store_ref: `artifact://sha256/${digest}`,
    },
    "previewed artifact ref"
  );
  return { metadata, bytes, ref };
}

/**
 * Plan one immutable artifact ref using the same validation and identity implementation as persist().
 * This performs no filesystem or manifest mutation.
 */
export function previewArtifactRef(input: PersistArtifactInput): CurrentArtifactRef {
  return previewArtifactInput(input).ref;
}

export class ArtifactStore implements Disposable {
  readonly root: string;
  private readonly db: DatabaseSync;
  private readonly resources: DisposableStack;
  private readonly hasCanonicalAccess: boolean;
  private readonly artifactTable: "artifacts" | typeof RETIREMENT_TABLE;
  private readonly maintenanceLease: Disposable | undefined;
  private readonly requiredWriteAdmissions = new Set<string>();
  private readonly writeAdmissions = new Map<
    string,
    { binding: string; admit: (ref: CurrentArtifactRef) => void }
  >();

  /** Explicit setup/migration path. Ordinary runtime must use openExisting(). */
  static provision(root: string, options: ArtifactStoreOptions = {}): ArtifactStore {
    return new ArtifactStore(root, options, "provision");
  }

  /** Open one complete canonical manifest without creating, repairing, or migrating it. */
  static openExisting(root: string, options: Required<ArtifactStoreOptions>): ArtifactStore {
    return new ArtifactStore(root, options, "existing");
  }

  /** Readiness probe for state administration. It never opens the manifest writable. */
  static verifyExisting(root: string, options: Required<ArtifactStoreOptions>): void {
    using _store = new ArtifactStore(root, options, "verify");
  }

  /** Commit the fencing schema while a cold SQLite lease excludes even legacy clients. */
  static cutoverRetirement(
    root: string,
    projectId: string,
    lease: Disposable,
    fenceControl: () => void
  ): boolean {
    using store = new ArtifactStore(root, { projectId }, "cutover", lease);
    const changed = store.artifactTable === "artifacts";
    if (changed) {
      // The old name is intentionally NOT a view: even cached v1 handles must not
      // access the manifest with old SQL after cutover.
      store.db.exec(`ALTER TABLE artifacts RENAME TO ${RETIREMENT_TABLE};
        ${RETIREMENT_DDL}
        PRAGMA user_version=${RETIREMENT_MANIFEST_VERSION};`);
      store.assertRetirementSchema();
    }
    fenceControl();
    store.db.exec("COMMIT");
    return changed;
  }

  static withRetirement<T>(
    root: string,
    projectId: string,
    lease: Disposable,
    operation: (store: ArtifactStore) => T
  ): T {
    using store = new ArtifactStore(root, { projectId }, "retirement", lease);
    store.requireRetirementLease();
    return operation(store);
  }

  private requireRetirementLease(): void {
    if (this.maintenanceLease === undefined || this.artifactTable !== RETIREMENT_TABLE) {
      throw new Error(
        "published artifact retirement requires the exclusive lock and completed manifest cutover"
      );
    }
    assertProjectMaintenanceLease(this.maintenanceLease, this.root, "artifacts");
  }

  private manifestVersion(): number {
    const row = sqliteRow(
      this.db.prepare("PRAGMA user_version").get(),
      "artifact manifest user_version"
    );
    return sqliteInteger(row, "user_version", "artifact manifest user_version");
  }

  private assertRetirementSchema(): void {
    const incompatible = this.db
      .prepare("SELECT 1 FROM sqlite_schema WHERE lower(name) = 'artifacts'")
      .get();
    if (incompatible !== undefined)
      throw new Error("legacy artifact manifest name is still reachable");
    for (const sql of RETIREMENT_DDL.trim().split(/\n {2}(?=CREATE )/u)) {
      const name = /^CREATE (?:TABLE|INDEX|TRIGGER) (\w+)/u.exec(sql)?.[1];
      if (name === undefined) throw new Error("invalid canonical retirement schema definition");
      const definition = this.db.prepare("SELECT sql FROM sqlite_schema WHERE name = ?").get(name);
      const canonical = (value: string) => value.trim().replace(/;$/u, "").replace(/\s+/gu, " ");
      if (typeof definition?.sql !== "string" || canonical(definition.sql) !== canonical(sql)) {
        throw new Error("artifact retirement schema differs from its canonical definition");
      }
    }
  }

  private liveRows(): string {
    return this.artifactTable === RETIREMENT_TABLE ? `WHERE ${this.liveCondition()}` : "";
  }

  private livePredicate(): string {
    return this.artifactTable === RETIREMENT_TABLE ? `AND ${this.liveCondition()}` : "";
  }

  private liveCondition(): string {
    return `NOT EXISTS (SELECT 1 FROM artifact_release r WHERE r.artifact_id = ${this.artifactTable}.artifact_id AND r.status IN ('pending','complete'))`;
  }

  private assertNotExpired(id: string): void {
    if (
      this.artifactTable === RETIREMENT_TABLE &&
      this.db
        .prepare(
          "SELECT 1 FROM artifact_release WHERE artifact_id = ? AND status IN ('pending','complete')"
        )
        .get(id) !== undefined
    )
      throw new ArtifactExpiredError();
  }

  private retirementBlockers(roots: RetirementRoots, ids: ReadonlySet<string>): Set<string> {
    const blocked = new Set<string>();
    const seen = new Set<string>();
    const coverage = this.cleanupProtection(roots.refs, roots.runIds, seen);
    if (coverage.unresolved_refs !== 0 || coverage.coverage_limited) {
      throw new Error("cannot retire artifacts with unresolved or incomplete recovery roots");
    }
    for (const id of ids) if (seen.has(id)) blocked.add(id);
    for (const row of this.db.prepare("SELECT artifact_id FROM artifact_selections").iterate()) {
      const id = sqliteText(row, "artifact_id", "artifact selection");
      if (ids.has(id)) blocked.add(id);
    }
    // Every *live* immutable artifact is an independent inbound-lineage source,
    // not only selected outputs. A same-batch descendant protects its ancestors
    // until the next pass. A malformed or truncated scan authorizes nothing.
    let scanned = 0;
    for (const row of this.db
      .prepare(`SELECT artifact_id FROM ${RETIREMENT_TABLE} ${this.liveRows()}`)
      .iterate()) {
      if (++scanned > PROTECTION_EDGE_SCAN_LIMIT)
        throw new Error("artifact lineage scan limit exceeded");
      const ref = this.refById(sqliteText(row, "artifact_id", "live artifact"));
      if (ref === undefined) throw new Error("live artifact is absent from the manifest");
      const metadata = this.metadata(ref);
      if (artifactIdFor(metadata) !== ref.artifact_id)
        throw new Error("live artifact lineage identity differs");
      for (const target of [metadata.parent_ref, ...metadata.upstream_refs]) {
        if (++scanned > PROTECTION_EDGE_SCAN_LIMIT)
          throw new Error("artifact lineage scan limit exceeded");
        if (target !== null && ids.has(target.artifact_id)) blocked.add(target.artifact_id);
      }
    }
    return blocked;
  }

  /** The canonical local state owner attests release of all obligations for this exact ID/digest. */
  recordExactRelease(id: string, digest: string, roots: RetirementRoots): boolean {
    this.requireRetirementLease();
    if (!ARTIFACT_ID_PATTERN.test(id) || !DIGEST_PATTERN.test(digest))
      throw new Error("exact release requires a canonical artifact ID and digest");
    const ref = this.refById(id);
    if (ref === undefined || ref.content_digest !== digest)
      throw new Error("release does not match the exact manifest ID and digest");
    const release = this.db
      .prepare("SELECT status, released_digest FROM artifact_release WHERE artifact_id = ?")
      .get(id);
    if (release === undefined)
      throw new Error("pre-cutover artifacts are not eligible for retirement");
    if (this.retirementBlockers(roots, new Set([id])).has(id))
      throw new Error("artifact is protected and cannot be released");
    if (ref.byte_length > RETIREMENT_VERIFY_BYTES)
      throw new Error("artifact exceeds the first rollout verification budget");
    this.verifyRetirementObject(digest, ref.byte_length, false);
    if (release.status === "released" && release.released_digest === digest) return false;
    const result = this.db
      .prepare(
        `UPDATE artifact_release SET status='released', released_digest=?, released_at=?
      WHERE artifact_id=? AND status='enrolled'`
      )
      .run(digest, new Date().toISOString(), id);
    if (Number(result.changes) !== 1)
      throw new Error("artifact release did not match an enrolled artifact");
    return true;
  }

  /** Commit logical retirement first, then recheck the live digest census before each unlink. */
  applyExactReleases(loadRoots: () => RetirementRoots): {
    retired: number;
    reclaimed: number;
    blocked: number;
  } {
    this.requireRetirementLease();
    // Finish older journal entries first. A writer may have reused a digest since
    // interruption; retry always repeats the last-live-reference test.
    const older = this.reclaimPending();
    if (older.processed !== 0) return { retired: 0, reclaimed: older.reclaimed, blocked: 0 };
    const candidates = this.db
      .prepare(
        "SELECT artifact_id, released_digest FROM artifact_release WHERE status='released' ORDER BY artifact_id LIMIT ?"
      )
      .all(RETIREMENT_BATCH);
    if (candidates.length === 0) return { retired: 0, reclaimed: 0, blocked: 0 };
    const ids = new Set(
      candidates.map((row) => sqliteText(row, "artifact_id", "artifact release"))
    );
    const blocked = this.retirementBlockers(loadRoots(), ids);
    const retiring: string[] = [];
    let bytes = 0;
    for (const row of candidates) {
      const id = sqliteText(row, "artifact_id", "artifact release");
      if (blocked.has(id)) continue;
      const ref = this.refById(id);
      if (
        ref === undefined ||
        ref.content_digest !== sqliteText(row, "released_digest", "artifact release")
      ) {
        throw new Error("recorded release does not match its immutable manifest row");
      }
      if (ref.byte_length > RETIREMENT_VERIFY_BYTES)
        throw new Error("released artifact exceeds the verification budget");
      if (bytes + ref.byte_length > RETIREMENT_VERIFY_BYTES) break;
      bytes += ref.byte_length;
      this.verifyRetirementObject(ref.content_digest, ref.byte_length, false);
      retiring.push(id);
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const update = this.db.prepare(
        "UPDATE artifact_release SET status='pending' WHERE artifact_id=? AND status='released'"
      );
      for (const id of retiring)
        if (Number(update.run(id).changes) !== 1)
          throw new Error("artifact release changed during retirement");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    const { reclaimed } = this.reclaimPending();
    return { retired: retiring.length, reclaimed, blocked: blocked.size };
  }

  /** Plan under the same lease on both stores. Commit controls first so replay never sees expired inputs. */
  expireRunArtifacts(
    loadScope: (heldRuns: ReadonlySet<string>) => RunArtifactExpirationScope,
    observedAt: string,
    commitControl?: () => void,
    ownerReleased?: ReadonlyMap<string, string>
  ): RunArtifactExpirationResult {
    this.requireRetirementLease();
    const entries = new Map<
      string,
      { ref: CurrentArtifactRef; createdAt: string; edges: string[] }
    >();
    const inbound = new Map<string, number>();
    let scanned = 0;
    let indexBytes = 0;
    for (const row of this.db
      .prepare(
        `SELECT artifact_id, created_at FROM ${RETIREMENT_TABLE}
          ${this.liveRows()} ORDER BY artifact_id`
      )
      .iterate()) {
      if (++scanned > PROTECTION_EDGE_SCAN_LIMIT)
        throw new Error("artifact expiration scan limit exceeded");
      const id = sqliteText(row, "artifact_id", "live artifact");
      const ref = this.refById(id);
      if (ref === undefined) throw new Error("artifact expiration found an absent manifest entry");
      const metadata = this.metadata(ref);
      if (artifactIdFor(metadata) !== id)
        throw new Error("artifact expiration found inconsistent metadata");
      const edges: string[] = [];
      for (const target of [
        metadata.parent_ref,
        metadata.domain_revision_parent_ref,
        ...metadata.upstream_refs,
      ]) {
        if (target) edges.push(target.artifact_id);
      }
      if (ref.kind === "handoff-index" && ref.producer === "extension:compaction") {
        indexBytes += ref.byte_length;
        if (indexBytes > PI_RECOVERY_INDEX_MAX_BYTES)
          throw new Error("legacy Pi recovery index byte limit exceeded");
        for (const target of this.piHandoffMembers(ref)) {
          const member = this.refById(target.artifact_id);
          if (member === undefined || member.content_digest !== target.digest)
            throw new Error("legacy Pi recovery index member does not match the manifest");
          edges.push(member.artifact_id);
        }
      }
      scanned += edges.length;
      if (scanned > PROTECTION_EDGE_SCAN_LIMIT)
        throw new Error("artifact expiration scan limit exceeded");
      for (const edge of edges) inbound.set(edge, (inbound.get(edge) ?? 0) + 1);
      entries.set(id, { ref, createdAt: sqliteText(row, "created_at", "live artifact"), edges });
    }
    if (
      this.db
        .prepare(
          `SELECT 1 FROM artifact_selections s
      LEFT JOIN ${RETIREMENT_TABLE} a ON a.artifact_id=s.artifact_id
      WHERE a.artifact_id IS NULL OR s.run_id<>a.run_id OR s.phase<>a.phase OR
      s.branch_key<>a.branch_key OR s.kind<>a.kind OR s.version<>a.version LIMIT 1`
        )
        .get() !== undefined
    )
      throw new Error("artifact expiration found inconsistent selection ownership");

    // An operator-authorized cohort is exact, including any explicitly withdrawn Pi hold.
    // Missing or changed membership invalidates the request, including on a resumed pass.
    if (ownerReleased !== undefined) {
      const lookup = this.db.prepare(
        `SELECT content_digest FROM ${RETIREMENT_TABLE} WHERE artifact_id=?`
      );
      if (ownerReleased.size === 0 || ownerReleased.size > PROTECTION_EDGE_SCAN_LIMIT)
        throw new Error("invalid exact artifact release cohort size");
      for (const [id, digest] of ownerReleased) {
        if (
          !ARTIFACT_ID_PATTERN.test(id) ||
          !DIGEST_PATTERN.test(digest) ||
          lookup.get(id)?.content_digest !== digest
        )
          throw new Error("owner release cohort does not match an exact manifest ID and digest");
      }
    }
    const heldRuns = new Set<string>();
    const protectedRefs = new Set<string>();
    let scope = loadScope(heldRuns);
    const eligibleByOwner = (ref: CurrentArtifactRef, createdAt: string): boolean => {
      if (ref.byte_length > RETIREMENT_VERIFY_BYTES) return false;
      if (ownerReleased !== undefined) return ownerReleased.has(ref.artifact_id);
      const terminalAt = scope.candidates.get(ref.run_id);
      if (terminalAt === undefined || createdAt > terminalAt) return false;
      const stamp = new Date(createdAt);
      return Number.isFinite(stamp.valueOf()) && stamp.toISOString() === createdAt;
    };
    // Some roots are not in control (for example, a pin or a retained legacy artifact).
    // Promote their producer cohorts to retained and re-run until no additional run is held.
    for (;;) {
      const seen = new Set<string>();
      const protection = this.cleanupProtection(scope.refs, scope.runIds, seen, ownerReleased);
      if (protection.coverage_limited || protection.unresolved_refs !== 0)
        throw new Error("cannot expire artifacts with unresolved or incomplete recovery roots");
      for (const run of scope.runIds) heldRuns.add(run);
      const queue = [...seen];
      const push = (id: string) => {
        if (!seen.has(id) && entries.has(id)) {
          seen.add(id);
          queue.push(id);
        }
      };
      for (const { ref, createdAt } of entries.values()) {
        if (!eligibleByOwner(ref, createdAt)) push(ref.artifact_id);
      }
      for (const id of queue) {
        const entry = entries.get(id);
        if (entry === undefined)
          throw new Error("artifact expiration lost a protected manifest row");
        if (!scope.individualRuns.has(entry.ref.run_id)) heldRuns.add(entry.ref.run_id);
        for (const edge of entry.edges) push(edge);
      }
      if (
        ownerReleased !== undefined ||
        ![...scope.candidates.keys()].some((id) => heldRuns.has(id))
      ) {
        for (const id of seen) protectedRefs.add(id);
        break;
      }
      scope = loadScope(heldRuns);
    }

    const isCandidate = (entry: { ref: CurrentArtifactRef; createdAt: string }): boolean =>
      !protectedRefs.has(entry.ref.artifact_id) && eligibleByOwner(entry.ref, entry.createdAt);
    const knownRuns = new Set(scope.runIds);
    let eligible = 0;
    let unclassified = 0;
    let batchBytes = 0;
    const batch: CurrentArtifactRef[] = [];
    const frontier: string[] = [];
    const digests = new Map<string, { bytes: number; held: boolean }>();
    for (const entry of entries.values()) {
      const { ref } = entry;
      const candidate = isCandidate(entry);
      const digest = digests.get(ref.content_digest);
      if (digest !== undefined && digest.bytes !== ref.byte_length)
        throw new Error("artifact expiration found inconsistent digest lengths");
      digests.set(ref.content_digest, {
        bytes: ref.byte_length,
        held: !candidate || digest?.held === true,
      });
      if (!candidate) {
        if (
          ownerReleased !== undefined
            ? ownerReleased.has(ref.artifact_id)
            : !knownRuns.has(ref.run_id) && !scope.witnessedRunIds.has(ref.run_id)
        )
          unclassified++;
        continue;
      }
      eligible++;
      if (!inbound.has(ref.artifact_id)) frontier.push(ref.artifact_id);
    }
    // An ancestor can join the same atomic manifest batch only after every live child joins it.
    for (const id of frontier) {
      if (batch.length === EXPIRATION_BATCH) break;
      const entry = entries.get(id);
      if (entry === undefined || !isCandidate(entry)) continue;
      const { ref, edges } = entry;
      if (batchBytes + ref.byte_length > RETIREMENT_VERIFY_BYTES) continue;
      this.verifyRetirementObject(ref.content_digest, ref.byte_length, false);
      batchBytes += ref.byte_length;
      batch.push(ref);
      for (const edge of edges) {
        const count = inbound.get(edge);
        if (count === undefined || count < 1)
          throw new Error("artifact expiration lost a lineage edge");
        inbound.set(edge, count - 1);
        if (count === 1) frontier.push(edge);
      }
    }
    let reclaimable = 0;
    for (const { bytes, held } of digests.values()) if (!held) reclaimable += bytes;
    let reclaimed = { processed: 0, reclaimed: 0, reclaimedBytes: 0 };
    if (commitControl !== undefined) {
      // The terminal write for any legacy run is saved in the same commit as its eviction;
      // an interruption here leaves readable artifacts that qualify on the next pass.
      commitControl();
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const expire = this.db
          .prepare(`INSERT INTO artifact_release(artifact_id, status, released_digest, released_at)
          VALUES (?, 'pending', ?, ?) ON CONFLICT(artifact_id) DO UPDATE SET
          status='pending', released_digest=excluded.released_digest, released_at=excluded.released_at
          WHERE artifact_release.status IN ('enrolled','released')`);
        const forget = this.db.prepare("DELETE FROM artifact_selections WHERE artifact_id=?");
        for (const ref of batch) {
          if (Number(expire.run(ref.artifact_id, ref.content_digest, observedAt).changes) !== 1)
            throw new Error("run artifact changed during expiration");
          forget.run(ref.artifact_id);
        }
        this.db.exec("COMMIT");
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
      reclaimed = this.reclaimPending(EXPIRATION_BATCH);
    }
    return {
      eligible_refs: eligible,
      unclassified_refs: unclassified,
      batch_refs: batch.length,
      reclaimable_content_bytes: reclaimable,
      retired_refs: commitControl === undefined ? 0 : batch.length,
      reclaimed_objects: reclaimed.reclaimed,
      reclaimed_content_bytes: reclaimed.reclaimedBytes,
    };
  }

  private reclaimPending(limit = RETIREMENT_BATCH): {
    processed: number;
    reclaimed: number;
    reclaimedBytes: number;
  } {
    const pending = this.db
      .prepare(
        `SELECT r.artifact_id, r.released_digest, a.content_digest, a.byte_length
      FROM artifact_release r JOIN ${RETIREMENT_TABLE} a ON a.artifact_id = r.artifact_id
      WHERE r.status='pending' ORDER BY r.artifact_id LIMIT ?`
      )
      .all(limit);
    const live = this.db.prepare(
      `SELECT 1 FROM ${RETIREMENT_TABLE} WHERE content_digest=? ${this.livePredicate()} LIMIT 1`
    );
    const complete = this.db.prepare(
      "UPDATE artifact_release SET status='complete' WHERE artifact_id=? AND status='pending'"
    );
    let bytes = 0;
    let reclaimed = 0;
    let reclaimedBytes = 0;
    let processed = 0;
    for (const row of pending) {
      const label = "pending artifact retirement";
      const id = sqliteText(row, "artifact_id", label);
      const digest = sqliteText(row, "released_digest", label);
      const length = sqliteInteger(row, "byte_length", label);
      if (
        !ARTIFACT_ID_PATTERN.test(id) ||
        !DIGEST_PATTERN.test(digest) ||
        digest !== row.content_digest ||
        length < 0 ||
        length > RETIREMENT_VERIFY_BYTES
      ) {
        throw new Error("invalid pending artifact retirement identity");
      }
      if (live.get(digest) === undefined) {
        if (bytes + length > RETIREMENT_VERIFY_BYTES) break;
        bytes += length;
        const { file, exists } = this.verifyRetirementObject(digest, length, true);
        if (exists) {
          unlinkSync(file);
          reclaimed++;
          reclaimedBytes += length;
        }
        // An already-absent file can be a crash between unlink and fsync.
        fsyncDirectory(path.dirname(file));
      }
      if (Number(complete.run(id).changes) !== 1)
        throw new Error("pending retirement changed during recovery");
      processed++;
    }
    return { processed, reclaimed, reclaimedBytes };
  }

  private verifyRetirementObject(
    digest: string,
    length: number,
    allowMissing: boolean
  ): { file: string; exists: boolean } {
    if (!DIGEST_PATTERN.test(digest)) throw new Error("invalid artifact retirement digest");
    const objects = path.join(this.root, "objects");
    const sha = path.join(objects, "sha256");
    const shard = path.join(sha, digest.slice(0, 2));
    for (const dir of [this.root, objects, sha, shard])
      assertOwnerDirectory(dir, "artifact retirement directory");
    const file = path.join(shard, digest.slice(2));
    if (allowMissing && !pathExistsNoFollow(file)) return { file, exists: false };
    assertOwnerFile(file, "artifact retirement object");
    if (lstatSync(file).size !== length || sha256(readFileSync(file)) !== digest) {
      throw new Error("artifact retirement object did not match its exact bytes");
    }
    return { file, exists: true };
  }

  /** Share one verified manifest snapshot across inventory and lineage protection. */
  static inspectCleanupSnapshot<T>(
    root: string,
    options: Required<ArtifactStoreOptions>,
    inspect: (
      groups: Iterable<ArtifactCleanupManifestGroup>,
      protection: (
        roots: Iterable<string | ArtifactRef>,
        protectedRunIds: Iterable<string>
      ) => ArtifactCleanupProtection
    ) => T
  ): T {
    using store = new ArtifactStore(root, options, "verify");
    return inspect(store.cleanupManifestGroups(), (ids, runs) =>
      store.cleanupProtection(ids, runs)
    );
  }

  /** Sorted by digest so reporting counts each content object once without loading bodies. */
  private *cleanupManifestGroups(): Generator<ArtifactCleanupManifestGroup, void> {
    const rows = this.db.prepare(`
      SELECT content_digest, run_id, COUNT(*) AS refs,
        MIN(byte_length) AS min_bytes, MAX(byte_length) AS max_bytes
      FROM ${this.artifactTable} ${this.liveRows()} GROUP BY content_digest, run_id ORDER BY content_digest, run_id
    `);
    for (const row of rows.iterate()) {
      const label = "artifact cleanup manifest group";
      const digest = sqliteText(row, "content_digest", label);
      const bytes = sqliteInteger(row, "max_bytes", label);
      const refs = sqliteInteger(row, "refs", label);
      if (
        !/^[a-f0-9]{64}$/u.test(digest) ||
        bytes < 0 ||
        refs < 1 ||
        bytes !== sqliteInteger(row, "min_bytes", label)
      ) {
        throw new Error("artifact cleanup manifest contains invalid digest or length metadata");
      }
      yield { runId: sqliteText(row, "run_id", label), digest, bytes, refs };
    }
  }

  /** Verify root correspondence and transitive manifest lineage. No object reads. */
  private cleanupProtection(
    roots: Iterable<string | ArtifactRef>,
    protectedRunIds: Iterable<string>,
    seen?: Set<string>,
    withdrawnPiHolds?: ReadonlyMap<string, string>
  ): ArtifactCleanupProtection {
    const refs = new Map<string, CurrentArtifactRef | undefined>();
    const queue: CurrentArtifactRef[] = [];
    const digests = new Map<string, number>();
    const unresolved = new Set<string>();
    let edges = 0;
    const visit = (id: string, expected?: CurrentArtifactRef): boolean => {
      if (++edges > PROTECTION_EDGE_SCAN_LIMIT) return false;
      if (!refs.has(id)) {
        const ref = this.refById(id);
        refs.set(id, ref);
        if (ref !== undefined) {
          queue.push(ref);
          seen?.add(id);
        }
      }
      const ref = refs.get(id);
      if (
        ref === undefined ||
        (expected !== undefined && canonicalJson(ref) !== canonicalJson(expected))
      ) {
        unresolved.add(id);
      }
      return true;
    };
    const walk = (): boolean => {
      // These owner-written roots survive sessions, process death, and run pruning.
      // They are distinct from operator pins; operator unpin cannot release them.
      for (const row of this.db
        .prepare(
          `SELECT artifact_id FROM ${this.artifactTable} WHERE run_id = ? ${this.livePredicate()}`
        )
        .iterate(PI_RECOVERY_HOLD_RUN)) {
        const id = sqliteText(row, "artifact_id", "Pi recovery hold");
        if (!withdrawnPiHolds?.has(id) && !visit(id)) return false;
      }
      for (const root of roots) {
        if (!(typeof root === "string" ? visit(root) : visit(root.artifact_id, root))) {
          return false;
        }
      }
      const runRefs = this.db.prepare(
        `SELECT artifact_id FROM ${this.artifactTable} WHERE run_id = ? ${this.livePredicate()}`
      );
      for (const run of protectedRunIds) {
        if (++edges > PROTECTION_EDGE_SCAN_LIMIT) return false;
        for (const row of runRefs.iterate(run)) {
          if (!visit(sqliteText(row, "artifact_id", "protected run artifact"))) return false;
        }
      }
      for (const ref of queue) {
        const metadata = this.metadata(ref);
        if (
          artifactIdFor(metadata) !== ref.artifact_id ||
          metadata.producer !== ref.producer ||
          metadata.media_type !== ref.media_type ||
          canonicalJson(metadata.content_schema ?? null) !==
            canonicalJson(ref.content_schema ?? null)
        )
          throw new Error("artifact cleanup found inconsistent lineage metadata");
        if (
          metadata.parent_ref !== null &&
          !visit(metadata.parent_ref.artifact_id, metadata.parent_ref)
        )
          return false;
        if (
          metadata.domain_revision_parent_ref &&
          !visit(
            metadata.domain_revision_parent_ref.artifact_id,
            metadata.domain_revision_parent_ref
          )
        )
          return false;
        for (const upstream of metadata.upstream_refs)
          if (!visit(upstream.artifact_id, upstream)) return false;
      }
      return true;
    };
    const complete = walk();
    let bytes = 0;
    for (const { content_digest, byte_length } of queue) {
      const prior = digests.get(content_digest);
      if (prior !== undefined) {
        if (prior !== byte_length)
          throw new Error("artifact cleanup found inconsistent digest lengths");
        continue;
      }
      digests.set(content_digest, byte_length);
      bytes += byte_length;
    }
    if (!Number.isSafeInteger(bytes))
      throw new Error("artifact protection totals exceed reporting precision");
    return {
      protected_refs: queue.length,
      protected_digests: digests.size,
      protected_manifest_bytes: bytes,
      unresolved_refs: unresolved.size,
      coverage_limited: !complete,
    };
  }

  constructor(
    root: string,
    options: ArtifactStoreOptions = {},
    mode: ArtifactStoreOpenMode = "provision",
    lease?: Disposable
  ) {
    this.root = path.resolve(root);
    using resources = new DisposableStack();
    if (mode === "retirement" || mode === "cutover") {
      if (lease === undefined) throw new Error("artifact maintenance requires its exclusive lease");
      assertProjectMaintenanceLease(lease, this.root, "artifacts");
      this.maintenanceLease = lease;
      this.hasCanonicalAccess = true;
    } else {
      if (lease !== undefined) throw new Error("unexpected artifact maintenance lease");
      this.hasCanonicalAccess = resources.use(acquireCanonicalStoreAccess(this.root)) !== undefined;
    }
    const objects = path.join(this.root, "objects");
    const shaRoot = path.join(objects, "sha256");
    const manifest = path.join(this.root, CURRENT_MANIFEST_NAME);
    const manifestExists = pathExistsNoFollow(manifest);
    if (mode === "provision") {
      for (const directory of [this.root, objects, shaRoot]) {
        provisionOwnerDirectory(directory);
      }
      if (manifestExists) assertOwnerOnly(manifest, "file");
    } else {
      for (const directory of [this.root, objects, shaRoot]) {
        assertOwnerOnly(directory, "directory");
      }
      assertOwnerOnly(manifest, "file");
      if (options.projectId === undefined) {
        throw new Error("opening an existing artifact manifest requires its Penny project ID");
      }
    }
    const { DatabaseSync } = sqliteModule();
    this.db =
      mode === "verify"
        ? openReadOnlySqliteDatabase(manifest, "Penny artifact manifest", DatabaseSync)
        : new DatabaseSync(manifest);
    resources.adopt(this.db, (db) => db.close());
    if (mode !== "verify") {
      this.db.exec(
        mode === "provision"
          ? "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;"
          : "PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;"
      );
    }
    if (mode === "cutover") {
      beginColdSqliteCutover(this.db);
      resources.defer(() => finishColdSqliteCutover(this.db));
    }
    this.artifactTable =
      this.manifestVersion() === RETIREMENT_MANIFEST_VERSION ? RETIREMENT_TABLE : "artifacts";
    if (mode === "provision" && this.artifactTable === "artifacts") {
      this.provisionSchema();
      if (options.projectId !== undefined) this.ensureProjectBinding(options.projectId);
      if (!manifestExists) this.chmodManifestFiles();
    } else {
      this.assertExistingSchema(
        options.projectId,
        mode !== "existing" && mode !== "provision",
        mode === "cutover"
      );
    }
    this.resources = resources.move();
  }

  private piHandoffMembers(ref: CurrentArtifactRef): readonly PiArtifactRecoveryRef[] {
    if (ref.byte_length > PI_RECOVERY_INDEX_MAX_BYTES)
      throw new Error("Pi recovery index exceeds the supported byte bound");
    let index: unknown;
    const bytes = this.readObject(ref);
    try {
      index = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw new Error("invalid Pi recovery handoff index encoding");
    }
    if (!isUnknownRecord(index) || index.schema_version !== 1 || !Array.isArray(index.records))
      throw new Error("invalid Pi recovery handoff index");
    if (index.records.length > PI_RECOVERY_EDGE_LIMIT)
      throw new Error("Pi artifact recovery references exceed the supported bound");
    return index.records.map((entry: unknown) => {
      if (
        !isUnknownRecord(entry) ||
        typeof entry.artifact_id !== "string" ||
        typeof entry.digest !== "string"
      )
        throw new Error("invalid Pi recovery handoff member");
      return { artifact_id: entry.artifact_id, digest: entry.digest };
    });
  }

  /**
   * Bind exact references before returning a Pi result. Publication may occur after the
   * shared lock is released. Holds are never released on tool return or session shutdown.
   */
  retainForPiRecovery(roots: readonly PiArtifactRecoveryRef[]): void {
    if (roots.length > PI_RECOVERY_EDGE_LIMIT)
      throw new Error("Pi artifact recovery references exceed the supported bound");
    const verified = new Map<string, CurrentArtifactRef>();
    const pending = [...roots];
    let indexBytes = 0;
    for (let i = 0; i < pending.length; i++) {
      const candidate = pending[i];
      if (candidate === undefined) throw new Error("invalid Pi artifact recovery reference");
      const prior = verified.get(candidate.artifact_id);
      const stored = prior ?? this.refById(candidate.artifact_id);
      if (stored === undefined || stored.content_digest !== candidate.digest)
        throw new Error("Pi recovery artifact does not match its exact manifest reference");
      if (prior !== undefined) continue;
      if (stored.run_id === PI_RECOVERY_HOLD_RUN) continue; // The hold is already a root.
      verified.set(stored.artifact_id, stored);
      if (stored.kind === "handoff-index" && stored.producer === "extension:compaction") {
        // Older index metadata had no typed edges. Verify the exact bytes and protect
        // every member before publishing a result that points to this index again.
        if (stored.byte_length > PI_RECOVERY_INDEX_MAX_BYTES - indexBytes)
          throw new Error("Pi recovery indexes exceed the supported byte bound");
        indexBytes += stored.byte_length;
        const members = this.piHandoffMembers(stored);
        if (members.length > PI_RECOVERY_EDGE_LIMIT - pending.length)
          throw new Error("Pi artifact recovery references exceed the supported bound");
        pending.push(...members);
      }
    }
    if (verified.size === 0) return;
    const bytes = Buffer.from(PI_RECOVERY_HOLD_CONTENT);
    this.writeObject(sha256(bytes), bytes);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const timestamp = new Date().toISOString();
      for (const ref of verified.values()) {
        const hold = previewArtifactInput({
          metadata: {
            schema_version: 2,
            run_id: PI_RECOVERY_HOLD_RUN,
            phase: "hold",
            branch_id: null,
            kind: PI_RECOVERY_HOLD_KIND,
            operation_id: ref.artifact_id,
            version: 1,
            producer: "state:artifact-store",
            media_type: "application/json",
            parent_ref: null,
            upstream_refs: [ref],
          },
          content: bytes,
        });
        this.insertVerified(hold.ref, hold.metadata, timestamp);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  persist(input: PersistArtifactInput): CurrentArtifactRef {
    const preview = previewArtifactInput(input);
    this.assertNotExpired(preview.ref.artifact_id);
    if (this.artifactTable === RETIREMENT_TABLE) {
      for (const ref of [preview.metadata.parent_ref, ...preview.metadata.upstream_refs]) {
        if (ref !== null) this.assertNotExpired(ref.artifact_id);
      }
    }
    if (preview.ref.run_id === PI_RECOVERY_HOLD_RUN)
      throw new Error("Pi recovery hold run is reserved for the artifact store");
    const admission = this.writeAdmissions.get(preview.ref.run_id);
    const marker = this.refFor(
      preview.ref.run_id,
      "storage_admission",
      null,
      "artifact-write-admission",
      "artifact-write-admission",
      1
    );
    if (
      (marker !== null || this.requiredWriteAdmissions.has(preview.ref.run_id)) &&
      admission === undefined
    )
      throw new Error("artifact run requires its retained before-write admission binding");
    admission?.admit(preview.ref);
    this.writeObject(preview.ref.content_digest, preview.bytes);
    this.insertVerified(preview.ref, preview.metadata, new Date().toISOString());
    return preview.ref;
  }

  /**
   * Opt in one run before its first write. With the protected manifest intact, reopening
   * without the host guard permits reads but refuses writes. This is not an independent
   * oracle for privileged marker deletion or mismatched restores; those need reconciliation.
   * No runtime DDL. Admission is durable BEFORE object creation; a failed write may retain a debit.
   */
  writeAdmissionPartition(): string {
    return sha256(this.root);
  }

  requireRunWriteAdmission(runId: string): void {
    this.requiredWriteAdmissions.add(runId);
  }

  writeAdmissionSnapshot(
    legacyKinds: readonly string[] = []
  ): readonly ArtifactWriteAdmissionSnapshot[] {
    const legacyPredicate =
      legacyKinds.length === 0 ? "0" : `kind IN (${legacyKinds.map(() => "?").join(",")})`;
    return this.db
      .prepare(
        `SELECT DISTINCT run_id FROM ${this.artifactTable} WHERE (${legacyPredicate}) OR (phase = 'storage_admission'
         AND kind = 'artifact-write-admission' AND operation_id = 'artifact-write-admission'
         AND branch_key = '' AND version = 1)`
      )
      .all(...legacyKinds)
      .map((row) => {
        const runId = sqliteText(row, "run_id", "write admission run");
        const marker = this.refFor(
          runId,
          "storage_admission",
          null,
          "artifact-write-admission",
          "artifact-write-admission",
          1
        );
        const objects = this.db
          .prepare(
            `SELECT artifact_id FROM ${this.artifactTable} WHERE run_id = ? ${this.livePredicate()}`
          )
          .all(runId)
          .map((object) => {
            const ref = this.refById(sqliteText(object, "artifact_id", "guarded artifact"));
            if (ref === undefined) throw new Error("guarded artifact disappeared");
            return ref;
          });
        return { run_id: runId, marker, objects };
      });
  }

  bindRunWriteAdmission(
    runId: string,
    binding: string,
    admit: (ref: CurrentArtifactRef) => void
  ): void {
    const content = canonicalJson({ schema_version: 1, binding });
    const metadata: CurrentOutputArtifactMetadata = {
      schema_version: 2,
      run_id: runId,
      phase: "storage_admission",
      branch_id: null,
      kind: "artifact-write-admission",
      operation_id: "artifact-write-admission",
      version: 1,
      producer: "host:artifact-write-admission",
      media_type: "application/json",
      parent_ref: null,
      upstream_refs: [],
    };
    const marker = this.refFor(
      runId,
      metadata.phase,
      null,
      metadata.kind,
      metadata.operation_id,
      1
    );
    const prior = this.writeAdmissions.get(runId);
    if (
      (prior !== undefined && prior.binding !== binding) ||
      (marker !== null && this.readById(marker.artifact_id).toString("utf8") !== content)
    )
      throw new Error("artifact write admission binding drift");
    if (
      marker === null &&
      this.db.prepare(`SELECT 1 FROM ${this.artifactTable} WHERE run_id = ? LIMIT 1`).get(runId) !==
        undefined
    )
      throw new Error("retained unguarded artifact run requires explicit storage reconciliation");
    this.writeAdmissions.set(runId, { binding, admit });
    try {
      if (marker === null) this.persist({ metadata, content });
    } catch (error) {
      // Do not leave write authority installed after a failed binding.
      this.writeAdmissions.delete(runId);
      this.requiredWriteAdmissions.add(runId);
      throw error;
    }
  }

  /** Indexed direct lookup. Deliberately retired IDs remain distinguishable from unknown IDs. */
  refById(artifactId: string): CurrentArtifactRef | undefined {
    if (!ARTIFACT_ID_PATTERN.test(artifactId)) {
      throw new Error("artifact id is invalid");
    }
    this.assertNotExpired(artifactId);
    const stored = this.db
      .prepare(
        `SELECT artifact_id,run_id,phase,branch_key,kind,operation_id,version,
                producer,content_digest,byte_length,store_ref,ref_json
         FROM ${this.artifactTable} WHERE artifact_id = ?`
      )
      .get(artifactId);
    if (stored === undefined) return undefined;
    try {
      const row = artifactRefProjection(stored, `artifact '${artifactId}' manifest row`);
      let value: unknown;
      try {
        value = JSON.parse(row.ref_json);
      } catch {
        throw new Error(`artifact '${artifactId}' has invalid manifest metadata`);
      }
      const ref = currentArtifactRef(value, `stored ref ${artifactId}`);
      const comparisons: Array<[string, unknown, unknown]> = [
        ["artifact_id", artifactId, ref.artifact_id],
        ["run_id", row.run_id, ref.run_id],
        ["phase", row.phase, ref.phase],
        ["branch_key", row.branch_key, branchKey(ref.branch_id)],
        ["kind", row.kind, ref.kind],
        ["operation_id", row.operation_id, ref.operation_id],
        ["version", row.version, ref.version],
        ["producer", row.producer, ref.producer],
        ["content_digest", row.content_digest, ref.content_digest],
        ["byte_length", row.byte_length, ref.byte_length],
        ["store_ref", row.store_ref, ref.store_ref],
      ];
      for (const [field, expected, actual] of comparisons) {
        if (expected !== actual) {
          throw new Error(`artifact '${artifactId}' manifest ${field} mismatch`);
        }
      }
      return ref;
    } catch (error) {
      throw new SqliteHealthError(
        "artifact manifest",
        [error instanceof Error ? error.message : "Invalid persisted artifact row"],
        { cause: error }
      );
    }
  }

  /** Direct exact-byte read with digest and byte-length verification. */
  readById(artifactId: string): Buffer {
    const ref = this.refById(artifactId);
    if (ref === undefined) {
      throw new Error(`artifact '${artifactId}' is absent from the manifest`);
    }
    return this.readObject(ref);
  }

  /** Highest persisted version for the logical output slot (0 if none). */
  lastVersion(
    runId: string,
    phase: string,
    branchId: string | null,
    kind: string,
    operationId: string
  ): number {
    const row = sqliteRow(
      this.db
        .prepare(
          `SELECT MAX(version) AS v FROM ${this.artifactTable}
           WHERE run_id = ? AND phase = ? AND branch_key = ? AND kind = ? AND operation_id = ?`
        )
        .get(runId, phase, branchKey(branchId), kind, operationId),
      "artifact last-version projection"
    );
    return row.v === null ? 0 : sqliteInteger(row, "v", "artifact last-version projection");
  }

  /** Exact manifest ref for one persisted revision (null if absent). */
  refFor(
    runId: string,
    phase: string,
    branchId: string | null,
    kind: string,
    operationId: string,
    version: number
  ): CurrentArtifactRef | null {
    const artifactId = optionalSqliteText(
      this.db
        .prepare(
          `SELECT artifact_id FROM ${this.artifactTable}
           WHERE run_id = ? AND phase = ? AND branch_key = ? AND kind = ? AND operation_id = ? AND version = ?`
        )
        .get(runId, phase, branchKey(branchId), kind, operationId, version),
      "artifact_id",
      "artifact revision projection"
    );
    return artifactId === undefined ? null : (this.refById(artifactId) ?? null);
  }

  select(refValue: ArtifactRef): void {
    const ref = currentArtifactRef(refValue, "selected artifact ref");
    const stored = this.refById(ref.artifact_id);
    if (stored === undefined || canonicalJson(stored) !== canonicalJson(ref)) {
      throw new Error(`artifact '${ref.artifact_id}' is absent from the manifest`);
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const selected = this.db
        .prepare(
          `SELECT artifact_id, version FROM artifact_selections
           WHERE run_id=? AND phase=? AND branch_key=? AND kind=?`
        )
        .get(ref.run_id, ref.phase, branchKey(ref.branch_id), ref.kind);
      if (selected !== undefined && String(selected.artifact_id) === ref.artifact_id) {
        this.db.exec("COMMIT");
        return;
      }
      if (ref.version === 1) {
        if (selected !== undefined) {
          throw new Error("artifact selection already has a first revision");
        }
        this.db
          .prepare(
            `INSERT INTO artifact_selections(
              run_id, phase, branch_key, kind, artifact_id, version, selected_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            ref.run_id,
            ref.phase,
            branchKey(ref.branch_id),
            ref.kind,
            ref.artifact_id,
            ref.version,
            new Date().toISOString()
          );
      } else {
        const parent = this.metadata(ref).parent_ref;
        if (parent === null) {
          throw new Error("stale artifact compare-and-swap selection");
        }
        if (selected === undefined) {
          const ledgerTop = this.lastVersion(
            ref.run_id,
            ref.phase,
            ref.branch_id,
            ref.kind,
            parent.operation_id
          );
          const ledgerRef = this.refFor(
            ref.run_id,
            ref.phase,
            ref.branch_id,
            ref.kind,
            parent.operation_id,
            parent.version
          );
          if (
            ledgerTop !== ref.version ||
            ledgerRef === null ||
            ledgerRef.artifact_id !== parent.artifact_id ||
            parent.version !== ref.version - 1
          ) {
            throw new Error("stale artifact compare-and-swap selection");
          }
          this.db
            .prepare(
              `INSERT INTO artifact_selections(
                run_id, phase, branch_key, kind, artifact_id, version, selected_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              ref.run_id,
              ref.phase,
              branchKey(ref.branch_id),
              ref.kind,
              ref.artifact_id,
              ref.version,
              new Date().toISOString()
            );
        } else {
          if (String(selected.artifact_id) !== parent.artifact_id) {
            throw new Error("stale artifact compare-and-swap selection");
          }
          const updated = this.db
            .prepare(
              `UPDATE artifact_selections
               SET artifact_id=?, version=?, selected_at=?
               WHERE run_id=? AND phase=? AND branch_key=? AND kind=? AND artifact_id=?`
            )
            .run(
              ref.artifact_id,
              ref.version,
              new Date().toISOString(),
              ref.run_id,
              ref.phase,
              branchKey(ref.branch_id),
              ref.kind,
              parent.artifact_id
            );
          if (Number(updated.changes) !== 1) {
            throw new Error("stale artifact compare-and-swap selection");
          }
        }
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  selected(
    runId: string,
    phase: string,
    branchId: string | null,
    kind = "agent-output"
  ): CurrentArtifactRef | undefined {
    const artifactId = optionalSqliteText(
      this.db
        .prepare(
          `SELECT a.artifact_id FROM artifact_selections s
           JOIN ${this.artifactTable} a ON a.artifact_id=s.artifact_id
           WHERE s.run_id=? AND s.phase=? AND s.branch_key=? AND s.kind=?`
        )
        .get(runId, phase, branchKey(branchId), kind),
      "artifact_id",
      "artifact selection projection"
    );
    return artifactId === undefined ? undefined : this.refById(artifactId);
  }

  /** Verify that this actual artifact store belongs to one exact Penny project partition. */
  assertBoundProject(projectId: string): void {
    this.assertProjectBinding(projectId);
  }

  /** Compatibility wrapper. The former consumer argument is intentionally ignored. */
  read(refValue: ArtifactRef, _consumer?: string): Buffer {
    const supplied = currentArtifactRef(refValue);
    const stored = this.refById(supplied.artifact_id);
    if (stored === undefined || canonicalJson(stored) !== canonicalJson(supplied)) {
      throw new Error(`artifact '${supplied.artifact_id}' is absent from the manifest`);
    }
    return this.readObject(stored);
  }

  metadata(ref: ArtifactRef): CurrentOutputArtifactMetadata {
    const normalized = currentArtifactRef(ref);
    this.assertNotExpired(normalized.artifact_id);
    const metadataJson = optionalSqliteText(
      this.db
        .prepare(`SELECT metadata_json FROM ${this.artifactTable} WHERE artifact_id = ?`)
        .get(normalized.artifact_id),
      "metadata_json",
      "artifact metadata projection"
    );
    if (metadataJson === undefined) {
      throw new Error(`artifact '${normalized.artifact_id}' is absent from the manifest`);
    }
    const value: unknown = JSON.parse(metadataJson);
    return currentOutputArtifactMetadata(value);
  }

  close(): void {
    this.resources.dispose();
  }

  [Symbol.dispose](): void {
    this.close();
  }

  private provisionSchema(): void {
    const versionRow = sqliteRow(
      this.db.prepare("PRAGMA user_version").get(),
      "artifact manifest user_version"
    );
    const version = sqliteInteger(versionRow, "user_version", "artifact manifest user_version");
    if (version > ARTIFACT_MANIFEST_SCHEMA_VERSION) {
      throw new Error(`artifact manifest schema ${version} is newer than supported`);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS artifacts (
        artifact_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        phase TEXT NOT NULL,
        branch_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        producer TEXT NOT NULL,
        content_digest TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        store_ref TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        ref_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(run_id, phase, branch_key, kind, operation_id, version)
      );
      CREATE TABLE IF NOT EXISTS store_metadata (
        singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
        project_id TEXT NOT NULL,
        state_layout_version INTEGER NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS artifact_selections (
        run_id TEXT NOT NULL,
        phase TEXT NOT NULL,
        branch_key TEXT NOT NULL,
        kind TEXT NOT NULL,
        artifact_id TEXT NOT NULL REFERENCES artifacts(artifact_id),
        version INTEGER NOT NULL,
        selected_at TEXT NOT NULL,
        PRIMARY KEY(run_id, phase, branch_key, kind)
      );
      CREATE TRIGGER IF NOT EXISTS artifacts_no_update
      BEFORE UPDATE ON artifacts BEGIN
        SELECT RAISE(ABORT, 'artifact rows are immutable');
      END;
      CREATE TRIGGER IF NOT EXISTS artifacts_no_delete
      BEFORE DELETE ON artifacts BEGIN
        SELECT RAISE(ABORT, 'artifact rows are immutable');
      END;
      PRAGMA user_version=${ARTIFACT_MANIFEST_SCHEMA_VERSION};
    `);
  }

  private assertExistingSchema(
    projectId: string | undefined,
    fullHealthCheck: boolean,
    cutover = false
  ): void {
    const journalRow = sqliteRow(
      this.db.prepare("PRAGMA journal_mode").get(),
      "artifact manifest journal mode"
    );
    if (
      sqliteText(journalRow, "journal_mode", "artifact manifest journal mode").toLowerCase() !==
      (cutover ? "delete" : "wal")
    ) {
      throw new Error("artifact manifest has an unexpected journal mode");
    }
    const versionRow = sqliteRow(
      this.db.prepare("PRAGMA user_version").get(),
      "artifact manifest user_version"
    );
    const version = sqliteInteger(versionRow, "user_version", "artifact manifest user_version");
    if (version !== ARTIFACT_MANIFEST_SCHEMA_VERSION && version !== RETIREMENT_MANIFEST_VERSION) {
      throw new Error(
        `artifact manifest schema ${version} is not current; run explicit penny-state init or migration`
      );
    }
    const objects = this.db
      .prepare("SELECT type, name, sql FROM sqlite_master WHERE type IN ('table', 'trigger')")
      .all();
    const tables = new Set(
      objects
        .filter((row) => sqliteText(row, "type", "artifact manifest schema") === "table")
        .map((row) => sqliteText(row, "name", "artifact manifest schema"))
    );
    const triggers = new Set(
      objects
        .filter((row) => sqliteText(row, "type", "artifact manifest schema") === "trigger")
        .map((row) => sqliteText(row, "name", "artifact manifest schema"))
    );
    for (const table of REQUIRED_MANIFEST_TABLES) {
      if (!tables.has(table === "artifacts" ? this.artifactTable : table))
        throw new Error(`artifact manifest is missing required table '${table}'`);
    }
    for (const trigger of REQUIRED_MANIFEST_TRIGGERS) {
      if (!triggers.has(trigger)) {
        throw new Error(`artifact manifest is missing required trigger '${trigger}'`);
      }
      const definition = optionalSqliteText(
        this.db
          .prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?")
          .get(trigger),
        "sql",
        `artifact trigger '${trigger}'`
      );
      if (
        definition === undefined ||
        !/BEFORE\s+(?:UPDATE|DELETE)\b/iu.test(definition) ||
        !/RAISE\s*\(\s*ABORT/iu.test(definition)
      ) {
        throw new Error(`artifact manifest trigger '${trigger}' does not enforce immutability`);
      }
    }
    for (const [table, requiredColumns] of Object.entries(REQUIRED_MANIFEST_COLUMNS)) {
      const columns = new Set(
        this.db
          .prepare(`PRAGMA table_info(${table === "artifacts" ? this.artifactTable : table})`)
          .all()
          .map((row) => sqliteText(row, "name", `${table} table metadata`))
      );
      for (const column of requiredColumns) {
        if (!columns.has(column)) {
          throw new Error(
            `artifact manifest table '${table}' is missing required column '${column}'`
          );
        }
      }
    }
    const artifactSelectionForeignKeys = this.db
      .prepare("PRAGMA foreign_key_list(artifact_selections)")
      .all();
    if (
      !artifactSelectionForeignKeys.some(
        (row) =>
          sqliteText(row, "table", "artifact selection foreign key") === this.artifactTable &&
          sqliteText(row, "from", "artifact selection foreign key") === "artifact_id"
      )
    ) {
      throw new Error("artifact manifest selection foreign key is missing");
    }
    if (this.artifactTable === RETIREMENT_TABLE) this.assertRetirementSchema();
    if (fullHealthCheck) assertSqliteHealthy(this.db, "artifact manifest");
    this.assertProjectBinding(projectId);
  }

  private ensureProjectBinding(projectId: string): void {
    if (!PROJECT_ID_PATTERN.test(projectId)) throw new Error("project ID is not canonical");
    const stored = this.db
      .prepare("SELECT project_id, state_layout_version FROM store_metadata WHERE singleton = 1")
      .get();
    if (stored === undefined) {
      this.db
        .prepare(
          "INSERT INTO store_metadata(singleton, project_id, state_layout_version, created_at) " +
            "VALUES(1, ?, ?, ?)"
        )
        .run(projectId, PENNY_STATE_LAYOUT_VERSION, new Date().toISOString());
      return;
    }
    this.assertProjectBinding(projectId, stored);
  }

  private assertProjectBinding(projectId: string | undefined, stored?: unknown): void {
    if (projectId === undefined || !PROJECT_ID_PATTERN.test(projectId)) {
      throw new Error("project ID is not canonical");
    }
    const binding =
      stored ??
      this.db
        .prepare("SELECT project_id, state_layout_version FROM store_metadata WHERE singleton = 1")
        .get();
    if (binding === undefined) throw new Error("artifact manifest project binding is absent");
    const row = sqliteRow(binding, "artifact project binding");
    if (sqliteText(row, "project_id", "artifact project binding") !== projectId) {
      throw new Error("artifact manifest belongs to another Penny project");
    }
    if (
      sqliteInteger(row, "state_layout_version", "artifact project binding") !==
      PENNY_STATE_LAYOUT_VERSION
    ) {
      throw new Error("artifact manifest has an unsupported state layout version");
    }
  }

  private chmodManifestFiles(): void {
    for (const suffix of ["", "-wal", "-shm"]) {
      const databaseFile = path.join(this.root, `${CURRENT_MANIFEST_NAME}${suffix}`);
      try {
        chmodSync(databaseFile, 0o600);
      } catch (error) {
        if (!errorHasCode(error, "ENOENT")) throw error;
      }
    }
  }

  private insertVerified(
    ref: CurrentArtifactRef,
    metadata: CurrentOutputArtifactMetadata,
    createdAt: string
  ): void {
    const refJson = canonicalJson(ref);
    const metadataJson = canonicalJson(metadata);
    const existing = artifactRow(
      this.db
        .prepare(
          `SELECT artifact_id, ref_json, metadata_json FROM ${this.artifactTable} WHERE artifact_id = ?`
        )
        .get(ref.artifact_id),
      "existing artifact projection"
    );
    if (existing !== undefined) {
      const existingRefValue: unknown = JSON.parse(existing.ref_json);
      const existingMetadataValue: unknown = JSON.parse(existing.metadata_json);
      const existingRef = currentArtifactRef(existingRefValue);
      const existingMetadata = currentOutputArtifactMetadata(existingMetadataValue);
      if (
        canonicalJson(existingRef) !== refJson ||
        canonicalJson(existingMetadata) !== metadataJson
      ) {
        throw new Error(
          `artifact operation '${metadata.operation_id}' version ${metadata.version} diverged`
        );
      }
      this.readObject(existingRef);
      return;
    }
    this.db
      .prepare(
        `INSERT INTO ${this.artifactTable}(
          artifact_id, run_id, phase, branch_key, kind, operation_id, version,
          producer, content_digest, byte_length, store_ref, metadata_json,
          ref_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT DO NOTHING`
      )
      .run(
        ref.artifact_id,
        ref.run_id,
        ref.phase,
        branchKey(ref.branch_id),
        ref.kind,
        ref.operation_id,
        ref.version,
        ref.producer,
        ref.content_digest,
        ref.byte_length,
        ref.store_ref,
        metadataJson,
        refJson,
        createdAt
      );
    // Another process may have inserted between lookup and INSERT. Adopt only the
    // exact ref AND metadata; a uniqueness conflict is not evidence of identity.
    const stored = this.refById(ref.artifact_id);
    if (
      stored === undefined ||
      canonicalJson(stored) !== refJson ||
      canonicalJson(this.metadata(stored)) !== metadataJson
    )
      throw new Error(
        `artifact operation '${metadata.operation_id}' version ${metadata.version} diverged`
      );
    this.readObject(stored);
  }

  private readObject(ref: CurrentArtifactRef): Buffer {
    if (ref.store_ref !== `artifact://sha256/${ref.content_digest}`) {
      throw new Error("artifact store_ref does not match its digest");
    }
    const objectsRoot = path.join(this.root, "objects");
    const shaRoot = path.join(objectsRoot, "sha256");
    const shardRoot = path.join(shaRoot, ref.content_digest.slice(0, 2));
    const objectPath = path.join(shardRoot, ref.content_digest.slice(2));
    for (const directory of [this.root, objectsRoot, shaRoot, shardRoot]) {
      assertOwnerOnly(directory, "directory");
    }
    assertOwnerOnly(objectPath, "file");
    const rootReal = realpathSync(this.root);
    const objectReal = realpathSync(objectPath);
    if (!isWithinRoot(rootReal, objectReal)) {
      throw new Error(`artifact '${ref.artifact_id}' object escapes its root`);
    }
    const bytes = readFileSync(objectReal);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (digest !== ref.content_digest || bytes.length !== ref.byte_length) {
      throw new Error(`artifact '${ref.artifact_id}' failed exact-byte verification`);
    }
    return bytes;
  }

  private writeObject(digest: string, bytes: Buffer): void {
    const objectsRoot = path.join(this.root, "objects");
    const shaRoot = path.join(objectsRoot, "sha256");
    const shard = path.join(shaRoot, digest.slice(0, 2));
    mkdirSync(shard, { recursive: true, mode: 0o700 });
    chmodSync(shard, 0o700);
    for (const directory of [this.root, objectsRoot, shaRoot, shard]) {
      assertOwnerOnly(directory, "directory");
    }
    // Durably link the shard itself before any manifest row can reference it.
    if (this.artifactTable === RETIREMENT_TABLE) fsyncDirectory(shaRoot);
    const destination = path.join(shard, digest.slice(2));
    if (existsSync(destination)) {
      assertOwnerOnly(destination, "file");
      const existing = readFileSync(destination);
      if (!existing.equals(bytes)) {
        throw new Error(`artifact digest collision for '${digest}'`);
      }
      return;
    }
    // Only a store holding canonical shared access can use the sweepable namespace.
    // Keep staging within the destination shard so publication is an atomic rename.
    const staging = this.hasCanonicalAccess
      ? path.join(shard, ARTIFACT_WRITE_STAGING_DIRECTORY)
      : shard;
    if (staging !== shard) {
      mkdirSync(staging, { mode: 0o700, recursive: true });
      assertOwnerDirectory(staging, "artifact staging directory");
    }
    const temporary = path.join(
      staging,
      staging === shard ? `.${digest}.${process.pid}.${randomUUID()}.tmp` : `${randomUUID()}.tmp`
    );
    const handle = openSync(temporary, "wx", 0o600);
    try {
      try {
        writeFileSync(handle, bytes);
        fsyncSync(handle);
      } finally {
        closeSync(handle);
      }
      renameSync(temporary, destination);
      chmodSync(destination, 0o600);
      fsyncDirectory(shard);
      if (staging !== shard) fsyncDirectory(staging);
    } finally {
      rmSync(temporary, { force: true });
    }
  }
}
