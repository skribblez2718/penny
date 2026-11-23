import { posix } from "node:path";
import {
  buildProjection,
  projectionMetadataId,
  readProjectionMetadata,
} from "../src/projection.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { fingerprint, insist, sha, type Sources } from "./files.js";
import { selectorsFor } from "./selectors.js";
import { inactiveIndexReferences } from "./transition.js";

interface Claim {
  target: string;
  protocol: boolean;
  to: { path: string; first: number; last: number };
  ancestry: readonly {
    owner: { path: string; first: number };
    modality: string;
    scope: string;
    description: string;
  }[];
}

const modalities = new Map([
  ["MUST READ FOR", "required"],
  ["READ WHEN", "conditional"],
  ["CONSULT WHEN", "optional"],
]);

const docs = (files: Sources) =>
  [...files]
    .filter(([path]) => path !== "AGENTS.md")
    .map(([path, text]) => ({ path, text, digest: sha(text) }));

const proseAssessments: Readonly<Record<string, string>> = {
  "docs/agents/pi-platform.md":
    "Describes startup/ordinary-read behavior. Check prompt assembly separately; no path substitution for this description.",
  "docs/agents/architecture/project-standards.md":
    "Active project standard/release checklist, not retired. Isolated fixtures are not a standards change or publication-ready checkout.",
  "docs/agents/documentation/agents-md-standard.md":
    "Current authoritative incumbent grammar and examples. The experiment deliberately differs; do not treat fixture topology as a new standard.",
  "docs/agents/documentation/new-project-bootstrap.md":
    "Current project bootstrap policy and examples. Applies to durable projects, not scratch fixtures; exact incumbent paths are not candidate navigation.",
  "docs/agents/prompts/architecture.md":
    "Describes prompt-layer placement or trust. Root remains separate; stage does not verify prompt assembly.",
  "docs/agents/prompts/cognitive-frame-standards.md":
    "Current prompt ownership rules and tree descriptions. Preserve trigger-vs-path and frame boundaries; trial topology does not revise the standard.",
  "docs/agents/agents/system-prompt-security.md":
    "Diagram/context label, not a dependency link. Preserve the project-index trust boundary.",
};

export function auditReferences(incumbent: Sources, candidate: Sources, claims: readonly Claim[]) {
  const old = buildProvenanceGraph(docs(incumbent));
  const current = buildProvenanceGraph(docs(candidate));
  const retired = new Map([...incumbent].filter(([path]) => !candidate.has(path)));
  const unchanged = (path: string) => incumbent.get(path) === candidate.get(path);
  const byId = new Map(current.references.map((ref) => [ref.id, ref]));
  let unchangedResolvedDependencies = 0;
  for (const ref of old.references) {
    if (
      ref.target.status !== "resolved" ||
      !unchanged(ref.from.locator.path) ||
      !unchanged(ref.target.locator.path)
    )
      continue;
    const after = byId.get(ref.id);
    insist(
      after && JSON.stringify(ref) === JSON.stringify(after),
      `Substantive reference changed: ${ref.from.locator.path}:${ref.from.locator.startLine}`
    );
    unchangedResolvedDependencies++;
  }

  // The installed scanner recognizes reference-style/encoded destinations but may
  // miss wrapped Markdown labels. Supplement it with destination and literal probes;
  // these are review leads, not a complete Markdown/prose dependency parser.
  const links = new Map<
    string,
    { path: string; line: number; target: string; graphRecognized: boolean }
  >();
  for (const ref of old.references) {
    const { path, startLine: line } = ref.from.locator;
    const target = ref.target.status === "resolved" ? ref.target.locator.path : ref.target.path;
    if (!target || !retired.has(target) || !unchanged(path)) continue;
    links.set(JSON.stringify([path, line, target]), { path, line, target, graphRecognized: true });
    if (ref.definition) {
      const { path, startLine: line } = ref.definition;
      links.set(JSON.stringify([path, line, target]), {
        path,
        line,
        target,
        graphRecognized: true,
      });
    }
  }
  for (const ref of inactiveIndexReferences(candidate, retired)) {
    if (!unchanged(ref.path)) continue;
    const id = JSON.stringify([ref.path, ref.line, ref.target]);
    if (!links.has(id)) links.set(id, { ...ref, graphRecognized: false });
  }
  const literalMentions = [];
  const coveredLines = new Set([...links.values()].map(({ path, line }) => `${path}:${line}`));
  for (const [path, source] of incumbent) {
    if (!unchanged(path)) continue;
    for (const [i, quotation] of source.split(/\r?\n/u).entries()) {
      const line = i + 1;
      if (quotation.includes("AGENTS.md") && !coveredLines.has(`${path}:${line}`)) {
        literalMentions.push({
          path,
          line,
          quotation,
          assessment:
            proseAssessments[path] ??
            "Unclassified index mention; review in context, including path and any read obligation.",
        });
      }
    }
  }
  const inactiveLinks = [...links.values()].map(({ path, line, target, graphRecognized }) => {
    const replacement = claims.filter(({ ancestry }) =>
      ancestry.some(({ owner }) => owner.path === target)
    );
    return {
      path,
      line,
      target,
      graphRecognized,
      quotation: incumbent.get(path)?.split(/\r?\n/u)[line - 1],
      assessment:
        "Retired-index relationship; inspect in context before relying on it. Candidate notes are not redirects.",
      directClaimNotes: [...new Set(replacement.map(({ to }) => to.path))].sort(),
    };
  });
  return {
    unchangedResolvedDependencies,
    inactiveLinks,
    literalMentions,
    semanticEquivalenceEstablished: false,
  };
}

/** Validate the representation used by the installed reader, without a database. */
export function checkDraftProjection(candidate: Sources, claims: readonly Claim[]) {
  const projected = buildProjection({
    worktreeId: sha("penny-offline-trial"),
    revision: fingerprint(candidate),
    documents: docs(candidate),
  });
  insist(projected.kind === "ready", "Offline projection refused");
  const { generation } = projected;
  const meta = new Map(generation.entities.map((item) => [item.id, item]));
  const chunks = new Map(generation.chunks.map((item) => [item.id, item]));
  const claimPaths = new Set(claims.map(({ to }) => to.path));
  const direct = new Map(
    claims.map((claim) => [JSON.stringify([claim.to.path, claim.to.last]), claim])
  );
  // One ordinary backlink per selector per note, including every split part.
  const memberships = new Set(
    claims.flatMap(({ to, ancestry }) =>
      selectorsFor(ancestry).map(({ anchor }) => JSON.stringify([to.path, anchor]))
    )
  );
  const selectorBacklinks = memberships.size;
  let gatedTargets = 0;
  for (const edge of generation.edges) {
    const evidence = readProjectionMetadata(
      meta.get(projectionMetadataId("edge", edge.id)) ?? null
    );
    if (evidence?.kind !== "reference") continue;
    const { from, target, route, syntax, rawTarget } = evidence.reference;
    if (!claimPaths.has(from.locator.path)) continue;
    const key = JSON.stringify([from.locator.path, from.locator.startLine]);
    const claim = direct.get(key);
    if (!claim) {
      const anchor = posix.join(posix.dirname(from.locator.path), rawTarget);
      insist(
        edge.kind === "explicit" &&
          syntax === "inline" &&
          route === null &&
          target.status === "resolved" &&
          target.sectionId !== null &&
          edge.to === target.sectionId &&
          memberships.delete(JSON.stringify([from.locator.path, anchor])),
        `Unexpected or unresolved selector backlink in ${from.locator.path}: ${rawTarget}`
      );
      continue;
    }
    const chunk = chunks.get(edge.evidenceChunkId);
    const leaf = claim.ancestry.at(-1);
    const ancestorScopes = claim.ancestry
      .slice(0, -1)
      .map(({ modality, scope }) => `${modality} ${scope}`);

    insist(
      edge.kind === "explicit" &&
        syntax === "inline" &&
        leaf !== undefined &&
        route !== null &&
        modalities.get(leaf.modality) === route.modality &&
        route.scope ===
          `${leaf.scope} (within all ancestor scopes: ${ancestorScopes.join("; ")})` &&
        route.description === leaf.description &&
        route.locator.startLine === claim.to.last &&
        target.status === "resolved" &&
        target.locator.path === claim.target &&
        target.sectionId === null &&
        edge.to === target.documentId &&
        target.activation === (claim.protocol ? "trusted-trigger-required" : "discovery-only") &&
        chunk?.id === from.sectionId &&
        edge.from === from.sectionId &&
        chunk.startLine === claim.to.first &&
        claim.ancestry.every(({ owner, modality, scope, description }) =>
          chunk.text.includes(
            `${modality} ${scope} — ${description} (from ${owner.path}:${owner.first})`
          )
        ),
      `Installed projection lost direct claim or its evidence: ${claim.target}`
    );
    direct.delete(key);
    if (claim.protocol) gatedTargets++;
  }
  insist(direct.size === 0, "Installed projection omitted a direct route claim");
  insist(memberships.size === 0, "Installed projection omitted a topic selector backlink");
  return {
    documents: generation.documents.length,
    directClaims: claims.length,
    selectorBacklinks,
    gatedTargets,
    representation: "typed-authored-routes-with-inherited-scope",
  };
}
