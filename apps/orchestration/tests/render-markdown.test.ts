import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  sha256,
  parseSpecificationDraft,
  sealSpecification,
  definitionRequestSha256,
} from "../dist/index.js";
import {
  renderSpecificationAuditMarkdown,
  renderSpecificationMarkdown,
  renderStrategyAuditMarkdown,
  renderStrategyMarkdown,
} from "../dist/skill-contracts/render-markdown.js";
import { markdownFixtures } from "./fixtures/render-markdown-fixtures.js";
import {
  DEFINE_REQUEST_ARTIFACT_ID,
  DEFINE_DRAFT_ARTIFACT_ID,
} from "./fixtures/define-fixtures.js";

const cli = fileURLToPath(new URL("../dist/render-markdown-cli.js", import.meta.url));

describe("deterministic readable product handoff", () => {
  it("matches representative Specification and Strategy goldens", () => {
    const { specification, strategy } = markdownFixtures();
    expect(renderSpecificationMarkdown(specification)).toBe(
      readFileSync(new URL("./fixtures/specification-markdown.golden.md", import.meta.url), "utf8")
    );
    expect(renderStrategyMarkdown(strategy, specification)).toBe(
      readFileSync(new URL("./fixtures/strategy-markdown.golden.md", import.meta.url), "utf8")
    );
    expect(renderSpecificationAuditMarkdown(specification)).toBe(
      readFileSync(
        new URL("./fixtures/specification-audit-markdown.golden.md", import.meta.url),
        "utf8"
      )
    );
    expect(renderStrategyAuditMarkdown(strategy, specification)).toBe(
      readFileSync(new URL("./fixtures/strategy-audit-markdown.golden.md", import.meta.url), "utf8")
    );
  });

  it("renders deterministically without mutating products or depending on property insertion order", () => {
    const { specification, strategy } = markdownFixtures();
    const before = canonicalJson({ specification, strategy });
    expect(renderSpecificationMarkdown(specification)).toBe(
      renderSpecificationMarkdown(specification)
    );
    expect(renderStrategyMarkdown(strategy, specification)).toBe(
      renderStrategyMarkdown(strategy, specification)
    );
    const reordered = {
      ...specification,
      handoff: {
        fitness_target: specification.handoff.fitness_target,
        consumer: specification.handoff.consumer,
        clarification_tolerance: specification.handoff.clarification_tolerance,
      },
    };
    expect(renderSpecificationMarkdown(reordered)).toBe(renderSpecificationMarkdown(specification));
    expect(canonicalJson({ specification, strategy })).toBe(before);
  });

  it("includes every structured item and all detailed fields and resolves all display links", () => {
    const { specification: spec, strategy } = markdownFixtures();
    const rendered = renderSpecificationMarkdown(spec);
    const audit = renderSpecificationAuditMarkdown(spec);
    const strategyView = renderStrategyMarkdown(strategy, spec);
    const strategyAudit = renderStrategyAuditMarkdown(strategy, spec);
    const escaped = (value: string) => value.replace(/[\\`*_{}[\]()#+|~]/gu, "\\$&");
    for (const collection of [
      spec.objectives,
      spec.requirements,
      spec.acceptance_criteria,
      spec.constraints,
      spec.non_goals,
      spec.assumptions,
      spec.risks,
      spec.open_questions,
      spec.design_decisions ?? [],
      spec.references ?? [],
    ]) {
      expect(collection.length).toBeGreaterThan(0);
      for (const item of collection) {
        for (const [key, value] of Object.entries(item)) {
          if (typeof value !== "string" || key === "item_id") continue;
          // Requirement categories are group headings ("failure_behavior" → "Failure behavior").
          const shown =
            key === "category" && "priority" in item
              ? `### ${value.charAt(0).toUpperCase()}${value.slice(1).replace(/_/gu, " ")}`
              : escaped(value);
          expect(rendered, key).toContain(shown);
        }
        // The handoff carries content; identities live in the audit appendix only.
        expect(rendered).not.toContain(item.item_id);
        expect(audit).toContain(item.item_id);
      }
    }
    for (const item of strategy.outcomes) {
      expect(strategyView).toContain(escaped(item.statement));
      expect(strategyView).toContain(escaped(item.success_signal));
    }
    for (const phase of strategy.phases) {
      expect(strategyView).toContain(escaped(phase.statement));
      expect(strategyView).toContain(escaped(phase.exit_gate));
    }
    for (const risk of strategy.risks) expect(strategyView).toContain(escaped(risk.statement));
    for (const contingency of strategy.contingencies) {
      expect(strategyView).toContain(escaped(contingency.trigger));
      expect(strategyView).toContain(escaped(contingency.response));
    }
    for (const entry of strategy.source_item_coverage)
      expect(strategyAudit).toContain(escaped(entry.rationale));
    for (const entry of strategy.unsupported_strategy_elements) {
      expect(strategyAudit).toContain(escaped(entry.statement));
      expect(strategyAudit).toContain(escaped(entry.rationale));
    }
    // Decisions and criteria render under the requirement they govern, so a link to that
    // parent is implied by position; every other cross-reference is a resolving link.
    expect(rendered).toContain("##### Decision D01");
    expect(rendered).toContain("### REF01");
    expect(rendered).toContain("[REF01](#ref01)");
    expect(rendered).toContain('<a id="r01"></a>');
    // Not-applicable categories and standards are audit material, absent from the handoff.
    for (const entry of [...spec.category_applicability, ...spec.standards_status]) {
      expect(audit).toContain(escaped(entry.category));
      expect(audit).toContain(escaped(entry.rationale));
      expect(rendered).not.toContain(escaped(entry.rationale));
    }
    expect(strategyAudit).toContain("→");
    // Request sources are labelled and anchored in the audit view, never in the handoff.
    for (const source of spec.source_items) {
      const display = `SRC${String(source.ordinal + 1).padStart(2, "0")}`;
      expect(audit).toContain(`<a id="${display.toLowerCase()}"></a>**${display}**`);
      expect(audit.split(source.source_item_id)).toHaveLength(2);
      expect(rendered).not.toContain(display);
    }
    // Phases render in dependency order even when canonical array order differs.
    const phaseOrder = [...strategyView.matchAll(/^### (P\d+)(?: · .+)?\n\n(.+)$/gmu)].map(
      (m) => m[2]
    );
    expect(strategyView).toContain("### P01 · Readiness probe");
    expect(phaseOrder).toEqual(["Retire readiness uncertainty.", "Review the bounded strategy."]);
    expect(strategy.phases.map((phase) => phase.statement)).not.toEqual(phaseOrder);
    expect(audit).toContain("### Conduct only (1)");
    expect(audit.indexOf("### Conduct only")).toBeGreaterThan(audit.indexOf("### unresolved"));
    for (const markdown of [rendered, audit, strategyView, strategyAudit]) {
      const anchors = [...markdown.matchAll(/<a id="([^"]+)"><\/a>/gu)].map((match) => match[1]);
      expect(new Set(anchors).size).toBe(anchors.length);
      for (const match of markdown.matchAll(/\]\(#([^)]*)\)/gu))
        expect(anchors).toContain(match[1]);
    }
  });

  it("retains every source disposition, supersession and evidence detail", () => {
    const { specification: spec } = markdownFixtures();
    const first = spec.requirements[0];
    if (first === undefined) throw new Error("Missing requirement");
    const changed = {
      ...spec,
      source_coverage: [
        ...spec.source_coverage,
        {
          source_item_id: "excluded-source",
          disposition: "excluded" as const,
          product_item_ids: [],
          rationale: "Exclude an unrelated input fact.",
        },
        {
          source_item_id: "unresolved-source",
          disposition: "unresolved" as const,
          product_item_ids: [],
          rationale: "Evidence is still unavailable.",
        },
      ],
      supersession: [
        {
          prior_item_id: "prior-item",
          replacement_item_id: first.item_id,
          reason: "The boundary is now explicit.",
        },
      ],
      supersedes_specification_ids: ["prior-specification"],
      standards_status: spec.standards_status.map((item) => ({
        ...item,
        evidence_artifact_ids: ["art_evidence"],
      })),
    };
    const view = renderSpecificationMarkdown(changed) + renderSpecificationAuditMarkdown(changed);
    for (const expected of [
      "### excluded (1)",
      "### unresolved (1)",
      "Exclude an unrelated input fact.",
      "Evidence is still unavailable.",
      "prior-item",
      "prior-specification",
      "The boundary is now explicit.",
      "art\\_evidence",
      '<a id="r01"></a>',
    ])
      expect(view).toContain(expected);
  });

  it("drops unlinked anchors except cited kinds and states a shared priority once", () => {
    const { specification } = markdownFixtures();
    const view = renderSpecificationMarkdown(specification);
    const anchors = [...view.matchAll(/<a id="([^"]+)"><\/a>/gu)].map((match) => match[1] ?? "");
    const targets = new Set([...view.matchAll(/\]\(#([^)\s]+)\)/gu)].map((match) => match[1]));
    expect(anchors.length).toBeGreaterThan(0);
    for (const id of anchors)
      expect(targets.has(id) || /^(?:r|ac|src)\d+$/u.test(id), id).toBe(true);
    expect(view).toContain('<a id="r01"></a>');
    expect(view).toContain("Every requirement has priority must.");
    expect(view).not.toContain("Priority: must");
    const [first, ...rest] = specification.requirements;
    if (first === undefined) throw new Error("fixture has a requirement");
    const mixed = renderSpecificationMarkdown({
      ...specification,
      requirements: [{ ...first, priority: "should" as const }, ...rest],
    });
    expect(mixed).not.toContain("Every requirement has priority");
    expect(mixed).toContain("Priority: should");
  });

  it("moves not-applicable standards and categories to the audit view", () => {
    const { specification } = markdownFixtures();
    const standard = specification.standards_status[0];
    expect(standard?.status).toBe("not_applicable");
    const spec = {
      ...specification,
      category_applicability: [
        {
          category: "accessibility",
          status: "not_applicable" as const,
          rationale: "No interface is in scope.",
        },
      ],
    };
    const handoff = renderSpecificationMarkdown(spec);
    const audit = renderSpecificationAuditMarkdown(spec);
    expect(handoff).not.toContain("## Standards");
    expect(handoff).not.toContain("Synthetic review guide");
    expect(handoff).not.toContain("No interface is in scope.");
    expect(audit).toContain("## Not-applicable standards and categories");
    expect(audit).toContain(
      "Synthetic review guide (review): No external certification is claimed."
    );
    expect(audit).toContain(
      "**accessibility** category (not\\_applicable): No interface is in scope."
    );
    if (standard === undefined) throw new Error("fixture has a standard");
    const applicable = renderSpecificationMarkdown({
      ...spec,
      standards_status: [{ ...standard, status: "applicable" as const }],
    });
    expect(applicable).toContain("## Standards");
    expect(applicable).toContain("Synthetic review guide");
  });

  it("moves the report's closing excluded-input-facts block to the audit view", () => {
    const { specification, strategy } = markdownFixtures();
    for (const marker of ["Excluded input facts:", "**Excluded input facts:**"]) {
      const report = `Lead.\n\n${marker} Vendor chronology does not affect the policy.\n- Library internals are not adopted.\n`;
      const spec = { ...specification, specification_report: report };
      const handoff = renderSpecificationMarkdown(spec);
      const audit = renderSpecificationAuditMarkdown(spec);
      expect(handoff).toContain("Lead.");
      expect(handoff).not.toContain("Vendor chronology");
      expect(handoff).not.toContain("Excluded input facts");
      expect(audit).toContain("## Excluded input facts");
      expect(audit).toContain(
        "Vendor chronology does not affect the policy.\n- Library internals are not adopted."
      );
      const plan = { ...strategy, strategy_report: report };
      expect(renderStrategyMarkdown(plan, specification)).not.toContain("Vendor chronology");
      expect(renderStrategyAuditMarkdown(plan, specification)).toContain("## Excluded input facts");
    }
    for (const report of [
      "Lead.\n\n```text\nExcluded input facts: kept\n```\n",
      "Lead.\n\nExcluded input facts:\n",
    ]) {
      const spec = { ...specification, specification_report: report };
      expect(renderSpecificationAuditMarkdown(spec)).not.toContain("## Excluded input facts");
      expect(renderSpecificationMarkdown(spec)).toContain("Excluded input facts:");
    }
  });

  it("nests report headings under Overview without touching fences and shows each source once in full", () => {
    const { specification, strategy } = markdownFixtures();
    const report = `# ${specification.title}\n\nLead.\n\n## Scope\n\n\`\`\`text\n# not a heading\n\`\`\`\n\n# Late title`;
    const view = renderSpecificationMarkdown({ ...specification, specification_report: report });
    const overview = view.slice(view.indexOf("## Overview"), view.indexOf("## Context"));
    expect(overview).not.toContain(`# ${specification.title}`);
    expect(overview).toContain("### Scope");
    expect(overview).toContain("```text\n# not a heading\n```");
    expect(overview).toContain("### Late title");
    expect(view.split("\n").filter((line) => /^## /u.test(line))).toContain("## Overview");
    const other = renderSpecificationMarkdown({
      ...specification,
      specification_report: "# Different heading\n\nLead.",
    });
    expect(other).toContain("### Different heading");
    const titled = renderStrategyMarkdown(
      { ...strategy, strategy_report: "# Named strategy\n\n## Phases\n\nBody." },
      specification
    );
    expect(titled.startsWith("# Named strategy\n")).toBe(true);
    expect(titled).toContain("### Phases");
    expect(renderStrategyMarkdown(strategy, specification).startsWith("# Strategy\n")).toBe(true);
    // Each request source is shown once, in full; Provenance no longer repeats request sources.
    const full = renderSpecificationAuditMarkdown(specification);
    const goal = specification.request.goal.replace(/[\\`*_{}[\]()#+|~]/gu, "\\$&");
    expect(full.split(goal)).toHaveLength(2);
    const provenance = full.slice(full.indexOf("## Provenance"));
    expect(provenance).not.toContain(goal);
    expect(provenance).toContain("request\\_id");
  });

  it("orders Specification items for reading and keeps labels identical across views", () => {
    const { specification, strategy } = markdownFixtures();
    const [requirement] = specification.requirements;
    const [criterion] = specification.acceptance_criteria;
    const sources = [...specification.source_items].sort((a, b) => a.ordinal - b.ordinal);
    const early = sources[0]?.source_item_id;
    const late = sources[sources.length - 1]?.source_item_id;
    if (
      requirement === undefined ||
      criterion === undefined ||
      early === undefined ||
      late === undefined
    )
      throw new Error("Missing fixture items");
    // Canonical order is by content hash; give the arrays an order a reader would not choose.
    const make = (id: string, category: string, source: string, statement: string) => ({
      ...requirement,
      item_id: `spec-requirement-${id}`,
      category,
      source_item_ids: [source],
      statement,
    });
    const requirements = [
      make("a1", "zz_custom", early, "Custom-category requirement."),
      make("a2", "failure_behavior", early, "Failure requirement."),
      make("a3", "behavior", late, "Later behavior requirement."),
      make("a4", "behavior", early, "Earlier behavior requirement."),
    ];
    const criteria = requirements.map((item, index) => ({
      ...criterion,
      item_id: `spec-acceptance-c${index}`,
      requirement_ids: [item.item_id],
      statement: `Criterion for ${item.statement}`,
    }));
    const spec = {
      ...specification,
      profile: { ...specification.profile, profile_id: "software" as const },
      requirements,
      acceptance_criteria: criteria,
      design_decisions: [],
    };
    const view = renderSpecificationMarkdown(spec);
    const order = (needle: string) => view.indexOf(needle);
    // Profile category order (behavior before failure_behavior), unknown categories last;
    // request order within a category.
    expect(order("Earlier behavior requirement.")).toBeLessThan(
      order("Later behavior requirement.")
    );
    expect(order("Later behavior requirement.")).toBeLessThan(order("Failure requirement."));
    expect(order("Failure requirement.")).toBeLessThan(order("Custom-category requirement."));
    expect(view).toContain(
      '### Behavior\n\n<a id="r01"></a>\n\n#### R01\n\nEarlier behavior requirement.'
    );
    expect(view).toContain("### Failure behavior");
    const requirementSection = view.slice(
      view.indexOf("## Requirements"),
      view.indexOf("## Acceptance")
    );
    expect(requirementSection).not.toMatch(/Category: /u);
    // Acceptance criteria follow their first requirement, so AC numbers track R numbers.
    expect(view).toContain("##### Acceptance AC01\n\nCriterion for Earlier behavior requirement.");
    expect(view).toContain("##### Acceptance AC04\n\nCriterion for Custom-category requirement.");
    // Each criterion sits under its requirement, in reading order.
    expect(order("Criterion for Earlier behavior requirement.")).toBeLessThan(
      order("Later behavior requirement.")
    );
    const audit = renderSpecificationAuditMarkdown(spec);
    expect(audit).toContain("- R01: spec-requirement-a4");
    expect(audit).toContain("- AC01: spec-acceptance-c3");
    expect(renderStrategyAuditMarkdown(strategy, spec)).toContain(
      '<a id="r01"></a>**R01**: Earlier behavior requirement.'
    );
  });

  it("renders shared criteria and decisions once, under their first requirement, and links the rest", () => {
    const { specification } = markdownFixtures();
    const [requirement] = specification.requirements;
    const [criterion] = specification.acceptance_criteria;
    const [decision] = specification.design_decisions ?? [];
    if (requirement === undefined || criterion === undefined || decision === undefined)
      throw new Error("Missing fixture items");
    const first = {
      ...requirement,
      item_id: "spec-requirement-first",
      statement: "First requirement.",
    };
    const second = {
      ...requirement,
      item_id: "spec-requirement-second",
      statement: "Second requirement.",
    };
    const spec = {
      ...specification,
      requirements: [first, second],
      acceptance_criteria: [
        {
          ...criterion,
          requirement_ids: [second.item_id, first.item_id],
          statement: "Shared check.",
        },
        {
          ...criterion,
          item_id: "spec-acceptance-own",
          requirement_ids: [second.item_id],
          statement: "Own check.",
        },
      ],
      design_decisions: [{ ...decision, requirement_ids: [], statement: "Unlinked decision." }],
    };
    const view = renderSpecificationMarkdown(spec);
    expect(view.split("Shared check.")).toHaveLength(2);
    const firstBlock = view.slice(
      view.indexOf("First requirement."),
      view.indexOf("Second requirement.")
    );
    expect(firstBlock).toContain("Shared check.");
    expect(firstBlock).toContain("Also requirements: [R02](#r02)");
    const secondBlock = view.slice(view.indexOf("Second requirement."));
    expect(secondBlock).toMatch(/Also verified by: \[AC0\d\]\(#ac0\d\)/u);
    expect(secondBlock.indexOf("Own check.")).toBeLessThan(
      secondBlock.indexOf("## Other design decisions")
    );
    expect(view).toContain("## Other design decisions");
    expect(view.indexOf("Unlinked decision.")).toBeGreaterThan(view.indexOf("Own check."));
  });

  it("lists excluded scope once, under Non-goals, and keeps the full scope in the audit view", () => {
    const { specification } = markdownFixtures();
    const [nonGoal] = specification.non_goals;
    if (nonGoal === undefined) throw new Error("Missing fixture non-goal");
    const spec = {
      ...specification,
      scope: { ...specification.scope, excluded: [nonGoal.statement, "Unmatched exclusion."] },
    };
    const view = renderSpecificationMarkdown(spec);
    const context = view.slice(view.indexOf("## Context"), view.indexOf("## Objectives"));
    expect(context).toContain("**In scope:**");
    expect(context).toContain("**Out of scope:**\n- Unmatched exclusion.");
    expect(context).not.toContain(nonGoal.statement);
    const audit = renderSpecificationAuditMarkdown(spec);
    expect(audit).toContain("Unmatched exclusion.");
    const matched = renderSpecificationMarkdown({
      ...specification,
      scope: { ...specification.scope, excluded: [nonGoal.statement] },
    });
    expect(matched).not.toContain("**Out of scope:**");
  });

  it("joins caller phrases without doubled periods and keeps the report title's Markdown", () => {
    const { specification, strategy } = markdownFixtures();
    const handoff = { ...specification.handoff, consumer: "autonomous agents." };
    expect(renderSpecificationMarkdown({ ...specification, handoff })).toContain(
      "for autonomous agents. Clarification:"
    );
    const plan = renderStrategyMarkdown(
      {
        ...strategy,
        handoff: { ...strategy.handoff, consumer: "agents." },
        strategy_report: "# Strategy: `tool`\n\nBody.",
      },
      specification
    );
    expect(plan.startsWith("# Strategy: `tool`\n")).toBe(true);
    expect(plan).toContain("for agents. Clarification:");
  });

  it("uses supplied Specification labels without SO collisions", () => {
    const { specification, strategy } = markdownFixtures();
    const rendered = renderSpecificationMarkdown(specification);
    const r01 = rendered
      .slice(rendered.indexOf("#### R01\n\n") + "#### R01\n\n".length)
      .split("\n")[0];
    const first = specification.requirements.find((item) => item.statement === r01);
    if (first === undefined) throw new Error("Missing fixture requirement");
    expect(renderSpecificationAuditMarkdown(specification)).toContain(`- R01: ${first.item_id}`);
    expect(rendered).toContain('<a id="r01"></a>');
    const withSpec = renderStrategyAuditMarkdown(strategy, specification);
    expect(withSpec).toContain('<a id="r01"></a>**R01**');
    expect(renderStrategyMarkdown(strategy, specification)).toContain("### SO01");
    const withoutSpec = renderStrategyAuditMarkdown(strategy);
    expect(withoutSpec).not.toContain('<a id="r01"></a>');
    expect(withoutSpec).toContain(first.item_id);
  });

  it("keeps empty, blocked and not-applicable views honest and escapes structured Markdown/HTML", () => {
    const { specification, strategy } = markdownFixtures();
    expect(
      renderSpecificationMarkdown({
        ...specification,
        assumptions: [],
        risks: [],
        open_questions: [],
        standards_status: [],
      })
    ).toContain("## Risks\n\nNone.");
    expect(
      renderStrategyMarkdown({
        ...strategy,
        disposition: "blocked",
        blockers: ["Await a caller decision."],
      })
    ).toContain("Await a caller decision.");
    expect(
      renderStrategyMarkdown({
        ...strategy,
        disposition: "not_applicable",
        outcomes: [],
        dependencies: [],
      })
    ).toContain("## Outcomes\n\nNone.");
    const view = renderSpecificationMarkdown({
      ...specification,
      title: "<script> ![fetch](https://invalid.example)",
      summary: "[click](javascript:alert(1))",
    });
    expect(view).not.toContain("<script>");
    expect(view).not.toContain("![fetch](");
    expect(view).toContain("&lt;script&gt;");
    expect(view).toContain("\\[click\\]");
  });

  it("keeps author code spans and fenced blocks verbatim while escaping the rest", () => {
    const { specification } = markdownFixtures();
    const [first, ...rest] = specification.requirements;
    if (first === undefined) throw new Error("missing requirement");
    const statement = [
      'Report `{"a":[1],"b":"<x>"}` exactly; keep *stars* and a stray ` tick.',
      "```json",
      '{"reportVersion":1,"files":[]}',
      "```",
      "~~~",
      "unclosed fence <b>",
    ].join("\n");
    const view = renderSpecificationMarkdown({
      ...specification,
      requirements: [{ ...first, statement }, ...rest],
    });
    expect(view).toContain(
      'Report `{"a":[1],"b":"<x>"}` exactly; keep \\*stars\\* and a stray \\` tick.'
    );
    expect(view).toContain('\n\n```json\n{"reportVersion":1,"files":[]}\n```\n\n');
    // An unclosed fence stays escaped prose, so it cannot swallow the rest of the document.
    expect(view).toContain("\\~\\~\\~\nunclosed fence &lt;b&gt;");
    expect(view).not.toContain("<b>");
  });

  it("groups requirements by author topic and shows titles in headings", () => {
    const { specification } = markdownFixtures();
    const requirements = specification.requirements.map((entry, index) => ({
      ...entry,
      title: `Subject ${index + 1}`,
      ...(index === 1 ? {} : { topic: index === 0 ? "Beta topic" : "Alpha topic" }),
    }));
    const view = renderSpecificationMarkdown({ ...specification, requirements });
    expect(view).toMatch(/<a id="r01"><\/a>\n\n#### R01 · Subject \d/u);
    expect(view).toContain("### Beta topic");
    expect(view).toContain("### Alpha topic");
    // Without topics, the category stays the grouping heading; with topics it moves to the meta line.
    expect(view).toMatch(/Category: [A-Z]/u);
    const headings = [...view.matchAll(/^### (.+)$/gmu)].map((match) => match[1]);
    expect(new Set(headings).size).toBe(headings.length);
  });

  it("exercises the documented compiled package and CLI exposure and refuses malformed inputs before output", async () => {
    const { specification, strategy } = markdownFixtures();
    const manifest: unknown = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8")
    );
    expect(manifest).toHaveProperty(
      ["exports", "./skill-contracts/render-markdown", "default"],
      "./dist/skill-contracts/render-markdown.js"
    );
    // Package self-reference exercises the exports map, not an internal source import.
    const api = await import("@penny/orchestration/skill-contracts/render-markdown");
    expect(api.renderSpecificationMarkdown(specification)).toBe(
      renderSpecificationMarkdown(specification)
    );
    expect(api.renderStrategyMarkdown(strategy, specification)).toBe(
      renderStrategyMarkdown(strategy, specification)
    );
    const directory = mkdtempSync(join(tmpdir(), "penny-markdown-"));
    try {
      const specPath = join(directory, "specification.json");
      const strategyPath = join(directory, "strategy.json");
      writeFileSync(specPath, canonicalJson(specification));
      writeFileSync(strategyPath, canonicalJson(strategy));
      expect(
        execFileSync(
          "bun",
          ["run", "--cwd", "apps/orchestration", "render:markdown", "specification", specPath],
          {
            cwd: fileURLToPath(new URL("../../../", import.meta.url)),
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
          }
        )
      ).toBe(renderSpecificationMarkdown(specification));
      expect(
        execFileSync(process.execPath, [cli, "specification", specPath], { encoding: "utf8" })
      ).toBe(renderSpecificationMarkdown(specification));
      expect(
        execFileSync(process.execPath, [cli, "strategy", strategyPath, specPath], {
          encoding: "utf8",
        })
      ).toBe(renderStrategyMarkdown(strategy, specification));
      expect(
        execFileSync(process.execPath, [cli, "strategy", strategyPath], { encoding: "utf8" })
      ).toBe(renderStrategyMarkdown(strategy));
      expect(
        execFileSync(process.execPath, [cli, "specification-audit", specPath], { encoding: "utf8" })
      ).toBe(renderSpecificationAuditMarkdown(specification));
      expect(
        execFileSync(process.execPath, [cli, "strategy-audit", strategyPath, specPath], {
          encoding: "utf8",
        })
      ).toBe(renderStrategyAuditMarkdown(strategy, specification));
      // Store IDs are identity-derived: the CLI must not recompute one from Specification bytes.
      const [boundId] = strategy.request.input_artifact_ids;
      if (boundId === undefined) throw new Error("Missing bound Specification artifact");
      expect(boundId).not.toBe(`art_${sha256(canonicalJson(specification))}`);
      expect(
        execFileSync(process.execPath, [cli, "strategy", strategyPath, specPath, boundId], {
          encoding: "utf8",
        })
      ).toBe(renderStrategyMarkdown(strategy, specification));
      for (const wrongId of [`art_${"0".repeat(64)}`, "not-an-artifact-id"]) {
        const wrong = spawnSync(
          process.execPath,
          [cli, "strategy", strategyPath, specPath, wrongId],
          { encoding: "utf8" }
        );
        expect(wrong.status).toBe(1);
        expect(wrong.stdout).toBe("");
      }
      expect(execFileSync(process.execPath, [cli, "--help"], { encoding: "utf8" })).toContain(
        "Usage:"
      );
      for (const args of [
        ["unknown", specPath],
        ["specification", strategyPath],
        ["specification", join(directory, "missing")],
      ]) {
        const result = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
        expect(result.status).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).not.toContain(directory);
      }
      writeFileSync(
        specPath,
        canonicalJson({ ...specification, specification_id: "wrong-specification" })
      );
      const mismatch = spawnSync(process.execPath, [cli, "strategy", strategyPath, specPath], {
        encoding: "utf8",
      });
      expect(mismatch.status).toBe(1);
      expect(mismatch.stdout).toBe("");
      writeFileSync(specPath, JSON.stringify(specification, null, 2));
      const noncanonical = spawnSync(process.execPath, [cli, "specification", specPath], {
        encoding: "utf8",
      });
      expect(noncanonical.status).toBe(1);
      expect(noncanonical.stdout).toBe("");
      writeFileSync(specPath, "{invalid-private-body");
      const invalid = spawnSync(process.execPath, [cli, "specification", specPath], {
        encoding: "utf8",
      });
      expect(invalid.status).toBe(1);
      expect(invalid.stdout).toBe("");
      expect(invalid.stderr).not.toContain("private-body");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("Define report fence framing", () => {
  it("seals a fenced tree while preserving exact Overview prose", () => {
    const value = markdownFixtures();
    const parsed = parseSpecificationDraft(value.draftBytes, {
      request: value.request,
      frame: value.frame,
    });
    expect(parsed.draft.specification_report).toContain("```text\nservice/");
    const sealed = sealSpecification({
      request: value.request,
      frame: value.frame,
      draft: parsed.draft,
      draftBytes: value.draftBytes,
      requestSha256: definitionRequestSha256(value.request),
      sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [],
    });
    expect(sealed).toEqual(value.specification);
  });

  it.each(["SPECIFICATION_CORE:", "SUMMARY:"])(
    "rejects duplicate line-start %s even inside a fence",
    (marker) => {
      const value = markdownFixtures();
      const report = value.draft.specification_report.replace("service/", `${marker}{}\nservice/`);
      const bytes = Buffer.from(
        Buffer.from(value.draftBytes)
          .toString("utf8")
          .replace(value.draft.specification_report, report)
      );
      expect(() =>
        parseSpecificationDraft(bytes, { request: value.request, frame: value.frame })
      ).toThrow(/FRAMING_INVALID/u);
    }
  );

  it.each(["\ufeff", "\0", "\r"])(
    "rejects forbidden framing byte %j anywhere, including fences",
    (token) => {
      const value = markdownFixtures();
      const original = Buffer.from(value.draftBytes).toString("utf8");
      for (const bytes of [
        Buffer.from(token + original),
        Buffer.from(original.replace("service/", `service/${token}`)),
        Buffer.from(original + token),
      ]) {
        expect(() =>
          parseSpecificationDraft(bytes, { request: value.request, frame: value.frame })
        ).toThrow(/FRAMING_INVALID/u);
      }
    }
  );

  it("retains final marker order, strict UTF-8 and trailing-content refusal", () => {
    const value = markdownFixtures();
    const original = Buffer.from(value.draftBytes).toString("utf8");
    for (const bytes of [
      Buffer.from(original + "\ntrailing"),
      Buffer.from(original.replace("SUMMARY:", " summary:")),
      Buffer.concat([Buffer.from([0xff]), value.draftBytes]),
    ]) {
      expect(() =>
        parseSpecificationDraft(bytes, { request: value.request, frame: value.frame })
      ).toThrow(/FRAMING_INVALID/u);
    }
  });
});
