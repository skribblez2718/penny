import type { PreviewObservation, PreviewPin, PreviewResumePoint } from "./preview.js";
import type { SemanticDiffRow } from "./recheck-diff.js";
import { samePins, type RecheckManifest } from "./recheck-manifest.js";
import { evidenceMatchesManifest, type Evidence } from "./recheck.js";
import type { ReviewQuote, TermSense } from "./reviews.js";
import { indexEvidence } from "./semantics-evidence.js";
import { isProposal } from "./semantics-schema.js";
import type {
  SemanticEndpoint,
  SemanticOriginal,
  SemanticProposal,
  SemanticSpan,
} from "./semantics.js";
import type { WorkCoverage, WorkDisposition } from "./work.js";

const dispositionLabels: Record<WorkDisposition, string> = {
  untouched: "Not attempted",
  "in-flight": "In progress",
  malformed: "Malformed result",
  failed: "Failed",
  partial: "Partial result",
  withheld: "Withheld",
  unresolved: "Unresolved",
  "valid-zero-awaiting-review": "Valid zero results, awaiting review",
  "results-awaiting-review": "Results awaiting review",
  "reviewed-zero": "Reviewed zero results",
  "reviewed-results": "Reviewed results",
};

// All substitutions from the aggregate are element text. Attributes, CSS and destinations
// are fixed by this template. Preserve CR through the HTML parser; NUL would be lost.
function text(value: string | number | bigint): string {
  const string = String(value);
  if (!string.isWellFormed() || string.includes("\0")) throw new Error("Unrenderable preview text");
  return string
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("\r", "&#13;");
}

type Field = readonly [label: string, value: string | number | bigint];
function fields(values: readonly Field[]): string {
  return `<dl>${values.map(([label, value]) => `<dt>${text(label)}</dt><dd><bdi>${text(value)}</bdi></dd>`).join("")}</dl>`;
}

function details(label: string, body: string): string {
  return `<details><summary><bdi>${text(label)}</bdi></summary>${body}</details>`;
}

function list(items: readonly string[]): string {
  return `<ul>${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
}

function paragraphs(items: readonly string[]): string {
  return items.map((item) => `<p>${text(item)}</p>`).join("");
}

function renderCoverage(coverage: WorkCoverage): string {
  const { documents, dispositions, attempts, usage } = coverage;
  return `<h2>Work progress</h2>${fields([
    ["Documents", documents.length],
    ["Sections", documents.reduce((total, doc) => total + doc.sections.length, 0)],
    ["Attempts", attempts],
    ["Known usage (configured units)", usage.knownUnits],
    ["Known spend (configured units)", usage.knownSpend],
    ["Attempts with uncertain usage or spend", usage.uncertainAttempts],
  ])}${details(
    "Section counts by status",
    fields(
      Object.entries(dispositions).map(([key, count]) => {
        if (!isDisposition(key)) throw new Error("Unknown work disposition");
        return [dispositionLabels[key], count];
      })
    )
  )}${
    documents.length
      ? documents
          .map((doc) =>
            details(
              `Sections in ${doc.path}`,
              list(
                doc.sections.map(({ id, locator, disposition, attempts, reviewedResultRefs }) =>
                  fields([
                    ["Section ref", id],
                    ["Source lines", `${locator.startLine}–${locator.endLine}`],
                    ["Status", dispositionLabels[disposition]],
                    ["Attempts", attempts],
                    ...reviewedResultRefs.map((ref): Field => ["Reviewed result ref", ref]),
                  ])
                )
              )
            )
          )
          .join("")
      : "<p>No documents in this workset.</p>"
  }`;
}

function isDisposition(key: string): key is WorkDisposition {
  return Object.hasOwn(dispositionLabels, key);
}

function quote(label: string, where: readonly Field[], excerpt: string): string {
  return details(
    label,
    `${fields(where)}<blockquote><div class="quote" dir="auto">${text(excerpt)}</div></blockquote>`
  );
}

function candidateQuote(label: string, span: SemanticSpan): string {
  return quote(
    label,
    [
      ["Source", span.path],
      ["SHA-256", span.digest],
      ["Section ref", span.sectionId],
      ["Source byte range [start, end)", `${span.absolute.start}–${span.absolute.end}`],
    ],
    span.quote
  );
}

function endpoint(value: SemanticEndpoint | null): string {
  return value ? `${value.kind}: ${value.id}` : "Not specified";
}

function candidateFields(proposal: SemanticProposal): Field[] {
  switch (proposal.kind) {
    case "mention":
      return [["Referent", endpoint(proposal.referent)]];
    case "sense":
      return [
        ["Type", proposal.entityType],
        ["Label", proposal.label],
        ["Scope", proposal.scope],
        ["Definition", proposal.definition],
      ];
    case "instance":
      return [
        ["Type", proposal.entityType],
        ["Label", proposal.label],
        ["Scope", proposal.scope],
        ["Sense", endpoint(proposal.sense)],
      ];
    case "route":
    case "claim": {
      const qualifiers: Field[] = [
        ["Actor", endpoint(proposal.actor)],
        ["Scope", proposal.scope],
        ...proposal.conditions.map((value): Field => ["Condition", value]),
        ...proposal.exceptions.map((value): Field => ["Exception", value]),
      ];
      if (proposal.kind === "route")
        return [["Target", proposal.target], ["Modality", proposal.modality], ...qualifiers];
      return [
        ["Subject", endpoint(proposal.subject)],
        ["Predicate", proposal.predicate],
        ["Object", endpoint(proposal.object)],
        ["Force", proposal.force],
        ["Mode", proposal.mode],
        ["Polarity", proposal.polarity],
        ...qualifiers,
      ];
    }
    case "identity-change":
      return [
        ["Operation", proposal.operation],
        ["Scope", proposal.scope],
      ];
  }
}

function candidateAnchors(proposal: SemanticProposal): { label: string; span: SemanticSpan }[] {
  switch (proposal.kind) {
    case "mention":
      return [{ label: "Mention occurrence", span: proposal.occurrence }];
    case "instance":
      return [{ label: "Instance identifier", span: proposal.identifier }];
    case "identity-change":
      return [
        ...proposal.from.map(({ identity, anchor }) => ({
          label: `From ${endpoint(identity)}`,
          span: anchor,
        })),
        ...proposal.to.map(({ identity, anchor }) => ({
          label: `To ${endpoint(identity)}`,
          span: anchor,
        })),
      ];
    default:
      return [];
  }
}

function sourceMap(originals: readonly SemanticOriginal[]): ReadonlyMap<string, SemanticOriginal> {
  const byPath = new Map<string, SemanticOriginal>();
  for (const source of originals) {
    if (byPath.has(source.path)) throw new Error("Ambiguous preview original");
    byPath.set(source.path, source);
  }
  return byPath;
}

function renderCandidates(
  { coverage, candidates }: PreviewObservation,
  originals: ReadonlyMap<string, SemanticOriginal>
): string {
  const heading = "<h2>Pending candidates</h2>";
  if (!candidates.length) return `${heading}<p>No candidate records supplied for this preview.</p>`;
  const sections = new Map(
    coverage.documents.flatMap(({ sections }) =>
      sections.map(({ id, locator }) => [id, locator] as const)
    )
  );
  const checks = new Map<string, NonNullable<ReturnType<typeof indexEvidence>>>();
  const seen = new Set<string>();
  return `${heading}<p>Candidates are proposals, not reviewed assertions.</p>${list(
    candidates.map(({ sectionId, candidate }, index) => {
      const { proposal, ref } = candidate;
      const location = sections.get(sectionId);
      if (
        !location ||
        candidate.status !== "pending" ||
        !ref.trim() ||
        seen.has(ref) ||
        !isProposal(proposal)
      )
        throw new Error("Invalid preview candidate");
      seen.add(ref);
      let check = checks.get(sectionId);
      if (!check) {
        const { path, digest, byteStart, byteEnd } = location;
        const original = originals.get(path);
        check =
          original && indexEvidence([original], [{ sectionId, path, digest, byteStart, byteEnd }]);
        if (!check) throw new Error("Missing exact candidate original");
        checks.set(sectionId, check);
      }
      const anchors = candidateAnchors(proposal);
      if (
        !proposal.evidence.some(({ role }) => role === "support") ||
        !proposal.evidence.every(check) ||
        !anchors.every(({ span }) => check(span))
      )
        throw new Error("Unbound candidate evidence");
      const evidence = proposal.evidence.map((span, index) =>
        candidateQuote(
          `${span.role === "support" ? "Supporting source" : "Context source"} ${index + 1}`,
          span
        )
      );
      return details(
        `Candidate ${index + 1}: ${proposal.kind}`,
        `${fields([
          ["Candidate result ref", ref],
          ["Proposal ID (within batch)", proposal.id],
          ["Section ref", sectionId],
          ...candidateFields(proposal),
          ...candidate.issues.map((issue): Field => ["Open issue", issue]),
        ])}${evidence.join("")}${anchors.map(({ label, span }) => candidateQuote(label, span)).join("")}`
      );
    })
  )}`;
}

function reviewQuote(
  label: string,
  { path, digest, start, end, quote: excerpt }: ReviewQuote
): string {
  return quote(
    label,
    [
      ["Source", path],
      ["SHA-256", digest],
      ["Source UTF-16 range [start, end)", `${start}–${end}`],
    ],
    excerpt
  );
}

const roleLabels = {
  support: "Supporting source",
  context: "Context source",
  contrary: "Contrary source",
};
function renderReviewEvidence(
  evidence: Evidence,
  manifest: RecheckManifest,
  originals: ReadonlyMap<string, SemanticOriginal>,
  bound: boolean
): string {
  if (!bound || !evidenceMatchesManifest(evidence, manifest, (path) => originals.get(path)?.text))
    return "<p>Exact source evidence unavailable for this view.</p>";
  const quotes = (["support", "context", "contrary"] as const).flatMap((role) =>
    evidence[role].map((item, index) => reviewQuote(`${roleLabels[role]} ${index + 1}`, item))
  );
  return quotes.join("") || "<p>No source citations recorded.</p>";
}

function term({ term, sense, type }: TermSense): string {
  return `${term} (${type}; sense: ${sense})`;
}

function renderRevision(
  row: SemanticDiffRow["historical"],
  label: string,
  manifest: RecheckManifest,
  originals: ReadonlyMap<string, SemanticOriginal>
): string {
  if (!row) return `<h3>${text(label)}</h3><p>No record in this view.</p>`;
  const { revision, decision } = row;
  const record: Field[] = [
    ["Revision ref", revision.pin],
    ["Subject", term(revision.subject)],
    ["Predicate", term(revision.predicate)],
    ["Object", term(revision.object)],
    ["Scope", revision.scope],
    ["Revision disposition", revision.disposition],
  ];
  if (decision)
    record.push(["Review decision", decision.intent.decision], ["Decision ref", decision.pin]);
  return `<h3>${text(label)}</h3>${fields(record)}${renderReviewEvidence(revision.evidence, manifest, originals, samePins(revision, manifest))}`;
}

function comparisonFields(row: SemanticDiffRow): Field[] {
  const record: Field[] = [["Advisory outcome", row.outcome]];
  const { plan, recheck: scan } = row;
  const live = row.target?.live;
  if (live) {
    record.push(["Review eligibility", live.status]);
    if ("reason" in live) record.push(["Eligibility reason", live.reason]);
  }
  if (plan)
    record.push(["Recheck plan ref", plan.pin], ["Sources in recheck plan", plan.sources.length]);
  if (scan) record.push(["Recheck status", scan.status]);
  if (scan?.status === "incomplete") record.push(["Recheck reason", scan.reason]);
  if (scan?.status === "complete")
    record.push(
      ["Sources checked", scan.coverage.length],
      ["Unresolved contrary evidence", scan.unresolvedContrary ? "Yes" : "No"],
      ["Last support lost", scan.lastSupportLost ? "Yes" : "No"]
    );
  return record;
}

function renderDiff(
  diff: PreviewObservation["diff"],
  originals: PreviewObservation["originals"],
  targetOriginals: ReadonlyMap<string, SemanticOriginal>
): string {
  const heading = "<h2>Semantic diff</h2>";
  if (diff.status === "pending")
    return `${heading}<p>Diff pending. No comparison or current state is established by this report.</p>`;
  if (diff.status !== "available") throw new Error("Diff withheld");
  const { mode, delta } = diff;
  const historical = sourceMap(originals.historical);
  const targetLabel = mode === "current" ? "Current target (as observed)" : "Proposed target";
  const description =
    mode === "current"
      ? "The current side is supplied by authoritative readback. Eligibility is a separate advisory check. A withdrawal record is not a current assertion."
      : "The comparison is a proposal. It does not establish actual current state or authorize publication.";
  const changes = [
    ...delta.added.map(({ path }) => `Added: ${path}`),
    ...delta.edited.map(({ after }) => `Edited: ${after.path}`),
    ...delta.deleted.map(({ path }) => `Deleted: ${path}`),
  ];
  const summary: Field[] = [
    ["Historical corpus pin", delta.historical.corpusPin],
    ["Historical vocabulary pin", delta.historical.vocabularyPin],
  ];
  if (diff.rows.length)
    summary.push(["All comparison rows eligible (advisory)", diff.ready ? "Yes" : "No"]);
  const sourceChanges = changes.length
    ? details("Source changes", list(changes.map(text)))
    : "<p>No source additions, edits, or deletions.</p>";
  const rows = diff.rows.map((row, index) => {
    const before = renderRevision(
      row.historical,
      "Historical baseline",
      delta.historical,
      historical
    );
    const label =
      mode === "current" && row.target?.revision.disposition === "withdraw"
        ? "Current withdrawal record (not an assertion)"
        : targetLabel;
    const after = renderRevision(row.target, label, delta.target, targetOriginals);
    const { recheck: scan } = row;
    const findings =
      scan?.status === "complete"
        ? `<h3>Recheck findings</h3>${renderReviewEvidence(scan.evidence, delta.target, targetOriginals, true)}`
        : "";
    return details(
      `Change ${index + 1}: ${row.change}`,
      `${fields(comparisonFields(row))}${before}${after}${findings}`
    );
  });
  return `${heading}${paragraphs([`Historical baseline compared with ${targetLabel.toLowerCase()}.`, description])}${fields(summary)}${sourceChanges}${rows.length ? list(rows) : "<p>No assertion rows in this comparison.</p>"}`;
}

function renderResume(point: PreviewResumePoint | null): string {
  return `<h2>Resume outside this report</h2>${point ? `<p>Give the pinned build details and checkpoint ref to the coordinator’s authorized resume action. The coordinator must recheck access and checkpoint state. This report cannot start work.</p>${fields([["Checkpoint ref", point.checkpointRef]])}` : "<p>No resume checkpoint was supplied. This report cannot start work.</p>"}`;
}

/** Internal presentation of a checked aggregate; callers use createProtectedIngestionPreview. */
export function renderPreviewHtml(
  observation: PreviewObservation,
  pin: PreviewPin,
  resumePoint: PreviewResumePoint | null
): string {
  const { originals } = observation;
  const targetOriginals = sourceMap(originals.target);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Protected ingestion preview</title>
<style>
  :root { color-scheme: light dark; --page: #fff; --ink: #161616; --accent: #173f8a; }
  @media (prefers-color-scheme: dark) { :root { --page: #121212; --ink: #f5f5f5; --accent: #aac8ff; } }
  body { background: var(--page); color: var(--ink); font: 1rem/1.5 system-ui, sans-serif;
    margin: 1rem auto; padding: 0 1rem; max-inline-size: 75ch; overflow-wrap: anywhere; }
  a { color: var(--accent); display: inline-block; }
  a, summary { box-sizing: border-box; min-block-size: 24px; padding-block: .35rem; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  dd, blockquote { margin-inline: 1rem 0; }
  dt { font-weight: bold; margin-block-start: .4rem; }
  ul { padding-inline-start: 1.25rem; }
  .quote { white-space: pre-wrap; unicode-bidi: isolate; }
</style>
</head>
<body>
<header><a href="#report">Skip to the preview</a></header>
<main id="report" tabindex="-1">
<h1>Protected ingestion preview</h1>
<p>Operator-only snapshot. Nothing in this report changes or publishes ingestion results.</p>
<h2>Pinned build</h2>${fields([
    ["Build ref", pin.buildId],
    ["Workset ref", pin.worksetId],
    ["Baseline ref", pin.pins.baseline],
    ["Config pin", pin.pins.config],
    ["Corpus pin", pin.pins.corpus],
    ["Vocabulary pin", pin.pins.vocabulary],
    ["Comparison ref", pin.comparisonId],
    ["Manifest diff pin", pin.manifestDiffPin ?? "Not pinned yet"],
  ])}
${renderCoverage(observation.coverage)}
${renderCandidates(observation, targetOriginals)}
${renderDiff(observation.diff, originals, targetOriginals)}
${renderResume(resumePoint)}
</main>
</body>
</html>`;
}
