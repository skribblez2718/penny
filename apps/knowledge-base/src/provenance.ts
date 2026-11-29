import {
  cleanComponent,
  hasActiveMarkdownExtension,
  inCorpusRoots,
  isEligibleMarkdownPath,
} from "./corpus-path.js";
import { fragmentLookup } from "./provenance-anchors.js";
import { headingSlug, readingRule, scanMarkdown } from "./provenance-markdown.js";
import { authoredDestination, decodeTarget } from "./reference-path.js";
import {
  atOffset,
  compareText,
  documentActivation,
  identity,
  sourceCoordinates,
  validateDocument,
} from "./provenance-source.js";
import type {
  MarkdownReference,
  ProvenanceGraph,
  ProvenanceInput,
  ReferenceTarget,
  Section,
  SourceDocument,
} from "./provenance-types.js";
import {
  admitProposal,
  admitProposals,
  proposalReferences,
  type ModelProposal,
  type ModelProposalBatch,
} from "./semantic-proposals.js";

export type * from "./provenance-types.js";
export type { ModelProposal, ModelProposalBatch, SourceQuote } from "./semantic-proposals.js";
export { searchLexical, searchSemantic } from "./semantic-retrieval.js";
export type {
  SearchHit,
  SemanticSearchOptions,
  SemanticSearchResult,
} from "./semantic-retrieval.js";

function nextOrdinal(counts: Map<string, number>, key: string): number {
  const ordinal = counts.get(key) ?? 0;
  counts.set(key, ordinal + 1);
  return ordinal;
}

function parseDocument(input: ProvenanceInput) {
  const id = identity("document", input.path);
  const { lines, locate } = sourceCoordinates(input);
  const end = input.text.length;
  const parsed = scanMarkdown(lines, end);
  const counts = new Map<string, number>();
  const usedAnchors = new Set<string>();
  const anchorSuffixes = new Map<string, number>();
  const drafts: {
    key: string;
    level: number;
    start: number;
    end: number;
    headingEnd: number | null;
    heading: string | null;
    anchor: string | null;
    parentId: string | null;
  }[] = [];
  const parents: typeof drafts = [];
  if (parsed.headings[0]?.start !== 0) {
    drafts.push({
      key: identity("section", id, null),
      level: 0,
      start: 0,
      end,
      headingEnd: null,
      heading: null,
      anchor: null,
      parentId: null,
    });
  }
  for (const heading of parsed.headings) {
    while (parents.length) {
      const parent = parents.at(-1);
      if (!parent || parent.level < heading.level) break;
      parent.end = heading.start;
      parents.pop();
    }
    const parentId = parents.at(-1)?.key ?? null;
    const ordinal = nextOrdinal(counts, JSON.stringify([parentId, heading.title]));
    const base = headingSlug(heading.title);
    let suffix = anchorSuffixes.get(base) ?? 0;
    let anchor = suffix === 0 ? base : `${base}-${suffix}`;
    while (usedAnchors.has(anchor)) anchor = `${base}-${++suffix}`;
    usedAnchors.add(anchor);
    anchorSuffixes.set(base, suffix + 1);
    const draft = {
      key: identity("section", id, parentId, heading.title, ordinal),
      level: heading.level,
      start: heading.start,
      end,
      headingEnd: heading.end,
      heading: heading.title,
      anchor,
      parentId,
    };
    drafts.push(draft);
    parents.push(draft);
  }
  const sections = drafts.map<Section>((draft, index) => {
    const next = drafts[index + 1];
    const section: Section = {
      id: draft.key,
      documentId: id,
      heading: draft.heading,
      headingLocator: draft.headingEnd === null ? null : locate(draft.start, draft.headingEnd),
      anchor: draft.anchor,
      reason: draft.level ? "heading" : next ? "preamble" : "unheaded",
      locator: locate(draft.start, next?.start ?? end),
      scope: locate(draft.start, draft.end),
      parentId: draft.parentId,
      previousId: drafts[index - 1]?.key ?? null,
      nextId: next?.key ?? null,
    };
    return section;
  });
  const document: SourceDocument = {
    ...input,
    id,
    locator: locate(0, end),
    activation: documentActivation(input.path),
    sectionIds: sections.map((s) => s.id),
  };
  const findSection = (offset: number) =>
    atOffset(sections, offset, (section) => section.locator.start);
  return {
    document,
    sections,
    findSection,
    findFragment: fragmentLookup(sections),
    locate,
    ...parsed,
  };
}

/** Use the same section identities and activation rule as the projection builder. */
export function* discoverySectionIds(documents: readonly ProvenanceInput[]): Iterable<string> {
  for (const input of documents) {
    const { document } = parseDocument(validateDocument(input));
    if (document.activation === "discovery-only") yield* document.sectionIds;
  }
}

type ParsedDocument = ReturnType<typeof parseDocument>;

function unresolved(
  reason: Extract<ReferenceTarget, { status: "unresolved" }>["reason"],
  path: string | null = null,
  fragment: string | null = null
): ReferenceTarget {
  return { status: "unresolved", reason, path, fragment };
}

function resolveLink(
  documents: ReadonlyMap<string, ParsedDocument>,
  from: SourceDocument,
  rawTarget: string,
  missingTargets: ReadonlySet<string> | undefined
): ReferenceTarget {
  const destination = decodeTarget(from.path, rawTarget);
  if (typeof destination === "string") return unresolved(destination);
  const { path, fragment } = destination;
  const parsed = documents.get(path);
  if (!parsed) {
    if (!inCorpusRoots(path)) return unresolved("outside-admitted-roots", path, fragment);
    if (!isEligibleMarkdownPath(path) || (missingTargets && !missingTargets.has(path)))
      return unresolved("excluded-target", path, fragment);
    return unresolved("not-admitted", path, fragment);
  }
  const section = fragment === null ? undefined : parsed.findFragment(fragment);
  if (fragment !== null && !section) return unresolved("missing-anchor", path, fragment);
  return {
    status: "resolved",
    documentId: parsed.document.id,
    sectionId: section?.id ?? null,
    locator: section?.scope ?? parsed.document.locator,
    activation: parsed.document.activation,
  };
}

function directChild(rawTarget: string): boolean {
  const parts = rawTarget.split("#", 1)[0]?.split("/") ?? [];
  if (
    parts.some(
      (part) => !cleanComponent(part) || part === "." || part === ".." || part.includes("%")
    )
  )
    return false;
  return parts.length === 1
    ? !!parts[0] && parts[0] !== "AGENTS.md" && hasActiveMarkdownExtension(parts[0])
    : parts.length === 2 && parts[1] === "AGENTS.md";
}

function references(
  source: ParsedDocument,
  documents: ReadonlyMap<string, ParsedDocument>,
  missingTargets: ReadonlySet<string> | undefined
): MarkdownReference[] {
  const counts = new Map<string, number>();
  const result: MarkdownReference[] = [];
  for (const link of source.links) {
    const section = source.findSection(link.start);
    if (!section) continue;
    const { definition, rawTarget } = authoredDestination(link, source.definitions);
    const target =
      link.syntax === "citation"
        ? unresolved("citation")
        : link.syntax === "reference" && !definition
          ? unresolved("undefined-reference")
          : resolveLink(documents, source.document, rawTarget, missingTargets);
    // Keep the incumbent index grammar direct-child only. In substantive Markdown,
    // the same explicit rule may cross directories, never corpus/admission boundaries.
    const eligibleRuleTarget = source.document.path.endsWith("/AGENTS.md")
      ? directChild(rawTarget)
      : target.status === "resolved" ||
        ((target.reason === "not-admitted" || target.reason === "missing-anchor") &&
          target.path !== null &&
          isEligibleMarkdownPath(target.path));
    const route =
      eligibleRuleTarget && link.syntax === "inline" && link.start === link.line.start + 2
        ? readingRule(link.line.text, rawTarget)
        : null;
    const ordinal = nextOrdinal(counts, JSON.stringify([section.id, link.syntax, link.target]));
    result.push({
      id: identity("reference", section.id, link.syntax, link.target, ordinal),
      kind: "explicit",
      syntax: link.syntax,
      from: { sectionId: section.id, locator: source.locate(link.start, link.end) },
      rawTarget,
      label: link.label,
      definition: definition ? source.locate(definition.start, definition.end) : null,
      route: route ? { ...route, locator: source.locate(link.line.start, link.line.end) } : null,
      target,
    });
  }
  return result;
}

/** Parse once, then check fresh proposals and previously approved evidence against the same graph. */
export function prepareProvenanceGraph(
  documents: readonly ProvenanceInput[],
  missingTargets?: ReadonlySet<string>
) {
  const parsed = new Map<string, ParsedDocument>();
  for (const input of documents.map(validateDocument).sort((a, b) => compareText(a.path, b.path))) {
    if (parsed.has(input.path)) throw new Error("Duplicate provenance document path");
    parsed.set(input.path, parseDocument(input));
  }
  const sources = [...parsed.values()];
  const graphDocuments = sources.map((source) => source.document);
  const snapshotDigest = identity(
    "snapshot",
    graphDocuments.map(({ path, digest }) => [path, digest])
  ).slice("snapshot:".length);
  const graphReferences = sources.flatMap((source) => references(source, parsed, missingTargets));
  const graph: Omit<ProvenanceGraph, "model"> = {
    schemaVersion: 1,
    snapshotDigest,
    documents: graphDocuments,
    sections: sources.flatMap((source) => source.sections),
    references: graphReferences,
  };
  const refs = proposalReferences(graphReferences);
  return {
    graph,
    admit: (batch?: ModelProposalBatch) => admitProposals(batch, snapshotDigest, parsed, refs),
    revalidate: (proposal: ModelProposal, originalModelId: string) =>
      admitProposal(proposal, parsed, refs, originalModelId),
  };
}

/** Consume a bounded snapshot from admission. No filesystem reads, link following or model calls. */
export function buildProvenanceGraph(
  documents: readonly ProvenanceInput[],
  model?: ModelProposalBatch,
  missingTargets?: ReadonlySet<string>
): ProvenanceGraph {
  const { graph, admit } = prepareProvenanceGraph(documents, missingTargets);
  return { ...graph, model: admit(model) };
}
