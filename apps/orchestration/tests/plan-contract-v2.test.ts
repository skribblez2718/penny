import { describe, expect, it } from "vitest";

import {
  StrategyDraftValidationError,
  canonicalJson,
  canonicalizePlanRequest,
  parseStrategyDraft,
  planRequestSha256,
  sealStrategy,
  sha256,
  specificationStrategySourceItems,
  strategyDraftPromptContract,
  validateCanonicalStrategyBytes,
  validateStrategy,
  validateStrategyDraft,
  type ArtifactRef,
  type StrategyCore,
  type StrategyDraft,
} from "../dist/index.js";
import { genericSpecificationFixture } from "./fixtures/define-fixtures.js";

const SPECIFICATION_ARTIFACT_ID = `art_${"3".repeat(64)}`;
const PLAN_REQUEST_ARTIFACT_ID = `art_${"4".repeat(64)}`;
const PLAN_DRAFT_ARTIFACT_ID = `art_${"5".repeat(64)}`;

function fixture() {
  const definition = genericSpecificationFixture();
  const request = canonicalizePlanRequest({
    goal: "Plan the defined transition without execution.",
    constraints: {
      run_constraints: [],
      handoff: {
        consumer: "Planning consumers",
        fitness_target: "planning_input",
        clarification_tolerance: "Clarifying questions are acceptable.",
      },
      schema_version: 1,
      desired_outcomes: ["The defined transition is ready for safe planning."],
      current_state: { status: "provided", facts: ["The specification is available."] },
      hard_constraints: ["Do not execute the transition."],
      non_goals: ["Do not redesign unrelated services."],
      known_uncertainties: [],
      prior_decisions: [],
    },
    exactInputArtifactIds: [SPECIFICATION_ARTIFACT_ID],
  });
  const sourceItems = specificationStrategySourceItems(definition.specification);
  const requiredIndexes = sourceItems.flatMap((entry, index) => (entry.required ? [index] : []));
  const core: StrategyCore = {
    schema_version: 2,
    disposition: "ready",
    applicability_reason: "The ready specification supports a bounded planning strategy.",
    outcomes: [
      {
        statement: "Specification-defined transition readiness is established.",
        desired_outcome_indexes: [0],
        success_signal: "Every mandatory source item is represented and reviewable.",
      },
    ],
    dependencies: [],
    phases: [
      {
        statement: "Establish bounded readiness.",
        outcome_indexes: [0],
        depends_on_phase_indexes: [],
        exit_gate: "Readiness evidence is reviewable.",
        retires_risk_indexes: [],
      },
    ],
    risks: [],
    contingencies: [],
    request_coverage: {
      run_constraint_indexes: [],
      current_state_fact_indexes: [0],
      input_artifact_slots: [0],
      hard_constraint_indexes: [0],
      non_goal_indexes: [0],
      uncertainty_indexes: [],
      prior_decision_indexes: [],
      blocked_desired_outcome_indexes: [],
    },
    blockers: [],
    confidence: "CERTAIN",
    source_item_coverage: requiredIndexes.map((sourceItemIndex) => ({
      source_item_index: sourceItemIndex,
      disposition: "addressed" as const,
      strategy_outcome_indexes: [0],
      rationale:
        "This required specification item is preserved by the transition-readiness outcome.",
    })),
    unsupported_strategy_elements: [],
  };
  const draft: StrategyDraft = {
    strategy_report:
      "The strategy is bounded by the supplied specification. Every mandatory requirement, constraint, non-goal, and binding standard maps to the readiness outcome; no additional scope is introduced.",
    ...core,
  };
  const draftBytes = Buffer.from(
    `${draft.strategy_report}\nSTRATEGY_CORE:${canonicalJson(core)}\nSUMMARY:{"confidence":"${draft.confidence}","complete":true}`,
    "utf8"
  );
  const strategy = sealStrategy({
    request,
    draft,
    draftBytes,
    requestSha256: planRequestSha256(request),
    sourceRequestArtifactId: PLAN_REQUEST_ARTIFACT_ID,
    sourceDraftArtifactId: PLAN_DRAFT_ARTIFACT_ID,
    exactInputArtifactIds: [SPECIFICATION_ARTIFACT_ID],
    specification: definition.specification,
    specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
  });
  const bytes = Buffer.from(canonicalJson(strategy), "utf8");
  const ref: ArtifactRef = {
    schema_version: 2,
    artifact_id: `art_${sha256(bytes)}`,
    run_id: "run-plan-v2-contract",
    phase: "sealing_strategy",
    branch_id: null,
    kind: "strategy",
    operation_id: "sealed-strategy",
    version: 1,
    producer: "host:strategy-sealer",
    media_type: "application/json",
    content_schema: { schema_id: "penny.strategy.v2", schema_version: 2 },
    byte_length: bytes.byteLength,
    content_digest: sha256(bytes),
    store_ref: `artifact://sha256/${sha256(bytes)}`,
  };
  return { ...definition, request, core, draft, draftBytes, strategy, bytes, ref, sourceItems };
}

describe("StrategyDraft and Strategy specification composition", () => {
  it("does not reinterpret a retired strategy as the current product", () => {
    const { strategy } = fixture();
    const { source_item_coverage, unsupported_strategy_elements, ...oldFields } = strategy;
    expect(source_item_coverage.length + unsupported_strategy_elements.length).toBeGreaterThan(0);
    expect(() =>
      validateCanonicalStrategyBytes(
        Buffer.from(canonicalJson({ ...oldFields, schema_version: 1 }))
      )
    ).toThrow();
  });

  it("projects exact outcome and specification traceability rules into the model contract", () => {
    const contract = strategyDraftPromptContract();
    expect(contract).toContain("repeated links across outcomes are allowed");
    expect(contract).toContain("Ready covers every desired outcome at least once");
    expect(contract).toContain(
      "For not_applicable, emit no outcomes, dependencies, phases, risks, contingencies, or blockers and leave every request_coverage array empty"
    );
    expect(contract).toContain(
      "planning_handoff.planning_ready: false, the strategy must be blocked"
    );
    expect(contract).toContain("objectives and acceptance_criteria");
    expect(contract).toContain("source coverage or one derived-need rationale, never both");
    expect(contract).toContain("at most once in unsupported_strategy_elements");
  });

  it("seals complete forward and backward traceability to the exact Specification", () => {
    const value = fixture();
    expect(
      parseStrategyDraft(value.draftBytes, {
        request: value.request,
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      }).draft
    ).toEqual(value.draft);
    const strategy = validateCanonicalStrategyBytes(value.bytes, value.ref, {
      specification: value.specification,
      specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      strictSourceValidation: true,
    });
    expect(strategy.schema_version).toBe(2);
    expect(strategy.source_item_coverage).toHaveLength(
      value.sourceItems.filter((entry) => entry.required).length
    );
    expect(new Set(strategy.source_item_coverage.map((entry) => entry.source_artifact_id))).toEqual(
      new Set([SPECIFICATION_ARTIFACT_ID])
    );
    expect(strategy.unsupported_strategy_elements).toEqual([]);
    expect(strategy.execution_started).toBe(false);
  });

  it("rejects missing mandatory coverage, fabricated standalone coverage, and uncovered strategy scope", () => {
    const value = fixture();
    const missing = {
      ...value.draft,
      source_item_coverage: value.draft.source_item_coverage.slice(1),
    };
    expect(() =>
      validateStrategyDraft(missing, {
        request: value.request,
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      })
    ).toThrow(StrategyDraftValidationError);

    const uncovered = {
      ...value.draft,
      source_item_coverage: value.draft.source_item_coverage.map((entry) => ({
        ...entry,
        strategy_outcome_indexes: [],
        disposition: "not_applicable" as const,
      })),
    };
    expect(() =>
      validateStrategyDraft(uncovered, {
        request: value.request,
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      })
    ).toThrow(/lacks source coverage or derived-need rationale/u);

    const doubleTraced = {
      ...value.draft,
      unsupported_strategy_elements: [
        {
          strategy_outcome_index: 0,
          statement: "A redundant derived traceability claim.",
          rationale: "This outcome already has source coverage and cannot use both bases.",
        },
      ],
    };
    expect(() =>
      validateStrategyDraft(doubleTraced, {
        request: value.request,
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      })
    ).toThrow(/cannot have both source coverage and a derived-need rationale/u);

    const standaloneRequest = canonicalizePlanRequest({
      goal: value.request.goal,
      constraints: {
        run_constraints: [],
        handoff: {
          consumer: "Planning consumers",
          fitness_target: "planning_input",
          clarification_tolerance: "Clarifying questions are acceptable.",
        },
        schema_version: 1,
        desired_outcomes: value.request.desired_outcomes,
        current_state: value.request.current_state,
        hard_constraints: value.request.hard_constraints,
        non_goals: value.request.non_goals,
        known_uncertainties: value.request.known_uncertainties,
        prior_decisions: value.request.prior_decisions,
      },
      exactInputArtifactIds: [],
    });
    const fabricatedStandalone = {
      ...value.draft,
      request_coverage: { ...value.draft.request_coverage, input_artifact_slots: [] },
    };
    expect(() =>
      validateStrategyDraft(fabricatedStandalone, { request: standaloneRequest })
    ).toThrow(/standalone StrategyDraft cannot fabricate source item coverage/u);
  });

  it("R15 validates optional phase source IDs against the exact Specification index", () => {
    const value = fixture();
    const source = value.sourceItems[0];
    const phase = value.draft.phases[0];
    if (source === undefined || phase === undefined)
      throw new Error("missing phase/source fixture");
    const linked = {
      ...value.draft,
      phases: [{ ...phase, addresses_source_item_ids: [source.source_item_id] }],
    };
    const options = {
      request: value.request,
      specification: value.specification,
      specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
    };
    expect(validateStrategyDraft(linked, options).phases[0]?.addresses_source_item_ids).toEqual([
      source.source_item_id,
    ]);
    expect(() =>
      validateStrategyDraft(
        { ...linked, phases: [{ ...phase, addresses_source_item_ids: ["unknown-source"] }] },
        options
      )
    ).toThrow(/unknown Specification source item/u);
    const sealed = sealStrategy({
      request: value.request,
      draft: linked,
      draftBytes: Buffer.from(
        `${linked.strategy_report}\nSTRATEGY_CORE:${canonicalJson(Object.fromEntries(Object.entries(linked).filter(([key]) => key !== "strategy_report")))}\nSUMMARY:{"confidence":"CERTAIN","complete":true}`
      ),
      requestSha256: planRequestSha256(value.request),
      sourceRequestArtifactId: PLAN_REQUEST_ARTIFACT_ID,
      sourceDraftArtifactId: PLAN_DRAFT_ARTIFACT_ID,
      exactInputArtifactIds: [SPECIFICATION_ARTIFACT_ID],
      specification: value.specification,
      specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
    });
    expect(
      validateCanonicalStrategyBytes(Buffer.from(canonicalJson(sealed)), undefined, {
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
        strictSourceValidation: true,
      }).phases
    ).toEqual(sealed.phases);
  });

  it("keeps a presentation-only phase title out of the stable phase ID and rejects multi-line titles", () => {
    const value = fixture();
    const phase = value.draft.phases[0];
    if (phase === undefined) throw new Error("missing phase fixture");
    const options = {
      request: value.request,
      specification: value.specification,
      specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
    };
    const seal = (draft: typeof value.draft) =>
      sealStrategy({
        request: value.request,
        draft,
        draftBytes: Buffer.from(
          `${draft.strategy_report}\nSTRATEGY_CORE:${canonicalJson(Object.fromEntries(Object.entries(draft).filter(([key]) => key !== "strategy_report")))}\nSUMMARY:{"confidence":"CERTAIN","complete":true}`
        ),
        requestSha256: planRequestSha256(value.request),
        sourceRequestArtifactId: PLAN_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: PLAN_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [SPECIFICATION_ARTIFACT_ID],
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      });
    const { title: _omitted, ...untitledPhase } = { ...phase, title: undefined };
    const untitled = { ...value.draft, phases: [untitledPhase] };
    const titled = { ...value.draft, phases: [{ ...phase, title: "Probe readiness" }] };
    const plain = seal(untitled);
    const named = seal(titled);
    expect(named.phases[0]?.title).toBe("Probe readiness");
    expect(named.phases[0]?.phase_id).toBe(plain.phases[0]?.phase_id);
    expect(
      validateCanonicalStrategyBytes(Buffer.from(canonicalJson(named)), undefined, {
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
        strictSourceValidation: true,
      }).phases[0]?.title
    ).toBe("Probe readiness");
    expect(() =>
      validateStrategyDraft(
        { ...value.draft, phases: [{ ...phase, title: "Two\nlines" }] },
        options
      )
    ).toThrow(/title/u);
    expect(() =>
      validateStrategyDraft(
        { ...value.draft, phases: [{ ...phase, title: "x".repeat(97) }] },
        options
      )
    ).toThrow(/title/u);
  });

  it("R15 rejects phase projected-ID collisions after normalizing exact source-ID sets", () => {
    const value = fixture();
    const phase = value.draft.phases[0];
    const sources = value.sourceItems.slice(0, 2).map((item) => item.source_item_id);
    if (phase === undefined || sources.length !== 2) throw new Error("phase/source fixture absent");
    const candidate = {
      ...value.draft,
      phases: [
        { ...phase, addresses_source_item_ids: sources },
        { ...phase, addresses_source_item_ids: [...sources].reverse() },
      ],
    };
    expect(() =>
      validateStrategyDraft(candidate, {
        request: value.request,
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
      })
    ).toThrow("strategy phases[1] duplicates projected ID of phases[0]");
  });

  it("rejects product tampering, wrong source identity, and a stale specification binding", () => {
    const value = fixture();
    const wrongSource = structuredClone(value.strategy);
    const firstCoverage = wrongSource.source_item_coverage[0];
    if (firstCoverage === undefined) throw new Error("V2 fixture has no source coverage");
    firstCoverage.source_artifact_id = `art_${"9".repeat(64)}`;
    expect(() =>
      validateStrategy(wrongSource, {
        specification: value.specification,
        specificationArtifactId: SPECIFICATION_ARTIFACT_ID,
        strictSourceValidation: true,
      })
    ).toThrow();

    expect(() =>
      sealStrategy({
        request: value.request,
        draft: value.draft,
        draftBytes: value.draftBytes,
        requestSha256: planRequestSha256(value.request),
        sourceRequestArtifactId: PLAN_REQUEST_ARTIFACT_ID,
        sourceDraftArtifactId: PLAN_DRAFT_ARTIFACT_ID,
        exactInputArtifactIds: [SPECIFICATION_ARTIFACT_ID],
        specification: value.specification,
        specificationArtifactId: `art_${"8".repeat(64)}`,
      })
    ).toThrow(/exact admitted source artifact/u);

    const noncanonical = Buffer.from(`${canonicalJson(value.strategy)}\n`, "utf8");
    expect(() => validateCanonicalStrategyBytes(noncanonical)).toThrow(/not canonical JSON/u);
  });
});
