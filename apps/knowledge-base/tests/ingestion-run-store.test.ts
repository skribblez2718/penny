import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  linkSync,
  lstatSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CapturePin } from "../src/ingestion/capture.js";
import {
  createCandidateProcessor,
  describeCapturedCandidateRun,
  type CapturedProcessorInput,
  type ProcessorCheckpoint,
  type ProcessorTransport,
} from "../src/ingestion/processor.js";
import {
  openProcessorRunStore,
  PROCESSOR_CHECKPOINT_MAX_BYTES,
  type ProcessorRunStore,
} from "../src/ingestion/run-store.js";
import { createWorkLedger } from "../src/ingestion/work.js";

const runId = "synthetic-run";
const work = createWorkLedger({
  documents: [],
  sections: [],
  pins: { baseline: "baseline", config: "config", corpus: "corpus", vocabulary: "vocabulary" },
}).checkpoint();
const snapshot: ProcessorCheckpoint = { runPin: "pinned", work, recorded: [] };
const nextSnapshot = {
  ...snapshot,
  work: {
    ...work,
    entries: [{ sectionId: "retained", record: { kind: "withheld", reasonRef: "owner" } }],
  },
} satisfies ProcessorCheckpoint;

const roots: string[] = [];
const stores: ProcessorRunStore[] = [];
function root() {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "penny-ingestion-store-"));
  roots.push(directory);
  return directory;
}
function open(directory: string, id = runId) {
  const store = openProcessorRunStore(directory, id);
  stores.push(store);
  return store;
}
function databasePath(directory: string) {
  return join(directory, "ingestion-runs", "checkpoints.sqlite");
}
// Resolve the builtin through Node, not Vite's module list.
function rawDatabase(directory: string): DatabaseSync {
  const sqlite: unknown = process.getBuiltinModule("node:sqlite");
  if (!isSqlite(sqlite)) throw new Error("The test requires Node's SQLite builtin");
  return new sqlite.DatabaseSync(databasePath(directory));
}
function isSqlite(value: unknown): value is typeof import("node:sqlite") {
  return (
    value !== null &&
    typeof value === "object" &&
    "DatabaseSync" in value &&
    typeof value.DatabaseSync === "function"
  );
}
function saveInitial(directory: string, value = snapshot) {
  const store = open(directory);
  expect(store.load(runId)).toBeUndefined();
  store.save(runId, value);
  store.close();
}

afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const directory of roots.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const sourcePath = "synthetic/lamp.md";
const firstText = "# Lamp\nÉcho is a lamp.\n";
const sourceText = firstText + "# Bench\nA bench stands nearby.\n";
const vocabularyText = "# Lamp\nA kind of light.\n";
function pin(path: string, role: CapturePin["role"], text: string): CapturePin {
  return {
    key: { namespace: "fixture", path },
    role,
    revision: "fixture-revision",
    digest: createHash("sha256").update(text).digest("hex"),
    byteLength: Buffer.byteLength(text),
  };
}
const source = pin(sourcePath, "source", sourceText);
const vocabulary = pin("synthetic/terms.md", "vocabulary", vocabularyText);
const serializedInput = {
  runId,
  namespace: "synthetic",
  manifest: { kind: "fixture", members: [source, vocabulary] },
  pins: { baseline: "baseline", config: "config" },
  sectionIds: "all-source",
  selection: { adapter: "offline", version: "v1", config: "offline-config", recipient: "none" },
  policy: {
    maxSubmissions: 4,
    maxInputBytes: 4000,
    maxInputBytesPerSubmission: 1200,
    maxResponseBytes: 4096,
    maxProposals: 4,
    usageUnit: "units",
    maxUsage: 16,
    maxUsagePerSubmission: 4,
    spendUnit: "spend",
    maxSpend: 12,
    maxSpendPerSubmission: 3,
  },
} satisfies Omit<CapturedProcessorInput, "originals" | "vocabulary">;
const input: CapturedProcessorInput = {
  ...serializedInput,
  originals: [
    { ...source, bytes: Buffer.from(sourceText) },
    { ...vocabulary, bytes: Buffer.from(vocabularyText) },
  ],
  vocabulary: {
    entityTypes: new Set(["lamp"]),
    relationships: new Map(),
    reviewedSenses: new Map(),
  },
};
function section(index: number) {
  const sectionId = describeCapturedCandidateRun(input).sectionIds[index];
  if (!sectionId) throw new Error("Missing synthetic capture section");
  return { sectionId };
}
function processor(
  store: ProcessorRunStore,
  submit: ProcessorTransport["submit"],
  authorized = true
) {
  const { scope } = describeCapturedCandidateRun(input);
  return createCandidateProcessor(input, {
    store,
    cancelled: new AbortController().signal,
    authority: {
      revoked: new AbortController().signal,
      isCurrent: (actual) =>
        authorized && actual.runPin === scope.runPin && actual.runId === scope.runId,
    },
    transport: { binding: () => input.selection, submit },
  });
}

function nodeChild(script: string, ...args: string[]) {
  return spawnSync(process.execPath, ["--input-type=module", "--eval", script, ...args], {
    encoding: "utf8",
    env: {},
    timeout: 10_000,
  });
}

function expectKilled(child: ReturnType<typeof nodeChild>) {
  expect(child.error).toBeUndefined();
  expect(child.signal, child.stderr).toBe("SIGKILL");
}

describe("candidate run store", () => {
  it("allows one load per handle, fences competing first inserts and updates, and isolates exact run IDs", () => {
    const directory = root();
    const a = open(directory);
    const b = open(directory);
    expect(() => a.save(runId, snapshot)).toThrow("active handle");
    expect(() => a.load("another-run")).toThrow("this run");
    expect(a.load(runId)).toBeUndefined();
    expect(b.load(runId)).toBeUndefined();
    a.save(runId, snapshot);
    expect(() => b.save(runId, nextSnapshot)).toThrow("stale");
    expect(() => b.load(runId)).toThrow("fresh handle");
    const otherRun = "../other-run\u0000";
    const other = open(directory, otherRun);
    expect(other.load(otherRun)).toBeUndefined();
    expect(() => other.save(runId, nextSnapshot)).toThrow("this run");
    other.save(otherRun, snapshot);
    const c = open(directory);
    expect(c.load(runId)).toEqual(snapshot);
    a.save(runId, nextSnapshot);
    expect(() => c.save(runId, snapshot)).toThrow("stale");
    expect(open(directory).load(runId)).toEqual(nextSnapshot);
    expect(open(directory, otherRun).load(otherRun)).toEqual(snapshot);
    a.close();
    expect(() => a.save(runId, snapshot)).toThrow("active handle");
  });

  it("keeps actual processor outcome, metering and exact candidate body together across reopen", async () => {
    const directory = root();
    const request = section(0);
    const noTransfer = vi.fn<ProcessorTransport["submit"]>(() =>
      Promise.reject(new Error("Unexpected transport"))
    );
    const stale = processor(open(directory), noTransfer);
    const transport = vi.fn<ProcessorTransport["submit"]>(async (submission, controls) => {
      expect(controls.start()).toBe(true);
      const payload: unknown = JSON.parse(submission.body);
      if (!payload || typeof payload !== "object" || !("inputPin" in payload))
        throw new Error("Expected a pinned submission");
      const quote = "Écho is a lamp.";
      const start = Buffer.byteLength("# Lamp\n");
      const end = start + Buffer.byteLength(quote);
      const bytes = Buffer.from(
        JSON.stringify(
          {
            version: 1,
            namespace: input.namespace,
            inputPin: payload.inputPin,
            proposals: [
              {
                kind: "sense",
                id: "lamp",
                label: "Écho",
                definition: "A synthetic lamp",
                scope: "room",
                entityType: "lamp",
                evidence: [
                  {
                    role: "support",
                    path: sourcePath,
                    digest: source.digest,
                    sectionId: request.sectionId,
                    quote,
                    section: { start, end },
                    absolute: { start, end },
                  },
                ],
              },
            ],
          },
          null,
          2
        )
      );
      return {
        status: "complete",
        bytes,
        usage: { knownUnits: 3, knownSpend: 2, uncertain: false },
      };
    });
    const active = open(directory);
    const first = processor(active, transport);
    const result = await first.submit(request);
    expect(result).toMatchObject({ status: "recorded", disposition: "results-awaiting-review" });
    const reply: unknown = await transport.mock.results[0]?.value;
    if (!reply || typeof reply !== "object" || !("bytes" in reply) || !Buffer.isBuffer(reply.bytes))
      throw new Error("Missing synthetic response bytes");
    active.close();
    expect(open(directory).load(runId)).toMatchObject({
      recorded: [
        { sectionId: request.sectionId, number: 1, responseBase64: reply.bytes.toString("base64") },
      ],
    });
    expect(await stale.submit(section(1))).toEqual({ status: "storage-error" });
    const reopened = processor(open(directory), noTransfer);
    expect(reopened.recordedResults()).toEqual(first.recordedResults());
    expect(reopened.recordedResults()).toHaveLength(1);
    expect(reopened.coverage().usage).toEqual({
      knownUnits: 3n,
      knownSpend: 2n,
      uncertainAttempts: 0,
    });
    expect(await reopened.submit(request)).toEqual({
      status: "existing",
      disposition: "results-awaiting-review",
    });
    expect(() => processor(open(directory), noTransfer, false).recordedResults()).toThrow(
      "not authorized"
    );
    expect(noTransfer).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("reopens after a real processor process dies following durable intent and metering, without retrying", async () => {
    const directory = root();
    const sourceUrl = new URL("../src/ingestion/processor.ts", import.meta.url).href;
    const storeUrl = new URL("../src/ingestion/run-store.ts", import.meta.url).href;
    const child = nodeChild(
      `
      import { registerHooks } from 'node:module';
      import assert from 'node:assert/strict';
      const [root, source, store, json, original, terms] = process.argv.slice(1);
      // Match the project's NodeNext JS specifiers to TS source, as Vitest does.
      const sourceRoot = new URL('../', source).href;
      registerHooks({ resolve(specifier, context, next) {
        const tsImport = context.parentURL?.startsWith(sourceRoot) && specifier.startsWith('.') && specifier.endsWith('.js');
        return next(tsImport ? specifier.slice(0, -3) + '.ts' : specifier, context);
      }});
      const { createCandidateProcessor, describeCapturedCandidateRun } = await import(source);
      const { openProcessorRunStore } = await import(store);
      const input = JSON.parse(json);
      input.originals = input.manifest.members.map((pin, index) => ({ ...pin, bytes: Buffer.from(index === 0 ? original : terms) }));
      input.vocabulary = { entityTypes: new Set(['lamp']), relationships: new Map(), reviewedSenses: new Map() };
      const { scope, sectionIds } = describeCapturedCandidateRun(input);
      const processor = createCandidateProcessor(input, {
        store: openProcessorRunStore(root, input.runId),
        cancelled: new AbortController().signal,
        authority: { revoked: new AbortController().signal, isCurrent: actual => actual.runPin === scope.runPin },
        transport: { binding: () => input.selection, async submit(_request, controls) {
          assert.equal(controls.start(), true);
          assert.equal(controls.reportUsage({ knownUnits: 2, knownSpend: 1, uncertain: true }), true);
          process.kill(process.pid, 'SIGKILL');
        } },
      });
      await processor.submit({ sectionId: sectionIds[0] });
      process.exitCode = 1;
    `,
      directory,
      sourceUrl,
      storeUrl,
      JSON.stringify(serializedInput),
      sourceText,
      vocabularyText
    );
    expectKilled(child);
    expect(open(directory).load(runId)).toMatchObject({
      work: {
        entries: [
          {
            sectionId: section(0).sectionId,
            record: {
              attempts: [
                {
                  state: { kind: "in-flight" },
                  usage: { knownUnits: 2, knownSpend: 1, uncertain: true },
                },
              ],
            },
          },
        ],
      },
    });
    const noTransfer = vi.fn<ProcessorTransport["submit"]>(() =>
      Promise.reject(new Error("Unexpected transport"))
    );
    const reopened = processor(open(directory), noTransfer);
    expect(reopened.coverage().usage).toEqual({
      knownUnits: 2n,
      knownSpend: 1n,
      uncertainAttempts: 1,
    });
    expect(await reopened.submit(section(0))).toEqual({
      status: "existing",
      disposition: "unresolved",
    });
    expect(await reopened.submit({ ...section(0), attempt: 2 })).toMatchObject({
      status: "reconciliation-required",
    });
    expect(await reopened.submit(section(1))).toMatchObject({ status: "reconciliation-required" });
    expect(noTransfer).not.toHaveBeenCalled();
  });

  it("rolls back an interrupted SQLite update and keeps the last committed whole snapshot", () => {
    const directory = root();
    saveInitial(directory);
    const path = databasePath(directory);
    const child = nodeChild(
      `
      import { DatabaseSync } from 'node:sqlite';
      import assert from 'node:assert/strict';
      import { lstatSync } from 'node:fs';
      const path = process.argv[1];
      const db = new DatabaseSync(path);
      db.exec('PRAGMA cache_size=2; PRAGMA synchronous=EXTRA; BEGIN IMMEDIATE');
      assert.equal(db.prepare('UPDATE checkpoints SET payload=zeroblob(?)').run(1024 * 1024).changes, 1);
      assert.equal(lstatSync(path + '-journal').mode & 0o777, 0o600);
      process.kill(process.pid, 'SIGKILL');
    `,
      path
    );
    expectKilled(child);
    expect(lstatSync(path + "-journal").mode & 0o777).toBe(0o600);
    const recovered = open(directory);
    expect(recovered.load(runId)).toEqual(snapshot);
    recovered.save(runId, nextSnapshot);
    expect(open(directory).load(runId)).toEqual(nextSnapshot);
  });

  it("uses owner-only modes and refuses unsafe roots, files, links, and permission changes", () => {
    const directory = root();
    const path = databasePath(directory);
    const store = open(directory);
    expect(lstatSync(join(directory, "ingestion-runs")).mode & 0o777).toBe(0o700);
    expect(lstatSync(path).mode & 0o777).toBe(0o600);
    expect(store.load(runId)).toBeUndefined();
    chmodSync(path, 0o644);
    expect(() => store.save(runId, snapshot)).toThrow("save refused");
    expect(() => open(directory)).toThrow("opened safely");
    chmodSync(path, 0o600);
    const alias = join(directory, "alias");
    symlinkSync(directory, alias);
    expect(() => open(alias)).toThrow("opened safely");
    unlinkSync(alias);
    linkSync(path, alias);
    expect(() => open(directory)).toThrow("opened safely");
    unlinkSync(alias);
    symlinkSync(path, path + "-journal");
    expect(() => open(directory)).toThrow("opened safely");
    unlinkSync(path + "-journal");
    chmodSync(directory, 0o755);
    expect(() => open(directory)).toThrow("opened safely");
    chmodSync(directory, 0o700);
    expect(open(directory).load(runId)).toBeUndefined();
  });

  it.each(["missing", "truncated", "non-SQLite"])(
    "refuses a %s retained database instead of reinitializing it",
    (damage) => {
      const directory = root();
      saveInitial(directory);
      const path = databasePath(directory);
      if (damage === "missing") unlinkSync(path);
      else writeFileSync(path, damage === "truncated" ? "" : "invalid database bytes");
      expect(() => open(directory)).toThrow("opened safely");
    }
  );

  it.each(["payload", "invalid-json", "invalid-utf8", "oversize"])(
    "fails closed on a %s record, including for an already loaded writer",
    (damage) => {
      const directory = root();
      const store = open(directory);
      expect(store.load(runId)).toBeUndefined();
      store.save(runId, snapshot);
      const db = rawDatabase(directory);
      try {
        if (damage === "oversize") {
          db.exec("PRAGMA ignore_check_constraints=ON");
          db.prepare("UPDATE checkpoints SET payload=zeroblob(?)").run(
            PROCESSOR_CHECKPOINT_MAX_BYTES + 1
          );
        } else if (damage === "payload") {
          db.prepare("UPDATE checkpoints SET payload=?").run(
            Buffer.from(JSON.stringify(nextSnapshot))
          );
        } else {
          const payload = damage === "invalid-json" ? Buffer.from("{") : Buffer.from([0xff]);
          const digest = createHash("sha256")
            .update(JSON.stringify(["candidate-run-store", 1, JSON.stringify(runId), 1]))
            .update(payload)
            .digest();
          db.prepare("UPDATE checkpoints SET payload=?, digest=?").run(payload, digest);
        }
      } finally {
        db.close();
      }
      expect(() => store.save(runId, nextSnapshot)).toThrow("save refused");
      expect(() => open(directory).load(runId)).toThrow("loaded safely");
    }
  );

  it("rejects oversized UTF-8 without replacing the previous snapshot or refreshing the failed handle", () => {
    const directory = root();
    const writer = open(directory);
    expect(writer.load(runId)).toBeUndefined();
    writer.save(runId, snapshot);
    const oversized = {
      ...snapshot,
      body: { version: 1, text: "é".repeat(PROCESSOR_CHECKPOINT_MAX_BYTES / 2) },
    };
    expect(() => writer.save(runId, oversized)).toThrow("byte limit");
    expect(() => writer.save(runId, nextSnapshot)).toThrow("active handle");
    expect(open(directory).load(runId)).toEqual(snapshot);
  });
});
