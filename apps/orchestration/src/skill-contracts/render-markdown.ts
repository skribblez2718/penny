/** Deterministic readable views of current canonical products; no I/O or mutation.
 * Inputs must already be validated canonical products. Markdown is document content,
 * not sanitized HTML; consumers converting it to HTML own that sanitization boundary.
 */
import type { Specification } from "./define.js";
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

function specificationLabels(spec: Specification): Map<string, string> {
  const labels = new Map<string, string>();
  for (const [collection, prefix] of specificationCollections) {
    (spec[collection] ?? []).forEach((item: SpecificationItem, index) =>
      labels.set(item.item_id, label(prefix, index))
    );
  }
  return labels;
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

function references(ids: readonly string[], labels: Labels): string {
  return ids.length === 0 ? "None." : ids.map((id) => reference(id, labels)).join(", ");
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

function itemHeading(display: string): string {
  return `<a id="${display.toLowerCase()}"></a>\n\n### ${display}\n\n`;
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
  out += `## Overview\n\n${spec.specification_report}\n\n`;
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
      if ("decision_status" in item) out += field("Decision status", text(item.decision_status));
      if ("evidence_status" in item) out += field("Evidence status", text(item.evidence_status));
      if ("basis" in item) out += field("Basis", text(item.basis));
      if ("change_trigger" in item) out += field("Change trigger", text(item.change_trigger));
      if ("reference_ids" in item)
        out += field("References", references(item.reference_ids, labels));
      if ("label" in item) out += field("Label", text(item.label));
      if ("locator" in item) out += field("Locator", text(item.locator));
      if ("note" in item && item.note !== undefined) out += field("Note", text(item.note));
      if ("category" in item) out += field("Category", text(item.category));
      if ("priority" in item) out += field("Priority", item.priority);
      if ("objective_ids" in item)
        out += field("Objectives", references(item.objective_ids, labels));
      if ("observation" in item) out += field("Observation", text(item.observation));
      if ("requirement_ids" in item)
        out += field("Requirements", references(item.requirement_ids, labels));
      if ("impact" in item) out += field("Impact", text(item.impact));
      if ("mitigation" in item) out += field("Mitigation", text(item.mitigation));
      if ("question" in item) out += field("Question", text(item.question));
      if ("owner" in item) out += field("Owner", item.owner);
      if ("blocking" in item) out += field("Blocking", String(item.blocking));
      if ("standard" in item) out += field("Standard", text(item.standard));
      if ("status" in item) out += field("Status", text(item.status));
      if ("rationale" in item) out += field("Rationale", text(item.rationale));
      if ("evidence_artifact_ids" in item)
        out += field("Evidence artifacts", references(item.evidence_artifact_ids, labels));
      out += field("Source items", references(item.source_item_ids, labels));
    });
  }
  out += "## Category applicability\n\n" + details(spec.category_applicability, labels) + "\n\n";
  out += "## Source coverage\n\n";
  for (const disposition of ["incorporated", "excluded", "unresolved"] as const) {
    const entries = spec.source_coverage.filter((entry) => entry.disposition === disposition);
    out += `### ${disposition} (${entries.length})\n\n`;
    for (const entry of entries) out += field(text(entry.source_item_id), details(entry, labels));
  }
  const conduct = spec.source_coverage.filter((entry) => entry.disposition === "conduct_only");
  out += `### Conduct only (${conduct.length})\n\nRun conduct is not product content.\n\n`;
  for (const entry of conduct) out += field(text(entry.source_item_id), details(entry, labels));
  out += "### Source inventory\n\n" + details(spec.source_items, labels) + "\n\n";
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
        request: spec.request,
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
  const labels = spec === undefined ? new Map<string, string>() : specificationLabels(spec);
  strategy.outcomes.forEach((item, index) => labels.set(item.outcome_id, label("SO", index)));
  strategy.phases.forEach((item, index) => labels.set(item.phase_id, label("P", index)));
  strategy.risks.forEach((item, index) => labels.set(item.risk_id, label("SK", index)));
  strategy.contingencies.forEach((item, index) =>
    labels.set(item.contingency_id, label("CT", index))
  );
  let out = "# Strategy\n\n";
  out += field("Disposition", text(strategy.disposition));
  out += field("Confidence", strategy.confidence);
  out += "## Handoff\n\n" + details(strategy.handoff, labels) + "\n\n";
  out += `## Overview\n\n${strategy.strategy_report}\n\n`;
  out += field("Applicability reason", text(strategy.applicability_reason));
  out += "## Outcomes\n\n";
  if (strategy.outcomes.length === 0) out += "None.\n\n";
  strategy.outcomes.forEach((item, index) => {
    out += itemHeading(label("SO", index)) + text(item.statement) + "\n\n";
    out += field("Success signal", text(item.success_signal));
    out += field("Desired outcomes", references(item.desired_outcome_ids, labels));
  });
  out += "## Phases\n\n";
  if (strategy.phases.length === 0) out += "None.\n\n";
  strategy.phases.forEach((phase, index) => {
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
  if (spec === undefined)
    out += "No Specification supplied; source identities are shown without display labels.\n\n";
  else {
    out += field("Specification", text(spec.specification_id));
    // Supply real anchor targets and source meaning, not dead cross-document links.
    for (const [collection, prefix] of specificationCollections) {
      (spec[collection] ?? []).forEach((item: SpecificationItem, index) => {
        out += itemHeading(label(prefix, index));
        out +=
          text(
            "statement" in item
              ? item.statement
              : "question" in item
                ? item.question
                : "standard" in item
                  ? item.standard
                  : item.label
          ) + "\n\n";
      });
    }
  }
  for (const disposition of ["addressed", "blocked", "deferred", "not_applicable"] as const) {
    const entries = strategy.source_item_coverage.filter(
      (entry) => entry.disposition === disposition
    );
    out += `### ${disposition} (${entries.length})\n\n`;
    for (const entry of entries) out += details(entry, labels) + "\n\n";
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
