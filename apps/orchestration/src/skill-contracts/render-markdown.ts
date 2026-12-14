/** Deterministic readable views of current canonical products; no I/O or mutation.
 * Inputs must already be validated canonical products. Markdown is document content,
 * not sanitized HTML; consumers converting it to HTML own that sanitization boundary.
 */
import { canonicalJson } from "../canonical-json.js";
import { definitionRequestSourceValues, type Specification } from "./define.js";
import type { Strategy } from "./plan.js";

const specificationCollections = [
  ["objectives", "O", "Objectives"],
  ["requirements", "R", "Requirements"],
  ["acceptance_criteria", "AC", "Acceptance criteria"],
  ["constraints", "C", "Constraints"],
  ["non_goals", "NG", "Non-goals"],
  ["assumptions", "A", "Assumptions"],
  ["risks", "K", "Risks"],
  ["open_questions", "Q", "Open questions"],
  ["standards_status", "S", "Standards"],
  ["design_decisions", "D", "Design decisions"],
  ["references", "REF", "References"],
] as const;

type SpecificationItem = NonNullable<
  Specification[(typeof specificationCollections)[number][0]]
>[number];

type Labels = ReadonlyMap<string, string>;

function label(prefix: string, index: number): string {
  return `${prefix}${String(index + 1).padStart(2, "0")}`;
}

/** Request sources are labelled SRC by manifest ordinal, so long source IDs never repeat inline. */
function specificationLabels(spec: Specification, includeSources = true): Map<string, string> {
  const labels = new Map<string, string>();
  for (const [collection, prefix] of specificationCollections) {
    (spec[collection] ?? []).forEach((item: SpecificationItem, index) =>
      labels.set(item.item_id, label(prefix, index))
    );
  }
  if (includeSources)
    for (const source of spec.source_items)
      labels.set(source.source_item_id, label("SRC", source.ordinal));
  return labels;
}

const EXCERPT_CODE_POINTS = 160;
const PRIMARY_SOURCE_KEYS = ["statement", "question", "decision"] as const;

/** Entries of a plain request object, or undefined for strings, arrays and other values. */
function recordEntries(value: unknown): [string, unknown][] | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : undefined;
}

function primaryEntry(entries: readonly [string, unknown][]): [string, unknown] | undefined {
  for (const key of PRIMARY_SOURCE_KEYS) {
    const found = entries.find(([name]) => name === key);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Main text of a request value: a string, or an object's statement/question/decision. */
function sourceText(value: unknown): string {
  if (typeof value === "string") return value;
  const primary = primaryEntry(recordEntries(value) ?? []);
  return primary === undefined ? canonicalJson(value) : String(primary[1]);
}

/** Short deterministic reminder of a source's meaning for cross-document traceability. */
function sourceExcerpt(value: unknown, codePoints = EXCERPT_CODE_POINTS): string {
  const flat = sourceText(value).replace(/\s+/gu, " ").trim();
  const points = [...flat];
  return points.length <= codePoints ? flat : `${points.slice(0, codePoints).join("").trimEnd()}…`;
}

/** Complete escaped request value: main text plus any other fields, in sorted key order. */
function sourceFull(value: unknown): string {
  const main = text(sourceText(value));
  const entries = recordEntries(value);
  const primary = entries === undefined ? undefined : primaryEntry(entries);
  if (entries === undefined || primary === undefined) return main;
  const extra = entries
    .filter(([key]) => key !== primary[0])
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(
      ([key, entry]) =>
        `${text(key.replace(/_/gu, " "))}: ${text(typeof entry === "string" ? entry : canonicalJson(entry))}`
    );
  return extra.length === 0 ? main : `${main} (${extra.join("; ")})`;
}

/** Escape data fields, including raw HTML and Markdown links/images; Overview stays prose. */
function text(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/[\\`*_{}[\]()#+|~]/gu, "\\$&");
}

function reference(id: string, labels: Labels): string {
  const display = labels.get(id);
  return display === undefined ? text(id) : `[${display}](#${display.toLowerCase()})`;
}

/** Show linked items in display order (collection, then position); unlabelled IDs keep their order last. */
function references(ids: readonly string[], labels: Labels): string {
  if (ids.length === 0) return "None.";
  const rank = new Map([...labels.keys()].map((id, index) => [id, index]));
  const ordered = ids
    .map((id, index) => ({ id, index, rank: rank.get(id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index);
  return ordered.map(({ id }) => reference(id, labels)).join(", ");
}

function field(name: string, value: string): string {
  return `**${name}:**${value.startsWith("\n") ? "" : " "}${value}\n\n`;
}

/** Sorted object keys make ancillary detail independent of JSON property insertion order. */
function details(value: unknown, labels: Labels, depth = 0): string {
  if (typeof value === "string") return reference(value, labels);
  if (value === null) return "None.";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "None.";
    return value
      .map((entry: unknown) => {
        const rendered = details(entry, labels, depth + 1);
        return `\n${"  ".repeat(depth)}-${rendered.startsWith("\n") ? "" : " "}${rendered}`;
      })
      .join("");
  }
  if (typeof value === "object") {
    return Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]: [string, unknown]) => {
        const rendered = details(entry, labels, depth + 1);
        return `\n${"  ".repeat(depth)}- **${text(key)}:**${rendered.startsWith("\n") ? "" : " "}${rendered}`;
      })
      .join("");
  }
  throw new TypeError("Unsupported canonical detail value");
}

function anchor(display: string): string {
  return `<a id="${display.toLowerCase()}"></a>`;
}

/** Topological phase order (dependencies first, ties by canonical position) for reading order. */
function phasesInReadingOrder(strategy: Strategy): Strategy["phases"][number][] {
  const remaining = [...strategy.phases];
  const placed = new Set<string>();
  const ordered: Strategy["phases"][number][] = [];
  while (remaining.length > 0) {
    const next = remaining.findIndex((phase) =>
      phase.depends_on_phase_ids.every((id) => placed.has(id))
    );
    // Validated strategies are acyclic; keep canonical order if a cycle ever reaches here.
    const index = next === -1 ? 0 : next;
    const [phase] = remaining.splice(index, 1);
    if (phase === undefined) break;
    placed.add(phase.phase_id);
    ordered.push(phase);
  }
  return ordered;
}

function itemHeading(display: string): string {
  return `<a id="${display.toLowerCase()}"></a>\n\n### ${display}\n\n`;
}

/** Heading line outside fences: level and remaining text. */
const HEADING = /^(#{1,6})([ \t].*)?$/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;

/**
 * Nest the author's report under "Overview": a leading H1 becomes `title` (or is dropped when it
 * repeats the document title) and remaining headings shift below level 2. Fenced lines are
 * untouched; the canonical report bytes are unchanged.
 */
function overview(
  report: string,
  documentTitle: string | undefined
): { title?: string; body: string } {
  const lines = report.split("\n");
  const firstContent = lines.findIndex((line) => line.trim() !== "");
  let title: string | undefined;
  let fence: string | undefined;
  const body: string[] = [];
  lines.forEach((line, index) => {
    const opener = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      if (opener !== undefined && opener[0] === fence[0] && opener.length >= fence.length)
        fence = undefined;
      body.push(line);
      return;
    }
    if (opener !== undefined) {
      fence = opener;
      body.push(line);
      return;
    }
    const heading = HEADING.exec(line);
    if (heading === null) {
      body.push(line);
      return;
    }
    const hashes = heading[1] ?? "#";
    const rest = (heading[2] ?? "").trim();
    if (index === firstContent && hashes.length === 1) {
      if (documentTitle === undefined) {
        title = rest;
        return;
      }
      if (rest === documentTitle) return;
    }
    body.push(`${"#".repeat(Math.min(6, Math.max(3, hashes.length + 1)))} ${rest}`);
  });
  const text = body.join("\n").replace(/^\n+/u, "");
  return title === undefined || title === "" ? { body: text } : { title, body: text };
}

/** Short status and link fields share one line; empty optional link lists are omitted. */
function metaLine(entries: readonly (readonly [string, string | undefined])[]): string {
  const present = entries.filter(
    (entry): entry is readonly [string, string] =>
      entry[1] !== undefined && (entry[0] === "Sources" || entry[1] !== "None.")
  );
  return present.length === 0
    ? ""
    : present.map(([name, value]) => `${name}: ${value}`).join(" · ") + "\n\n";
}

function appendix(labels: Labels): string {
  return (
    "## Canonical-ID appendix\n\nLabels are presentation only; canonical IDs remain the identity for lineage and coverage.\n\n" +
    [...labels].map(([id, display]) => `- ${display}: ${text(id)}`).join("\n") +
    "\n"
  );
}

/** Render every current Specification item in canonical array order. */
export function renderSpecificationMarkdown(spec: Specification): string {
  const labels = specificationLabels(spec);
  let out = `# ${text(spec.title)}\n\n`;
  out += field("Disposition", text(spec.disposition));
  out += field("Confidence", spec.confidence);
  out += "## Handoff\n\n" + details(spec.handoff, labels) + "\n\n";
  out += `## Overview\n\n${overview(spec.specification_report, spec.title).body}\n\n`;
  out += "## Context\n\n" + field("Summary", text(spec.summary));
  out += field("Applicability reason", text(spec.applicability_reason));
  out += field("Audiences", details(spec.audiences, labels));
  out += field("Scope", details(spec.scope, labels));
  out += field("Profile", details(spec.profile, labels));
  for (const [collection, prefix, heading] of specificationCollections) {
    out += `## ${heading}\n\n`;
    if ((spec[collection] ?? []).length === 0) out += "None.\n\n";
    (spec[collection] ?? []).forEach((item: SpecificationItem, index) => {
      out += itemHeading(label(prefix, index));
      if ("statement" in item) out += text(item.statement) + "\n\n";
      if ("question" in item) out += text(item.question) + "\n\n";
      if ("standard" in item) out += text(item.standard) + "\n\n";
      if ("label" in item) out += text(item.label) + "\n\n";
      if ("locator" in item) out += field("Locator", text(item.locator));
      if ("note" in item && item.note !== undefined) out += field("Note", text(item.note));
      if ("observation" in item) out += field("Observation", text(item.observation));
      if ("basis" in item) out += field("Basis", text(item.basis));
      if ("change_trigger" in item) out += field("Change trigger", text(item.change_trigger));
      if ("impact" in item) out += field("Impact", text(item.impact));
      if ("mitigation" in item) out += field("Mitigation", text(item.mitigation));
      if ("rationale" in item) out += field("Rationale", text(item.rationale));
      out += metaLine([
        ["Category", "category" in item ? text(item.category) : undefined],
        ["Priority", "priority" in item ? item.priority : undefined],
        ["Decision", "decision_status" in item ? text(item.decision_status) : undefined],
        ["Evidence", "evidence_status" in item ? text(item.evidence_status) : undefined],
        ["Status", "status" in item ? text(item.status) : undefined],
        ["Owner", "owner" in item ? item.owner : undefined],
        ["Blocking", "blocking" in item ? String(item.blocking) : undefined],
        [
          "Objectives",
          "objective_ids" in item ? references(item.objective_ids, labels) : undefined,
        ],
        [
          "Requirements",
          "requirement_ids" in item ? references(item.requirement_ids, labels) : undefined,
        ],
        [
          "References",
          "reference_ids" in item ? references(item.reference_ids, labels) : undefined,
        ],
        [
          "Evidence artifacts",
          "evidence_artifact_ids" in item
            ? references(item.evidence_artifact_ids, labels)
            : undefined,
        ],
        ["Sources", references(item.source_item_ids, labels)],
      ]);
    });
  }
  out += "## Category applicability\n\n" + details(spec.category_applicability, labels) + "\n\n";
  out += "## Source coverage\n\n";
  out +=
    "Each request source appears once, in full, with an SRC label by manifest ordinal, its kind and the product items it supports. Rationale is shown where a source is not incorporated. The appendix maps labels to canonical IDs.\n\n";
  const values = definitionRequestSourceValues(spec.request);
  const sources = new Map(spec.source_items.map((source) => [source.source_item_id, source]));
  const sourceLine = (entry: Specification["source_coverage"][number]): string => {
    const source = sources.get(entry.source_item_id);
    // Validated products cover only inventoried sources; otherwise show the raw identity.
    let line =
      source === undefined
        ? `- ${text(entry.source_item_id)}`
        : `- ${anchor(label("SRC", source.ordinal))}**${label("SRC", source.ordinal)}** (${text(source.kind)}): ${sourceFull(values[source.ordinal])}`;
    if (entry.product_item_ids.length > 0)
      line += ` → ${references(entry.product_item_ids, labels)}`;
    return entry.disposition === "incorporated"
      ? `${line}\n`
      : `${line}\n  *Rationale:* ${text(entry.rationale)}\n`;
  };
  const byOrdinal = (
    left: Specification["source_coverage"][number],
    right: Specification["source_coverage"][number]
  ): number =>
    (sources.get(left.source_item_id)?.ordinal ?? Number.MAX_SAFE_INTEGER) -
    (sources.get(right.source_item_id)?.ordinal ?? Number.MAX_SAFE_INTEGER);
  for (const disposition of ["incorporated", "excluded", "unresolved", "conduct_only"] as const) {
    const entries = spec.source_coverage
      .filter((entry) => entry.disposition === disposition)
      .sort(byOrdinal);
    out +=
      disposition === "conduct_only"
        ? `### Conduct only (${entries.length})\n\nRun conduct is not product content.\n\n`
        : `### ${disposition} (${entries.length})\n\n`;
    out += entries.map(sourceLine).join("") + (entries.length > 0 ? "\n" : "");
  }
  out += "## Planning handoff\n\n" + details(spec.planning_handoff, labels) + "\n\n";
  out +=
    "## Supersession\n\n" +
    details(
      { items: spec.supersession, specification_ids: spec.supersedes_specification_ids },
      labels
    ) +
    "\n\n";
  out +=
    "## Provenance\n\n" +
    details(
      {
        specification_id: spec.specification_id,
        // Every request source is shown in full under Source coverage; keep the remainder here.
        request: {
          mode: spec.request.mode,
          request_id: spec.request.request_id,
          requested_profile_id: spec.request.requested_profile_id,
          schema_version: spec.request.schema_version,
        },
        request_sha256: spec.request_sha256,
        source_lineage: spec.source_lineage,
        planning_started: spec.planning_started,
        taskification_started: spec.taskification_started,
        execution_started: spec.execution_started,
      },
      labels
    ) +
    "\n\n";
  return out + appendix(labels);
}

/** Strategy outcome labels use SO so supplied Specification O labels remain unambiguous. */
export function renderStrategyMarkdown(strategy: Strategy, spec?: Specification): string {
  // Strategy views anchor Specification items only, so request-source labels would dangle.
  const labels = spec === undefined ? new Map<string, string>() : specificationLabels(spec, false);
  strategy.outcomes.forEach((item, index) => labels.set(item.outcome_id, label("SO", index)));
  const phases = phasesInReadingOrder(strategy);
  phases.forEach((item, index) => labels.set(item.phase_id, label("P", index)));
  strategy.risks.forEach((item, index) => labels.set(item.risk_id, label("SK", index)));
  strategy.contingencies.forEach((item, index) =>
    labels.set(item.contingency_id, label("CT", index))
  );
  // Strategies carry no title field; a leading report H1 names the document instead.
  const view = overview(strategy.strategy_report, undefined);
  let out = `# ${view.title === undefined ? "Strategy" : text(view.title)}\n\n`;
  out += field("Disposition", text(strategy.disposition));
  out += field("Confidence", strategy.confidence);
  out += "## Handoff\n\n" + details(strategy.handoff, labels) + "\n\n";
  out += `## Overview\n\n${view.body}\n\n`;
  out += field("Applicability reason", text(strategy.applicability_reason));
  out += "## Outcomes\n\n";
  if (strategy.outcomes.length === 0) out += "None.\n\n";
  strategy.outcomes.forEach((item, index) => {
    out += itemHeading(label("SO", index)) + text(item.statement) + "\n\n";
    out += field("Success signal", text(item.success_signal));
    out += field("Desired outcomes", references(item.desired_outcome_ids, labels));
  });
  out += "## Phases\n\n";
  if (phases.length === 0) out += "None.\n\n";
  else out += "Phases are listed in dependency order.\n\n";
  phases.forEach((phase, index) => {
    out += itemHeading(label("P", index)) + text(phase.statement) + "\n\n";
    out += field("Outcomes", references(phase.outcome_ids, labels));
    out += field("Depends on phases", references(phase.depends_on_phase_ids, labels));
    out += field("Exit gate", text(phase.exit_gate));
    out += field("Retires risks", references(phase.retires_risk_ids, labels));
    if (phase.addresses_source_item_ids !== undefined)
      out += field(
        "Addresses Specification items",
        references(phase.addresses_source_item_ids, labels)
      );
  });
  out += "## Strategy risks\n\n";
  if (strategy.risks.length === 0) out += "None.\n\n";
  strategy.risks.forEach((risk, index) => {
    out += itemHeading(label("SK", index)) + text(risk.statement) + "\n\n";
    out += field("Affected outcomes", references(risk.affected_outcome_ids, labels));
  });
  out += "## Contingencies\n\n";
  if (strategy.contingencies.length === 0) out += "None.\n\n";
  strategy.contingencies.forEach((contingency, index) => {
    out += itemHeading(label("CT", index));
    out += field("Trigger", text(contingency.trigger));
    out += field("Response", text(contingency.response));
    out += field("Risks", references(contingency.risk_ids, labels));
  });
  out += "## Dependencies\n\n";
  if (strategy.dependencies.length === 0) out += "None.\n\n";
  for (const edge of strategy.dependencies)
    out += `- ${reference(edge.from_outcome_id, labels)} → ${reference(edge.to_outcome_id, labels)} (${text(edge.kind)})\n`;
  out += "\n## Blockers\n\n" + details(strategy.blockers, labels) + "\n\n";
  out +=
    "## Request coverage\n\n" +
    details(
      Object.fromEntries(
        Object.entries(strategy.request_coverage).filter(([key]) => key !== "run_constraint_ids")
      ),
      labels
    ) +
    "\n\n";
  out +=
    "### Conduct only\n\nRun conduct is not product content.\n\n" +
    details(strategy.request_coverage.run_constraint_ids, labels) +
    "\n\n";
  out += "## Specification traceability\n\n";
  const coverageArtifacts = [
    ...new Set(strategy.source_item_coverage.map((entry) => entry.source_artifact_id)),
  ];
  const coverageLine = (entry: Strategy["source_item_coverage"][number]): string => {
    let line = `${text(entry.disposition)}`;
    if (entry.strategy_outcome_ids.length > 0)
      line += ` → ${references(entry.strategy_outcome_ids, labels)}`;
    if (coverageArtifacts.length > 1) line += ` in ${text(entry.source_artifact_id)}`;
    return `${line}\n  *Rationale:* ${text(entry.rationale)}`;
  };
  const dispositions = ["addressed", "blocked", "deferred", "not_applicable"] as const;
  const counts = dispositions
    .map(
      (disposition) =>
        `${text(disposition)} ${strategy.source_item_coverage.filter((entry) => entry.disposition === disposition).length}`
    )
    .join(", ");
  if (spec === undefined) {
    out += "No Specification supplied; source identities are shown without display labels.\n\n";
    out += `Coverage: ${counts}.\n\n`;
    for (const entry of strategy.source_item_coverage)
      out += `- ${text(entry.source_item_id)} (${text(entry.source_item_type)}): ${coverageLine(entry)}\n`;
    if (strategy.source_item_coverage.length > 0) out += "\n";
  } else {
    out += field("Specification", text(spec.specification_id));
    if (coverageArtifacts.length > 0)
      out += field("Covered Specification artifacts", coverageArtifacts.map(text).join(", "));
    out += `Coverage: ${counts}. Each Specification item is listed once by its label with a short excerpt; the Specification holds the full text.\n\n`;
    const covered = new Map<string, Strategy["source_item_coverage"][number][]>();
    for (const entry of strategy.source_item_coverage)
      covered.set(entry.source_item_id, [...(covered.get(entry.source_item_id) ?? []), entry]);
    const listed = new Set<string>();
    for (const [collection, prefix] of specificationCollections) {
      const items = spec[collection] ?? [];
      items.forEach((item: SpecificationItem, index) => {
        const display = label(prefix, index);
        listed.add(item.item_id);
        const excerpt = sourceExcerpt(
          "statement" in item
            ? item.statement
            : "question" in item
              ? item.question
              : "standard" in item
                ? item.standard
                : item.label,
          120
        );
        const entries = covered.get(item.item_id) ?? [];
        // Supply real anchor targets and source meaning, not dead cross-document links.
        out += `- ${anchor(display)}**${display}**: ${text(excerpt)}`;
        out +=
          entries.length === 0
            ? "\n"
            : entries.map((entry) => ` — ${coverageLine(entry)}`).join("\n") + "\n";
      });
      if (items.length > 0) out += "\n";
    }
    const unlisted = strategy.source_item_coverage.filter(
      (entry) => !listed.has(entry.source_item_id)
    );
    for (const entry of unlisted)
      out += `- ${text(entry.source_item_id)} (${text(entry.source_item_type)}): ${coverageLine(entry)}\n`;
    if (unlisted.length > 0) out += "\n";
  }
  out +=
    "## Derived strategy needs\n\n" +
    details(strategy.unsupported_strategy_elements, labels) +
    "\n\n";
  out +=
    "## Request and provenance\n\n" +
    details(
      {
        strategy_id: strategy.strategy_id,
        request: strategy.request,
        request_sha256: strategy.request_sha256,
        source_lineage: strategy.source_lineage,
        execution_started: strategy.execution_started,
      },
      labels
    ) +
    "\n\n";
  return out + appendix(labels);
}
