/** Deterministic readable views of current canonical products; no I/O or mutation.
 * Inputs must already be validated canonical products. Markdown is document content,
 * not sanitized HTML; consumers converting it to HTML own that sanitization boundary.
 */
import { canonicalJson } from "../canonical-json.js";
import { definitionRequestSourceValues, type Specification } from "./define.js";
import { SPECIFICATION_PROFILE_IDS, specificationProfile } from "./define-profiles.js";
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

type SpecificationCollection = (typeof specificationCollections)[number][0];
type SpecificationView = {
  readonly [K in SpecificationCollection]: readonly NonNullable<Specification[K]>[number][];
};

/** Sort by rank, then canonical position; unranked items go last. */
function byRank<T>(items: readonly T[], rank: (item: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ item }) => item);
}

/** Heading under which a requirement is grouped: its topic, else its category. */
function requirementGroup(item: Specification["requirements"][number]): string {
  return item.topic ?? sentenceCase(item.category.replace(/_/gu, " "));
}

function profileCategories(spec: Specification): readonly string[] {
  const id = SPECIFICATION_PROFILE_IDS.find((entry) => entry === spec.profile.profile_id);
  return id === undefined ? [] : specificationProfile(id).required_requirement_categories;
}

/**
 * Canonical item arrays are sorted by content-derived ID, which means nothing to readers.
 * Items follow the caller's request order (their earliest source); requirements are grouped by
 * category in profile order; acceptance criteria and design decisions follow their first
 * requirement; references follow their first citing decision.
 */
function specificationReadingOrder(spec: Specification): SpecificationView {
  const ordinals = new Map(
    spec.source_items.map((source) => [source.source_item_id, source.ordinal])
  );
  const requestOrder = (item: SpecificationItem): number =>
    Math.min(
      Number.MAX_SAFE_INTEGER,
      ...item.source_item_ids.map((id) => ordinals.get(id) ?? Number.MAX_SAFE_INTEGER)
    );
  const inRequestOrder = <T extends SpecificationItem>(items: readonly T[] | undefined): T[] =>
    byRank(items ?? [], requestOrder);
  const profileOrder = profileCategories(spec);
  const extraCategories = [
    ...new Set(
      spec.requirements
        .map((item) => item.category)
        .filter((category) => !profileOrder.includes(category))
    ),
  ].sort();
  const categoryOrder = [...profileOrder, ...extraCategories];
  const byCategory = byRank(inRequestOrder(spec.requirements), (item) =>
    categoryOrder.indexOf(item.category)
  );
  // Author topics, when present, group requirements by subject; a topic sits where its first
  // requirement would. Requirements without a topic group under their category.
  const groupRank = new Map<string, number>();
  byCategory.forEach((item, index) => {
    const group = requirementGroup(item);
    if (!groupRank.has(group)) groupRank.set(group, index);
  });
  const requirements = byRank(byCategory, (item) => groupRank.get(requirementGroup(item)) ?? 0);
  const requirementRank = new Map(requirements.map((item, index) => [item.item_id, index]));
  const firstRequirement = (ids: readonly string[]): number =>
    Math.min(
      Number.MAX_SAFE_INTEGER,
      ...ids.map((id) => requirementRank.get(id) ?? Number.MAX_SAFE_INTEGER)
    );
  const designDecisions = byRank(inRequestOrder(spec.design_decisions), (item) =>
    firstRequirement(item.requirement_ids)
  );
  const referenceRank = new Map<string, number>();
  designDecisions.forEach((item, index) => {
    for (const id of item.reference_ids) if (!referenceRank.has(id)) referenceRank.set(id, index);
  });
  return {
    objectives: inRequestOrder(spec.objectives),
    requirements,
    acceptance_criteria: byRank(inRequestOrder(spec.acceptance_criteria), (item) =>
      firstRequirement(item.requirement_ids)
    ),
    constraints: inRequestOrder(spec.constraints),
    non_goals: inRequestOrder(spec.non_goals),
    assumptions: inRequestOrder(spec.assumptions),
    risks: inRequestOrder(spec.risks),
    open_questions: inRequestOrder(spec.open_questions),
    standards_status: inRequestOrder(spec.standards_status),
    design_decisions: designDecisions,
    references: byRank(
      inRequestOrder(spec.references),
      (item) => referenceRank.get(item.item_id) ?? Number.MAX_SAFE_INTEGER
    ),
  };
}

/** Request sources are labelled SRC by manifest ordinal, so long source IDs never repeat inline. */
function specificationLabels(spec: Specification, includeSources = true): Map<string, string> {
  const labels = new Map<string, string>();
  const view = specificationReadingOrder(spec);
  for (const [collection, prefix] of specificationCollections) {
    view[collection].forEach((item, index) => labels.set(item.item_id, label(prefix, index)));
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

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})[^`]*$/u;

/** Escape prose but keep inline code spans verbatim; unmatched backticks are escaped. */
function proseWithCode(value: string): string {
  let out = "";
  let rest = value;
  for (;;) {
    const open = /`+/u.exec(rest);
    if (open === null) return out + text(rest);
    const ticks = open[0];
    const after = rest.slice(open.index + ticks.length);
    // A code span closes at the next backtick run of exactly the same length (CommonMark).
    const close = new RegExp(`(?<!\`)${ticks}(?!\`)`, "u").exec(after);
    if (close === null) return out + text(rest);
    out += text(rest.slice(0, open.index)) + ticks + after.slice(0, close.index) + ticks;
    rest = after.slice(close.index + ticks.length);
  }
}

/**
 * Item text: authors write exact literals as code spans or fenced blocks, which render verbatim
 * (Markdown never interprets HTML inside code). Everything else is escaped like `text`. An
 * unclosed fence is treated as prose.
 */
function richText(value: string): string {
  const lines = value.split("\n");
  const blocks: string[] = [];
  let prose: string[] = [];
  const flush = (): void => {
    if (prose.length > 0) blocks.push(proseWithCode(prose.join("\n")));
    prose = [];
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const fence = FENCE_LINE.exec(line)?.[1];
    const closing =
      fence === undefined
        ? -1
        : lines.findIndex(
            (candidate, at) =>
              at > index &&
              new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`, "u").test(
                candidate
              )
          );
    if (fence === undefined || closing === -1) {
      prose.push(line);
      continue;
    }
    flush();
    blocks.push(lines.slice(index, closing + 1).join("\n"));
    index = closing;
  }
  flush();
  return blocks.join("\n\n");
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

function itemHeading(display: string, level = 3, kind?: string, subject?: string): string {
  const labelled = kind === undefined ? display : `${kind} ${display}`;
  const title = subject === undefined ? labelled : `${labelled} · ${text(subject)}`;
  return `<a id="${display.toLowerCase()}"></a>\n\n${"#".repeat(level)} ${title}\n\n`;
}

function sentenceCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Caller phrases often end with a period; drop it where the template supplies one. */
function withoutFinalPeriod(value: string): string {
  return value.replace(/\.+\s*$/u, "");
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

const EXCLUDED_FACTS = /^ {0,3}(?:\*\*|__)?Excluded input facts:?(?:\*\*|__)?:?[ \t]*(.*)$/iu;

/**
 * Split the author's closing "Excluded input facts" block from the report. The block is audit
 * material: it runs from the first marker line outside a fence to the end of the report. A report
 * without the marker, or with an empty block, is returned unchanged.
 */
function splitExcludedFacts(report: string): { report: string; excluded?: string } {
  const lines = report.split("\n");
  let fence: string | undefined;
  for (const [index, line] of lines.entries()) {
    const opener = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      if (opener !== undefined && opener[0] === fence[0] && opener.length >= fence.length)
        fence = undefined;
      continue;
    }
    if (opener !== undefined) {
      fence = opener;
      continue;
    }
    const marker = EXCLUDED_FACTS.exec(line);
    if (marker === null) continue;
    const excluded = [marker[1] ?? "", ...lines.slice(index + 1)].join("\n").trim();
    if (excluded === "") return { report };
    return { report: lines.slice(0, index).join("\n").trimEnd() + "\n", excluded };
  }
  return { report };
}

function excludedFactsSection(report: string): string {
  const excluded = splitExcludedFacts(report).excluded;
  return excluded === undefined
    ? ""
    : "## Excluded input facts\n\nInput facts the author deliberately did not carry into the handoff, as written in the report.\n\n" +
        overview(excluded, undefined).body +
        "\n\n";
}

/** Not-applicable standards and categories record why nothing was required; they are audit material. */
function notApplicableSection(spec: Specification): string {
  const view = specificationReadingOrder(spec);
  const standards = view.standards_status
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.status === "not_applicable");
  if (standards.length === 0 && spec.category_applicability.length === 0) return "";
  let out = "## Not-applicable standards and categories\n\n";
  for (const { item, index } of standards)
    out +=
      `- **${label("S", index)}** ${text(item.standard)} (${text(item.category)}): ${text(item.rationale)}` +
      (item.evidence_artifact_ids.length > 0
        ? ` Evidence: ${item.evidence_artifact_ids.map(text).join(", ")}`
        : "") +
      "\n";
  for (const entry of spec.category_applicability)
    out += `- **${text(entry.category)}** category (${text(entry.status)}): ${text(entry.rationale)}\n`;
  return out + "\n";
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

/** Requirements, acceptance criteria and request sources are cited from other documents; they keep their anchors. */
const CITED_ANCHOR = /^(?:r|ac|src)\d+$/u;

/**
 * Keep only links whose anchor exists in this document (others become their plain label), then
 * drop anchors that no remaining link targets, except requirement and criterion anchors.
 */
function withoutDanglingLinks(markdown: string): string {
  const anchors = new Set(
    [...markdown.matchAll(/<a id="([^"]+)"><\/a>/gu)].map((match) => match[1])
  );
  const linked = markdown.replace(
    /\[([A-Z]+\d+)\]\(#([a-z]+\d+)\)/gu,
    (whole, display: string, target: string) => (anchors.has(target) ? whole : display)
  );
  const targets = new Set([...linked.matchAll(/\]\(#([^)\s]+)\)/gu)].map((match) => match[1]));
  return linked.replace(/<a id="([^"]+)"><\/a>(\n\n|\n)?/gu, (whole, id: string) =>
    targets.has(id) || CITED_ANCHOR.test(id) ? whole : ""
  );
}

/** Display labels without links, for items whose anchors live in another document. */
function plainReferences(ids: readonly string[], labels: Labels): string {
  if (ids.length === 0) return "None.";
  const rank = new Map([...labels.keys()].map((id, index) => [id, index]));
  return [...ids]
    .map((id, index) => ({ id, index, rank: rank.get(id) ?? Number.MAX_SAFE_INTEGER }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ id }) => text(labels.get(id) ?? id))
    .join(", ");
}

function itemMainText(item: SpecificationItem): string {
  return "statement" in item
    ? item.statement
    : "question" in item
      ? item.question
      : "standard" in item
        ? item.standard
        : item.label;
}

function bulletList(values: readonly string[]): string {
  return values.length === 0 ? "None." : values.map((value) => `\n- ${text(value)}`).join("");
}

/**
 * In-scope list, plus only the excluded entries that no non-goal states verbatim; the rest
 * appear once, under Non-goals. The audit view keeps the complete scope record.
 */
function scopeFields(spec: Specification): string {
  const nonGoals = new Set(spec.non_goals.map((item) => item.statement));
  const excluded = spec.scope.excluded.filter((value) => !nonGoals.has(value));
  let out = field("In scope", bulletList(spec.scope.included));
  if (excluded.length > 0) out += field("Out of scope", bulletList(excluded));
  return out;
}

/** Main text, detail fields and the short meta line of one Specification item. */
function itemBody(
  item: SpecificationItem,
  collection: SpecificationCollection,
  labels: Labels,
  parentRequirementId?: string,
  showCategory = false,
  showPriority = true
): string {
  let out = richText(itemMainText(item)) + "\n\n";
  if ("locator" in item) out += field("Locator", text(item.locator));
  if ("note" in item && item.note !== undefined) out += field("Note", richText(item.note));
  if ("observation" in item) out += field("Observation", blockField(item.observation));
  if ("basis" in item) out += field("Basis", blockField(item.basis));
  if ("change_trigger" in item) out += field("Change trigger", blockField(item.change_trigger));
  if ("impact" in item) out += field("Impact", blockField(item.impact));
  if ("mitigation" in item) out += field("Mitigation", blockField(item.mitigation));
  if ("rationale" in item) out += field("Rationale", blockField(item.rationale));
  const linkedRequirements =
    "requirement_ids" in item
      ? item.requirement_ids.filter((id) => id !== parentRequirementId)
      : undefined;
  out += metaLine([
    [
      "Category",
      "category" in item && (collection !== "requirements" || showCategory)
        ? text(sentenceCase(item.category.replace(/_/gu, " ")))
        : undefined,
    ],
    ["Priority", "priority" in item && showPriority ? item.priority : undefined],
    ["Decision", "decision_status" in item ? text(item.decision_status) : undefined],
    ["Evidence", "evidence_status" in item ? text(item.evidence_status) : undefined],
    ["Status", "status" in item ? text(item.status) : undefined],
    ["Owner", "owner" in item ? item.owner : undefined],
    ["Blocking", "blocking" in item ? String(item.blocking) : undefined],
    ["Objectives", "objective_ids" in item ? references(item.objective_ids, labels) : undefined],
    [
      parentRequirementId === undefined ? "Requirements" : "Also requirements",
      linkedRequirements === undefined ? undefined : references(linkedRequirements, labels),
    ],
    ["References", "reference_ids" in item ? references(item.reference_ids, labels) : undefined],
    [
      "Evidence artifacts",
      "evidence_artifact_ids" in item ? references(item.evidence_artifact_ids, labels) : undefined,
    ],
  ]);
  return out;
}

/** A labelled field whose text holds a fenced block starts the block on its own line. */
function blockField(value: string): string {
  const rendered = richText(value);
  return /^ {0,3}(`{3,}|~{3,})/mu.test(rendered) && rendered.includes("\n")
    ? `\n\n${rendered}`
    : rendered;
}

const STATEMENT_ONLY_KEYS = new Set(["item_id", "source_item_ids", "statement"]);

type PlacedCollection =
  | "acceptance_criteria"
  | "design_decisions"
  | "assumptions"
  | "risks"
  | "open_questions";
const PLACED_KIND: Readonly<Record<PlacedCollection, string>> = {
  acceptance_criteria: "Acceptance",
  design_decisions: "Decision",
  assumptions: "Assumption",
  risks: "Risk",
  open_questions: "Question",
};

const AUDIT_NOTE =
  "Source coverage, excluded input facts, not-applicable standards and categories, request provenance and canonical IDs are in the companion audit view.";

/**
 * Implementation handoff: the author's orientation, then every structured item once, by topic:
 * constraints and non-goals first, then each requirement with its acceptance criteria and the
 * design decisions it governs. Request sources, provenance and canonical IDs belong to
 * `renderSpecificationAuditMarkdown`.
 */
export function renderSpecificationMarkdown(spec: Specification): string {
  const labels = specificationLabels(spec, false);
  let out = `# ${text(spec.title)}\n\n`;
  out += `**Disposition:** ${text(spec.disposition)} · **Confidence:** ${spec.confidence}\n\n`;
  out += `**Handoff:** ${text(spec.handoff.fitness_target)} for ${text(withoutFinalPeriod(spec.handoff.consumer))}. Clarification: ${text(spec.handoff.clarification_tolerance)}\n\n`;
  out += `## Overview\n\n${overview(splitExcludedFacts(spec.specification_report).report, spec.title).body}\n\n`;
  out += "## Context\n\n" + field("Summary", text(spec.summary));
  out += field("Audiences", details(spec.audiences, labels));
  out += scopeFields(spec);
  const view = specificationReadingOrder(spec);
  const collectionInfo = new Map(
    specificationCollections.map(([collection, prefix, heading]) => [
      collection,
      { prefix, heading },
    ])
  );
  const labelOf = (collection: SpecificationCollection, index: number): string =>
    label(collectionInfo.get(collection)?.prefix ?? "", index);
  const section = (
    collection: SpecificationCollection,
    heading?: string,
    placed: ReadonlyMap<number, number> = new Map()
  ): string => {
    const all: readonly SpecificationItem[] = view[collection];
    let block = `## ${heading ?? collectionInfo.get(collection)?.heading ?? collection}\n\n`;
    if (all.length === 0) return block + "None.\n\n";
    // Items placed with a requirement are indexed here, not repeated.
    if (placed.size > 0) {
      block +=
        "Shown with the requirement they concern: " +
        [...placed]
          .sort(([left], [right]) => left - right)
          .map(
            ([index, requirement]) =>
              `${reference(all[index]?.item_id ?? "", labels)} under ${reference(view.requirements[requirement]?.item_id ?? "", labels)}`
          )
          .join(", ") +
        ".\n\n";
    }
    const items = all
      .map((item, index) => ({ item, index }))
      .filter(({ index }) => !placed.has(index));
    if (items.length === 0) return block;
    // Items that are a single statement read better as an anchored list than as headings.
    const compact = items.every(({ item }) =>
      Object.keys(item).every((key) => STATEMENT_ONLY_KEYS.has(key))
    );
    items.forEach(({ item, index }) => {
      const display = labelOf(collection, index);
      block += compact
        ? `- ${anchor(display)}**${display}** ${proseWithCode(itemMainText(item))}\n`
        : itemHeading(display, 3) + itemBody(item, collection, labels);
    });
    return compact ? block + "\n" : block;
  };
  // A requirement owns the criteria and decisions whose first linked requirement it is; items
  // linked to several requirements render once, under the first, and the others link to them.
  const requirementIndex = new Map(view.requirements.map((item, index) => [item.item_id, index]));
  // The author's primary requirement places an item; otherwise its first linked requirement does.
  const owner = (ids: readonly string[], primary: string | undefined): number | undefined =>
    (primary === undefined ? undefined : requirementIndex.get(primary)) ??
    ids
      .map((id) => requirementIndex.get(id))
      .filter((index): index is number => index !== undefined)
      .sort((a, b) => a - b)[0];
  const owned = <
    T extends SpecificationItem & {
      readonly requirement_ids?: readonly string[];
      readonly primary_requirement_id?: string;
    },
  >(
    collection: PlacedCollection,
    items: readonly T[]
  ) => {
    const byRequirement = new Map<number, { item: T; index: number }[]>();
    const unowned: { item: T; index: number }[] = [];
    items.forEach((item, index) => {
      const first = owner(item.requirement_ids ?? [], item.primary_requirement_id);
      if (first === undefined) unowned.push({ item, index });
      else byRequirement.set(first, [...(byRequirement.get(first) ?? []), { item, index }]);
    });
    return { collection, byRequirement, unowned };
  };
  const criteria = owned("acceptance_criteria", view.acceptance_criteria);
  const decisions = owned("design_decisions", view.design_decisions);
  const satellites = [
    owned("assumptions", view.assumptions),
    owned("risks", view.risks),
    owned("open_questions", view.open_questions),
  ];
  const placedIndexes = (group: ReturnType<typeof owned>): Map<number, number> =>
    new Map(
      [...group.byRequirement].flatMap(([requirement, entries]) =>
        entries.map(({ index }) => [index, requirement] as const)
      )
    );
  out += section("objectives");
  out += section("constraints");
  out += section("non_goals");
  out += "## Requirements\n\n";
  // A priority every requirement shares is stated once here instead of on each requirement.
  const priorities = new Set(view.requirements.map((item) => item.priority));
  const sharedPriority = priorities.size === 1 ? [...priorities][0] : undefined;
  out +=
    "Each requirement is followed by its acceptance criteria and the design decisions it governs." +
    (sharedPriority === undefined
      ? ""
      : ` Every requirement has priority ${text(sharedPriority)}.`) +
    "\n\n";
  if (view.requirements.length === 0) out += "None.\n\n";
  let group: string | undefined;
  const topical = view.requirements.some((item) => item.topic !== undefined);
  view.requirements.forEach((item, index) => {
    if (requirementGroup(item) !== group) {
      group = requirementGroup(item);
      out += `### ${text(group)}\n\n`;
    }
    const nested = (group: ReturnType<typeof owned>) => group.byRequirement.get(index) ?? [];
    const elsewhere = (group: ReturnType<typeof owned>): string[] =>
      [...group.byRequirement.entries()]
        .filter(([at]) => at !== index)
        .flatMap(([, entries]) => entries)
        .filter(({ item: other }) => (other.requirement_ids ?? []).includes(item.item_id))
        .map(({ item: other }) => other.item_id);
    out +=
      itemHeading(label("R", index), 4, undefined, item.title) +
      itemBody(item, "requirements", labels, undefined, topical, sharedPriority === undefined);
    out += metaLine([
      ["Also verified by", references(elsewhere(criteria), labels)],
      ["Also governed by", references(elsewhere(decisions), labels)],
    ]);
    for (const group of [criteria, decisions, ...satellites])
      for (const entry of nested(group)) {
        const kind = PLACED_KIND[group.collection];
        out += itemHeading(`${labelOf(group.collection, entry.index)}`, 5, kind);
        out += itemBody(entry.item, group.collection, labels, item.item_id);
      }
  });
  for (const group of [criteria, decisions]) {
    if (group.unowned.length === 0) continue;
    const heading =
      group.collection === "acceptance_criteria"
        ? "Other acceptance criteria"
        : "Other design decisions";
    out += `## ${heading}\n\n`;
    for (const entry of group.unowned)
      out +=
        itemHeading(labelOf(group.collection, entry.index), 3) +
        itemBody(entry.item, group.collection, labels);
  }
  const [assumptionGroup, riskGroup, questionGroup] = satellites;
  out += section("assumptions", undefined, assumptionGroup && placedIndexes(assumptionGroup));
  out += section("risks", undefined, riskGroup && placedIndexes(riskGroup));
  out += section("open_questions", undefined, questionGroup && placedIndexes(questionGroup));
  // Not-applicable standards and categories move to the audit view; labels keep their positions.
  const standards = view.standards_status
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.status !== "not_applicable");
  if (standards.length > 0) {
    out += "## Standards\n\n";
    for (const { item, index } of standards)
      out +=
        itemHeading(labelOf("standards_status", index), 3) +
        itemBody(item, "standards_status", labels);
  }
  if (view.references.length > 0) out += section("references");
  return withoutDanglingLinks(out + `---\n\n${AUDIT_NOTE}\n`);
}

/** Traceability and provenance companion to the Specification handoff. */
export function renderSpecificationAuditMarkdown(spec: Specification): string {
  const labels = specificationLabels(spec);
  const itemLabels = specificationLabels(spec, false);
  let out = `# Audit view: ${text(spec.title)}\n\n`;
  out += field("Specification", text(spec.specification_id));
  out += field("Applicability reason", text(spec.applicability_reason));
  out += field("Profile", details(spec.profile, labels));
  out += field("Scope", details(spec.scope, labels));
  out += excludedFactsSection(spec.specification_report);
  out += notApplicableSection(spec);
  out += "## Source coverage\n\n";
  out +=
    "Each request source appears once, in full, with an SRC label by manifest ordinal, its kind, the Specification items it supports and the author's rationale. Item labels match the handoff view.\n\n";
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
      line += ` → ${plainReferences(entry.product_item_ids, itemLabels)}`;
    return `${line}\n  *Rationale:* ${text(entry.rationale)}\n`;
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
  out += "## Item sources\n\n";
  const view = specificationReadingOrder(spec);
  for (const [collection, prefix] of specificationCollections)
    view[collection].forEach((item, index) => {
      out += `- ${label(prefix, index)} ← ${references(item.source_item_ids, labels)}\n`;
    });
  out += "\n## Planning handoff\n\n" + details(spec.planning_handoff, labels) + "\n\n";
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
  return withoutDanglingLinks(out + appendix(labels));
}

type StrategyView = {
  readonly phases: Strategy["phases"][number][];
  readonly outcomes: Strategy["outcomes"][number][];
  readonly risks: Strategy["risks"][number][];
  readonly contingencies: Strategy["contingencies"][number][];
};

/** Rank items by the first reading-order position that mentions them; ties keep canonical order. */
function byFirstMention<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  order: readonly (readonly string[])[]
): T[] {
  const first = new Map<string, number>();
  order.forEach((ids, position) => {
    for (const id of ids) if (!first.has(id)) first.set(id, position);
  });
  return items
    .map((item, index) => ({ item, index, rank: first.get(idOf(item)) ?? Number.MAX_SAFE_INTEGER }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ item }) => item);
}

/**
 * Canonical arrays are sorted by content-derived ID, which carries no meaning for readers.
 * Phases follow dependencies; outcomes and risks follow the first phase that names them;
 * contingencies follow their first risk.
 */
function strategyReadingOrder(strategy: Strategy): StrategyView {
  const phases = phasesInReadingOrder(strategy);
  const outcomes = byFirstMention(
    strategy.outcomes,
    (item) => item.outcome_id,
    phases.map((phase) => phase.outcome_ids)
  );
  const risks = byFirstMention(strategy.risks, (item) => item.risk_id, [
    ...phases.map((phase) => phase.retires_risk_ids),
    ...outcomes.map((outcome) =>
      strategy.risks
        .filter((risk) => risk.affected_outcome_ids.includes(outcome.outcome_id))
        .map((risk) => risk.risk_id)
    ),
  ]);
  const contingencies = byFirstMention(
    strategy.contingencies,
    (item) => item.contingency_id,
    risks.map((risk) =>
      strategy.contingencies
        .filter((item) => item.risk_ids.includes(risk.risk_id))
        .map((item) => item.contingency_id)
    )
  );
  return { phases, outcomes, risks, contingencies };
}

/** Strategy labels: Specification labels when supplied, then SO, P, SK and CT in reading order. */
function strategyLabels(view: StrategyView, spec: Specification | undefined): Map<string, string> {
  // Strategy views anchor Specification items only, so request-source labels would dangle.
  const labels = spec === undefined ? new Map<string, string>() : specificationLabels(spec, false);
  view.outcomes.forEach((item, index) => labels.set(item.outcome_id, label("SO", index)));
  view.phases.forEach((item, index) => labels.set(item.phase_id, label("P", index)));
  view.risks.forEach((item, index) => labels.set(item.risk_id, label("SK", index)));
  view.contingencies.forEach((item, index) => labels.set(item.contingency_id, label("CT", index)));
  return labels;
}

/**
 * Acceptance criteria that check a phase's work: those the phase cites directly and those
 * bound to a requirement it cites, in Specification order.
 */
function phaseAcceptanceCriteria(
  phase: Strategy["phases"][number],
  spec: Specification | undefined
): string[] {
  const cited = new Set(phase.addresses_source_item_ids ?? []);
  if (spec === undefined || cited.size === 0) return [];
  return specificationReadingOrder(spec)
    .acceptance_criteria.filter(
      (criterion) =>
        cited.has(criterion.item_id) || criterion.requirement_ids.some((id) => cited.has(id))
    )
    .map((criterion) => criterion.item_id);
}

/**
 * Implementation handoff for a Strategy: orientation, outcomes, phases with gates, risks,
 * contingencies and blockers. Specification items appear as labels matching its handoff view;
 * coverage and provenance belong to `renderStrategyAuditMarkdown`.
 */
export function renderStrategyMarkdown(strategy: Strategy, spec?: Specification): string {
  const view = strategyReadingOrder(strategy);
  const labels = strategyLabels(view, spec);
  // Strategies carry no title field; a leading report H1 names the document instead.
  const report = overview(splitExcludedFacts(strategy.strategy_report).report, undefined);
  // The H1 comes from the author's Markdown report, which Overview preserves unescaped.
  let out = `# ${report.title === undefined ? "Strategy" : report.title}\n\n`;
  out += `**Disposition:** ${text(strategy.disposition)} · **Confidence:** ${strategy.confidence}\n\n`;
  out += `**Handoff:** ${text(strategy.handoff.fitness_target)} for ${text(withoutFinalPeriod(strategy.handoff.consumer))}. Clarification: ${text(strategy.handoff.clarification_tolerance)}\n\n`;
  out += `## Overview\n\n${report.body}\n\n`;
  if (strategy.blockers.length > 0 || strategy.disposition !== "ready")
    out += "## Blockers\n\n" + details(strategy.blockers, labels) + "\n\n";
  out += "## Outcomes\n\n";
  if (view.outcomes.length === 0) out += "None.\n\n";
  view.outcomes.forEach((item, index) => {
    out += itemHeading(label("SO", index)) + richText(item.statement) + "\n\n";
    out += field("Success signal", blockField(item.success_signal));
  });
  out += "## Phases\n\n";
  if (view.phases.length === 0) out += "None.\n\n";
  else out += "Phases are listed in dependency order.\n\n";
  view.phases.forEach((phase, index) => {
    out +=
      itemHeading(label("P", index), 3, undefined, phase.title) +
      richText(phase.statement) +
      "\n\n";
    out += field("Exit gate", blockField(phase.exit_gate));
    const verifiedBy = phaseAcceptanceCriteria(phase, spec);
    if (verifiedBy.length > 0) out += field("Verified by", plainReferences(verifiedBy, labels));
    out += metaLine([
      [
        "Depends on",
        phase.depends_on_phase_ids.length === 0
          ? "nothing; can start immediately"
          : references(phase.depends_on_phase_ids, labels),
      ],
      ["Outcomes", references(phase.outcome_ids, labels)],
      ["Retires risks", references(phase.retires_risk_ids, labels)],
      [
        "Specification items",
        phase.addresses_source_item_ids === undefined
          ? undefined
          : plainReferences(phase.addresses_source_item_ids, labels),
      ],
    ]);
  });
  out += "## Risks\n\n";
  if (view.risks.length === 0) out += "None.\n\n";
  view.risks.forEach((risk, index) => {
    out += itemHeading(label("SK", index)) + richText(risk.statement) + "\n\n";
    out += metaLine([["Affects", references(risk.affected_outcome_ids, labels)]]);
  });
  out += "## Contingencies\n\n";
  if (view.contingencies.length === 0) out += "None.\n\n";
  view.contingencies.forEach((contingency, index) => {
    out += itemHeading(label("CT", index));
    out += field("Trigger", blockField(contingency.trigger));
    out += field("Response", blockField(contingency.response));
    out += metaLine([["Risks", references(contingency.risk_ids, labels)]]);
  });
  out += "## Outcome dependencies\n\n";
  if (strategy.dependencies.length === 0) out += "None.\n\n";
  for (const edge of strategy.dependencies)
    out += `- ${reference(edge.from_outcome_id, labels)} → ${reference(edge.to_outcome_id, labels)} (${text(edge.kind)})\n`;
  if (strategy.dependencies.length > 0) out += "\n";
  return withoutDanglingLinks(
    out +
      "---\n\nSpecification traceability, request coverage, provenance and canonical IDs are in the companion audit view.\n"
  );
}

/** Traceability and provenance companion to the Strategy handoff. */
export function renderStrategyAuditMarkdown(strategy: Strategy, spec?: Specification): string {
  const view = strategyReadingOrder(strategy);
  const labels = strategyLabels(view, spec);
  let out = "# Audit view: Strategy\n\n";
  out += field("Strategy", text(strategy.strategy_id));
  out += field("Applicability reason", text(strategy.applicability_reason));
  out += excludedFactsSection(strategy.strategy_report);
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
    out += `Coverage: ${counts}. Each Specification item is listed once by its handoff label with a short excerpt.\n\n`;
    const covered = new Map<string, Strategy["source_item_coverage"][number][]>();
    for (const entry of strategy.source_item_coverage)
      covered.set(entry.source_item_id, [...(covered.get(entry.source_item_id) ?? []), entry]);
    const listed = new Set<string>();
    const specView = specificationReadingOrder(spec);
    for (const [collection, prefix] of specificationCollections) {
      const items = specView[collection];
      items.forEach((item, index) => {
        const display = label(prefix, index);
        listed.add(item.item_id);
        const entries = covered.get(item.item_id) ?? [];
        // Supply real anchor targets and source meaning, not dead cross-document links.
        out += `- ${anchor(display)}**${display}**: ${text(sourceExcerpt(itemMainText(item), 120))}`;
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
  out += "## Outcome bases\n\n";
  for (const outcome of view.outcomes)
    out += `- ${text(labels.get(outcome.outcome_id) ?? outcome.outcome_id)} ← desired outcomes ${outcome.desired_outcome_ids.map(text).join(", ")}\n`;
  out +=
    "\n## Derived strategy needs\n\n" +
    details(strategy.unsupported_strategy_elements, labels) +
    "\n\n";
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
  return withoutDanglingLinks(out + appendix(labels));
}
