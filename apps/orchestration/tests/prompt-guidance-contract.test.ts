/**
 * Prompt guidance is a closed, bidirectional contract with each playbook machine.
 *
 * Forward-only checks miss two dangerous forms of drift: a newly declared agent phase
 * without guidance, and an orphaned/misnamed prompt that can never resolve. These tests
 * derive the expected names from the machines and compare the complete `.md` file set in
 * each contract-declared prompt root. No filename is parsed; the production resolver
 * constructs every expected path from the declared agent/state pair.
 */

import { parseResearchParityPin } from "./helpers/fixtures.js";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { loadPromptDocumentation } from "../dist/catalog-prompt.js";
import { validateContract, type SkillContract } from "../dist/contracts.js";
import { resolveDomainGuidancePath } from "../dist/model-client.js";
import {
  ASSESS_AGENT_BY_STATE,
  ASSESS_PLAYBOOK_REGISTRATION,
  ASSESS_SKILL_CONTRACT,
} from "../dist/playbooks/assess.js";
import {
  DECIDE_AGENT_BY_STATE,
  DECIDE_PLAYBOOK_REGISTRATION,
  DECIDE_SKILL_CONTRACT,
} from "../dist/playbooks/decide.js";
import {
  DIAGNOSE_AGENT_BY_STATE,
  DIAGNOSE_PLAYBOOK_REGISTRATION,
  DIAGNOSE_SKILL_CONTRACT,
} from "../dist/playbooks/diagnose.js";
import {
  DEFINE_AGENT_BY_STATE,
  DEFINE_PLAYBOOK_REGISTRATION,
  DEFINE_SKILL_CONTRACT,
} from "../dist/playbooks/define.js";
import {
  PLAN_AGENT_BY_STATE,
  PLAN_PLAYBOOK_REGISTRATION,
  PLAN_SKILL_CONTRACT,
} from "../dist/playbooks/plan.js";
import {
  PRODUCE_AGENT_BY_STATE,
  PRODUCE_PLAYBOOK_REGISTRATION,
  PRODUCE_SKILL_CONTRACT,
} from "../dist/playbooks/produce.js";
import type { PlaybookRegistration } from "../dist/playbooks/registry.js";
import {
  parsePersistedAssessmentDraft,
  type AssessmentRequest,
} from "../dist/skill-contracts/assess.js";
import { DecisionCoreSchema } from "../dist/skill-contracts/decide.js";
import { DiagnosisCoreSchema } from "../dist/skill-contracts/diagnose.js";
import {
  ArtifactApproachDecisionSchema,
  ArtifactApproachSchema,
  parsePersistedArtifactApproach,
  parsePersistedArtifactApproachDecision,
  parsePersistedProducedArtifactDraft,
  type ProduceRequest,
} from "../dist/skill-contracts/produce.js";
import { RESEARCH_SKILL_CONTRACT, researchSummarySchema } from "../dist/playbooks/research.js";
import { parsePersistedRoutingSummary } from "../dist/worker.js";

interface AgentPhase {
  readonly agent: string;
  readonly phase: string;
}

const PROJECT_ROOT = path.resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const PIN = parseResearchParityPin(
  readFileSync(
    path.join(
      PROJECT_ROOT,
      "apps",
      "orchestration",
      "tests",
      "fixtures",
      "research-parity-pin.json"
    ),
    "utf8"
  )
);

function expectedPromptFiles(contract: SkillContract, phases: readonly AgentPhase[]): string[] {
  return [
    ...new Set(
      phases.map(({ agent, phase }) =>
        path.basename(
          resolveDomainGuidancePath({
            projectRoot: PROJECT_ROOT,
            agent,
            stateId: phase,
            guidance: contract.guidance,
          })
        )
      )
    ),
  ].sort();
}

function actualPromptFiles(contract: SkillContract): string[] {
  const root = path.join(PROJECT_ROOT, ...contract.guidance.skill_root.split("/"));
  return readdirSync(root)
    .filter((entry) => entry.endsWith(".md"))
    .sort();
}

function expectClosedPromptSurface(contract: SkillContract, phases: readonly AgentPhase[]): void {
  // Exact set equality is bidirectional: missing and orphaned/misnamed prompts fail.
  expect(actualPromptFiles(contract)).toEqual(expectedPromptFiles(contract, phases));
}

function expectSummaryExamplesMatchRegistration(
  name: string,
  contract: SkillContract,
  registration: PlaybookRegistration
): void {
  if (registration.worker.kind !== "catalog-agent") {
    throw new Error(`${name} must use catalog agents`);
  }
  const promptRoot = path.join(PROJECT_ROOT, ...contract.guidance.skill_root.split("/"));
  for (const [phase, phaseRegistration] of registration.worker.phases) {
    const guidancePhase = phaseRegistration.guidance_state_id ?? phase;
    const prompt = readFileSync(
      path.join(promptRoot, `${phaseRegistration.agent}-${guidancePhase}.md`),
      "utf8"
    );
    if (phaseRegistration.result_projection !== undefined) {
      expect(prompt).toContain(phaseRegistration.result_projection.declaration.schema_id);
      expect(prompt).toContain("Host-owned SUMMARY projection");
      expect(prompt).toContain("do not duplicate it in a model-authored SUMMARY");
      expect(prompt).not.toContain("Emit exactly two lines");
    }
    // Opted-in phases may still document an optional redundant closed example.
    const summaryExample = prompt.split(/\r?\n/u).find((line) => line.startsWith("SUMMARY:"));
    if (summaryExample === undefined) {
      throw new Error(`missing ${name} SUMMARY for ${phase}`);
    }
    const routing = parsePersistedRoutingSummary(summaryExample);
    expect(routing, `${name}/${phase}`).toBeDefined();
    expect(() =>
      validateContract(
        phaseRegistration.schema,
        routing?.details,
        `${name}/${phase} prompt example`
      )
    ).not.toThrow();
  }
}

function expectTypedCritiqueFindingsGuidance(prompt: string, name: string): void {
  expect(prompt, name).toContain("`findings` is a JSON array of objects, never strings");
  expect(prompt, name).toContain(
    '{"severity":"minor","message":"One evidence-linked nonblocking issue."}'
  );
}

describe("closed prompt-guidance surfaces", () => {
  it("keeps every raw machine-footer example as concrete JSON rather than pseudo-JSON", () => {
    const skillsRoot = path.join(PROJECT_ROOT, ".pi", "skills");
    for (const skill of readdirSync(skillsRoot, { withFileTypes: true })) {
      if (!skill.isDirectory()) continue;
      const promptRoot = path.join(skillsRoot, skill.name, "assets", "prompts");
      let files: readonly string[];
      try {
        files = readdirSync(promptRoot).filter((entry) => entry.endsWith(".md"));
      } catch {
        continue;
      }
      for (const file of files) {
        const prompt = readFileSync(path.join(promptRoot, file), "utf8");
        for (const line of prompt.split(/\r?\n/u)) {
          if (!/^[A-Z_]+:\{/u.test(line)) continue;
          const separator = line.indexOf(":");
          expect(
            () => {
              JSON.parse(line.slice(separator + 1));
            },
            `${skill.name}/${file}: ${line.slice(0, separator)}`
          ).not.toThrow();
        }
      }
    }
  });

  it("declares exact existing canonical writing documents for every registered workflow", () => {
    const workflows = [
      ["assess", ASSESS_SKILL_CONTRACT],
      ["decide", DECIDE_SKILL_CONTRACT],
      ["diagnose", DIAGNOSE_SKILL_CONTRACT],
      ["define", DEFINE_SKILL_CONTRACT],
      ["plan", PLAN_SKILL_CONTRACT],
      ["produce", PRODUCE_SKILL_CONTRACT],
      ["research", RESEARCH_SKILL_CONTRACT],
    ] as const;
    for (const [name, contract] of workflows) {
      const declarations = contract.guidance.documentation;
      expect(declarations, name).toBeDefined();
      const documents = loadPromptDocumentation(PROJECT_ROOT, declarations);
      expect(
        documents.map((document) => document.source.path),
        name
      ).toEqual(declarations);
      expect(documents.every((document) => /^[a-f0-9]{64}$/u.test(document.source.sha256))).toBe(
        true
      );
      expect(declarations, name).toContain("docs/agents/writing/standard.md");
      expect(declarations, name).toContain("docs/agents/writing/review.md");
    }
    expect(RESEARCH_SKILL_CONTRACT.guidance.documentation).toContain(
      "docs/agents/writing/genres/research.md"
    );
  });

  it("keeps research guidance equal to its parity-pinned state/agent machine", () => {
    const phases = Object.entries(PIN.agent_by_state).map(([phase, agent]) => ({ agent, phase }));
    expectClosedPromptSurface(RESEARCH_SKILL_CONTRACT, phases);
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...RESEARCH_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    for (const { agent, phase } of phases) {
      const prompt = readFileSync(path.join(promptRoot, `${agent}-${phase}.md`), "utf8");
      const example = prompt.split(/\r?\n/u).find((line) => line.startsWith("SUMMARY:"));
      if (example === undefined) throw new Error(`missing SUMMARY example for ${agent}/${phase}`);
      const routing = parsePersistedRoutingSummary(example);
      expect(routing, `${agent}/${phase}`).toBeDefined();
      expect(() =>
        validateContract(researchSummarySchema(phase), routing?.details, `${phase} prompt example`)
      ).not.toThrow();
    }
    const synthia = readFileSync(path.join(promptRoot, "synthia-synthesizing.md"), "utf8");
    expect(synthia).toContain("one closed `ResearchSemanticDraft` JSON value");
    expect(synthia).toContain("Use zero-based local array indexes only");
    expect(synthia).toContain("Do not emit request fields, provenance fields, stable global IDs");
    expect(synthia).toContain("Canonical JSON key order is not required at this boundary");
    expect(synthia).not.toContain("Skribble");
  });

  it("keeps Assess guidance equal to its exact Annie/Carren/Vera machine", () => {
    const phases = Object.entries(ASSESS_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(ASSESS_SKILL_CONTRACT, phases);
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...ASSESS_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    if (ASSESS_PLAYBOOK_REGISTRATION.worker.kind !== "catalog-agent") {
      throw new Error("Assess must use catalog agents");
    }
    for (const [phase, registration] of ASSESS_PLAYBOOK_REGISTRATION.worker.phases) {
      const prompt = readFileSync(
        path.join(promptRoot, `${registration.agent}-${phase}.md`),
        "utf8"
      );
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("catalog agent's YAML surface");
      expect(prompt).not.toMatch(/only `artifact_read` is active/iu);
      expect(prompt).toContain("Do not claim persistence");
      const summaryExample = prompt.split(/\r?\n/u).find((line) => line.startsWith("SUMMARY:"));
      if (summaryExample === undefined) throw new Error(`missing Assess SUMMARY for ${phase}`);
      const routing = parsePersistedRoutingSummary(summaryExample);
      expect(routing, phase).toBeDefined();
      expect(() =>
        validateContract(registration.schema, routing?.details, `${phase} prompt example`)
      ).not.toThrow();
    }
    const carren = readFileSync(path.join(promptRoot, "carren-authoring_assessment.md"), "utf8");
    const draftExample = carren
      .split(/\r?\n/u)
      .find((line) => line.startsWith("ASSESSMENT_DRAFT:"));
    if (draftExample === undefined) throw new Error("Assess Carren prompt lacks draft example");
    const exampleRequest: AssessmentRequest = {
      schema_version: 1,
      assessment_purpose: "Assess a supplied greeting.",
      target: "Hello.",
      criteria: [{ statement: "The target is a greeting.", importance: "required" }],
      supplied_evidence: [{ statement: "The text says Hello.", source_label: "caller" }],
      hard_constraints: [],
      non_goals: [],
      known_uncertainties: [],
    };
    expect(() =>
      parsePersistedAssessmentDraft(
        Buffer.from(`${draftExample}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`),
        { request: exampleRequest }
      )
    ).not.toThrow();
    expect(carren).toContain("MECHANICALLY_PROJECTED_ASSESSMENT_DRAFT_CONTRACT:");
    expect(carren).toContain("No numeric score");
    expect(carren).toContain("effect claims");
    expect(carren).not.toContain("external_actions_performed:false");
    expect(carren).not.toContain("filesystem_writes_performed:false");
    expect(carren).not.toContain("tests_executed:false");
    expect(carren).not.toContain("changes_started:false");
    const vera = readFileSync(path.join(promptRoot, "vera-verifying_assessment.md"), "utf8");
    expect(vera).toContain("analysis_gap");
    expect(vera).toContain("evidence_gap");
    expect(vera).toContain("assessment_product_gap");
    expect(vera).toContain("does not replace Carren's subjective assessment judgment");
  });

  it("keeps Decide guidance exact and bounds Echo to targeted located evidence", () => {
    const phases = Object.entries(DECIDE_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(DECIDE_SKILL_CONTRACT, phases);
    expectSummaryExamplesMatchRegistration(
      "Decide",
      DECIDE_SKILL_CONTRACT,
      DECIDE_PLAYBOOK_REGISTRATION
    );
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...DECIDE_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    for (const file of actualPromptFiles(DECIDE_SKILL_CONTRACT)) {
      const prompt = readFileSync(path.join(promptRoot, file), "utf8");
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("YAML surface");
      expect(prompt).not.toMatch(/only `artifact_read` is active/iu);
      expect(prompt).toContain("Do not claim persistence");
    }
    const echo = readFileSync(path.join(promptRoot, "echo-gathering_decision_evidence.md"), "utf8");
    expect(echo).toContain("narrowly targeted read-only local or web evidence");
    expect(echo).toContain("provide a precise locator");
    expect(echo).toContain("bounded budget is exhausted");
    expect(echo).toContain("Report it honestly");
    expect(echo).not.toContain("no external-acquisition authority");
    const critic = readFileSync(path.join(promptRoot, "carren-critiquing_decision.md"), "utf8");
    expectTypedCritiqueFindingsGuidance(critic, "Decide/Carren");
    const demetri = readFileSync(path.join(promptRoot, "demetri-deciding.md"), "utf8");
    const decisionCoreExample = demetri
      .split(/\r?\n/u)
      .find((line) => line.startsWith("DECISION_CORE:"));
    if (decisionCoreExample === undefined) {
      throw new Error("Decide Demetri prompt lacks decision-core example");
    }
    const parsedDecisionCore: unknown = JSON.parse(
      decisionCoreExample.slice("DECISION_CORE:".length)
    );
    expect(() =>
      validateContract(DecisionCoreSchema, parsedDecisionCore, "Decide Demetri prompt core example")
    ).not.toThrow();
  });

  it("keeps Diagnose guidance equal to its exact four-phase machine", () => {
    const phases = Object.entries(DIAGNOSE_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(DIAGNOSE_SKILL_CONTRACT, phases);
    expectSummaryExamplesMatchRegistration(
      "Diagnose",
      DIAGNOSE_SKILL_CONTRACT,
      DIAGNOSE_PLAYBOOK_REGISTRATION
    );
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...DIAGNOSE_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    for (const file of actualPromptFiles(DIAGNOSE_SKILL_CONTRACT)) {
      const prompt = readFileSync(path.join(promptRoot, file), "utf8");
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("The only active worker tool is `artifact_read`");
      expect(prompt).toContain("nonbinding context is not supplied evidence");
      expect(prompt).toContain("Do not claim persistence");
      expect(prompt).toContain("begin remediation");
      expect(prompt).not.toContain("host:diagnosis-validity-receipt-authority");
    }
    const demetri = readFileSync(
      path.join(promptRoot, "demetri-adjudicating_diagnosis.md"),
      "utf8"
    );
    expect(demetri).toContain("MECHANICALLY_PROJECTED_DIAGNOSIS_DRAFT_CONTRACT:");
    const diagnosisCoreExample = demetri
      .split(/\r?\n/u)
      .find((line) => line.startsWith("DIAGNOSIS_CORE:"));
    if (diagnosisCoreExample === undefined) {
      throw new Error("Diagnose Demetri prompt lacks diagnosis-core example");
    }
    const parsedDiagnosisCore: unknown = JSON.parse(
      diagnosisCoreExample.slice("DIAGNOSIS_CORE:".length)
    );
    expect(() =>
      validateContract(
        DiagnosisCoreSchema,
        parsedDiagnosisCore,
        "Diagnose Demetri prompt core example"
      )
    ).not.toThrow();
    expect(demetri).toContain('"hypothesis_set_complete":true');
    expect(demetri).toContain('"primary_supported_hypothesis_id":null');
    expect(demetri).toContain('"uncertainty":[]');
    expect(demetri).toContain('"problem_statement_covered":true');
    expect(demetri).toContain('"symptom_indexes":[0]');
    expect(demetri).toContain('"permitted_test_boundary_covered":true');
    expect(demetri).not.toContain('"primary_cause_hypothesis_id"');
    expect(demetri).not.toContain('"blocking_unknowns"');
    expect(demetri).toContain("tests_executed:false");
    expect(demetri).toContain("remediation_started:false");
    const vera = readFileSync(path.join(promptRoot, "vera-verifying_diagnosis.md"), "utf8");
    expect(vera).toContain("diagnosis_product_gap");
    expect(vera).toContain("call Carren");
  });

  it("keeps Define guidance equal to its exact Piper/Echo/Rhea/Vera/Carren machine", () => {
    const phases = Object.entries(DEFINE_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(DEFINE_SKILL_CONTRACT, phases);
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...DEFINE_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    if (DEFINE_PLAYBOOK_REGISTRATION.worker.kind !== "catalog-agent") {
      throw new Error("Define must use catalog agents");
    }
    for (const [phase, registration] of DEFINE_PLAYBOOK_REGISTRATION.worker.phases) {
      const prompt = readFileSync(
        path.join(promptRoot, `${registration.agent}-${phase}.md`),
        "utf8"
      );
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("catalog agent's YAML surface");
      expect(prompt).not.toMatch(/only `artifact_read` is active/iu);
      expect(prompt).toContain("Do not claim persistence");
      expect(prompt).toMatch(/execute|execution/u);
      const examples = prompt.split(/\r?\n/u).filter((line) => line.startsWith("SUMMARY:"));
      expect(examples.length, phase).toBeGreaterThan(0);
      const judgments = examples.map((example) => {
        const routing = parsePersistedRoutingSummary(example);
        if (!routing) throw new Error(`invalid Define SUMMARY for ${phase}`);
        validateContract(registration.schema, routing.details, `${phase} prompt example`);
        return routing.details.verdict;
      });
      if (phase === "verifying_specification") expect(judgments).toContain("UNVERIFIABLE");
    }
    const author = readFileSync(path.join(promptRoot, "rhea-authoring_specification.md"), "utf8");
    expect(author).toContain("MECHANICALLY_PROJECTED_SPECIFICATION_DRAFT_CONTRACT:");
    expect(author).toContain("full replacement");
    expect(author).toContain("planning, taskification, execution");
    expect(author).toContain("required_requirement_categories");
    expect(author).toContain("consider it and decide whether it applies");
    expect(author).toContain("never fix one absence by dropping another");
    expect(author).toContain("sole model-authored source-to-product relation");
    expect(author).toContain("Do not emit `product_item_ids` in the draft");
    expect(author).not.toContain("product_item_refs");
    expect(author).toContain("Every standard must use `evidence_artifact_slots: []`");
    expect(author).toContain("`claim` and `support`, not `status` or `rationale`");
    expect(author).toContain(
      "Copy `base_draft_ref`, `base_draft_sha256`, and `diagnostic_ref` verbatim"
    );
    expect(author).toContain("only one single-line `SPECIFICATION_REPAIR:<json>`");
    expect(author).toContain("fix the authoritative item-side links or source dispositions");
    expect(author).toContain("latest same-run sealed specification");
    expect(author).toContain("In `create`, emit `supersession_intents: []`");
    expect(author).toContain("same-run sealed specification is the product under repair");
    expect(author).toContain("whole reported defect class");
    expect(author).toContain("Do not claim complete schemas");
    const verifier = readFileSync(path.join(promptRoot, "vera-verifying_specification.md"), "utf8");
    expect(verifier).toContain("Review the complete applicable contract");
    expect(verifier).toContain("older PASS never approves a changed product");
    const critic = readFileSync(
      path.join(promptRoot, "carren-critiquing_specification.md"),
      "utf8"
    );
    expect(critic).toContain("optional refinements remain nonblocking");
    expect(critic).toContain(
      "coverage without needless prescription where choices are genuinely open, with material decisions resolved or explicitly bounded for the declared handoff"
    );
    expectTypedCritiqueFindingsGuidance(critic, "Define/Carren");
  });

  it("keeps Plan guidance exact and bounds Echo to targeted located evidence", () => {
    const phases = Object.entries(PLAN_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(PLAN_SKILL_CONTRACT, phases);
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...PLAN_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    if (PLAN_PLAYBOOK_REGISTRATION.worker.kind !== "catalog-agent") {
      throw new Error("Plan must use catalog agents");
    }
    for (const [phase, registration] of PLAN_PLAYBOOK_REGISTRATION.worker.phases) {
      const prompt = readFileSync(
        path.join(promptRoot, `${registration.agent}-${phase}.md`),
        "utf8"
      );
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("YAML surface");
      expect(prompt).not.toMatch(/only `artifact_read` is active/iu);
      expect(prompt).toContain("Do not claim persistence");
      const summaryExample = prompt.split(/\r?\n/u).find((line) => line.startsWith("SUMMARY:"));
      expect(prompt).toContain("plan-specification-source-index");
      expect(prompt).toContain("PlanSpecificationSourceIndex");
      expect(prompt).toContain("`missing_input:`");
      expect(prompt).not.toContain("MECHANICALLY_PROJECTED_SPECIFICATION_SOURCE_ITEMS");
      if (summaryExample === undefined) throw new Error(`missing Plan SUMMARY for ${phase}`);
      const routing = parsePersistedRoutingSummary(summaryExample);
      expect(routing, phase).toBeDefined();
      expect(() =>
        validateContract(registration.schema, routing?.details, `${phase} prompt example`)
      ).not.toThrow();
      if (phase === "verifying_strategy" || phase === "critiquing_strategy") {
        expect(prompt).toContain("`PLAN_REVIEW_SOURCES:`");
        expect(prompt).toContain("Copy the exact canonical `source_slot`");
        expect(prompt).toContain("Read the matching exact `artifact_id` with `artifact_read`");
        expect(prompt).toContain("report `missing_input:` rather than guessing");
        expect(prompt).toContain("occurs exactly once in that artifact");
        expect(prompt).toContain("A ref in `input_artifacts` is not automatically citable");
        const fixtureQuote = /^> (.+)$/mu.exec(prompt)?.[1];
        if (!fixtureQuote) throw new Error(`missing illustrative product excerpt for ${phase}`);
        expect(routing?.details).toMatchObject({
          verdict: phase === "verifying_strategy" ? "FAIL" : "NEEDS_REVISION",
          blocker: { source_slot: "latest-strategy", excerpt: fixtureQuote },
        });
      }
    }
    const strategist = readFileSync(path.join(promptRoot, "piper-strategizing.md"), "utf8");
    expect(strategist).toContain("repeated links across different outcomes are allowed");
    expect(strategist).toContain("never both; include at least one blocked index and blocker");
    expect(strategist).toContain("For `not_applicable`, return no outcomes");
    expect(strategist).toContain("leave every `request_coverage` array empty");
    expect(strategist).toContain(
      "return a `blocked` strategy if `planning_handoff.planning_ready` is false"
    );
    expect(strategist).toContain("PlanSpecificationSourceIndex");
    expect(strategist).toContain("plan-specification-source-index");
    expect(strategist).not.toContain("MECHANICALLY_PROJECTED_SPECIFICATION_SOURCE_ITEMS");
    expect(strategist).toContain("objectives and acceptance criteria");
    expect(strategist).toContain("never both");
    for (const field of [
      "phases[]",
      "outcome_indexes",
      "depends_on_phase_indexes",
      "exit_gate",
      "retires_risk_indexes",
      "addresses_source_item_ids",
      "risks[]",
      "affected_outcome_indexes",
      "contingencies[]",
      "trigger",
      "response",
      "risk_indexes",
    ])
      expect(strategist).toContain(`\`${field}\``);
    for (const role of ["vera-verifying_strategy", "carren-critiquing_strategy"]) {
      const prompt = readFileSync(path.join(promptRoot, `${role}.md`), "utf8");
      expect(prompt).toContain("Exactly one anchor is required");
      expect(prompt).toContain("Choose exactly one anchor: `excerpt`");
      expect(prompt).toContain("If choosing `excerpt`, quote a verbatim substring");
      expect(prompt).toContain("A locator-backed blocker does not require an excerpt");
      expect(prompt).not.toContain("- Quote a verbatim substring");
      expect(prompt).toContain('"pointer":"/claims/0"');
      expect(prompt).toContain('"pointer":"/contingencies"');
      expect(prompt).toContain("application/json");
      expect(prompt).toContain("cannot name a missing property or a non-JSON");
    }
    const echo = readFileSync(path.join(promptRoot, "echo-gathering_strategy_evidence.md"), "utf8");
    expect(echo).toContain("narrowly targeted read-only local or web evidence");
    expect(echo).toContain("provide a precise locator");
    expect(echo).toContain("bounded budget is exhausted");
    expect(echo).toContain("Report it honestly");
    expect(echo).not.toContain("no external-acquisition authority");
    const critic = readFileSync(path.join(promptRoot, "carren-critiquing_strategy.md"), "utf8");
    expectTypedCritiqueFindingsGuidance(critic, "Plan/Carren");
  });

  it("keeps Produce guidance equal to its exact Ida/Demetri/Skribble/Carren/Vera machine", () => {
    const phases = Object.entries(PRODUCE_AGENT_BY_STATE).map(([phase, agent]) => ({
      agent,
      phase,
    }));
    expectClosedPromptSurface(PRODUCE_SKILL_CONTRACT, phases);
    expectSummaryExamplesMatchRegistration(
      "Produce",
      PRODUCE_SKILL_CONTRACT,
      PRODUCE_PLAYBOOK_REGISTRATION
    );
    const promptRoot = path.join(
      PROJECT_ROOT,
      ...PRODUCE_SKILL_CONTRACT.guidance.skill_root.split("/")
    );
    for (const file of actualPromptFiles(PRODUCE_SKILL_CONTRACT)) {
      const prompt = readFileSync(path.join(promptRoot, file), "utf8");
      expect(prompt).toContain("`artifact_read` is mandatory");
      expect(prompt).toContain("No other tool or channel may substitute");
      expect(prompt).not.toContain("Other tools in the assigned catalog agent");
      expect(prompt).toContain("Do not claim persistence");
      expect(prompt).toContain("Filesystem mutation, execution, testing, external research");
      expect(prompt).not.toContain("filesystem write is permitted");
    }
    const critic = readFileSync(path.join(promptRoot, "carren-critiquing_artifact.md"), "utf8");
    expectTypedCritiqueFindingsGuidance(critic, "Produce/Carren");
    const ida = readFileSync(path.join(promptRoot, "ida-exploring_artifact_approaches.md"), "utf8");
    const idaExample = ida.split(/\r?\n/u).find((line) => line.startsWith("ARTIFACT_APPROACH:"));
    if (idaExample === undefined) throw new Error("Produce Ida prompt lacks approach example");
    const parsedApproach = parsePersistedArtifactApproach(
      Buffer.from(`${idaExample}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`)
    ).approach;
    expect(ida).toContain("Do not rank, score, recommend, select");
    expect(ida).toContain(
      "Use one approach when the brief and host output contract fully determine"
    );
    expect(ida).toContain("canonical JSON");
    expect(ida).not.toContain("recommend exactly one");
    const onlyApproach = parsedApproach.approaches[0];
    if (onlyApproach === undefined) throw new Error("Produce Ida example has no approach");
    expect(() =>
      validateContract(
        ArtifactApproachSchema,
        { ...parsedApproach, approaches: [onlyApproach] },
        "single fully determined approach"
      )
    ).not.toThrow();
    const idaRole = readFileSync(path.join(PROJECT_ROOT, ".pi", "agents", "ida.md"), "utf8");
    expect(idaRole).toContain("**NO SELF-SELECTION**");

    const demetri = readFileSync(
      path.join(promptRoot, "demetri-selecting_artifact_approach.md"),
      "utf8"
    );
    const decisionExample = demetri
      .split(/\r?\n/u)
      .find((line) => line.startsWith("ARTIFACT_APPROACH_DECISION:"));
    if (decisionExample === undefined) {
      throw new Error("Produce Demetri prompt lacks decision example");
    }
    expect(() =>
      parsePersistedArtifactApproachDecision(
        Buffer.from(
          `${decisionExample}\nSUMMARY:{"confidence":"PROBABLE","complete":true,"disposition":"selected"}`
        ),
        { approach: parsedApproach }
      )
    ).not.toThrow();
    expect(demetri).toContain("what would change it");
    expect(demetri).toContain("honest unresolved disposition");
    expect(demetri).toContain("Every `approach_assessments` row must contain");
    expect(demetri).toContain("differs only incidentally");
    expect(() =>
      validateContract(
        ArtifactApproachDecisionSchema,
        {
          schema_version: 1,
          disposition: "selected",
          approach_assessments: [
            {
              approach_id: onlyApproach.approach_id,
              feasibility: "feasible",
              comparison: "The exact brief fully determines this sole compliant approach.",
            },
          ],
          selected_approach_id: onlyApproach.approach_id,
          rationale: "The sole feasible approach satisfies the exact brief.",
          sensitivity: ["A material change to the brief could introduce another approach."],
          blocking_questions: [],
          confidence: "PROBABLE",
        },
        "single fully determined approach decision"
      )
    ).not.toThrow();
    const demetriRole = readFileSync(
      path.join(PROJECT_ROOT, ".pi", "agents", "demetri.md"),
      "utf8"
    );
    expect(demetriRole).toContain("the selection or ranking with its rationale");

    const skribble = readFileSync(
      path.join(promptRoot, "skribble-materializing_artifact.md"),
      "utf8"
    );
    const draftExample = skribble
      .split(/\r?\n/u)
      .find((line) => line.startsWith("PRODUCED_ARTIFACT_DRAFT:"));
    if (draftExample === undefined) throw new Error("Produce Skribble prompt lacks draft example");
    const exampleRequest: ProduceRequest = {
      schema_version: 1,
      purpose_statement: "Create a greeting artifact.",
      output_name: "artifact.txt",
      artifact_kind: "text",
      specification: [{ statement: "Include the greeting." }],
      source_material: [{ statement: "Hello." }],
      acceptance_criteria: [{ statement: "The greeting is exact." }],
      hard_constraints: [],
      non_goals: [],
      known_uncertainties: [],
    };
    expect(() =>
      parsePersistedProducedArtifactDraft(
        Buffer.from(`${draftExample}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`),
        { request: exampleRequest }
      )
    ).not.toThrow();
    expect(skribble).toContain("MECHANICALLY_PROJECTED_PRODUCED_ARTIFACT_DRAFT_CONTRACT:");
    expect(skribble).toContain("effect claims");
    expect(skribble).not.toContain("filesystem_writes_performed:false");
    expect(skribble).not.toContain("tests_executed:false");
  });
});

// Roles and skill guidance describe the work. Only the executable contract and
// its mechanically projected wire fields decide which exact payload is valid.
describe("ordinary skill product vocabulary", () => {
  const ordinary = ["assess", "decide", "define", "diagnose", "plan", "produce", "research"];
  const roleRoot = path.join(PROJECT_ROOT, ".pi/agents");
  const paths = readdirSync(roleRoot)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(roleRoot, name));
  for (const name of ordinary) {
    const root = path.join(PROJECT_ROOT, ".pi/skills", name);
    for (const entry of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (/\.(?:md|html)$/u.test(entry)) paths.push(path.join(root, entry));
    }
  }
  it("keeps numbered skill schema names out of roles, manifests, prompts and references", () => {
    const offenders = paths.filter((file) =>
      /\b[A-Z][A-Za-z]+V[1-9]\d*(?:Schema)?\b/u.test(readFileSync(file, "utf8"))
    );
    expect(offenders.map((file) => path.relative(PROJECT_ROOT, file))).toEqual([]);
  });
});

describe("Define and Plan handoff-quality guidance (R02/R05/R08/R09/R16)", () => {
  it("calibrates blocking, needed mechanisms and report hygiene across Define and Plan guidance", () => {
    const read = (relative: string) =>
      readFileSync(path.join(PROJECT_ROOT, ".pi/skills", relative), "utf8");
    const pins: Record<string, string[]> = {
      "define/assets/prompts/piper-framing_definition.md": [
        "A question is a material caller question only when its answer would change caller intent, authority or scope and no conservative default satisfies every binding source.",
        "A declined material question blocks the product, so ask only the questions whose answers the product genuinely cannot proceed without.",
        "A request uncertainty marked nonmaterial is never an evidence target;",
      ],
      "define/assets/prompts/rhea-authoring_specification.md": [
        "Distinguish an invented obligation from a mechanism a stated requirement needs.",
        "Do not withdraw it and leave the need unresolved.",
        "Calibrate blocking to the declared handoff.",
        "Mark a question blocking only when binding sources conflict, when no default satisfies every hard constraint, or when a material frame question remains unresolved.",
        "Specify behavior instead of asking about it.",
        "Do not narrate revisions, reviewer findings, earlier drafts or what a replacement changed",
        "Prefer the simplest behavior that satisfies the requirements and sources.",
        "propose it as a design decision with its caveats instead of leaving it as an implementation choice.",
        "Write the report as a short orientation, about 300 to 700 words",
        "Write each statement once, plainly.",
        "it does not mean dropping a mitigation that the inputs recommend for a named risk to an obligation the request contains.",
        "Keep scope to the request. Every requirement traces to the goal, an in-scope item, a hard constraint or a prior decision, or is something one of those cannot work without. Research and imported products inform how to meet those obligations; they do not add new ones.",
        "A safety, containment or durability choice follows the operating-precondition rule below.",
        "A hard constraint binds what the product itself does, absolutely: its own procedure must never violate it.",
        "State these once as a disclosed operating precondition: an assumption, carried into the documentation requirement. Do not block on them or build machinery to certify the environment.",
        "Adopt research-backed mechanisms, such as bounded retries, within it. This is a valid reading of the constraint, not a weakening;",
        "make at least one acceptance criterion a worked end-to-end example",
        "Write exact literals as Markdown code so readers see them as written",
        "Give every requirement a `title`: a short noun phrase naming its subject",
        "Set `primary_requirement_key` on every acceptance criterion and design decision that links more than one requirement, naming the requirement it is mainly about; it must be one of its `requirement_keys`.",
        "Set it on each assumption, risk and open question that concerns one requirement.",
        "Requirements that a reader would check together share one topic, even across categories",
        "State each policy or safeguard once, in the requirement or constraint that owns it",
        "Do not add a decision that only affirms contracts the requirements already state.",
        "Never mention the host runtime, time or liveness limits, or the review process in any product text.",
      ],
      "define/assets/prompts/vera-verifying_specification.md": [
        "is not an unsupported invention; do not require its removal.",
        "do not prescribe new mechanisms.",
      ],
      "define/assets/prompts/carren-critiquing_specification.md": [
        "Challenge over-blocking as firmly as false readiness.",
        "Also challenge the withdrawal of a mechanism that a stated requirement needs.",
        "Judge the handoff against what a strong specification author would write from the same inputs.",
        "added states, timers, modes, capability schemes or other mechanisms that no source or requirement needs;",
        "review-history narrative, revision commentary or run-conduct description in the readable report",
      ],
      "plan/assets/prompts/piper-strategizing.md": [
        "A mechanism that a stated Specification requirement needs is not an invented obligation.",
        "When the Specification is blocked, keep the strategy useful.",
        "Write each phase statement, up to 2,048 bytes, so a builder can act on it together with the Specification items it cites",
        "it is the single source of truth for what is built",
        "Give every phase `addresses_source_item_ids` naming the Specification items it implements or qualifies",
        "refer to outcomes and phases by subject, never by number or index",
        "Prefer the simplest strategy that retires the real risks.",
        "Every exit gate must be checkable when its phase ends.",
        "Do not narrate revisions, reviewer findings, earlier drafts or what a replacement changed.",
      ],
      "plan/assets/prompts/vera-verifying_strategy.md": [
        "kept as a proposed decision with its basis, is not an unsupported invention.",
      ],
      "plan/assets/prompts/carren-critiquing_strategy.md": [
        "Check that each blocker gates only the phases that depend on it.",
        "Judge the handoff against what a strong planner would write from the same inputs.",
        "review-history narrative, revision commentary or run-conduct description in the readable report",
      ],
      "define/resources/reference.md": ["Blocking is calibrated to the handoff."],
      "plan/resources/reference.md": ["A blocked Specification still yields a useful strategy"],
    };
    for (const [relative, clauses] of Object.entries(pins)) {
      const prompt = read(relative).replace(/\s+/gu, " ");
      for (const clause of clauses) expect(prompt, relative).toContain(clause);
    }
  });
  it("guards every define/rhea-authoring_specification semantic clause", () => {
    const prompt = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/define/assets/prompts/rhea-authoring_specification.md"),
      "utf8"
    );
    const clauses = [
      "A loosely related source, such as an audience or a general output format, is not a basis.",
      "never write a requirement to fill a category.",
      "never invent a project-specific standard to fill one.",
      "Moving a category to `not_applicable` because its requirements had no basis is honest coverage, not a dropped category.",
      "Where the checks the product already performs observe a violation, such as a changed file, a cross-device rename or a link in the path, it refuses that operation and reports it.",
      "delete the obligation and its criteria, decisions and references instead of specifying it further.",
      "A removed item is simply gone: do not add statements that the product does not need, require or provide it,",
      "Judge content against the request's `handoff.consumer`, `fitness_target`, and `clarification_tolerance`.",
      "Write requirements a builder can act on. Acceptance criteria name domain-relevant concrete scenarios and negative cases with observable results, not a universal checklist.",
      "Resolve material decisions, explicitly bound them in `design_decisions`, or raise them as open questions. Supply no detailed design beyond what the declared handoff needs; do not invent structured fields.",
      "Extract consequential, attributable input facts from the request and imported products: versions, revisions, URLs, observed behaviors, and documented caveats. Carry them into requirement detail, risks, assumptions, or `references`/`design_decisions`, preserving attribution and qualifications. Record deliberate exclusions in a short list that ends the report, introduced by a line that starts with `Excluded input facts:`. The handoff view moves that list to the audit view, so put nothing after it. A caveat about behavior the request does not require belongs in a risk, an assumption or a documented limitation, not in a new requirement. Use judgment about consequence for the declared handoff; exhaustive extraction is not required.",
      "Do not invent mandatory user-facing inputs, options, or operator obligations unsupported by any source. If one is genuinely needed, present it as a design decision with rationale and, where possible, a default, not as an unexplained caller burden.",
      "State the source basis for every derived value, including a version range, limit, or default. A dependency's own requirements do not become product requirements unless that dependency is adopted.",
      "The report never refers to content that neither it nor the structured items contain.",
      "Dedicated conduct rules arrive only through `run_constraints`; they bind this run, never product requirements, constraints, non-goals, or outcomes. In Define, cover each `run_constraint` as `conduct_only` with no product-item source link.",
      'Explicitly run-scoped text in any other free-text field, including `goal` ("for this run only" or "during this planning work"), is conduct, not product content. Never convert it into a requirement, constraint, non-goal, or outcome; it may be recorded as deliberately excluded. This does not override protected hard constraints or binding effects.',
      "Hard constraints are always product obligations. If a hard constraint or prior-decision binding effect reads like a run-only rule, preserve it verbatim with its source link and raise a nonblocking open question flagging possible misclassification. Do not silently reinterpret ambiguous text or weaken current conduct boundaries.",
      "Preserve caller hard constraints as exact source-linked constraint statements, non-goals as exact linked non-goal statements, excluded scope in `scope.excluded` with linked non-goals, and binding prior-decision effects as exact linked requirement, constraint, or non-goal statements whose chosen kind preserves the decision's meaning. Add refinements separately; never exclude a mandatory source to make coverage pass. If obligations conflict, retain them and explain the blocker rather than silently override caller intent. The host refuses unrepresentable protected content at admission, before authoring; do not truncate or combine distinct statements.",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
    expect(prompt.indexOf("# Content for the Declared Handoff")).toBeLessThan(
      prompt.indexOf("# Exact Artifact Handoff")
    );
  });
  it("guards every define/vera-verifying_specification semantic clause", () => {
    const prompt = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/define/assets/prompts/vera-verifying_specification.md"),
      "utf8"
    );
    const clauses = [
      "A disclosed operating precondition is a valid reading of a hard constraint, not a narrowing,",
      "Do not require refusal in environments the product cannot detect, a universal mechanism, or a blocked disposition because of such a precondition.",
      "Fail a precondition only when it excludes ordinary intended use, lacks a research basis, is undisclosed, or excuses product behavior that would itself violate the constraint.",
      "Check each obligation's basis before its completeness or consistency.",
      "A required profile category is not a basis by itself; nor is a loosely related source such as an audience.",
      "Report an unsupported obligation as a `product_gap` whose fix is removal, and do not raise completeness or consistency findings that would only make it larger.",
      "Statements that the product does not need, require or provide something no source raised are unsupported content too.",
      'Check conduct leakage from `run_constraints` and explicitly run-scoped free-text fields, including `goal` ("for this run only" or "during this planning work"); these rules must not become product requirements, constraints, non-goals, or outcomes.',
      "Hard constraints remain product obligations.",
      "A protected hard constraint or binding effect that reads like run-only conduct stays verbatim and source-linked, with a nonblocking open question flagging possible misclassification, not silent reinterpretation.",
      "Check that placing a binding effect as a requirement, constraint, or non-goal preserves the decision's meaning.",
      "Check handoff consistency: the product carries the request's exact handoff.",
      "Check unsupported inventions: mandatory user-facing inputs, options, or operator obligations with no source support; derived version ranges, limits, or defaults without a stated basis; and requirements copied from a dependency that was not adopted.",
      "Check `design_decisions` decision-status honesty and conflicts with requirements or constraints: decisions never override them.",
      "`admitted_evidence` decisions are unsupported, not accepted evidence.",
      "required category XOR requirement coverage, never both or neither.",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
  });
  it("guards every define/carren-critiquing_specification semantic clause", () => {
    const prompt = readFileSync(
      path.join(
        PROJECT_ROOT,
        ".pi/skills/define/assets/prompts/carren-critiquing_specification.md"
      ),
      "utf8"
    );
    const clauses = [
      "a blocked disposition, an environment-certification subsystem or a rejected research-backed mechanism (such as bounded retries) where a disclosed operating precondition would satisfy the hard constraint",
      "requirements or standards written to fill a profile category that no source raises, where `not_applicable` was the honest answer;",
      'statements disclaiming mechanisms no source raised, such as "does not require X", which add length and imply X was ever in question;',
      'Check conduct leakage from `run_constraints` and explicitly run-scoped free-text fields, including `goal` ("for this run only" or "during this planning work"); these rules must not become product requirements, constraints, non-goals, or outcomes.',
      "Hard constraints remain product obligations.",
      "A protected hard constraint or binding effect that reads like run-only conduct stays verbatim and source-linked, with a nonblocking open question flagging possible misclassification, not silent reinterpretation.",
      "Check that placing a binding effect as a requirement, constraint, or non-goal preserves the decision's meaning.",
      "Judge handoff fitness against the declared `fitness_target`, consumer, and clarification tolerance.",
      "For `implementation_ready`, can the consumer begin the first phase without inventing material decisions?",
      "Do acceptance criteria name concrete scenarios and negative cases?",
      'Were consequential input facts carried forward with their qualifications or justifiably excluded in the report\'s "excluded input facts" list?',
      "For `planning_input`, `decision_support`, or `exploratory`, judge fitness for that target; do not impose implementation readiness on a valid blocked or exploratory product.",
      "Preserve freedom where choices are genuinely open; resolve or explicitly bound material decisions required by the declared handoff.",
      "Check scope fidelity. Flag a requirement, design decision or acceptance criterion that adds a capability or obligation the request does not ask for and its goal does not need",
      "When an obligation lacks an implementable approach, first ask whether the request requires it. If it does not, recommend narrowing it to a documented limitation, not designing a mechanism for it.",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
    expect(prompt).not.toContain("implementation freedom");
  });
  it("guards every plan/piper-strategizing semantic clause", () => {
    const prompt = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/plan/assets/prompts/piper-strategizing.md"),
      "utf8"
    );
    const clauses = [
      "List a risk in a phase's `retires_risk_indexes` only when that phase's exit gate produces the evidence that settles it.",
      "A phase that prepares for a risk, such as a scaffold, a harness or synthetic fixtures, does not retire it;",
      "Judge strategy content against the request's `handoff.consumer`, `fitness_target`, and `clarification_tolerance`.",
      "Order work so the riskiest unknowns are retired first. Populate `phases[]` with a `title` (a short name on one line, up to 96 bytes), `statement`, `outcome_indexes`, `depends_on_phase_indexes`, `exit_gate`, `retires_risk_indexes`, and optional `addresses_source_item_ids` copied from the exact Specification source index. Populate `risks[]` with `statement` and `affected_outcome_indexes`, and `contingencies[]` with `trigger`, `response`, and `risk_indexes`. Phase dependencies must be acyclic and all indexes in range. A ready strategy needs at least one phase and every outcome covered by a phase; blocked strategies may phase their unblocked outcomes; not-applicable strategies have no phases, risks, or contingencies. Phases are not executor tasks: no assignees, file-level steps, or time estimates.",
      "State contingencies as trigger → response pairs. Make the first actionable phase identifiable without inventing material decisions.",
      "Extract consequential, attributable input facts from the request and imported products: versions, revisions, URLs, observed behaviors, and documented caveats. Carry facts the Specification does not already state into phases, gates, risks, or contingencies with attribution and qualifications preserved, or record deliberate exclusions in a short list that ends the report, introduced by a line that starts with `Excluded input facts:`. The handoff view moves that list to the audit view, so put nothing after it. Use judgment about consequence for the declared handoff; exhaustive extraction is not required.",
      "Match each unknown's severity to the Specification. Do not silently turn a nonblocking question into a release gate, or a blocking unknown into a nonblocking one. Raise any mismatch as an issue rather than quietly resolving it.",
      "Do not introduce mandatory user-facing inputs, options, or operator obligations unsupported by any source. Explain genuinely needed proposals with rationale and, where possible, a default. State the source basis for every derived version range, limit, or default; a dependency's own requirements apply to the product only if that dependency is adopted.",
      "The readable report never refers to content that neither it nor the structured core contains.",
      "Dedicated conduct rules arrive only through `run_constraints`; they bind this run, never product requirements, constraints, non-goals, or outcomes. Cover run constraints only in request conduct coverage, not as product outcomes.",
      'Explicitly run-scoped text in any other free-text field, including `goal` ("for this run only" or "during this planning work"), is conduct, not product content. Never convert it into a requirement, constraint, non-goal, or outcome; it may be recorded as deliberately excluded. This does not override protected hard constraints or binding effects.',
      "Hard constraints are always product obligations. If a hard constraint or prior-decision binding effect reads like a run-only rule, preserve the protected text and its source coverage without silently revising the Specification. Retain Define's nonblocking possible-misclassification question in the report; without a Specification question, flag the issue nonblockingly in prose, never by inventing a question field. Do not silently reinterpret ambiguous text or weaken current conduct boundaries.",
      "Order work by dependency and risk retirement; do not decompose into executor tasks.",
      "End with its concrete deliverables: the modules, commands, fixtures, tests and documents it produces.",
      "Under each phase the handoff lists the acceptance criteria bound to the requirements it cites; the exit gate names the checks that prove them.",
      "When the product does not exist yet, the first phase sets up the project: package layout, toolchain, CI and the test harness later gates use.",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
    expect(prompt.indexOf("# Content for the Declared Handoff")).toBeLessThan(
      prompt.indexOf("# Exact Artifact Handoff")
    );
    expect(prompt).not.toContain("Do not manufacture executor sequence.");
  });
  it("guards every plan/vera-verifying_strategy semantic clause", () => {
    const prompt = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/plan/assets/prompts/vera-verifying_strategy.md"),
      "utf8"
    );
    const clauses = [
      "`strategy_delta` is never empty: on PASS it states what to admit.",
      "Name a phase in findings, evidence and `strategy_delta` by its `title` and `phase_id`, never by its array position or a guessed number.",
      "The stored `phases` array is ordered by ID, not by dependency, so `/phases/4` is not the fifth phase in the handoff.",
      'Check conduct leakage from `run_constraints` and explicitly run-scoped free-text fields, including `goal` ("for this run only" or "during this planning work"); these rules must not become product requirements, constraints, non-goals, or outcomes.',
      "Hard constraints remain product obligations.",
      "A protected hard constraint or binding effect that reads like run-only conduct stays verbatim and source-linked in the Specification, with its nonblocking open question flagging possible misclassification, not silent reinterpretation. Preserve that issue in Plan; without a Specification question, flag possible misclassification nonblockingly in the report rather than inventing a question field.",
      "Check that placing a binding effect as a requirement, constraint, or non-goal preserves the decision's meaning.",
      "Check handoff consistency: the product carries the request's exact handoff.",
      "Compare the Specification handoff with the Plan request; narrowing is allowed, but widening the fitness target needs an explicit Plan request statement.",
      "Check that every unknown's severity matches the Specification: no silent promotion of nonblocking questions to release gates or demotion of blockers; raise mismatches as issues.",
      "Check unsupported inventions: mandatory user-facing inputs, options, or operator obligations with no source support; derived version ranges, limits, or defaults without a stated basis; and requirements copied from a dependency that was not adopted.",
      "caller_selected decisions require coverage; proposed/open decisions and references are optional",
      "Do not silently change decision_status or evidence_status.",
      "Check `category_applicability` rationales",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
  });
  it("guards every plan/carren-critiquing_strategy semantic clause", () => {
    const prompt = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/plan/assets/prompts/carren-critiquing_strategy.md"),
      "utf8"
    );
    const clauses = [
      "`strategy_delta` is never empty: on APPROVE it states what to preserve.",
      "Name a phase in findings, evidence and `strategy_delta` by its `title` and `phase_id`, never by its array position or a guessed number.",
      "The stored `phases` array is ordered by ID, not by dependency, so `/phases/4` is not the fifth phase in the handoff.",
      'Check conduct leakage from `run_constraints` and explicitly run-scoped free-text fields, including `goal` ("for this run only" or "during this planning work"); these rules must not become product requirements, constraints, non-goals, or outcomes.',
      "Hard constraints remain product obligations.",
      "A protected hard constraint or binding effect that reads like run-only conduct stays verbatim and source-linked in the Specification, with its nonblocking open question flagging possible misclassification, not silent reinterpretation. Preserve that issue in Plan; without a Specification question, flag possible misclassification nonblockingly in the report rather than inventing a question field.",
      "Check that placing a binding effect as a requirement, constraint, or non-goal preserves the decision's meaning.",
      "Judge handoff fitness against the declared `fitness_target`, consumer, and clarification tolerance.",
      "For `implementation_ready`, can the consumer begin the first phase without inventing material decisions?",
      "Do acceptance criteria name concrete scenarios and negative cases?",
      'Were consequential input facts carried forward with their qualifications or justifiably excluded in the report\'s "excluded input facts" list?',
      "For `planning_input`, `decision_support`, or `exploratory`, judge fitness for that target; do not impose implementation readiness on a valid blocked or exploratory product.",
      "Preserve freedom where choices are genuinely open; resolve or explicitly bound material decisions required by the declared handoff.",
      "Are the riskiest unknowns sequenced first, with observable phase exit gates and trigger → response contingencies at strategy rather than executor-task granularity?",
    ];
    for (const clause of clauses) expect(prompt).toContain(clause);
    expect(prompt).not.toContain("implementation freedom");
  });
  it.each(["define", "plan"])("routes %s callers to complete generic request guidance", (skill) => {
    const root = path.join(PROJECT_ROOT, ".pi/skills", skill);
    const readme = readFileSync(path.join(root, "README.md"), "utf8");
    const manifest = readFileSync(path.join(root, "SKILL.md"), "utf8");
    const whenToUse = manifest.split("## When to Use")[1]?.split("## When Not to Use")[0];
    expect(whenToUse).toContain("[Writing a good request](README.md#writing-a-good-request)");
    for (const clause of [
      "## Writing a good request",
      "Put run-only rules in `request.run_constraints`, not the goal or product constraints",
      "never become product requirements, constraints, non-goals, or outcomes",
      "Use `request.hard_constraints` for product obligations",
      "binding effects stay verbatim-protected",
      "a possible misclassification is flagged as a nonblocking question",
      "Declare `request.handoff`",
      "`consumer`",
      "`fitness_target` (`implementation_ready`, `planning_input`, `decision_support`, or `exploratory`)",
      "`clarification_tolerance`",
      "a useful blocked or exploratory assessment need not be implementation-ready",
      "List desired outcomes at the outcome level you care about",
      "Do not rely on their count to shape the plan's phases or sequence",
      "candidate facts as provisional, attributed facts with their qualifications",
      'not as "defer to verification" instructions',
      "Distinguish proposals from binding choices",
    ])
      expect(readme).toContain(clause);
  });
});

describe("Stage5 concrete structure guidance (R04 R06 R11)", () => {
  it("activates decision reference and category fields without unsupported evidence claims", () => {
    const author = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/define/assets/prompts/rhea-authoring_specification.md"),
      "utf8"
    );
    for (const clause of [
      "`reference_keys`",
      "`requirement_keys`",
      "`change_trigger`",
      "`source_reported`",
      "`admitted_evidence`",
      "typed refusal",
      "consider it and decide whether it applies",
      "XOR",
      "Run-constraint links are forbidden",
      "nonempty `source_item_indexes` naming the request or imported input that actually reports the reference",
      "every reference requires nonempty attribution",
      "A structurally valid link is not proof that its source reports the fact",
    ])
      expect(author).toContain(clause);
    const verifier = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/define/assets/prompts/vera-verifying_specification.md"),
      "utf8"
    );
    expect(verifier).not.toContain("Only when the supplied product contract exposes");
    expect(verifier).toContain("semantically selects it");
    expect(verifier).toContain("every reference requires nonempty links");
    expect(verifier).toContain("Structural linkage alone does not establish semantic attribution");
    expect(verifier).not.toContain("reference points may omit source links");
    expect(author).not.toContain("Unattributed reference points may remain provisional");
    const piper = readFileSync(
      path.join(PROJECT_ROOT, ".pi/skills/plan/assets/prompts/piper-strategizing.md"),
      "utf8"
    );
    for (const clause of [
      "caller_selected decision is required coverage",
      "proposed/open decisions and references are optional",
      "not_applicable or deferred",
      "Do not silently change decision_status or evidence_status",
    ])
      expect(piper).toContain(clause);
  });
});

describe("Define and Plan current documentation (R18 R19)", () => {
  const read = (relative: string): string =>
    readFileSync(path.join(PROJECT_ROOT, relative), "utf8");

  it("documents conduct, handoff and the explicit decision-evidence limitation on every reader route", () => {
    for (const file of [
      ".pi/skills/define/README.md",
      ".pi/skills/define/resources/reference.md",
      ".pi/skills/plan/README.md",
      ".pi/skills/plan/resources/reference.md",
      "docs/agents/skills/active-domain-skills.md",
      "docs/humans/skills/overview.md",
    ]) {
      const text = read(file);
      for (const clause of [
        "handoff",
        "run_constraint",
        "caller_selected",
        "source_reported",
        "admitted_evidence",
        "deferred",
      ])
        expect(text, `${file}: ${clause}`).toContain(clause);
    }
    const define = read(".pi/skills/define/resources/reference.md").replace(/\s+/gu, " ");
    for (const clause of [
      "UNSUPPORTED_DECISION_EVIDENCE_STATUS",
      "nonempty `source_item_indexes`",
      "nonempty `source_item_ids`",
      "`reference_keys`",
      "`requirement_keys`",
      "`change_trigger`",
      "XOR",
      "`conduct_only`",
    ])
      expect(define).toContain(clause);
    expect(define).not.toContain("all nine semantic collections");
    const plan = read(".pi/skills/plan/resources/reference.md");
    for (const clause of [
      "design decisions, and references",
      "`run_constraint_indexes`",
      "`run_constraint_ids`",
      "widening needs an",
      "Locator-backed findings need no excerpt",
    ])
      expect(plan).toContain(clause);
    expect(plan).not.toContain("open questions, and standards, sorted");
  });

  it("qualifies Plan conduct coverage by disposition without lifting run rules", () => {
    const readme = read(".pi/skills/plan/README.md").replace(/\s+/gu, " ");
    expect(readme).toContain(
      "For `ready` and `blocked`, run constraints have complete conduct request coverage, never product outcomes."
    );
    expect(readme).toContain(
      "For `not_applicable`, all `request_coverage` arrays are empty, including run-constraint coverage; conduct rules still bind the run."
    );
    const reference = read(".pi/skills/plan/resources/reference.md").replace(/\s+/gu, " ");
    expect(reference).toContain("`ready` and `blocked` both require exact `request_coverage`");
    expect(reference).toContain(
      "`not_applicable` has no outcomes, dependencies, phases, risks, contingencies, or blockers, and all `request_coverage` arrays are empty."
    );
    expect(reference).toContain(
      "Run constraints reach every phase as conduct, never product obligations."
    );
  });

  it.each(["define", "plan"])(
    "retains %s self-contained author transport when optional trimming is skipped",
    (skill) => {
      const file = skill === "define" ? "rhea-authoring_specification.md" : "piper-strategizing.md";
      const prompt = read(`.pi/skills/${skill}/assets/prompts/${file}`);
      for (const clause of [
        "artifact_read",
        "next_range",
        "missing_input:",
        "Never discover predecessors",
        "The owner captures and persists your output, then re-reads the exact bytes",
        "Do not claim persistence",
        "# Complete Output",
        "SUMMARY:",
      ])
        expect(prompt).toContain(clause);
    }
  );
});
