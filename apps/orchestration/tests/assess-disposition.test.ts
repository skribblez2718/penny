import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  OrchestrationService,
  UNKNOWN_EFFECT_LIMITATION,
  assessmentDraftPromptContract,
  assessmentRequestConstraints,
  assessmentRequestSha256,
  canonicalJson,
  canonicalizeAssessmentRequest,
  initializePennyState,
  sha256,
  validateAssessmentDraft,
  validateCanonicalAssessmentBytes,
  type AssessmentDraft,
  type AssessmentRequest,
} from "../dist/index.js";

// Pin the public wire literal independently of the implementation's constant.
const VERSION = "penny.assessment-disposition.v2";
const QUALIFIED = "meets_requirements_with_major_advisory_gaps";
const PROJECT_ROOT = path.resolve(import.meta.dirname, "../../..");
const STAGE = 'SUMMARY:{"confidence":"PROBABLE","complete":true}';
const LEGACY_REQUEST: AssessmentRequest = {
  schema_version: 1,
  assessment_purpose: "Assess the complete public notice for readers planning to attend.",
  target: "Doors at 18:00; talk at 18:30.",
  criteria: [
    { statement: "Both times are explicit.", importance: "required" },
    { statement: "Venue capacity is stated.", importance: "advisory" },
  ],
  supplied_evidence: [
    { statement: "The complete notice lists both times and gives no venue capacity." },
  ],
  non_goals: [{ statement: "Do not rewrite or send the notice." }],
  hard_constraints: [],
  known_uncertainties: [],
};
const MIXED_REQUEST: AssessmentRequest = { ...LEGACY_REQUEST, disposition_semantics: VERSION };
const REQUIRED_REQUEST: AssessmentRequest = {
  ...MIXED_REQUEST,
  criteria: MIXED_REQUEST.criteria.map((criterion) => ({ ...criterion, importance: "required" })),
};
const ADVISORY_REQUEST: AssessmentRequest = {
  ...MIXED_REQUEST,
  criteria: MIXED_REQUEST.criteria.map((criterion) => ({ ...criterion, importance: "advisory" })),
};
const MAJOR_GAP = {
  statement: "The complete notice omits venue capacity, so readers cannot plan around that limit.",
  severity: "major",
  criterion_indexes: [1],
  evidence_indexes: [0],
} as const;
const QUALIFIED_SUMMARY =
  "The notice meets the required timing criterion. Major advisory gap: it omits venue capacity.";
const ADVISORY_SUMMARY =
  "No criteria were required. The notice gives both times but omits venue capacity, a major advisory gap.";
const UNKNOWN_SUMMARY =
  "No criteria were required. The supplied notice cannot establish either actual attendance or actual venue capacity.";

const QUALIFIED_DRAFT = {
  schema_version: 2,
  disposition_semantics: VERSION,
  disposition: QUALIFIED,
  criterion_outcomes: [
    {
      criterion_index: 0,
      verdict: "met",
      rationale: "Both distinct times appear in the complete notice.",
      supporting_evidence_indexes: [0],
      contradicting_evidence_indexes: [],
    },
    {
      criterion_index: 1,
      verdict: "not_met",
      rationale: "The complete notice omits capacity; actual capacity is not at issue.",
      supporting_evidence_indexes: [],
      contradicting_evidence_indexes: [0],
    },
  ],
  summary: QUALIFIED_SUMMARY,
  strengths: [
    { statement: "Both times are explicit.", criterion_indexes: [0], evidence_indexes: [0] },
  ],
  gaps: [{ ...MAJOR_GAP, criterion_indexes: [1], evidence_indexes: [0] }],
  improvement_suggestions: [{ suggestion: "Consider stating capacity.", criterion_indexes: [1] }],
  assumptions: [],
  uncertainties: [],
  request_coverage: {
    assessment_purpose_covered: true,
    target_statement_indexes: [0],
    criterion_indexes: [0, 1],
    supplied_evidence_indexes: [0],
    hard_constraint_indexes: [],
    non_goal_indexes: [0],
    known_uncertainty_indexes: [],
  },
  confidence: "PROBABLE",
} satisfies AssessmentDraft;

const ADVISORY_DRAFT: AssessmentDraft = {
  ...QUALIFIED_DRAFT,
  disposition: "advisory_only",
  summary: ADVISORY_SUMMARY,
};
const UNKNOWN_REQUEST: AssessmentRequest = {
  ...ADVISORY_REQUEST,
  criteria: [
    { statement: "Attendance was above 100.", importance: "advisory" },
    { statement: "Actual venue capacity is above 150.", importance: "advisory" },
  ],
};
const UNKNOWN_DRAFT: AssessmentDraft = {
  ...ADVISORY_DRAFT,
  disposition: "inconclusive",
  summary: UNKNOWN_SUMMARY,
  criterion_outcomes: UNKNOWN_REQUEST.criteria.map((_, criterion_index) => ({
    criterion_index,
    verdict: "not_assessable",
    rationale: "The supplied notice does not establish the actual value.",
    supporting_evidence_indexes: [],
    contradicting_evidence_indexes: [],
  })),
  strengths: [],
  gaps: [],
  improvement_suggestions: [],
  uncertainties: ["Neither attendance nor actual venue capacity is known from the notice."],
};

function withVerdicts(
  first: AssessmentDraft["criterion_outcomes"][number]["verdict"],
  second: AssessmentDraft["criterion_outcomes"][number]["verdict"]
) {
  return [first, second].map((verdict, criterion_index) => ({
    criterion_index,
    verdict,
    rationale: "Release-matrix outcome.",
    supporting_evidence_indexes: [],
    contradicting_evidence_indexes: [],
  }));
}

const LEGACY_UNMARKED = {
  ...QUALIFIED_DRAFT,
  disposition: "meets" as const,
  gaps: [],
  criterion_outcomes: withVerdicts("met", "met"),
};
const { disposition_semantics: _selector, ...LEGACY_DRAFT } = LEGACY_UNMARKED;
const LEGACY_CLEAN_REQUEST: AssessmentRequest = {
  ...LEGACY_REQUEST,
  target: "Doors at 18:00; talk at 18:30. Capacity: 150.",
  supplied_evidence: [{ statement: "The complete notice lists both times and a capacity of 150." }],
};

// All candidates keep the same facts; only the category is varied.
const LABELS = [
  "meets",
  "partially_meets",
  "does_not_meet",
  "inconclusive",
  "not_applicable",
  QUALIFIED,
  "advisory_only",
] as const;

describe("Assess disposition release matrix", () => {
  it.each([
    {
      name: "required met, no major gap",
      request: MIXED_REQUEST,
      draft: LEGACY_UNMARKED,
      allowed: ["meets"],
    },
    {
      name: "required met, major advisory gap",
      request: MIXED_REQUEST,
      draft: QUALIFIED_DRAFT,
      allowed: [QUALIFIED],
    },
    {
      name: "major mixed-link gap blocks success",
      request: MIXED_REQUEST,
      draft: { ...QUALIFIED_DRAFT, gaps: [{ ...MAJOR_GAP, criterion_indexes: [0, 1] }] },
      allowed: [],
    },
    {
      name: "known required failure outranks unknown",
      request: REQUIRED_REQUEST,
      draft: {
        ...QUALIFIED_DRAFT,
        criterion_outcomes: withVerdicts("not_assessable", "not_met"),
        uncertainties: ["Criterion 0 lacks evidence."],
      },
      allowed: ["does_not_meet"],
    },
    {
      name: "unknown required outranks partial",
      request: REQUIRED_REQUEST,
      draft: {
        ...QUALIFIED_DRAFT,
        criterion_outcomes: withVerdicts("partially_met", "not_assessable"),
        uncertainties: ["Criterion 1 lacks evidence."],
      },
      allowed: ["inconclusive"],
    },
    {
      name: "assessable partial required",
      request: MIXED_REQUEST,
      draft: { ...QUALIFIED_DRAFT, criterion_outcomes: withVerdicts("partially_met", "not_met") },
      allowed: ["partially_meets"],
    },
    {
      name: "assessable advisory outcomes with a major gap",
      request: ADVISORY_REQUEST,
      draft: ADVISORY_DRAFT,
      allowed: ["advisory_only"],
    },
    {
      name: "all advisory met is still not required success",
      request: ADVISORY_REQUEST,
      draft: LEGACY_UNMARKED,
      allowed: ["advisory_only"],
    },
    {
      name: "known and unknown advisory outcomes",
      request: ADVISORY_REQUEST,
      draft: {
        ...ADVISORY_DRAFT,
        criterion_outcomes: withVerdicts("not_assessable", "not_met"),
        uncertainties: ["Criterion 0 lacks evidence."],
      },
      allowed: ["inconclusive"],
    },
    {
      name: "all advisory unknown without explicit uncertainty",
      request: UNKNOWN_REQUEST,
      draft: { ...UNKNOWN_DRAFT, uncertainties: [] },
      allowed: [],
    },
  ])("admits exactly the supported label for $name", ({ request, draft, allowed }) => {
    const accepted = LABELS.filter((disposition) => {
      try {
        validateAssessmentDraft({ ...draft, disposition }, { request });
        return true;
      } catch (error) {
        expect(error).toMatchObject({ failureClass: "SEMANTIC_INVALID" });
        return false;
      }
    });
    expect(accepted).toEqual(allowed);
  });

  it("represents insufficient evidence separately from genuine inapplicability", () => {
    expect(validateAssessmentDraft(UNKNOWN_DRAFT, { request: UNKNOWN_REQUEST })).toEqual(
      UNKNOWN_DRAFT
    );
    const inapplicable = {
      ...UNKNOWN_DRAFT,
      disposition: "not_applicable",
      summary:
        "This text is a cancellation notice, not an invitation; event-only criteria do not apply.",
      uncertainties: ["No event will occur, so attendance and venue capacity are not applicable."],
    };
    const request = {
      ...UNKNOWN_REQUEST,
      target: "The event has been cancelled.",
      supplied_evidence: [{ statement: "The complete notice cancels the event." }],
    };
    expect(validateAssessmentDraft(inapplicable, { request })).toEqual(inapplicable);
    expect(() =>
      validateAssessmentDraft(
        { ...inapplicable, strengths: QUALIFIED_DRAFT.strengths },
        { request }
      )
    ).toThrow(/no strengths/u);
  });

  it("requires the exact caller selector, not a worker choice or a score", () => {
    const constraints = assessmentRequestConstraints(MIXED_REQUEST);
    const goal = MIXED_REQUEST.assessment_purpose;
    expect(canonicalizeAssessmentRequest({ goal, constraints })).toEqual(MIXED_REQUEST);
    for (const selector of [null, 2, true, "penny.assessment-disposition.v3"]) {
      expect(() =>
        canonicalizeAssessmentRequest({
          goal,
          constraints: { ...constraints, disposition_semantics: selector },
        })
      ).toThrow();
    }
    expect(() => validateAssessmentDraft(QUALIFIED_DRAFT, { request: LEGACY_REQUEST })).toThrow(
      /must match the admitted request/u
    );
    expect(() => validateAssessmentDraft(LEGACY_DRAFT, { request: MIXED_REQUEST })).toThrow(
      /must match the admitted request/u
    );
    expect(() =>
      validateAssessmentDraft({ ...QUALIFIED_DRAFT, score: 1 }, { request: MIXED_REQUEST })
    ).toThrow();
    expect(() =>
      validateAssessmentDraft(
        { ...LEGACY_DRAFT, disposition: QUALIFIED },
        { request: LEGACY_REQUEST }
      )
    ).toThrow();
    expect(() =>
      validateAssessmentDraft(
        { ...LEGACY_DRAFT, gaps: QUALIFIED_DRAFT.gaps },
        { request: LEGACY_REQUEST }
      )
    ).toThrow(/no major gap/u);
  });

  it("does not reinterpret a historical unmarked all-advisory meets", () => {
    const request: AssessmentRequest = {
      ...LEGACY_CLEAN_REQUEST,
      criteria: ADVISORY_REQUEST.criteria,
    };
    expect(validateAssessmentDraft(LEGACY_DRAFT, { request })).toEqual(LEGACY_DRAFT);
  });
});

function guidance(file: string): string {
  return readFileSync(path.join(PROJECT_ROOT, ".pi/skills/assess/assets/prompts", file), "utf8");
}

it("projects both draft contracts and tells author and verifier how to preserve the caveats", () => {
  const contract: unknown = JSON.parse(assessmentDraftPromptContract());
  expect(contract).toMatchObject({
    dispositions: { meets: "every required criterion met and no major gap" },
    opt_in: {
      replace_draft_fields: { disposition_semantics: { const: VERSION } },
    },
    scoring: "numeric scores are forbidden",
  });
  for (const [index, label] of LABELS.slice(0, 5).entries()) {
    expect(contract).toHaveProperty(`schema.properties.disposition.anyOf.${index}.const`, label);
  }
  expect(contract).not.toHaveProperty("schema.properties.disposition_semantics");
  expect(contract).not.toHaveProperty("schema.properties.disposition.anyOf.5");
  const projection = assessmentDraftPromptContract();
  expect(projection).toContain(
    `Only if the exact admitted request has disposition_semantics=${VERSION}`
  );
  expect(projection).toContain("major advisory caveat in the summary");
  expect(projection).toContain("not a pass");
  expect(projection).toContain("any not_assessable criterion");
  const author = guidance("carren-authoring_assessment.md");
  expect(author).toContain("Put both facts in the summary; do not hide or downgrade the gap");
  expect(author).toContain("This legacy example is for an unmarked");
  const vera = guidance("vera-verifying_assessment.md");
  expect(vera).toContain("required `not_met` takes precedence");
  expect(vera).toContain(
    "summary must state both required-only success and the major advisory caveat"
  );
  expect(vera).toContain("`not_applicable` is not used for missing evidence");
});

it.each([
  { name: "qualified", request: MIXED_REQUEST, draft: QUALIFIED_DRAFT, summary: QUALIFIED_SUMMARY },
  { name: "advisory", request: ADVISORY_REQUEST, draft: ADVISORY_DRAFT, summary: ADVISORY_SUMMARY },
  { name: "unknown", request: UNKNOWN_REQUEST, draft: UNKNOWN_DRAFT, summary: UNKNOWN_SUMMARY },
  {
    name: "required-failure",
    request: REQUIRED_REQUEST,
    draft: {
      ...QUALIFIED_DRAFT,
      disposition: "does_not_meet" as const,
      summary: "The notice omits required venue capacity, although both times are clear.",
    },
    summary: "The notice omits required venue capacity, although both times are clear.",
  },
  {
    name: "legacy",
    request: LEGACY_CLEAN_REQUEST,
    draft: { ...LEGACY_DRAFT, summary: "The notice states both times and a capacity of 150." },
    summary: "The notice states both times and a capacity of 150.",
  },
])(
  "delivers and replays the exact reader-visible $name result",
  async ({ name, request, draft, summary }) => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-assess-disposition-"));
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PENNY_STATE_ROOT: path.join(root, "state"),
      PI_OBSERVABILITY_AUTO_START: "false",
      PI_OBSERVABILITY_ENABLED: "false",
    };
    const runId = `assess-disposition-${name}`;
    const identity = {
      schema_version: 2,
      run_id: runId,
      session_id: runId,
      playbook: "assess",
      engine_owner: "typescript",
    } as const;
    const seen: string[] = [];
    try {
      initializePennyState(PROJECT_ROOT, { env });
      using service = new OrchestrationService({
        projectRoot: PROJECT_ROOT,
        env,
        playbookName: "assess",
        modelClient: {
          async runAgent(invocation) {
            seen.push(invocation.agent);
            switch (invocation.agent) {
              case "annie":
                return { text: `Map both supplied criteria to evidence item 0.\n${STAGE}` };
              case "carren":
                expect(invocation.task).toContain(
                  `MECHANICALLY_PROJECTED_ASSESSMENT_DRAFT_CONTRACT:${assessmentDraftPromptContract()}`
                );
                return { text: `ASSESSMENT_DRAFT:${canonicalJson(draft)}\n${STAGE}` };
              case "vera":
                expect(invocation.task).toContain("HOST_MECHANICAL_CHECKS:");
                return {
                  text: `Review.\nSUMMARY:${JSON.stringify({
                    confidence: "PROBABLE",
                    verdict: "PASS",
                    gap_kind: "none",
                    repair_owner: "none",
                    findings: [],
                    evidence: [
                      "The exact product preserves the case's criterion outcomes and qualifications.",
                    ],
                    strategy_delta: "Admit the current product only.",
                  })}`,
                };
              default:
                throw new Error(`Unexpected ${invocation.agent}`);
            }
          },
        },
      });
      let terminal = service.handle({
        schema_version: 2,
        action: "start",
        identity,
        project_root: PROJECT_ROOT,
        goal: request.assessment_purpose,
        constraints: assessmentRequestConstraints(request),
        trust_profile: "hardened-untrusted",
      });
      for (const agent of ["annie", "carren", "vera"]) {
        expect(terminal).toMatchObject({ action: "invoke_agent", agent });
        const [result] = await service.workers.execute(terminal);
        if (result === undefined) throw new Error(`No signed ${agent} result`);
        terminal = service.handle({ schema_version: 2, action: "step", identity, result });
      }
      expect(seen).toEqual(["annie", "carren", "vera"]);
      expect(terminal).toMatchObject({
        action: "complete",
        met: true,
        result: { effect_limitation: UNKNOWN_EFFECT_LIMITATION },
      });
      if (terminal.action !== "complete") throw new Error("No complete Assess result");
      expect(service.checkpointer.completionAdmission(runId)).toBeDefined();
      const core = terminal.result.output_artifact_ref;
      const ref = terminal.artifacts.find((artifact) => artifact.kind === "semantic-core");
      if (ref === undefined) throw new Error("No exact semantic core");
      expect(core).toEqual(ref);
      const bytes = service.artifacts.readById(ref.artifact_id);
      const assessment = validateCanonicalAssessmentBytes(bytes, ref);
      expect(assessment).toMatchObject({ ...draft, summary, request });
      if (name === "legacy") {
        expect(assessment).not.toHaveProperty("disposition_semantics");
        expect(assessment.request).not.toHaveProperty("disposition_semantics");
      } else if (name === "qualified") {
        // Test reader refusal after the exact bytes are changed, even with a recomputed request
        // digest and byte metadata. A versioned label is not a legacy label or an implicit opt-in.
        const tampered = Buffer.from(
          canonicalJson({
            ...assessment,
            request: LEGACY_REQUEST,
            request_sha256: assessmentRequestSha256(LEGACY_REQUEST),
          })
        );
        const digest = sha256(tampered);
        expect(() =>
          validateCanonicalAssessmentBytes(tampered, {
            ...ref,
            byte_length: tampered.length,
            content_digest: digest,
            store_ref: `artifact://sha256/${digest}`,
          })
        ).toThrow(/must match the admitted request/u);
      }
      service.close();
      using restarted = new OrchestrationService({
        projectRoot: PROJECT_ROOT,
        env,
        playbookName: "assess",
        modelClient: {
          runAgent: () => {
            throw new Error("Terminal replay must not dispatch");
          },
        },
      });
      expect(restarted.handle({ schema_version: 2, action: "recover", identity })).toEqual(
        terminal
      );
      expect(restarted.artifacts.readById(ref.artifact_id)).toEqual(bytes);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
);
