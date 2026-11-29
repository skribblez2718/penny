import type { CorpusCapture } from "./corpus.js";
import { ROUTE_MAX_TERMS } from "./route-contract.js";
import { sourceActivation } from "./route-evidence.js";
import { compareText } from "./provenance-source.js";

const STOP_TERMS = new Set([
  "a",
  "an",
  "and",
  "are",
  "do",
  "for",
  "how",
  "i",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "what",
  "when",
  "which",
  "with",
]);
export function queryTerms(query: string): string[] {
  return [
    ...new Set(
      (query.toLowerCase().match(/[\p{L}\p{N}]{1,64}/gu) ?? []).filter((t) => !STOP_TERMS.has(t))
    ),
  ].slice(0, ROUTE_MAX_TERMS);
}

/** File leads only: never consult stale chunks or match gated protocol bodies. */
export function searchWorkingCopy(capture: CorpusCapture, query: string, limit: number) {
  const terms = queryTerms(query);
  const matches: { path: string; digest: string; score: number }[] = [];
  for (const doc of capture.documents) {
    if (!terms.length || sourceActivation(doc.path) === "trusted-trigger-required") continue;
    const path = doc.path.toLowerCase();
    const body = doc.text.toLowerCase(); // includes authored headings
    let score = 0;
    for (const term of terms) score += Number(path.includes(term)) + Number(body.includes(term));
    if (score) matches.push({ path: doc.path, digest: doc.digest, score });
  }
  matches.sort((a, b) => b.score - a.score || compareText(a.path, b.path));
  return { hits: matches.slice(0, limit), truncated: matches.length > limit };
}
