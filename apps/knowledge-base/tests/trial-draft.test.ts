import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureCorpus } from "../src/corpus.js";
import { buildProjection, projectionDocumentId } from "../src/projection.js";
import { createKnowledgeBaseRoute, type RouteReader } from "../src/route.js";
import { ROUTE_SOURCE_BYTES } from "../src/route-contract.js";
import { makeDraft, NOTES, type Draft } from "../trial/draft.js";
import { sha, snapshot, type Sources } from "../trial/files.js";
import { run } from "../trial/run.js";
import { stage } from "../trial/transition.js";

const publicRoot = fileURLToPath(new URL("../../../", import.meta.url));
const protocol = "docs/penny/artifact-access.md";
let source: Sources;
let draft: Draft;
let scratch: string;

function original(path: string) {
  const text = source.get(path);
  if (text === undefined) throw new Error(`Missing public original: ${path}`);
  return text;
}
function draftClaim(target: string) {
  const claim = draft.claims.find((c) => c.target === target);
  if (!claim) throw new Error(`Missing draft claim: ${target}`);
  return claim;
}
function getDirectory(result: unknown) {
  if (
    !result ||
    typeof result !== "object" ||
    !("directory" in result) ||
    typeof result.directory !== "string"
  )
    throw new Error("Expected a materialized bundle");
  return result.directory;
}

beforeAll(async () => {
  source = await snapshot(publicRoot);
  draft = makeDraft(source);
  scratch = await mkdtemp(join(tmpdir(), "penny-t10-draft-test-"));
});
afterAll(async () => {
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

describe("public challenger draft", () => {
  it("maps root prose and derives direct independently checked scopes, not a replacement tree", () => {
    const security = draftClaim("docs/agents/coding/security/security-invariants.md");
    expect(
      security.ancestry.map(({ owner, modality, scope }) => [owner.path, modality, scope])
    ).toEqual([
      [
        "AGENTS.md",
        "MUST READ FOR",
        "repository changes or reviews, code-affecting or Penny-system-affecting tasks, and Pi-platform questions",
      ],
      ["docs/agents/AGENTS.md", "MUST READ FOR", "every code-affecting task"],
      ["docs/agents/coding/AGENTS.md", "MUST READ FOR", "every code-affecting task"],
      ["docs/agents/coding/security/AGENTS.md", "MUST READ FOR", "every code-affecting task"],
    ]);
    const consult = draftClaim("docs/agents/skills/quick-reference.md");
    expect(consult.ancestry.at(-2)).toMatchObject({ label: "Skills", modality: "READ WHEN" });
    expect(consult.ancestry.at(-1)).toMatchObject({
      modality: "CONSULT WHEN",
      scope: "checking a completed skill implementation against its build checklist",
    });
    const compaction = draftClaim("docs/penny/compaction-protocol.md");
    expect(compaction.ancestry.map(({ scope }) => scope)).toEqual([
      "a trusted system trigger activates a Penny protocol",
      "a `[RESUME-REFS v2]` block appears",
    ]);
    expect(draft.overlay.bootstrap).toContain("Read every mandatory baseline on the active route");
    expect(draft.overlay.bootstrap).toContain("Exact handoff bytes use `artifact_read`");
    expect(draft.overlay.bootstrap).toContain(
      "conventional graph entry does not deliver protocol originals"
    );
    expect(draft.overlay.bootstrap).not.toContain("docs/agents/AGENTS.md");
    expect(draft.overlay.bootstrap).not.toContain(security.to.path);
    expect(draft.overlay.mappings).toHaveLength(draft.rootAndIndexObligations.length);
    const staged = stage(source, { ...draft.overlay, review: "pure structure check" });
    for (const [path, text] of source) {
      if (path.endsWith("/AGENTS.md")) expect(staged.output.has(`challenger/${path}`)).toBe(false);
      if (!path.endsWith("AGENTS.md")) expect(staged.output.get(`challenger/${path}`)).toBe(text);
    }
    for (const doc of draft.overlay.routingDocuments) {
      expect(doc.path.startsWith(NOTES)).toBe(true);
      expect(Buffer.byteLength(doc.text)).toBeLessThanOrEqual(ROUTE_SOURCE_BYTES);
    }
  });

  it("keeps inactive dependencies visible, including a wrapped link the installed scanner misses", () => {
    const review = draft.referenceReview;
    expect(review.semanticEquivalenceEstablished).toBe(false);
    const wrapped = review.inactiveLinks.find(
      (m) =>
        m.path === "docs/agents/coding/lit/lit.md" &&
        m.target === "docs/agents/coding/tailwind/AGENTS.md"
    );
    expect(wrapped).toMatchObject({
      graphRecognized: false,
      directClaimNotes: [`${NOTES}agents-coding-tailwind-1.md`],
    });
    if (!wrapped) throw new Error("Missing wrapped cross-reference");
    expect(wrapped.assessment).toContain("only for caller-selected Lit + Tailwind");
    expect(review.inactiveLinks).toContainEqual(
      expect.objectContaining({
        path: "docs/agents/coding/refactoring/data-models.md",
        target: "docs/agents/coding/data-systems/AGENTS.md",
        graphRecognized: true,
      })
    );
    expect(
      review.literalMentions.some(
        ({ path }) => path === "docs/agents/prompts/cognitive-frame-standards.md"
      )
    ).toBe(true);
    expect(review.unchangedResolvedDependencies).toBeGreaterThan(0);
  });

  it("fails closed on unrecognized root and nested constructs, and on orphan sources", () => {
    const changed = new Map(source);
    changed.set("AGENTS.md", original("AGENTS.md").replace("Stop when", "Never stop when"));
    expect(() => makeDraft(changed)).toThrow(/Unrecognized root obligation.*AGENTS\.md:/);
    changed.set("AGENTS.md", original("AGENTS.md"));
    const coding = "docs/agents/coding/AGENTS.md";
    changed.set(coding, `${original(coding)}\nOnly apply to X.\n`);
    expect(() => makeDraft(changed)).toThrow(/Unrecognized route construct.*coding\/AGENTS\.md:/);
    changed.set(
      coding,
      original(coding).replace("quality contracts", "quality [contracts](conventions.md)")
    );
    expect(() => makeDraft(changed)).toThrow(/Unrecognized route construct/);
    changed.set(coding, original(coding));
    changed.set("docs/agents/coding/orphan.md", "# No entry\n");
    expect(() => makeDraft(changed)).toThrow(/missing route for docs\/agents\/coding\/orphan\.md/);
  });

  it("requires exact separately reviewed bytes, keeps rehearsal distinct, and preflights public scratch", async () => {
    const serialized = `${JSON.stringify(draft, null, 2)}\n`;
    const packet = join(scratch, "draft.json");
    const approval = join(scratch, "review.json");
    await writeFile(packet, serialized);
    const checked = {
      rootAndAllRouteScopes: true,
      exceptionsAndSubstantiveDependencies: true,
      trustedTriggersAndTransports: true,
      inactiveIndexReferencesAndLimits: true,
      offlineProjectionAndFixtureOnly: true,
    };
    const review = {
      decision: "scratch-only",
      draftSha256: sha(serialized),
      reviewRef: "fixture-only test review",
      checked,
    };
    const gate = () => run(["stage-reviewed", publicRoot, scratch, packet, approval]);
    await writeFile(approval, JSON.stringify({ ...review, checked: {} }));
    await expect(gate()).rejects.toThrow(/complete scratch-only review/);
    await writeFile(approval, JSON.stringify({ ...review, draftSha256: "0".repeat(64) }));
    await expect(gate()).rejects.toThrow(/exact draft bytes/);
    await writeFile(approval, JSON.stringify(review));
    await writeFile(packet, `${serialized} `);
    await expect(gate()).rejects.toThrow(/keep the exact emitted bytes/);
    await writeFile(packet, serialized.replace("stopping rule", "other rule"));
    await expect(gate()).rejects.toThrow(/current generated overlay and source baseline/);
    await expect(run(["stage", publicRoot, scratch, packet])).rejects.toThrow(/Invalid command/);
    expect((await readdir(scratch)).sort()).toEqual(["draft.json", "review.json"]);
    await writeFile(packet, serialized);
    const smoke = await run(["preflight", publicRoot, scratch, packet]);
    expect(smoke).toMatchObject({
      receipt: {
        format: "penny-routing-preflight-v1",
        purpose: "offline-rehearsal-not-reviewed",
        runtimeQualified: false,
        projection: { directClaims: draft.claims.length, gatedTargets: 5 },
      },
    });
    const rehearsal = getDirectory(smoke);
    expect(await readFile(join(rehearsal, "custody", "docs/penny/AGENTS.md.bak"), "utf8")).toBe(
      original("docs/penny/AGENTS.md")
    );
    await expect(
      readFile(join(rehearsal, "challenger/docs/penny/AGENTS.md"))
    ).rejects.toMatchObject({ code: "ENOENT" });
    const result = await gate();
    expect(result).toMatchObject({
      receipt: {
        format: "penny-routing-stage-v1",
        purpose: "reviewed-scratch-only",
        transitionReview: review.reviewRef,
        conditionsEstablished: false,
        runtimeQualified: false,
      },
    });
    expect(getDirectory(result)).not.toBe(rehearsal);
  });

  it("serves the staged protocol route as explicit evidence while withholding the original without a host gate", async () => {
    const packet = join(scratch, "route-draft.json");
    await writeFile(packet, `${JSON.stringify(draft, null, 2)}\n`);
    const result = await run(["preflight", publicRoot, scratch, packet]);
    const root = join(getDirectory(result), "challenger");
    // Git only supplies the isolated admission fixture. No graph service is used.
    execFileSync("git", ["-c", "init.defaultBranch=fixture", "init", "-q"], {
      cwd: root,
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    });
    const corpus = await captureCorpus(root);
    const projected = buildProjection(corpus);
    if (projected.kind !== "ready") throw new Error("Scratch projection refused");
    const { generation } = projected;
    const claim = draftClaim(protocol);
    const notes = projectionDocumentId(claim.to.path);
    const edge = generation.edges.find(
      (e) =>
        e.to === projectionDocumentId(protocol) &&
        generation.chunks.some((c) => c.id === e.from && c.documentId === notes)
    );
    if (!edge) throw new Error("Installed projection did not recognize the protocol route");
    const items = new Map(
      [...generation.documents, ...generation.entities, ...generation.chunks].map((i) => [i.id, i])
    );
    const unavailable = () => {
      throw new Error("Unexpected offline read port");
    };
    const reader: RouteReader = {
      async status(expected) {
        return {
          health: "available",
          freshness: expected ? "current" : "unverified",
          current: {
            generationId: "00000000-0000-4000-8000-000000000000",
            indexIdentity: generation.indexIdentity,
          },
          previous: null,
        };
      },
      async getItem(_selection, id) {
        return items.get(id) ?? null;
      },
      async reference(_selection, ids) {
        return ids.includes(edge.id) ? edge : null;
      },
      candidates: unavailable,
      neighbors: unavailable,
      documentEdges: unavailable,
    };
    const engine = createKnowledgeBaseRoute(root, { reader: () => reader });
    expect(await engine.read({ action: "lookup", by: "reference", value: edge.id })).toMatchObject({
      status: "ok",
      closure: "not-evaluated",
      relationships: [
        {
          kind: "explicit",
          authored: null,
          target: { status: "resolved", locator: { path: protocol } },
          source: { path: claim.to.path },
          trigger: "not-verified-by-discovery",
        },
      ],
    });
    const note = await engine.read({ action: "source", path: claim.to.path });
    if (note.status !== "source") throw new Error("Could not read the route claim after lookup");
    expect(note.complete).toBe(true);
    expect(note.text).toContain("READ WHEN a trusted system trigger activates a Penny protocol");
    expect(note.text).toContain(
      "READ WHEN a delegation returns an artifact reference and exact bytes matter, or when `artifact_read` fails"
    );
    expect(note.text).not.toContain("## Result contract");
    const request = { action: "source", path: protocol };
    expect(await engine.read(request)).toMatchObject({
      status: "refused",
      reason: "trusted-trigger-not-verified",
    });
    expect(await engine.read({ ...request, trustedTrigger: true })).toMatchObject({
      status: "refused",
      stage: "input",
    });
    expect(
      await engine.read(request, {
        allowProtocolSource: ({ path, digest }) =>
          path === protocol && digest === sha(original(protocol)),
      })
    ).toMatchObject({ status: "source", complete: true, text: original(protocol) });
  });
});
