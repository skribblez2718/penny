import { captureCorpus, CorpusCaptureError, recheckCorpus, type CorpusIdentity } from "./corpus.js";
import {
  analyzeWithModel,
  type ModelAssistOptions,
  type ModelAssistScope,
} from "./model-assist.js";
import { buildProvenanceGraph, type SourceLocator } from "./provenance.js";
import {
  knowledgeBaseStatus,
  refreshKnowledgeBase,
  type EnrichmentChanges,
  type KnowledgeBaseMaintenancePorts,
  type KnowledgeBaseRefreshResult,
} from "./refresh.js";

export type { EnrichmentChanges } from "./refresh.js";

export const ENRICHMENT_MAX_SECTIONS = 4;
const LIMITS = {
  maxSections: ENRICHMENT_MAX_SECTIONS,
  maxProposals: 12,
  maxInputBytes: 8192,
  maxOutputBytes: 8192,
  maxWireBytes: 128 * 1024,
  timeoutMs: 25_000,
};

export interface EnrichmentSelection {
  readonly corpus: Readonly<CorpusIdentity>;
  readonly excerpts: readonly {
    readonly id: string;
    readonly locator: Readonly<SourceLocator>;
    readonly text: string;
  }[];
}

export interface EnrichmentSummary {
  readonly corpus: Readonly<CorpusIdentity>;
  readonly headId: string | null;
  readonly selected: number;
  readonly admitted: number;
  readonly rejected: number;
  readonly ignored: number;
  readonly changes: EnrichmentChanges;
}

const noChanges = Object.freeze({
  added: Object.freeze([]),
  retained: Object.freeze([]),
  removed: Object.freeze([]),
});

interface EnrichmentHost {
  readonly runtime: NonNullable<ModelAssistOptions["runtime"]>;
  readonly signal: AbortSignal;
  authorize(
    scope: ModelAssistScope,
    selection: EnrichmentSelection
  ): ReturnType<NonNullable<ModelAssistOptions["authorize"]>>;
  authorizePublication(summary: EnrichmentSummary): Promise<boolean>;
}

type EnrichmentResult =
  | { kind: "refused" | "unavailable" | "stale" | "interrupted" | "failed"; reason: string }
  | { kind: "not-published"; reason: string; summary: EnrichmentSummary }
  | { kind: "publication"; result: KnowledgeBaseRefreshResult; summary: EnrichmentSummary };

/** One selected batch, snapshot- and head-fenced. No source edits or automatic retries. */
export async function enrichKnowledgeBase(
  root: string,
  ports: KnowledgeBaseMaintenancePorts,
  ids: readonly string[],
  host: EnrichmentHost
): Promise<EnrichmentResult> {
  const { signal } = host;
  const interrupted = (): EnrichmentResult => ({ kind: "interrupted", reason: "cancelled" });
  try {
    if (signal.aborted) return interrupted();
    if (
      !ids.length ||
      ids.length > ENRICHMENT_MAX_SECTIONS ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => /^section:[a-f0-9]{64}$/u.test(id))
    )
      return { kind: "refused", reason: "invalid-section-selection" };
    const captured = await captureCorpus(root);
    const corpus = Object.freeze({ worktreeId: captured.worktreeId, revision: captured.revision });
    const graph = buildProvenanceGraph(captured.documents, undefined, captured.missingTargets);
    const sections = new Map(graph.sections.map((section) => [section.id, section]));
    const documents = new Map(graph.documents.map((doc) => [doc.id, doc]));
    const excerpts = [];
    for (const id of ids) {
      const section = sections.get(id);
      const doc = section && documents.get(section.documentId);
      if (!section || !doc || doc.activation !== "discovery-only")
        return { kind: "refused", reason: "section-not-eligible" };
      const text = doc.text.slice(section.locator.start, section.locator.end);
      if (!text.trim() || Buffer.byteLength(text) > LIMITS.maxInputBytes)
        return { kind: "refused", reason: "excerpt-empty-or-over-bound" };
      excerpts.push(Object.freeze({ id, locator: Object.freeze({ ...section.locator }), text }));
    }
    const before = await knowledgeBaseStatus(root, ports, signal);
    if (signal.aborted) return interrupted();
    if (
      before.kind !== "missing" &&
      before.kind !== "current" &&
      !(before.kind === "stale" && before.indexedCorpusRevision !== undefined)
    )
      return {
        kind: "unavailable",
        reason:
          before.kind === "incomplete" ? before.reason : "local-publication-binding-unverified",
      };
    if (
      before.corpus?.revision !== corpus.revision ||
      before.corpus.worktreeId !== corpus.worktreeId
    )
      return { kind: "stale", reason: "corpus-changed" };
    const headId = before.current?.generationId ?? null;
    const selection = Object.freeze({ corpus, excerpts: Object.freeze(excerpts) });
    let changed = false;
    const analysis = await analyzeWithModel(graph, ids, {
      signal,
      runtime: host.runtime,
      limits: LIMITS,
      authorize: async (scope) => {
        const grant = await host.authorize(scope, selection);
        if (!grant || signal.aborted) return undefined;
        changed = !(await recheckCorpus(root, corpus));
        return !changed && !signal.aborted ? grant : undefined;
      },
    });
    if (signal.aborted) return interrupted();
    if (changed) return { kind: "stale", reason: "corpus-changed-during-review" };
    if (analysis.status !== "checked") {
      const kind =
        analysis.reason === "provider-failed" || analysis.reason === "deadline"
          ? "unavailable"
          : analysis.status;
      return { kind, reason: analysis.reason };
    }
    const base = {
      corpus,
      headId,
      selected: ids.length,
      admitted: analysis.graph.model.candidates.length,
      rejected: analysis.graph.model.rejected.length,
      ignored: analysis.ignoredProposals,
    };
    const summarize = (changes: EnrichmentChanges): EnrichmentSummary =>
      Object.freeze({ ...base, changes });
    if (!base.admitted)
      return {
        kind: "not-published",
        reason: "no-admitted-proposals",
        summary: summarize(noChanges),
      };
    let reviewed: EnrichmentSummary | undefined;
    const result = await refreshKnowledgeBase(root, ports, {
      batch: analysis.batch,
      expected: { corpus, headId },
      signal,
      reviewChanges: async (changes) => {
        reviewed = summarize(changes);
        return host.authorizePublication(reviewed);
      },
    });
    const summary = reviewed ?? summarize(noChanges);
    if (result.kind === "interrupted") return interrupted();
    if (result.kind === "refused" && result.reason === "enrichment-review-declined")
      return { kind: "not-published", reason: "publication-denied", summary };
    return { kind: "publication", result, summary };
  } catch (error) {
    if (signal.aborted) return interrupted();
    return error instanceof CorpusCaptureError && error.code === "stale"
      ? { kind: "stale", reason: "corpus-changed" }
      : { kind: "failed", reason: "enrichment-unverified" };
  }
}
