import { SkillSchemaValidationError } from "../dist/skill-contracts/common.js";
import { describe, expect, it } from "vitest";

import {
  StrategyDraftValidationError,
  canonicalJson,
  canonicalizePlanRequest,
  parseStrategyDraft,
  planRequestItemIds,
  planRequestSha256,
  sealStrategy,
  sha256,
  stablePlanId,
  validateCanonicalStrategyBytes,
  validatePlanRequest,
  validateStrategy,
  validateStrategyDraft,
  type PlanRequestConstraints,
  type StrategyCore,
  type StrategyDraft,
} from "../dist/index.js";

const ARTIFACT_A = `art_${"a".repeat(64)}`;
const ARTIFACT_B = `art_${"b".repeat(64)}`;
const ARTIFACT_C = `art_${"c".repeat(64)}`;
const ARTIFACT_D = `art_${"f".repeat(64)}`;
const ARTIFACT_E = `art_${"e".repeat(64)}`;
const REQUEST_ARTIFACT = `art_${"c".repeat(64)}`;
const DRAFT_ARTIFACT = `art_${"d".repeat(64)}`;

function constraints(): PlanRequestConstraints {
  return {
    run_constraints: [],
    handoff: {
      consumer: "Planning consumers",
      fitness_target: "planning_input",
      clarification_tolerance: "Clarifying questions are acceptable.",
    },
    schema_version: 1,
    desired_outcomes: ["A safe migration is ready.", "Rollback remains possible."],
    current_state: {
      status: "provided",
      facts: ["The old service is active.", "A staging environment exists."],
    },
    hard_constraints: ["Do not interrupt production."],
    non_goals: ["Do not redesign unrelated services."],
    known_uncertainties: [{ statement: "Peak traffic timing is uncertain.", material: true }],
    prior_decisions: [
      {
        statement: "Use the existing deployment platform.",
        binding_effect: "The strategy must remain on that platform.",
      },
    ],
  };
}

function request(inputIds: readonly string[] = []) {
  return canonicalizePlanRequest({
    goal: "Form a migration strategy without executing it.",
    constraints: constraints(),
    exactInputArtifactIds: inputIds,
  });
}

function coverage(inputCount = 0) {
  return {
    run_constraint_indexes: [],
    current_state_fact_indexes: [1, 0],
    input_artifact_slots: Array.from({ length: inputCount }, (_, index) => inputCount - index - 1),
    hard_constraint_indexes: [0],
    non_goal_indexes: [0],
    uncertainty_indexes: [0],
    prior_decision_indexes: [0],
    blocked_desired_outcome_indexes: [],
  };
}

function readyCore(inputCount = 0): StrategyCore {
  return {
    schema_version: 2,
    source_item_coverage: [],
    unsupported_strategy_elements: [],
    disposition: "ready",
    applicability_reason: "The goal is planning work with sufficient supplied context.",
    outcomes: [
      {
        statement: "Migration readiness is established.",
        desired_outcome_indexes: [0],
        success_signal: "The migration readiness criteria are demonstrably met.",
      },
      {
        statement: "Rollback remains viable.",
        desired_outcome_indexes: [1],
        success_signal: "A validated rollback path remains available.",
      },
    ],
    dependencies: [{ from_outcome_index: 0, to_outcome_index: 1, kind: "informational" }],
    phases: [
      {
        statement: "Establish bounded readiness.",
        outcome_indexes: [0, 1],
        depends_on_phase_indexes: [],
        exit_gate: "Readiness evidence is reviewable.",
        retires_risk_indexes: [],
      },
    ],
    risks: [],
    contingencies: [],
    request_coverage: coverage(inputCount),
    blockers: [],
    confidence: "PROBABLE",
  };
}

function outcomeAt(core: StrategyCore, index: number): StrategyCore["outcomes"][number] {
  const outcome = core.outcomes[index];
  if (outcome === undefined) throw new Error(`strategy outcome ${index} is absent`);
  return outcome;
}

function blockedCore(inputCount = 0): StrategyCore {
  const ready = readyCore(inputCount);
  return {
    ...ready,
    disposition: "blocked",
    outcomes: [outcomeAt(ready, 0)],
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
      ...coverage(inputCount),
      blocked_desired_outcome_indexes: [1],
    },
    blockers: ["Rollback validation cannot proceed without the missing access."],
    confidence: "POSSIBLE",
  };
}

function notApplicableCore(): StrategyCore {
  return {
    schema_version: 2,
    source_item_coverage: [],
    unsupported_strategy_elements: [],
    disposition: "not_applicable",
    applicability_reason: "The request is already achieved and needs no strategy.",
    outcomes: [],
    dependencies: [],
    phases: [],
    risks: [],
    contingencies: [],
    request_coverage: {
      run_constraint_indexes: [],
      current_state_fact_indexes: [],
      input_artifact_slots: [],
      hard_constraint_indexes: [],
      non_goal_indexes: [],
      uncertainty_indexes: [],
      prior_decision_indexes: [],
      blocked_desired_outcome_indexes: [],
    },
    blockers: [],
    confidence: "CERTAIN",
  };
}

function persisted(core: StrategyCore, report = "A bounded strategy report."): string {
  return `${report}\nSTRATEGY_CORE:${JSON.stringify(core)}\nSUMMARY:${JSON.stringify({ complete: true, confidence: core.confidence })}`;
}

function draft(core: StrategyCore, report = "A bounded strategy report."): StrategyDraft {
  return { strategy_report: report, ...core };
}

describe("PlanRequest, StrategyDraft, and Strategy", () => {
  it("R14 admits six outcomes for two desired outcomes and rejects omission or blocked overlap", () => {
    const base = readyCore();
    const expanded = {
      ...base,
      outcomes: Array.from({ length: 6 }, (_, index) => ({
        statement: `Readiness dimension ${index}.`,
        desired_outcome_indexes: [index % 2],
        success_signal: `Dimension ${index} is observable.`,
      })),
      phases: [
        {
          statement: "Establish six dimensions.",
          outcome_indexes: [0, 1, 2, 3, 4, 5],
          depends_on_phase_indexes: [],
          exit_gate: "All dimensions are reviewable.",
          retires_risk_indexes: [],
        },
      ],
    };
    expect(validateStrategyDraft(draft(expanded), { request: request() }).outcomes).toHaveLength(6);
    expect(() =>
      validateStrategyDraft(
        draft({
          ...expanded,
          outcomes: expanded.outcomes.map((outcome) => ({
            ...outcome,
            desired_outcome_indexes: [0],
          })),
        }),
        { request: request() }
      )
    ).toThrow(/cover each desired outcome at least once/u);
    const blocked: StrategyCore = {
      ...expanded,
      disposition: "blocked",
      outcomes: expanded.outcomes.map((outcome) => ({ ...outcome, desired_outcome_indexes: [0] })),
      blockers: ["Second desired outcome is blocked."],
      request_coverage: { ...expanded.request_coverage, blocked_desired_outcome_indexes: [1] },
    };
    expect(validateStrategyDraft(draft(blocked), { request: request() }).outcomes).toHaveLength(6);
    expect(() =>
      validateStrategyDraft(
        draft({
          ...blocked,
          request_coverage: {
            ...blocked.request_coverage,
            blocked_desired_outcome_indexes: [0, 1],
          },
        }),
        { request: request() }
      )
    ).toThrow(/disjoint/u);
    expect(() =>
      validateStrategyDraft(
        draft({
          ...blocked,
          request_coverage: { ...blocked.request_coverage, blocked_desired_outcome_indexes: [0] },
        }),
        { request: request() }
      )
    ).toThrow(/disjoint/u);
    expect(
      validateStrategyDraft(draft(notApplicableCore()), { request: request() }).outcomes
    ).toEqual([]);
  });

  it("R15 seals five phased gates with stable IDs and refuses cycles, gaps, bad indexes and task fields", () => {
    const base = readyCore();
    const phased: StrategyCore = {
      ...base,
      phases: Array.from({ length: 5 }, (_, index) => ({
        statement: `Retire uncertainty ${index}.`,
        outcome_indexes: [index % 2],
        depends_on_phase_indexes: index === 0 ? [] : [index - 1],
        exit_gate: `Observation ${index} is recorded.`,
        retires_risk_indexes: [0],
      })),
      risks: [{ statement: "Readiness may be unsupported.", affected_outcome_indexes: [0, 1] }],
      contingencies: [
        {
          trigger: "Readiness observations fail.",
          response: "Keep the transition blocked.",
          risk_indexes: [0],
        },
      ],
    };
    const seal = (candidate: StrategyCore) =>
      sealStrategy({
        request: request(),
        draft: draft(candidate),
        draftBytes: Buffer.from(persisted(candidate)),
        requestSha256: planRequestSha256(request()),
        sourceRequestArtifactId: REQUEST_ARTIFACT,
        sourceDraftArtifactId: DRAFT_ARTIFACT,
        exactInputArtifactIds: [],
      });
    const product = seal(phased);
    expect(product.phases).toHaveLength(5);
    expect(validateCanonicalStrategyBytes(Buffer.from(canonicalJson(product)))).toEqual(product);
    const reversed: StrategyCore = {
      ...phased,
      phases: [...phased.phases].reverse().map((phase) => ({
        ...phase,
        depends_on_phase_indexes: phase.depends_on_phase_indexes.map((index) => 4 - index),
      })),
    };
    expect(seal(reversed).phases).toEqual(product.phases);
    expect(seal(reversed).risks).toEqual(product.risks);
    expect(seal(reversed).contingencies).toEqual(product.contingencies);
    const variants = [
      {
        ...phased,
        phases: phased.phases.map((phase, index) =>
          index === 0 ? { ...phase, depends_on_phase_indexes: [4] } : phase
        ),
      },
      { ...phased, phases: phased.phases.map((phase) => ({ ...phase, outcome_indexes: [0] })) },
      { ...phased, phases: [] },
      {
        ...phased,
        phases: phased.phases.map((phase) => ({ ...phase, retires_risk_indexes: [1] })),
      },
      { ...phased, contingencies: [{ trigger: "Fails.", response: "Block.", risk_indexes: [1] }] },
      { ...phased, risks: [{ statement: "Unknown.", affected_outcome_indexes: [2] }] },
      {
        ...phased,
        phases: phased.phases.map((phase) => ({ ...phase, depends_on_phase_indexes: [5] })),
      },
      { ...phased, phases: phased.phases.map((phase) => ({ ...phase, outcome_indexes: [2] })) },
      { ...phased, phases: phased.phases.map((phase) => ({ ...phase, assignee: "executor" })) },
      {
        ...phased,
        // Phase statements allow 2,048 UTF-8 bytes; "é" is two bytes.
        phases: phased.phases.map((phase) => ({ ...phase, statement: "é".repeat(1_025) })),
      },
      { ...notApplicableCore(), phases: phased.phases },
    ];
    const longest = {
      ...phased,
      phases: phased.phases.map((phase) => ({ ...phase, statement: "é".repeat(1_024) })),
    };
    expect(() => validateStrategyDraft(draft(longest), { request: request() })).not.toThrow();
    for (const candidate of variants)
      expect(() => validateStrategyDraft(draft(candidate), { request: request() })).toThrow(
        StrategyDraftValidationError
      );
    expect(
      validateStrategyDraft(draft({ ...blockedCore(), phases: [] }), { request: request() }).phases
    ).toEqual([]);
    const { phases, ...obsolete } = product;
    expect(phases).toHaveLength(5);
    expect(() => validateStrategy(obsolete)).toThrow(SkillSchemaValidationError);
    const altered = structuredClone(product);
    const phase = altered.phases[0];
    if (phase === undefined) throw new Error("missing test phase");
    phase.exit_gate = "Unbound replacement gate.";
    expect(() => validateStrategy(altered)).toThrow(/stable IDs/u);
  });

  it.each(["phases", "risks", "contingencies"] as const)(
    "R15 rejects exact and normalized projected-ID duplicates in %s before sealing",
    (collection) => {
      for (const reorder of [false, true]) {
        const candidate = { ...readyCore() };
        const risk = { statement: "Readiness may fail.", affected_outcome_indexes: [0, 1] };
        candidate.risks = [risk, { ...risk, statement: "Rollback may fail." }];
        const phase = {
          statement: "Establish bounded readiness.",
          outcome_indexes: [0, 1],
          depends_on_phase_indexes: [0, 1],
          exit_gate: "Readiness is observable.",
          retires_risk_indexes: [0, 1],
          addresses_source_item_ids: [],
        };
        candidate.phases = [
          { ...phase, statement: "First prerequisite.", depends_on_phase_indexes: [] },
          { ...phase, statement: "Second prerequisite.", depends_on_phase_indexes: [] },
          phase,
        ];
        const contingency = {
          trigger: "Readiness fails.",
          response: "Block.",
          risk_indexes: [0, 1],
        };
        candidate.contingencies = [contingency];
        if (collection === "risks")
          candidate.risks.push({ ...risk, affected_outcome_indexes: reorder ? [1, 0] : [0, 1] });
        if (collection === "phases")
          candidate.phases.push({
            ...phase,
            outcome_indexes: reorder ? [1, 0] : [0, 1],
            depends_on_phase_indexes: reorder ? [1, 0] : [0, 1],
            retires_risk_indexes: reorder ? [1, 0] : [0, 1],
          });
        if (collection === "contingencies")
          candidate.contingencies.push({ ...contingency, risk_indexes: reorder ? [1, 0] : [0, 1] });
        const check = (operation: () => unknown) => {
          expect(operation).toThrow(StrategyDraftValidationError);
          try {
            operation();
          } catch (error) {
            if (!(error instanceof StrategyDraftValidationError)) throw error;
            expect(error.failureClass).toBe("SEMANTIC_INVALID");
            expect(error.issues).toEqual([
              `strategy ${collection}[${candidate[collection].length - 1}] duplicates projected ID of ${collection}[${collection === "phases" ? 2 : 0}]`,
            ]);
          }
        };
        check(() => validateStrategyDraft(draft(candidate), { request: request() }));
        check(() => parseStrategyDraft(Buffer.from(persisted(candidate)), { request: request() }));
        check(() =>
          sealStrategy({
            request: request(),
            draft: draft(candidate),
            draftBytes: Buffer.from(persisted(candidate)),
            requestSha256: planRequestSha256(request()),
            sourceRequestArtifactId: REQUEST_ARTIFACT,
            sourceDraftArtifactId: DRAFT_ARTIFACT,
            exactInputArtifactIds: [],
          })
        );
      }
    }
  );

  it("R15 preserves distinct phase graph nodes with equal prose but different dependencies", () => {
    const candidate = { ...readyCore() };
    const phase = candidate.phases[0];
    if (phase === undefined) throw new Error("phase absent");
    candidate.phases = [phase, { ...phase, depends_on_phase_indexes: [0] }];
    const product = sealStrategy({
      request: request(),
      draft: draft(candidate),
      draftBytes: Buffer.from(persisted(candidate)),
      requestSha256: planRequestSha256(request()),
      sourceRequestArtifactId: REQUEST_ARTIFACT,
      sourceDraftArtifactId: DRAFT_ARTIFACT,
      exactInputArtifactIds: [],
    });
    expect(product.phases).toHaveLength(2);
    expect(new Set(product.phases.map((entry) => entry.phase_id)).size).toBe(2);
    expect(validateCanonicalStrategyBytes(Buffer.from(canonicalJson(product)))).toEqual(product);
  });

  it("R01/R07/R19 seals exact conduct coverage and unchanged handoff, refusing missing required product fields", () => {
    const native = constraints();
    const request = canonicalizePlanRequest({
      goal: "Plan safely.",
      constraints: { ...native, run_constraints: ["Use assigned evidence only."] },
      exactInputArtifactIds: [],
    });
    const core = readyCore();
    core.request_coverage.run_constraint_indexes.push(0);
    const draft = { ...core, strategy_report: "A bounded strategy report." };
    const product = sealStrategy({
      request,
      draft,
      draftBytes: Buffer.from(persisted(core)),
      requestSha256: planRequestSha256(request),
      sourceRequestArtifactId: REQUEST_ARTIFACT,
      sourceDraftArtifactId: DRAFT_ARTIFACT,
      exactInputArtifactIds: [],
    });
    expect(product.handoff).toEqual(request.handoff);
    expect(product.request_coverage.run_constraint_ids).toEqual(
      planRequestItemIds(request).run_constraint_ids
    );
    const { handoff, ...missing } = product;
    expect(() => validateStrategy(missing)).toThrow(SkillSchemaValidationError);
    expect(() =>
      validateStrategy({ ...product, handoff: { ...handoff, consumer: "Changed" } })
    ).toThrow(SkillSchemaValidationError);
    for (const indexes of [[], [1], [0, 0]]) {
      expect(() =>
        validateStrategyDraft(
          {
            ...draft,
            request_coverage: { ...draft.request_coverage, run_constraint_indexes: indexes },
          },
          { request }
        )
      ).toThrow(StrategyDraftValidationError);
    }
    for (const invalid of [undefined, { ...handoff, fitness_target: "unknown" }]) {
      expect(() =>
        canonicalizePlanRequest({
          goal: "Plan safely.",
          constraints: { ...native, handoff: invalid },
          exactInputArtifactIds: [],
        })
      ).toThrow(SkillSchemaValidationError);
    }
    expect(() =>
      validateStrategyDraft(
        {
          ...notApplicableCore(),
          strategy_report: "No strategy applies.",
          request_coverage: {
            ...notApplicableCore().request_coverage,
            run_constraint_indexes: [0],
          },
        },
        { request }
      )
    ).toThrow(StrategyDraftValidationError);
  });
  it("derives stable request and item IDs from canonical values and exact sorted inputs", () => {
    const value = request([ARTIFACT_B, ARTIFACT_A]);
    expect(value.input_artifact_ids).toEqual([ARTIFACT_A, ARTIFACT_B]);
    const { request_id: ignored, ...seed } = value;
    void ignored;
    expect(value.request_id).toBe(stablePlanId("plan-request", seed));
    expect(value.request_id).toBe(`plan-request-${sha256(canonicalJson(seed))}`);
    const ids = planRequestItemIds(value);
    expect(ids.desired_outcome_ids[0]).toBe(
      stablePlanId("desired-outcome", value.desired_outcomes[0])
    );
    expect(ids.current_state_fact_ids[0]).toBe(
      stablePlanId(
        "current-state-fact",
        value.current_state.status === "provided" ? value.current_state.facts[0] : ""
      )
    );
    expect(planRequestSha256(value)).toBe(sha256(canonicalJson(value)));
  });

  it("accepts four exact inputs and rejects unknown fields, duplicates, and a fifth input", () => {
    expect(() =>
      canonicalizePlanRequest({
        goal: "Plan safely.",
        constraints: { ...constraints(), unexpected: true },
        exactInputArtifactIds: [],
      })
    ).toThrow();
    expect(() =>
      canonicalizePlanRequest({
        goal: "Plan safely.",
        constraints: {
          ...constraints(),
          desired_outcomes: ["same", "same"],
        },
        exactInputArtifactIds: [],
      })
    ).toThrow(/unique/u);
    expect(request([ARTIFACT_C, ARTIFACT_A, ARTIFACT_B]).input_artifact_ids).toEqual([
      ARTIFACT_A,
      ARTIFACT_B,
      ARTIFACT_C,
    ]);
    expect(
      request([ARTIFACT_A, ARTIFACT_B, ARTIFACT_C, ARTIFACT_D]).input_artifact_ids
    ).toHaveLength(4);
    expect(() => request([ARTIFACT_A, ARTIFACT_B, ARTIFACT_C, ARTIFACT_D, ARTIFACT_E])).toThrow(
      /at most 4 exact inputs/u
    );
    const valid = request();
    expect(() => validatePlanRequest({ ...valid, request_id: "plan-request-wrong" })).toThrow(
      /request_id/u
    );
  });

  it.each([
    ["ready", readyCore()] as const,
    ["blocked", blockedCore()] as const,
    ["not_applicable", notApplicableCore()] as const,
  ])("accepts the complete %s semantic disposition", (_name, core) => {
    expect(validateStrategyDraft(draft(core), { request: request() })).toEqual(draft(core));
    const parsed = parseStrategyDraft(Buffer.from(persisted(core), "utf8"), {
      request: request(),
    });
    expect(parsed.draft).toEqual(draft(core));
    expect(parsed.summary).toEqual({ complete: true, confidence: core.confidence });
  });

  it("accepts arbitrary JSON key order, legal whitespace, and reordered set arrays", () => {
    const canonicalCore = readyCore(2);
    const flexible: StrategyCore = {
      confidence: canonicalCore.confidence,
      blockers: canonicalCore.blockers,
      request_coverage: {
        ...canonicalCore.request_coverage,
        current_state_fact_indexes: [0, 1],
        input_artifact_slots: [0, 1],
      },
      dependencies: canonicalCore.dependencies,
      phases: canonicalCore.phases,
      risks: canonicalCore.risks,
      contingencies: canonicalCore.contingencies,
      outcomes: canonicalCore.outcomes.map((outcome) => ({
        ...outcome,
        desired_outcome_indexes: [...outcome.desired_outcome_indexes].reverse(),
      })),
      applicability_reason: canonicalCore.applicability_reason,
      disposition: canonicalCore.disposition,
      schema_version: 2,
      source_item_coverage: [],
      unsupported_strategy_elements: [],
    };
    const report =
      "Exact report bytes are preserved.\n\nAssumptions and contingencies remain explicit.";
    const output = `${report}\nSTRATEGY_CORE: ${JSON.stringify(flexible, null, 0)} \nSUMMARY: { "complete": true, "confidence": "PROBABLE" }`;
    const parsed = parseStrategyDraft(Buffer.from(output, "utf8"), {
      request: request([ARTIFACT_B, ARTIFACT_A]),
    });
    expect(parsed.draft.strategy_report).toBe(report);
    expect(parsed.draft.request_coverage.current_state_fact_indexes).toEqual([0, 1]);
    expect(parsed.draft.request_coverage.input_artifact_slots).toEqual([0, 1]);
  });

  it("rejects a stale draft after a material request mutation and admits the matching draft", () => {
    const originalConstraints = constraints();
    const mutatedRequest = canonicalizePlanRequest({
      goal: "Form a migration strategy without executing it.",
      constraints: {
        ...originalConstraints,
        non_goals: [...originalConstraints.non_goals, "Do not change the data retention policy."],
      },
      exactInputArtifactIds: [],
    });
    const stale = draft(readyCore());
    expect(() => validateStrategyDraft(stale, { request: mutatedRequest })).toThrow(
      StrategyDraftValidationError
    );
    const matching: StrategyDraft = {
      ...stale,
      request_coverage: {
        ...stale.request_coverage,
        non_goal_indexes: [0, 1],
      },
    };
    expect(validateStrategyDraft(matching, { request: mutatedRequest })).toEqual(matching);
  });

  it("collects independent semantic defects and rejects graph, disposition, and coverage mutations", () => {
    const malformed: StrategyCore = {
      ...readyCore(),
      outcomes: [
        { ...outcomeAt(readyCore(), 0), desired_outcome_indexes: [9] },
        outcomeAt(readyCore(), 1),
      ],
      dependencies: [
        { from_outcome_index: 0, to_outcome_index: 1, kind: "causal" },
        { from_outcome_index: 1, to_outcome_index: 0, kind: "causal" },
        { from_outcome_index: 4, to_outcome_index: 0, kind: "temporal" },
      ],
      request_coverage: {
        ...coverage(),
        hard_constraint_indexes: [],
      },
      blockers: ["A blocker is incompatible with ready."],
    };
    try {
      validateStrategyDraft(draft(malformed), { request: request() });
      throw new Error("malformed strategy unexpectedly validated");
    } catch (error) {
      expect(error).toBeInstanceOf(StrategyDraftValidationError);
      if (!(error instanceof StrategyDraftValidationError)) throw error;
      expect(error.failureClass).toBe("SEMANTIC_INVALID");
      expect(error.issues.join(" ")).toMatch(/out-of-range/u);
      expect(error.issues.join(" ")).toMatch(/acyclic/u);
      expect(error.issues.join(" ")).toMatch(/blockers/u);
      expect(error.issues.join(" ")).toMatch(/coverage/u);
    }
    expect(() =>
      validateStrategyDraft(
        {
          strategy_report: "Strategy report.",
          ...blockedCore(),
          request_coverage: {
            ...blockedCore().request_coverage,
            blocked_desired_outcome_indexes: [],
          },
        },
        { request: request() }
      )
    ).toThrow(/blocked desired outcome/u);
    expect(() =>
      validateStrategyDraft(
        {
          strategy_report: "Strategy report.",
          ...notApplicableCore(),
          outcomes: readyCore().outcomes,
        },
        { request: request() }
      )
    ).toThrow(/not_applicable/u);
  });

  it("rejects framing, JSON, schema, confidence, and byte-boundary defects", () => {
    const core = readyCore();
    const vectors = [
      `ordinary prose\nSUMMARY:{"confidence":"PROBABLE","complete":true}`,
      `ordinary prose\nSTRATEGY_CORE:{bad}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`,
      `ordinary prose\nSTRATEGY_CORE:${JSON.stringify({ ...core, task_graph: [] })}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`,
      `ordinary prose\nSTRATEGY_CORE:${JSON.stringify(core)}\nSUMMARY:{"confidence":"CERTAIN","complete":true}`,
      `ordinary prose\r\nSTRATEGY_CORE:${JSON.stringify(core)}\nSUMMARY:{"confidence":"PROBABLE","complete":true}`,
      `ordinary prose\nSTRATEGY_CORE:${JSON.stringify(core)}\nSUMMARY:{"confidence":"PROBABLE","complete":true}\ntrailing`,
    ];
    for (const value of vectors) {
      expect(() => parseStrategyDraft(Buffer.from(value, "utf8"), { request: request() })).toThrow(
        StrategyDraftValidationError
      );
    }
  });

  it("seals stable semantic IDs while preserving exact lineage and rejects every product tamper", () => {
    const requestValue = request([ARTIFACT_B, ARTIFACT_A]);
    const raw = persisted(readyCore(2), "The exact strategy report is retained.");
    const parsed = parseStrategyDraft(Buffer.from(raw), { request: requestValue });
    const strategy = sealStrategy({
      request: requestValue,
      draft: parsed.draft,
      draftBytes: Buffer.from(raw),
      requestSha256: planRequestSha256(requestValue),
      sourceRequestArtifactId: REQUEST_ARTIFACT,
      sourceDraftArtifactId: DRAFT_ARTIFACT,
      exactInputArtifactIds: [ARTIFACT_B, ARTIFACT_A],
    });
    const alternateLineage = sealStrategy({
      request: requestValue,
      draft: parsed.draft,
      draftBytes: Buffer.from(raw),
      requestSha256: planRequestSha256(requestValue),
      sourceRequestArtifactId: `art_${"e".repeat(64)}`,
      sourceDraftArtifactId: `art_${"f".repeat(64)}`,
      exactInputArtifactIds: [ARTIFACT_A, ARTIFACT_B],
    });
    expect(strategy.strategy_id).toBe(alternateLineage.strategy_id);
    expect(strategy.source_lineage).not.toEqual(alternateLineage.source_lineage);
    expect(strategy.execution_started).toBe(false);
    expect(strategy.strategy_report).toBe("The exact strategy report is retained.");
    expect(validateStrategy(strategy)).toEqual(strategy);
    expect(validateCanonicalStrategyBytes(Buffer.from(canonicalJson(strategy)))).toEqual(strategy);

    const mutations: unknown[] = [
      { ...strategy, strategy_id: stablePlanId("strategy", "drift") },
      { ...strategy, request_sha256: "0".repeat(64) },
      { ...strategy, execution_started: true },
      { ...strategy, task_graph: [] },
      {
        ...strategy,
        outcomes: strategy.outcomes.map((outcome, index) =>
          index === 0
            ? { ...outcome, outcome_id: stablePlanId("strategy-outcome", "drift") }
            : outcome
        ),
      },
      {
        ...strategy,
        source_lineage: { ...strategy.source_lineage, draft_sha256: "0".repeat(64) },
      },
    ];
    for (const mutation of mutations) expect(() => validateStrategy(mutation)).toThrow();
    expect(() =>
      validateCanonicalStrategyBytes(Buffer.from(`${canonicalJson(strategy)}\n`, "utf8"))
    ).toThrow(/canonical/u);
  });
});
