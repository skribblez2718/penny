import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { captureCorpus } from "../src/corpus.js";
import { buildProjection, projectionDocumentId } from "../src/projection.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { createKnowledgeBaseRoute, type RouteReader } from "../src/route.js";
import { ROUTE_SOURCE_BYTES } from "../src/route-contract.js";
import { makeDraft, NOTES, type Draft } from "../trial/draft.js";
import { sha, snapshot, type Sources } from "../trial/files.js";
import { run } from "../trial/run.js";
import { stage } from "../trial/transition.js";

const checkout = fileURLToPath(new URL("../../../", import.meta.url));
let candidate: string;
let publicRoot: string;
let sandbox: string;
const protocol = "docs/penny/artifact-access.md";
// The two staging cases recapture the full admitted public corpus and
// materialize/read back every staged file. Measured isolated runs take 6–9s;
// the budget absorbs filesystem/CI variance without changing the unit-test default.
const TRIAL_IO_TEST_TIMEOUT_MS = 30_000;
let source: Sources;
let draft: Draft;
let proposed: string;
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
  // This is a migration rehearsal, not a live A/B arm. Pin the two historical
  // input roles independently of which prompt happens to be active in Pi.
  sandbox = await mkdtemp(join(tmpdir(), "penny-t10-draft-test-"));
  candidate = join(sandbox, "challenger");
  await mkdir(candidate, { mode: 0o700 });
  await writeFile(
    join(candidate, "AGENTS.md"),
    await readFile(new URL("./fixtures/challenger.txt", import.meta.url))
  );
  publicRoot = join(sandbox, "incumbent");
  scratch = join(sandbox, "out");
  await mkdir(scratch, { mode: 0o700 });
  execFileSync("git", ["init", "-q", publicRoot]);
  source = await snapshot(checkout);
  source.set(
    "AGENTS.md",
    await readFile(new URL("./fixtures/incumbent.txt", import.meta.url), "utf8")
  );
  for (const [path, text] of source) {
    await mkdir(dirname(join(publicRoot, path)), { recursive: true });
    await writeFile(join(publicRoot, path), text);
  }
  proposed = await readFile(join(candidate, "AGENTS.md"), "utf8");
  draft = makeDraft(source, proposed);
});
afterAll(async () => {
  if (sandbox) await rm(sandbox, { recursive: true, force: true });
});

it("pins both native terminal roots and full byte lengths, not the host bootstrap", async () => {
  const fixture = join(sandbox, "native-inputs");
  execFileSync("git", ["init", "-q", fixture]);
  await mkdir(join(fixture, "docs/agents"), { recursive: true });
  const inputs = {
    "AGENTS.document.md": "# Document\n",
    "AGENTS.graph.md": "# Graph\n",
    "docs/agents/guide.md": "🧪\r\n",
  };
  await writeFile(join(fixture, "AGENTS.md"), "host-only");
  await expect(run(["terminal-inputs", fixture])).rejects.toThrow();
  for (const [path, body] of Object.entries(inputs)) await writeFile(join(fixture, path), body);
  expect(await run(["terminal-inputs", fixture])).toEqual(
    Object.entries(inputs).map(([path, text]) => ({
      path,
      digest: sha(text),
      bytes: Buffer.byteLength(text),
    }))
  );
});

describe("public challenger draft", () => {
  it("maps root prose and derives direct independently checked scopes, not a replacement tree", () => {
    const security = draftClaim("docs/agents/security/coding/security-invariants.md");
    expect(
      security.ancestry.map(({ owner, modality, scope }) => [owner.path, modality, scope])
    ).toEqual([
      [
        "AGENTS.md",
        "MUST READ FOR",
        "repository changes or reviews, code-affecting or Penny-system-affecting tasks, and Pi-platform questions",
      ],
      [
        "docs/agents/AGENTS.md",
        "READ WHEN",
        "assessing security, threat modeling, handling incidents, governing gates, testing security or managing findings and remediation",
      ],
      ["docs/agents/security/AGENTS.md", "MUST READ FOR", "every code-affecting task"],
      ["docs/agents/security/coding/AGENTS.md", "MUST READ FOR", "every code-affecting task"],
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
    expect(draft.overlay.bootstrap).toBe(proposed);
    expect(draft.overlay.bootstrap).not.toContain("docs/agents/AGENTS.md");
    expect(draft.overlay.bootstrap).not.toContain(security.to.path);
    expect(draft.overlay.mappings).toHaveLength(draft.rootAndIndexObligations.length);
    const staged = stage(source, { ...draft.overlay, review: "pure structure check" });
    expect(staged.output.get("incumbent/AGENTS.md")).toBe(original("AGENTS.md"));
    expect(staged.output.get("challenger/AGENTS.md")).toBe(proposed);

    for (const [path, text] of source) {
      if (path.endsWith("/AGENTS.md")) expect(staged.output.has(`challenger/${path}`)).toBe(false);
      if (!path.endsWith("AGENTS.md")) expect(staged.output.get(`challenger/${path}`)).toBe(text);
    }
    for (const doc of draft.overlay.routingDocuments) {
      expect(doc.path.startsWith(NOTES)).toBe(true);
      expect(Buffer.byteLength(doc.text)).toBeLessThanOrEqual(ROUTE_SOURCE_BYTES);
    }
  });

  it("keeps a permission review's required baseline distinct from optional identity guidance in both arms", () => {
    const path = "docs/agents/security/coding/authorization.md";
    const { output } = stage(source, { ...draft.overlay, review: "offline fixture" });
    for (const arm of ["incumbent/", "challenger/"]) {
      const graph = buildProvenanceGraph(
        [...output]
          .filter(([key]) => key.startsWith(`${arm}docs/`))
          .map(([key, text]) => ({ path: key.slice(arm.length), text, digest: sha(text) }))
      );
      const typedTargets = graph.references
        .filter((ref) => ref.from.locator.path === path && ref.route)
        .map((ref) => [
          ref.target.status === "resolved" && ref.target.locator.path,
          ref.route?.modality,
        ]);
      expect(typedTargets).toContainEqual([
        "docs/agents/security/coding/security-invariants.md",
        "required",
      ]);
      expect(typedTargets).toContainEqual([
        "docs/agents/security/coding/authentication.md",
        "optional",
      ]);
    }
  });

  it("resolves the combined-stack links and exposes every candidate at the three selector sections", () => {
    const { output } = stage(source, { ...draft.overlay, review: "offline fixture" });
    const graph = buildProvenanceGraph(
      [...output].flatMap(([p, text]) =>
        p.startsWith("challenger/docs/")
          ? [{ path: p.slice("challenger/".length), text, digest: sha(text) }]
          : []
      )
    );
    const coding = "docs/agents/coding/";
    const lit = `${coding}lit/lit.md`;
    const tailwind = `${coding}tailwind/tailwind.md`;
    const conventions = `${coding}conventions.md`;
    const invariants = "docs/agents/security/coding/security-invariants.md";
    for (const [from, to] of [
      [lit, tailwind],
      [tailwind, lit],
    ]) {
      const route = graph.references.find(
        (ref) =>
          ref.from.locator.path === from &&
          ref.target.status === "resolved" &&
          ref.target.locator.path === to
      )?.route;
      expect(route).toMatchObject({
        modality: "conditional",
        scope: "the caller selects both Lit and Tailwind CSS",
      });
      expect(route?.description).toContain("fetch the current Lit styles API");
    }
    for (const from of [conventions, lit]) {
      const baseline = graph.references.find(
        (ref) =>
          ref.from.locator.path === from &&
          ref.route &&
          ref.target.status === "resolved" &&
          ref.target.locator.path === invariants
      );
      expect(baseline?.route?.modality).toBe("required");
      expect(baseline?.route?.description).toContain("every triggered specialist guide");
      expect(baseline?.rawTarget).toMatch(/#applies-when$/u);
    }
    expect(original(conventions)).toContain("including combined concerns");
    expect(original(`${coding}refactoring/data-models.md`)).toContain(
      "When a refactor affects durable data or an external format"
    );
    // Walk incoming section links, then outgoing leaf rules. The independent
    // oracle is the original branch membership, not the compiler's claim list.
    for (const [selector, anchor, scope] of [
      [conventions, "subject-guidance", coding],
      [invariants, "applies-when", "docs/agents/security/coding/"],
      [
        `${coding}refactoring/data-models.md`,
        "durable-data-and-external-formats",
        `${coding}data-systems/`,
      ],
    ]) {
      const section = graph.sections.find(
        (s) => s.locator.path === selector && s.anchor === anchor
      );
      if (!section) throw new Error(`Missing selector: ${selector}#${anchor}`);
      const backlinks = graph.references.filter(
        (ref) =>
          ref.from.locator.path.startsWith(NOTES) &&
          ref.target.status === "resolved" &&
          ref.target.sectionId === section.id
      );
      expect(backlinks.every((ref) => ref.route === null)).toBe(true);
      const notes = new Set(backlinks.map((ref) => ref.from.locator.path));
      const targets = graph.references.flatMap((ref) =>
        notes.has(ref.from.locator.path) && ref.route && ref.target.status === "resolved"
          ? [ref.target.locator.path]
          : []
      );
      expect(targets.sort()).toEqual(
        [...source.keys()]
          .filter((path) => path.startsWith(scope) && !path.endsWith("/AGENTS.md"))
          .sort()
      );
    }
    // These ordinary source links are valid in the incumbent tree. The rehearsal
    // retires their index targets, so each must remain an explicit review item,
    // not a silent redirect to one arbitrarily selected descendant.
    expect(draft.referenceReview.inactiveLinks).toMatchObject([
      {
        path: "docs/agents/coding/security/canonical-guidance.md",
        target: "docs/agents/security/coding/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: invariants,
        target: "docs/agents/security/coding/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/governance/authorized-testing.md",
        target: "docs/agents/security/testing/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/governance/authorized-testing.md",
        target: "docs/agents/security/testing/web/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/testing/ai/service-workflows.md",
        target: "docs/agents/security/testing/ai/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/testing/hardware-ot/radio.md",
        target: "docs/agents/security/testing/network/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/testing/native/overview.md",
        target: "docs/agents/security/testing/native/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/security/testing/network/web-runtimes.md",
        target: "docs/agents/security/testing/web/AGENTS.md",
        graphRecognized: true,
      },
      {
        path: "docs/agents/vocabulary/runtime-and-guidance.md",
        target: "docs/agents/capabilities/AGENTS.md",
        graphRecognized: true,
      },
    ]);
  });

  it("reports a wrapped retired link in addition to the baseline's known inactive links", () => {
    const path = "docs/agents/coding/lit/lit.md";
    const changed = new Map(source).set(
      path,
      `${original(path)}\nSee the [Tailwind\nmap](../tailwind/AGENTS.md).\n`
    );
    const review = makeDraft(changed, proposed).referenceReview;
    expect(review.semanticEquivalenceEstablished).toBe(false);
    expect(review.inactiveLinks).toMatchObject([
      ...draft.referenceReview.inactiveLinks,
      {
        path,
        target: "docs/agents/coding/tailwind/AGENTS.md",
        graphRecognized: false,
        directClaimNotes: [draftClaim("docs/agents/coding/tailwind/tailwind.md").to.path],
      },
    ]);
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
    expect(() => makeDraft(changed, proposed)).toThrow(/Unrecognized root obligation.*AGENTS\.md:/);
    changed.set("AGENTS.md", original("AGENTS.md"));
    const coding = "docs/agents/coding/AGENTS.md";
    changed.set(coding, `${original(coding)}\nOnly apply to X.\n`);
    expect(() => makeDraft(changed, proposed)).toThrow(
      /Unrecognized route construct.*coding\/AGENTS\.md:/
    );
    changed.set(
      coding,
      original(coding).replace("quality contracts", "quality [contracts](conventions.md)")
    );
    expect(() => makeDraft(changed, proposed)).toThrow(/Unrecognized route construct/);
    changed.set(coding, original(coding));
    changed.set("docs/agents/coding/orphan.md", "# No entry\n");
    expect(() => makeDraft(changed, proposed)).toThrow(
      /missing route for docs\/agents\/coding\/orphan\.md/
    );
  });

  it(
    "requires exact separately reviewed bytes, keeps rehearsal distinct, and preflights public scratch",
    async () => {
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
      const gate = () => run(["stage-reviewed", publicRoot, candidate, scratch, packet, approval]);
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
      const smoke = await run(["preflight", publicRoot, candidate, scratch, packet]);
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
    },
    TRIAL_IO_TEST_TIMEOUT_MS
  );

  it(
    "serves the staged protocol route as explicit evidence while withholding the original without a host gate",
    async () => {
      const packet = join(scratch, "route-draft.json");
      await writeFile(packet, `${JSON.stringify(draft, null, 2)}\n`);
      const result = await run(["preflight", publicRoot, candidate, scratch, packet]);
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
        [...generation.documents, ...generation.entities, ...generation.chunks].map((i) => [
          i.id,
          i,
        ])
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
      expect(
        await engine.read({ action: "lookup", by: "reference", value: edge.id })
      ).toMatchObject({
        status: "ok",
        closure: "not-evaluated",
        relationships: [
          {
            kind: "explicit",
            authored: {
              modality: "conditional",
              applicability: "not-evaluated",
              locator: { path: claim.to.path },
            },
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
    },
    TRIAL_IO_TEST_TIMEOUT_MS
  );
});
