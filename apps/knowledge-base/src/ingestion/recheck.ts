import { compareText, identity, sha256 } from "../provenance-source.js";
import {
  type ManifestDelta,
  type ManifestSource,
  type RecheckManifest,
  samePins,
} from "./recheck-manifest.js";
import { type ReviewQuote, type RevisionDraft } from "./reviews-contract.js";

export type Evidence = RevisionDraft["evidence"];
type Role = keyof Evidence;
const roles: readonly Role[] = ["support", "context", "contrary"];

type PriorClaim = Pick<RevisionDraft, "corpusPin" | "vocabularyPin" | "scope" | "evidence"> & {
  readonly pin: string;
};

export interface RecheckPlan {
  readonly pin: string;
  readonly sources: readonly ManifestSource[];
  readonly touchedDependencies: Evidence;
}

export interface RecheckScan {
  readonly planPin: string;
  readonly sources: readonly (
    | (ManifestSource & { readonly status: "checked"; readonly evidence: Evidence })
    | (ManifestSource & { readonly status: "incomplete" | "withheld" })
  )[];
}

export type SourceReader = (path: string) => string | undefined;

interface RelocationLead {
  readonly role: Role;
  readonly before: ReviewQuote;
  readonly after: ReviewQuote;
}

export type RecheckResult =
  | { readonly status: "withheld" }
  | {
      readonly status: "incomplete";
      readonly reason: "coverage" | "historical-evidence" | "current-evidence";
    }
  | {
      readonly status: "complete";
      readonly pin: string;
      readonly coverage: readonly ManifestSource[];
      readonly evidence: Evidence;
      readonly relocations: readonly RelocationLead[];
      readonly unresolvedContrary: boolean;
      readonly lastSupportLost: boolean;
    };

function quoteKey(quote: ReviewQuote) {
  return JSON.stringify([quote.path, quote.digest, quote.start, quote.end, quote.quote]);
}

function evidenceKeys(evidence: Evidence) {
  return roles.map((role) => evidence[role].map(quoteKey).sort(compareText));
}

export function sameEvidence(a: Evidence, b: Evidence): boolean {
  return JSON.stringify(evidenceKeys(a)) === JSON.stringify(evidenceKeys(b));
}

function exactQuote(quote: ReviewQuote, text: string): boolean {
  return (
    Number.isSafeInteger(quote.start) &&
    Number.isSafeInteger(quote.end) &&
    quote.start >= 0 &&
    quote.end <= text.length &&
    typeof quote.quote === "string" &&
    quote.quote.trim().length > 0 &&
    quote.quote.isWellFormed() &&
    quote.end - quote.start === quote.quote.length &&
    text.slice(quote.start, quote.end) === quote.quote
  );
}

/** Check all roles at their exact locators. No path is opened by this module. */
export function evidenceMatches(evidence: Evidence, read: SourceReader): boolean {
  const texts = new Map<string, { text: string; digest: string }>();
  return roles.every((role) =>
    evidence[role].every((quote) => {
      let source = texts.get(quote.path);
      if (!source) {
        const text = read(quote.path);
        if (typeof text !== "string" || !text.isWellFormed()) return false;
        source = { text, digest: sha256(text) };
        texts.set(quote.path, source);
      }
      return source.digest === quote.digest && exactQuote(quote, source.text);
    })
  );
}

/**
 * Dependencies are useful leads, not a completeness certificate. In the absence of a proven
 * scope index, any changed input (including a deletion) can affect claims in other files.
 * Widen to all admitted target sources when called; never scope by filename, topic or snippets.
 */
export function planDependencyRecheck(
  delta: ManifestDelta,
  prior: PriorClaim | undefined,
  target: { readonly pin: string; readonly scope: string }
): RecheckPlan | undefined {
  if (prior && !samePins(prior, delta.historical)) return;
  const changed = new Set([
    ...delta.deleted.map(({ path }) => path),
    ...delta.edited.map(({ before }) => before.path),
  ]);
  const hits = (role: Role) => prior?.evidence[role].filter(({ path }) => changed.has(path)) ?? [];
  return {
    pin: identity(
      "dependency-recheck-plan-v1",
      delta.pin,
      prior?.pin ?? null,
      target.pin,
      target.scope
    ),
    sources: delta.target.sources,
    touchedDependencies: {
      support: hits("support"),
      context: hits("context"),
      contrary: hits("contrary"),
    },
  };
}

export function evidenceMatchesManifest(
  evidence: Evidence,
  manifest: RecheckManifest,
  read: SourceReader
): boolean {
  const sources = new Map(manifest.sources.map(({ path, digest }) => [path, digest]));
  return (
    roles.every((role) =>
      evidence[role].every(({ path, digest }) => sources.get(path) === digest)
    ) && evidenceMatches(evidence, read)
  );
}

function addFindings(
  source: ManifestSource,
  text: string,
  findings: Evidence,
  evidence: Record<Role, ReviewQuote[]>
): boolean {
  const seen = new Set<string>();
  return roles.every((role) =>
    [...findings[role]].every((quote) => {
      if (quote?.path !== source.path || quote.digest !== source.digest || !exactQuote(quote, text))
        return false;
      const key = quoteKey(quote);
      if (seen.has(key)) return false;
      seen.add(key);
      const { path, digest, start, end } = quote;
      evidence[role].push({ path, digest, start, end, quote: quote.quote });
      return true;
    })
  );
}

/**
 * `scan` is the coordinator's recorded, per-original semantic examination. Coverage is checked
 * against the whole plan; a processor's `complete`, `eligible` or `lastSupportLost` is not read.
 * Checked-empty is not semantic proof by itself: withdrawal also needs independent review.
 * Retained literal occurrences conservatively block a claim of complete loss, even without a
 * processor citation. A byte match at a new location is a lead, never an automatic retarget.
 */
export function assessDependencyRecheck(
  delta: ManifestDelta,
  prior: PriorClaim | undefined,
  target: Parameters<typeof planDependencyRecheck>[2],
  scan: RecheckScan | undefined,
  historicalText: SourceReader,
  currentText: SourceReader
): RecheckResult {
  try {
    const plan = planDependencyRecheck(delta, prior, target);
    if (scan?.sources.some((source) => source.status === "withheld")) return { status: "withheld" };
    if (!plan || !scan || scan.planPin !== plan.pin || scan.sources.length !== plan.sources.length)
      return { status: "incomplete", reason: "coverage" };
    const checked = new Map(scan.sources.map((source) => [source.path, source]));
    if (checked.size !== plan.sources.length) return { status: "incomplete", reason: "coverage" };
    if (prior && !evidenceMatchesManifest(prior.evidence, delta.historical, historicalText))
      return { status: "incomplete", reason: "historical-evidence" };

    const evidence: Record<Role, ReviewQuote[]> = { support: [], context: [], contrary: [] };
    const relocations: RelocationLead[] = [];
    let literalSupport = false;
    let unresolvedContrary = false;
    for (const source of plan.sources) {
      const observation = checked.get(source.path);
      if (observation?.status !== "checked" || observation.digest !== source.digest)
        return { status: "incomplete", reason: "coverage" };
      const text = currentText(source.path);
      if (
        typeof text !== "string" ||
        !text.isWellFormed() ||
        sha256(text) !== source.digest ||
        !addFindings(source, text, observation.evidence, evidence)
      )
        return { status: "incomplete", reason: "current-evidence" };
      if (!prior) continue;
      const citedContrary = new Set(observation.evidence.contrary.map(quoteKey));
      for (const role of roles) {
        for (const before of prior.evidence[role]) {
          const first = text.indexOf(before.quote);
          if (first < 0) continue;
          if (role === "support") literalSupport = true;
          const at = (start: number): ReviewQuote => ({
            ...source,
            start,
            end: start + before.quote.length,
            quote: before.quote,
          });
          // One relocation lead per original citation per destination (not all occurrences).
          const moved =
            quoteKey(at(first)) === quoteKey(before)
              ? text.indexOf(before.quote, first + 1)
              : first;
          if (moved >= 0) relocations.push({ role, before, after: at(moved) });
          if (role === "contrary" && !unresolvedContrary) {
            for (let start = first; start >= 0; start = text.indexOf(before.quote, start + 1)) {
              if (!citedContrary.has(quoteKey(at(start)))) {
                unresolvedContrary = true;
                break;
              }
            }
          }
        }
      }
    }
    return {
      status: "complete",
      pin: identity("dependency-recheck-v1", plan.pin, evidenceKeys(evidence)),
      coverage: plan.sources,
      evidence,
      relocations,
      unresolvedContrary,
      lastSupportLost:
        Boolean(prior?.evidence.support.length) && !evidence.support.length && !literalSupport,
    };
  } catch {
    return { status: "incomplete", reason: "coverage" };
  }
}
