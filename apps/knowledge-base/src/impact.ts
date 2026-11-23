import { captureCorpus, CorpusCaptureError, recheckCorpus } from "./corpus.js";
import {
  ImpactGeneration,
  isHistoricalEvidenceFailure,
  isImpactPath,
  UnverifiedEvidence,
  type ObservedRelation,
} from "./impact-evidence.js";
import type {
  ImpactBrokenLink,
  ImpactCoverageIssue,
  ImpactFormerEvidence,
  ImpactLead,
  ImpactOptions,
  ImpactReadPorts,
  ImpactRelationEvidence,
  ImpactResult,
  ImpactSelection,
} from "./impact-types.js";
import { Neo4jError, type Neo4jGenerationRef } from "./neo4j.js";
import { generationId as parseGenerationId } from "./neo4j-model.js";
import { readProjectionManifest } from "./refresh.js";

export type {
  ImpactBrokenLink,
  ImpactCoverageIssue,
  ImpactFormerEvidence,
  ImpactLead,
  ImpactOptions,
  ImpactPassage,
  ImpactPresentEndpoint,
  ImpactReadPorts,
  ImpactRelationEvidence,
  ImpactResult,
  ImpactSelection,
} from "./impact-types.js";

type Reader = ReturnType<ImpactReadPorts["reader"]>;
type Failure = Exclude<ImpactResult, { freshness: "current" }>;

// Local impact envelopes, not service quotas. Hosts can lower these independently
// of the Neo4j transport's per-operation limits and the corpus admission limits.
const maximum = {
  maxPaths: 32,
  pageSize: 32,
  maxReads: 2048,
  maxReadBytes: 16 * 1024 * 1024,
  maxResultBytes: 512 * 1024,
};
const defaults: typeof maximum = {
  ...maximum,
  pageSize: 16,
  maxReads: 512,
  maxReadBytes: 8 * 1024 * 1024,
  maxResultBytes: 128 * 1024,
};

class StopReview extends Error {
  constructor(readonly result: Failure) {
    super(result.reason);
  }
}

function stop(kind: Failure["kind"], reason: Failure["reason"]): never {
  throw new StopReview({ kind, reason });
}

function limit(value: number | undefined, key: keyof typeof maximum): number {
  if (value === undefined) return defaults[key];
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum[key])
    stop("refused", "invalid-options");
  return value;
}

function array(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function readSelection(selection: ImpactSelection, maxPaths: number) {
  const paths = new Set<string>();
  if (!selection || !array(selection.paths) || selection.paths.length === 0)
    stop("refused", "invalid-selection");
  if (selection.paths.length > maxPaths) stop("refused", "limit");
  for (const path of selection.paths) {
    if (!isImpactPath(path) || paths.has(path)) stop("refused", "invalid-selection");
    paths.add(path);
  }
  const renames = new Map<string, string>();
  const endpoints = new Set<string>();
  if (selection.renames !== undefined) {
    if (!array(selection.renames) || selection.renames.length > Math.floor(paths.size / 2))
      stop("refused", "invalid-selection");
    for (const pair of selection.renames) {
      if (
        !pair ||
        typeof pair !== "object" ||
        !("from" in pair) ||
        !("to" in pair) ||
        !isImpactPath(pair.from) ||
        !isImpactPath(pair.to) ||
        pair.from === pair.to ||
        !paths.has(pair.from) ||
        !paths.has(pair.to) ||
        endpoints.has(pair.from) ||
        endpoints.has(pair.to)
      )
        stop("refused", "invalid-selection");
      renames.set(pair.from, pair.to);
      endpoints.add(pair.from);
      endpoints.add(pair.to);
    }
  }
  try {
    if (selection.expectedCurrentGenerationId !== undefined)
      parseGenerationId(selection.expectedCurrentGenerationId);
    if (selection.expectedPreviousGenerationId !== undefined)
      parseGenerationId(selection.expectedPreviousGenerationId);
  } catch {
    stop("refused", "invalid-selection");
  }
  return {
    paths,
    renames,
    expectedCurrent: selection.expectedCurrentGenerationId,
    expectedPrevious: selection.expectedPreviousGenerationId,
  };
}

function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value));
}

class ResultBudget {
  constructor(private remaining: number) {}

  add(entry: unknown) {
    this.remaining -= jsonBytes(entry);
    if (this.remaining < 0) stop("refused", "limit");
  }
}

function checkCancelled(signal?: AbortSignal) {
  if (signal?.aborted) stop("interrupted", "cancelled");
}

function boundedReader(reader: Reader, limits: typeof maximum, signal?: AbortSignal): Reader {
  let reads = limits.maxReads;
  let bytes = limits.maxReadBytes;
  async function read<T>(request: () => Promise<T>) {
    checkCancelled(signal);
    if (reads-- === 0) stop("refused", "limit");
    const result = await request();
    checkCancelled(signal);
    bytes -= jsonBytes(result);
    if (bytes < 0) stop("refused", "limit");
    return result;
  }
  return {
    status: (...args) => read(() => reader.status(...args)),
    getItem: (...args) => read(() => reader.getItem(...args)),
    neighbors: (...args) => read(() => reader.neighbors(...args)),
    chunks: (...args) => read(() => reader.chunks(...args)),
  };
}

function sameRef(left: Neo4jGenerationRef | null, right: Neo4jGenerationRef | null) {
  return left?.generationId === right?.generationId && left?.indexIdentity === right?.indexIdentity;
}

async function scan(
  graph: ImpactGeneration,
  paths: ReadonlySet<string>,
  addDiagnostic?: (diagnostic: ImpactBrokenLink) => void
) {
  const documents = new Map<string, string>();
  const seenEdges = new Set<string>();
  const relations: ObservedRelation[] = [];
  for (const path of paths) {
    const document = await graph.documentAt(path);
    if (!document) continue;
    documents.set(path, document.source.digest);
    for (const edge of await graph.incident(document)) {
      if (seenEdges.has(edge.id)) continue;
      seenEdges.add(edge.id);
      const relation = await graph.relation(edge);
      if (relation) relations.push(relation);
      // Previous unresolved references are not evidence of a prior dependency.
      if (addDiagnostic && edge.kind === "unresolved-reference") {
        const diagnostic = await graph.brokenLink(edge);
        if (diagnostic) addDiagnostic(diagnostic);
      }
    }
  }
  return { documents, relations };
}

async function scanFormerBacklinks(
  graph: ImpactGeneration,
  former: readonly ObservedRelation[],
  selected: ReadonlySet<string>,
  renames: ReadonlyMap<string, string>,
  addDiagnostic: (diagnostic: ImpactBrokenLink) => void
) {
  // Unresolved links are source self-loops. A dangling backlink therefore
  // cannot be found from the missing target. Walk only known former citers.
  const paths = new Map<string, Set<string>>();
  for (const { kind, from, to } of former) {
    if (kind !== "explicit" || !selected.has(to.locator.path)) continue;
    const source = renames.get(from.locator.path) ?? from.locator.path;
    if (selected.has(source)) continue; // Already scanned as a selected source.
    const targets = paths.get(source) ?? new Set<string>();
    targets.add(to.locator.path);
    paths.set(source, targets);
  }
  for (const [source, targets] of paths) {
    const document = await graph.documentAt(source);
    if (!document) continue;
    for (const edge of await graph.incident(document)) {
      const diagnostic = await graph.brokenLink(edge);
      if (diagnostic?.targetPath && targets.has(diagnostic.targetPath)) addDiagnostic(diagnostic);
    }
  }
}

function explanation(kind: ImpactLead["kind"], status: ImpactLead["status"]) {
  if (status === "former-only")
    return `Current discovery has no ${kind} relationship between these exact directed endpoints. Review the surviving text for reliance on the old guidance; missing graph support does not prove drift.`;
  const comparison =
    status === "present-and-former"
      ? " Compare the cited versions; matching endpoints do not mean every former supporting passage survives."
      : "";
  if (kind === "explicit")
    return (
      "The current original cites this destination. Check the linked guidance and surrounding conditions; a link alone does not establish drift." +
      comparison
    );
  return (
    "The stored inference associates these current passages. Compare their surrounding guidance; related wording alone does not establish drift." +
    comparison
  );
}

async function compareRelations(
  graph: ImpactGeneration,
  current: readonly ObservedRelation[],
  previous: readonly ObservedRelation[],
  selected: ReadonlySet<string>,
  renames: ReadonlyMap<string, string>,
  budget: ResultBudget
): Promise<ImpactLead[]> {
  const groups = new Map<
    string,
    {
      kind: ImpactLead["kind"];
      direction: ImpactLead["direction"];
      current: ImpactRelationEvidence[];
      former: ImpactFormerEvidence[];
      surviving: Set<string>;
    }
  >();
  for (const { kind, ...evidence } of [...current, ...previous]) {
    const direction = { from: evidence.from.endpointId, to: evidence.to.endpointId };
    const key = JSON.stringify([kind, direction.from, direction.to]);
    const group = groups.get(key) ?? {
      kind,
      direction,
      current: [],
      former: [],
      surviving: new Set<string>(),
    };
    if (evidence.from.version === "current") {
      budget.add(evidence);
      group.current.push(evidence);
      group.surviving.add(evidence.from.locator.path);
      group.surviving.add(evidence.to.locator.path);
    } else {
      const present = {
        from: await graph.present(evidence.from, renames.get(evidence.from.locator.path)),
        to: await graph.present(evidence.to, renames.get(evidence.to.locator.path)),
      };
      const former = { ...evidence, present };
      budget.add(former);
      group.former.push(former);
      for (const endpoint of [present.from, present.to]) {
        if (endpoint.status === "not-admitted") continue;
        group.surviving.add("passage" in endpoint ? endpoint.passage.locator.path : endpoint.path);
      }
    }
    groups.set(key, group);
  }
  return [...groups.values()].map(({ kind, direction, current, former, surviving }) => {
    const status =
      current.length === 0 ? "former-only" : former.length === 0 ? "present" : "present-and-former";
    const others = [...surviving].filter((path) => !selected.has(path));
    return {
      kind,
      direction,
      current,
      former,
      status,
      reviewPaths: others.length ? others : [...surviving],
      assessment: status === "former-only" ? "suspected" : "review-only",
      why: explanation(kind, status),
    };
  });
}

/** Read-only review over one authorized worktree. Not a drift verdict, edit grant, or publication. */
export async function reviewKnowledgeBaseImpact(
  root: string,
  ports: ImpactReadPorts,
  selection: ImpactSelection,
  options: ImpactOptions = {}
): Promise<ImpactResult> {
  try {
    const limits = {
      maxPaths: limit(options.maxPaths, "maxPaths"),
      pageSize: limit(options.pageSize, "pageSize"),
      maxReads: limit(options.maxReads, "maxReads"),
      maxReadBytes: limit(options.maxReadBytes, "maxReadBytes"),
      maxResultBytes: limit(options.maxResultBytes, "maxResultBytes"),
    };
    const { paths, renames, expectedCurrent, expectedPrevious } = readSelection(
      selection,
      limits.maxPaths
    );
    const { signal } = options;
    checkCancelled(signal);
    const { documents, worktreeId, revision, missingTargets } = await captureCorpus(root);
    const corpus = { worktreeId, revision };
    checkCancelled(signal);
    const reader = boundedReader(ports.reader(worktreeId), limits, signal);
    const before = await reader.status(undefined, signal);
    if (before.health === "unavailable") throw new Neo4jError(before.reason);
    if (before.freshness === "stale") stop("stale", "head-moved");
    if (!before.current) stop("blocked", "current-missing");
    const current = before.current;
    if (expectedCurrent && expectedCurrent !== current.generationId) stop("stale", "head-moved");
    const pinned = {
      mode: "current" as const,
      headId: current.generationId,
      expectedIndexIdentity: current.indexIdentity,
    };
    const manifest = await readProjectionManifest(reader, pinned, current, worktreeId, signal);
    if (!manifest) stop("blocked", "current-unverified");
    if (manifest.corpusRevision !== revision || !(await recheckCorpus(root, corpus)))
      stop("stale", "corpus-changed");
    checkCancelled(signal);

    const issues: ImpactCoverageIssue[] = [];
    if (!manifest.semantic) issues.push({ reason: "inferred-not-indexed", version: "current" });
    const graph = new ImpactGeneration(
      reader,
      pinned,
      limits.pageSize,
      signal,
      new Map(documents.map((doc) => [doc.path, doc])),
      missingTargets
    );
    const budget = new ResultBudget(limits.maxResultBytes);
    const brokenLinks = new Map<string, ImpactBrokenLink>();
    function addDiagnostic(diagnostic: ImpactBrokenLink) {
      if (brokenLinks.has(diagnostic.edgeId)) return;
      budget.add(diagnostic);
      brokenLinks.set(diagnostic.edgeId, diagnostic);
    }
    const observed = await scan(graph, paths, addDiagnostic);
    let historical: Awaited<ReturnType<typeof scan>> | null = null;
    let previous: Neo4jGenerationRef | null = before.previous;
    if (!previous) issues.push({ reason: "previous-missing" });
    else if (expectedPrevious && expectedPrevious !== previous.generationId) {
      previous = null;
      issues.push({ reason: "previous-mismatch" });
    } else {
      try {
        const prior = {
          mode: "previous" as const,
          headId: current.generationId,
          previousId: previous.generationId,
        };
        const priorManifest = await readProjectionManifest(
          reader,
          prior,
          previous,
          worktreeId,
          signal
        );
        if (!priorManifest) throw new UnverifiedEvidence();
        historical = await scan(
          new ImpactGeneration(reader, prior, limits.pageSize, signal),
          paths
        );
        if (!priorManifest.semantic)
          issues.push({ reason: "inferred-not-indexed", version: "historical" });
      } catch (error) {
        if (!isHistoricalEvidenceFailure(error)) throw error;
        previous = null;
        issues.push({ reason: "previous-unverified" });
      }
    }

    if (historical) {
      for (const path of paths) {
        const now = observed.documents.get(path);
        const old = historical.documents.get(path);
        if (!old && !now) stop("refused", "path-not-admitted");
        if (old === now) issues.push({ reason: "change-not-in-retained-pair", path });
      }
      for (const [from, to] of renames) {
        if (
          !historical.documents.has(from) ||
          observed.documents.has(from) ||
          historical.documents.has(to) ||
          !observed.documents.has(to)
        )
          stop("refused", "rename-not-in-retained-pair");
      }
      await scanFormerBacklinks(graph, historical.relations, paths, renames, addDiagnostic);
    }
    const leads = await compareRelations(
      graph,
      observed.relations,
      historical?.relations ?? [],
      paths,
      renames,
      budget
    );
    if (!(await recheckCorpus(root, corpus))) stop("stale", "corpus-changed");
    checkCancelled(signal);
    const after = await reader.status(pinned.expectedIndexIdentity, signal);
    if (after.health === "unavailable") throw new Neo4jError(after.reason);
    if (
      after.freshness === "stale" ||
      !sameRef(after.current, current) ||
      (previous && !sameRef(after.previous, previous))
    )
      stop("stale", "head-moved");
    if (after.freshness !== "current") stop("blocked", "current-unverified");
    checkCancelled(signal);

    const report: ImpactResult = {
      kind: issues.length ? "incomplete" : "reviewed",
      freshness: "current",
      corpus,
      current,
      previous,
      paths: [...paths],
      issues,
      leads,
      brokenLinks: [...brokenLinks.values()],
    };
    if (jsonBytes(report) > limits.maxResultBytes) stop("refused", "limit");
    return report;
  } catch (error) {
    if (error instanceof StopReview) return error.result;
    if (error instanceof UnverifiedEvidence)
      return { kind: "blocked", reason: "current-unverified" };
    if (error instanceof CorpusCaptureError) {
      if (error.code === "stale") return { kind: "stale", reason: "corpus-changed" };
      return {
        kind: error.code === "refused" ? "refused" : "blocked",
        reason: "capture-unverified",
      };
    }
    if (error instanceof Neo4jError) {
      const { code } = error;
      if (code === "stale") return { kind: "stale", reason: "head-moved" };
      if (code === "cancelled") return { kind: "interrupted", reason: code };
      if (code === "limit" || code === "invalid-input" || code === "refused")
        return { kind: "refused", reason: code };
      if (code === "busy" || code === "timeout" || code === "unavailable")
        return { kind: "unavailable", reason: code };
      return { kind: "blocked", reason: code };
    }
    return { kind: "blocked", reason: "unexpected" };
  }
}
