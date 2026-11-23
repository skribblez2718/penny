import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "vitest";
import { captureCorpus, recheckCorpus } from "../src/corpus.js";
import { ImpactGeneration } from "../src/impact-evidence.js";
import type { ImpactReadPorts } from "../src/impact-types.js";
import {
  buildProjection,
  projectionDocumentId,
  projectionManifestId,
  readProjectionMetadata,
  readRetainedMetadata,
} from "../src/projection.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";
import { knowledgeBaseStatus, readProjectionManifest } from "../src/refresh.js";

const sourcePath = "docs/agents/source.md";
const targetPath = "docs/agents/guide.MD";

function source(path: string, text: string) {
  return { path, text, digest: sha256(text) };
}

test("canonical fragments bridge separator differences without replacing exact anchors", () => {
  const links = [
    "l3-retry-repair-loop-policy-led",
    "l3---retry--repair-loop-policy-led",
    "l3--retry--repair-loop-policy-led",
    "odd-guide",
    "odd--guide",
    "odd--guide-1",
    "odd-guide-1",
    "mixed-guide",
    "mixed--guide",
    "bitter-lesson-gate-before-adding-scaffolding",
  ];
  const graph = buildProvenanceGraph([
    source(sourcePath, links.map((link) => `[Jump](guide.MD#${link})`).join("\n")),
    source(
      targetPath,
      [
        "# L3 — Retry / Repair Loop (Policy-Led)",
        "# Odd / Guide\nFirst",
        "# Odd / Guide\nSecond",
        "# Odd / Guide-1\nLiteral suffix that collides with the normalized duplicate",
        "# Mixed / Guide",
        "# Mixed — Guide",
        "# Bitter-Lesson Gate — before adding scaffolding",
        "# Bitter-Lesson Gate before adding scaffolding",
      ].join("\n\n")
    ),
  ]);
  const targetSections = new Map(graph.sections.map((section) => [section.id, section.anchor]));
  assert.deepEqual(
    graph.references.map(({ target }) => {
      if (target.status === "unresolved") return target.reason;
      assert.ok(target.sectionId);
      return targetSections.get(target.sectionId);
    }),
    [
      "l3--retry--repair-loop-policy-led",
      "missing-anchor",
      "l3--retry--repair-loop-policy-led",
      "missing-anchor",
      "odd--guide",
      "odd--guide-1",
      "missing-anchor",
      "missing-anchor",
      "mixed--guide",
      "bitter-lesson-gate-before-adding-scaffolding",
    ]
  );
});

test("capture and impact separate deleted eligible targets, missing anchors, and exclusions", async () => {
  const root = await mkdtemp(join(tmpdir(), "penny-kb-references-"));
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root });
    async function put(path: string, text: string | Buffer) {
      const absolute = join(root, path);
      await mkdir(dirname(absolute), { recursive: true });
      await writeFile(absolute, text);
    }
    const outside = "docs/humans/outside.MD";
    const removed = "docs/agents/removed.MD";
    await put(
      sourcePath,
      [
        "[Removed](removed.MD#heading)",
        "[Unknown anchor](guide.MD#absent)",
        "[Outside](../humans/outside.MD#heading)",
        "[Ignored](ignored.md)",
        "[Absent but ignored](ignored-absent.md)",
        "[Symlink](symlink.md)",
        "[Symlink ancestor](alias/child.md)",
        "[Backup](copy.BAK.MD)",
      ].join("\n")
    );
    await put(targetPath, "# Heading\n");
    await put(removed, "# Heading\n");
    // Any content read of these excluded targets would fail exact UTF-8 capture.
    const invalid = Buffer.from([0xff]);
    await put(outside, invalid);
    await put("docs/agents/ignored.md", invalid);
    await put("docs/agents/copy.BAK.MD", invalid);
    await put(".gitignore", "/docs/agents/ignored*.md\n");
    await symlink(join(root, outside), join(root, "docs/agents/symlink.md"));
    await symlink(join(root, "docs/humans"), join(root, "docs/agents/alias"));
    const former = await captureCorpus(root);
    assert.deepEqual(
      former.documents.map(({ path }) => path),
      [targetPath, removed, sourcePath]
    );
    await rm(join(root, removed));
    const captured = await captureCorpus(root);
    assert.notEqual(captured.revision, former.revision);
    assert.deepEqual([...(captured.missingTargets ?? [])], [removed]);
    const projection = buildProjection(captured);
    assert.equal(projection.kind, "ready");
    assert.equal(projection.counts.brokenLinks, 2);
    assert.equal(projection.counts.outsideAdmittedRoots, 1);
    assert.equal(projection.counts.excludedTargets, 5);
    const { generation, manifest } = projection;
    const items = [...generation.documents, ...generation.chunks, ...generation.entities];
    const head = {
      generationId: "fixture",
      indexIdentity: generation.indexIdentity,
    };
    const lookedUp: string[] = [];
    const reader: ReturnType<ImpactReadPorts["reader"]> = {
      status: () =>
        Promise.resolve({
          health: "available",
          freshness: "current",
          current: head,
          previous: null,
        }),
      getItem: (_selection, id) => {
        lookedUp.push(id);
        return Promise.resolve(items.find((item) => item.id === id) ?? null);
      },
      chunks: (_selection, id) =>
        Promise.resolve({
          items: generation.chunks.filter(({ documentId }) => documentId === id),
          nextAfter: null,
        }),
      neighbors: () => Promise.reject(new Error("Unneeded fixture query")),
    };
    const graph = new ImpactGeneration(
      reader,
      { mode: "current", headId: head.generationId, expectedIndexIdentity: head.indexIdentity },
      16,
      undefined,
      new Map(captured.documents.map((doc) => [doc.path, doc])),
      captured.missingTargets
    );
    const diagnostics = await Promise.all(generation.edges.map((edge) => graph.brokenLink(edge)));
    assert.deepEqual(
      diagnostics.flatMap((diagnostic) =>
        diagnostic ? [[diagnostic.reason, diagnostic.targetPath]] : []
      ),
      [
        ["not-admitted", removed],
        ["missing-anchor", targetPath],
      ]
    );
    assert.ok(lookedUp.includes(projectionDocumentId(targetPath)));
    for (const path of [outside, "docs/agents/ignored.md", "docs/agents/alias/child.md"]) {
      assert.ok(!lookedUp.includes(projectionDocumentId(path)));
    }

    // An old companion cannot pass current-head verification even with the current corpus revision.
    const legacyHead = {
      ...head,
      indexIdentity: sha256(JSON.stringify(["penny.kb.projection.v3", captured.revision, null])),
    };
    const legacyManifest = {
      kind: "entity" as const,
      id: projectionManifestId,
      name: JSON.stringify({
        version: 3,
        metadata: {
          kind: manifest.kind,
          worktreeId: manifest.worktreeId,
          corpusRevision: manifest.corpusRevision,
          semantic: manifest.semantic,
        },
      }),
    };
    assert.equal(readProjectionMetadata(legacyManifest), null);
    const prior = {
      mode: "previous" as const,
      headId: "current",
      previousId: legacyHead.generationId,
    };
    const historicalReader = { getItem: async () => legacyManifest };
    const historicalManifest = await readProjectionManifest(
      historicalReader,
      prior,
      legacyHead,
      captured.worktreeId
    );
    assert.equal(historicalManifest?.corpusRevision, captured.revision);
    assert.equal(
      await readProjectionManifest(
        historicalReader,
        prior,
        { ...legacyHead, indexIdentity: "0".repeat(64) },
        captured.worktreeId
      ),
      null
    );
    const sample = generation.entities.find(
      (e) => e.id !== projectionManifestId && readProjectionMetadata(e)?.kind === "section"
    );
    assert.ok(sample);
    const section = readProjectionMetadata(sample);
    const oldRow = { ...sample, name: JSON.stringify({ version: 3, metadata: section }) };
    assert.deepEqual(readRetainedMetadata(oldRow), section);
    assert.equal(readProjectionMetadata(oldRow), null);
    assert.equal(readRetainedMetadata({ ...oldRow, id: projectionManifestId }), null);
    const status = await knowledgeBaseStatus(root, {
      reader: () => ({
        status: () =>
          Promise.resolve({
            health: "available",
            freshness: "unverified",
            current: legacyHead,
            previous: null,
          }),
        getItem: () => Promise.resolve(legacyManifest),
      }),
    });
    assert.equal(status.kind, "incomplete");

    // A policy-only change can invalidate a previously confirmed missing verdict.
    await put(".gitignore", "/docs/agents/ignored*.md\n/docs/agents/removed.MD\n");
    assert.equal(await recheckCorpus(root, captured), false);
    const ignored = buildProjection(await captureCorpus(root));
    assert.equal(ignored.kind, "ready");
    assert.equal(ignored.counts.brokenLinks, 1);
    assert.equal(ignored.counts.excludedTargets, 6);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
