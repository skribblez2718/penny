import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync as SqliteDatabase } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactStore } from "../dist/artifact-store.js";
import { Checkpointer } from "../dist/checkpointer.js";
import { RunContext } from "../dist/context.js";

const roots: string[] = [];
interface SqliteModule {
  readonly DatabaseSync: typeof import("node:sqlite").DatabaseSync;
}

function isSqliteModule(value: object | undefined): value is SqliteModule {
  return value !== undefined && "DatabaseSync" in value && typeof value.DatabaseSync === "function";
}

function database(file: string): SqliteDatabase {
  const sqlite = process.getBuiltinModule("node:" + "sqlite");
  if (!isSqliteModule(sqlite)) throw new Error("node:sqlite unavailable");
  return new sqlite.DatabaseSync(file);
}

function temporaryRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-ts240-boundary-"));
  roots.push(root);
  return root;
}

function context(root: string, runId: string): RunContext {
  return RunContext.create({
    identity: {
      schema_version: 2,
      run_id: runId,
      session_id: "session_ts240",
      playbook: "research",
      engine_owner: "typescript",
    },
    goal: "Characterize the durable boundary.",
    constraints: { mode: "quick" },
    projectRoot: root,
    trustProfile: "hardened-untrusted",
    maxSteps: 8,
  });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("TS-240 checkpoint production boundaries", () => {
  it("preserves the open SQLite-column policy while validating the selected manifest projection", () => {
    const root = temporaryRoot();
    using store = new ArtifactStore(path.join(root, "artifacts"));
    const ref = store.persist({
      metadata: {
        schema_version: 2,
        run_id: "run_projection_policy",
        phase: "analysis",
        branch_id: null,
        kind: "agent-output",
        operation_id: "operation_projection_policy",
        version: 1,
        producer: "agent:echo",
        media_type: "text/plain",
        parent_ref: null,
        upstream_refs: [],
      },
      content: "projection policy bytes",
    });
    const raw = database(path.join(root, "artifacts", "manifest.db"));
    raw.exec("ALTER TABLE artifacts ADD COLUMN future_metadata TEXT");
    expect(store.refById(ref.artifact_id)).toEqual(ref);

    raw.exec("DROP TRIGGER artifacts_no_update");
    raw
      .prepare("UPDATE artifacts SET ref_json=? WHERE artifact_id=?")
      .run(Buffer.from("not text", "utf8"), ref.artifact_id);
    raw.close();
    expect(() => store.refById(ref.artifact_id)).toThrow(/ref_json is not text/i);
  });

  it("fails closed when persisted event JSON is not the named object contract", () => {
    const root = temporaryRoot();
    const dbPath = path.join(root, "orchestration.db");
    using checkpointer = new Checkpointer(dbPath);
    checkpointer.createRun(context(root, "run_event_restore"), "run_started", {
      run_id: "run_event_restore",
    });

    const before = checkpointer.events("run_event_restore");
    expect(before).toHaveLength(1);
    expect(before[0]?.payload).toEqual({
      run_id: "run_event_restore",
      state_visits_v1: [{ schema_version: 1, state_id: "intake", source: "create" }],
    });

    const raw = database(dbPath);
    raw
      .prepare("UPDATE events SET payload_json='[]' WHERE run_id=? AND sequence=1")
      .run("run_event_restore");
    raw.close();

    expect(() => checkpointer.events("run_event_restore")).toThrow(/schema validation/i);
  });
});
