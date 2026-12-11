import {
  sha256,
  canonicalJson,
  canonicalizeDefinitionRequest,
  definitionRequestSha256,
  definitionRequestSourceItems,
  canonicalizePlanRequest,
  planRequestSha256,
  sealSpecification,
  sealStrategy,
  specificationStrategySourceItems,
  type StrategyDraft,
} from "../../dist/index.js";
import {
  genericDefinitionRequest,
  genericDefinitionFrame,
  genericSpecificationCore,
  keyedSpecificationDraft,
  persistedSpecificationDraft,
  DEFINE_REQUEST_ARTIFACT_ID,
  DEFINE_DRAFT_ARTIFACT_ID,
} from "./define-fixtures.js";

/** Synthetic current-schema products sealed through the real host contracts. */
export function markdownFixtures() {
  const original = genericDefinitionRequest();
  const { goal, request_id, input_artifact_ids, ...constraints } = original;
  void request_id;
  void input_artifact_ids;
  const request = canonicalizeDefinitionRequest({
    goal,
    constraints: { ...constraints, run_constraints: ["Use only supplied inputs during this run."] },
    exactInputArtifactIds: [],
  });
  const frame = genericDefinitionFrame(request);
  const core = genericSpecificationCore(frame);
  const oldSources = definitionRequestSourceItems(original);
  const sources = definitionRequestSourceItems(request);
  const ordinal = (index: number) => {
    const old = oldSources[index];
    const match = sources.find(
      (source) =>
        source.kind === old?.kind && source.canonical_value_sha256 === old.canonical_value_sha256
    );
    if (match === undefined) throw new Error("Missing fixture source");
    return match.ordinal;
  };
  const remap = <T extends { source_item_indexes: number[] }>(items: T[]) =>
    items.map((item) => ({ ...item, source_item_indexes: item.source_item_indexes.map(ordinal) }));
  const conduct = sources.find((source) => source.kind === "run_constraint");
  if (conduct === undefined) throw new Error("Missing conduct source");
  const draft = {
    ...core,
    specification_report: "A bounded transition.\n\n```text\nservice/\n  readiness.md\n```",
    objectives: remap(core.objectives),
    requirements: remap(core.requirements),
    acceptance_criteria: remap(core.acceptance_criteria),
    constraints: remap(core.constraints),
    non_goals: remap(core.non_goals),
    assumptions: [{ statement: "A reviewer is available.", source_item_indexes: [0] }],
    risks: [
      {
        statement: "Readiness evidence can become stale.",
        impact: "Reviewers could plan from obsolete observations.",
        mitigation: "Recheck evidence before planning.",
        source_item_indexes: [0],
      },
    ],
    open_questions: [
      {
        question: "Which optional review format is preferred?",
        owner: "caller" as const,
        blocking: false,
        source_item_indexes: [0],
      },
    ],
    standards_status: [
      {
        category: "review",
        standard: "Synthetic review guide",
        status: "not_applicable" as const,
        rationale: "No external certification is claimed.",
        evidence_artifact_slots: [],
        source_item_indexes: [0],
      },
    ],
    source_coverage: [
      ...core.source_coverage.map((entry) => ({
        ...entry,
        source_item_index: ordinal(entry.source_item_index),
      })),
      {
        source_item_index: conduct.ordinal,
        disposition: "conduct_only" as const,
        rationale: "The rule governs this run only.",
      },
    ],
  };
  const keyed = keyedSpecificationDraft(draft, request);
  const draftBytes = persistedSpecificationDraft(draft, request);
  const specification = sealSpecification({
    request,
    frame,
    draft: keyed,
    draftBytes,
    requestSha256: definitionRequestSha256(request),
    sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
    sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
    exactInputArtifactIds: [],
  });
  const specificationArtifactId = `art_${sha256(canonicalJson(specification))}`;
  const planRequest = canonicalizePlanRequest({
    goal: "Plan the defined transition.",
    constraints: {
      schema_version: 1,
      handoff: request.handoff,
      desired_outcomes: ["Establish readiness.", "Review the bounded strategy."],
      current_state: { status: "provided", facts: ["The specification is available."] },
      run_constraints: ["Use only supplied inputs during this run."],
      hard_constraints: ["Do not execute the transition."],
      non_goals: ["Do not redesign unrelated services."],
      known_uncertainties: [],
      prior_decisions: [],
    },
    exactInputArtifactIds: [specificationArtifactId],
  });
  const strategyDraft: StrategyDraft = {
    schema_version: 2,
    strategy_report: "Establish readiness before reviewing the bounded strategy.",
    disposition: "ready",
    applicability_reason: "The supplied specification is planning-ready.",
    outcomes: [
      {
        statement: "Readiness is established.",
        desired_outcome_indexes: [0],
        success_signal: "Every required source is addressed.",
      },
      {
        statement: "The bounded strategy is reviewable.",
        desired_outcome_indexes: [1],
        success_signal: "A reviewer can inspect the complete strategy.",
      },
    ],
    dependencies: [{ from_outcome_index: 0, to_outcome_index: 1, kind: "informational" }],
    phases: [
      { statement: "Retire readiness uncertainty.", outcome_indexes: [0], depends_on_phase_indexes: [], exit_gate: "Readiness observations match the required criteria.", retires_risk_indexes: [0], addresses_source_item_ids: [specification.requirements[0]?.item_id ?? "missing"] },
      { statement: "Review the bounded strategy.", outcome_indexes: [1], depends_on_phase_indexes: [0], exit_gate: "The full strategy is independently reviewable.", retires_risk_indexes: [] },
    ],
    risks: [{ statement: "Readiness evidence may be incomplete.", affected_outcome_indexes: [0, 1] }],
    contingencies: [{ trigger: "Readiness evidence is incomplete.", response: "Keep the transition blocked and resolve the evidence gap.", risk_indexes: [0] }],
    request_coverage: {
      current_state_fact_indexes: [0],
      input_artifact_slots: [0],
      run_constraint_indexes: [0],
      hard_constraint_indexes: [0],
      non_goal_indexes: [0],
      uncertainty_indexes: [],
      prior_decision_indexes: [],
      blocked_desired_outcome_indexes: [],
    },
    blockers: [],
    confidence: "CERTAIN",
    source_item_coverage: specificationStrategySourceItems(specification).map((_, index) => ({
      source_item_index: index,
      disposition: "addressed",
      strategy_outcome_indexes: [0],
      rationale: "Preserve this source in the readiness outcome.",
    })),
    unsupported_strategy_elements: [
      {
        strategy_outcome_index: 1,
        statement: "A reviewable strategy needs a readable handoff.",
        rationale: "The consumer must inspect the planning result.",
      },
    ],
  };
  const { strategy_report, ...strategyCore } = strategyDraft;
  const strategyBytes = Buffer.from(
    `${strategy_report}\nSTRATEGY_CORE:${canonicalJson(strategyCore)}\nSUMMARY:{"confidence":"CERTAIN","complete":true}`
  );
  const strategy = sealStrategy({
    request: planRequest,
    draft: strategyDraft,
    draftBytes: strategyBytes,
    requestSha256: planRequestSha256(planRequest),
    sourceRequestArtifactId: `art_${"4".repeat(64)}`,
    sourceDraftArtifactId: `art_${"5".repeat(64)}`,
    exactInputArtifactIds: [specificationArtifactId],
    specification,
    specificationArtifactId,
  });
  return { specification, strategy, request, frame, draft, keyed, draftBytes };
}
