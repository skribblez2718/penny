import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  OrchestrationService,
  ReceiptAuthority,
  ArtifactRefSchema,
  DEFINE_PLAYBOOK_REGISTRATION,
  runtimeRegistrationSha256,
  canonicalJson,
  canonicalizeDefinitionRequest,
  currentArtifactRef,
  definitionRequestConstraints,
  initializePennyState,
  specificationStrategySourceItems,
  validateCompositionAssurance,
  validateContract,
  validateDefinitionTrace,
  validatePlanRequest,
  validateSpecification,
  validateStrategy,
  type AgentCompletion,
  type AgentInvocation,
  type ArtifactRef,
  type ModelClient,
  type SkillResult,
  type StartRequest,
  type StrategyCore,
} from "@penny/orchestration";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import {
  genericDefinitionFrame,
  genericSpecificationCore,
  genericSpecificationFixture,
  persistedSpecificationDraft,
} from "../../../../../apps/orchestration/tests/fixtures/define-fixtures.js";
import createSkillExtension from "../../index.js";

class ScriptedClient implements ModelClient {
  readonly invocations: AgentInvocation[] = [];
  private readonly scripts = new Map<string, string[] | ((first: AgentInvocation) => string[])>();

  set(runId: string, outputs: string[] | ((first: AgentInvocation) => string[])): void {
    this.scripts.set(runId, outputs);
  }
  reset(): void {
    this.scripts.clear();
    this.invocations.length = 0;
  }
  async runAgent(invocation: AgentInvocation): Promise<AgentCompletion> {
    this.invocations.push(invocation);
    const runId = invocation.workflowSession?.run_id;
    if (runId === undefined) throw new Error("worker missing run correlation");
    const script = this.scripts.get(runId);
    const outputs = typeof script === "function" ? script(invocation) : script;
    if (outputs !== undefined) this.scripts.set(runId, outputs);
    const text = outputs?.shift();
    if (text === undefined) throw new Error(`unexpected worker in ${runId}/${invocation.stateId}`);
    return { text };
  }
}
const scripted = new ScriptedClient();

// Replace only the provider: the adapter, OrchestrationService, runner, checkpointer,
// artifact store, and assurance admission are all production implementations.
vi.mock("@penny/orchestration", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@penny/orchestration")>();
  return {
    ...actual,
    OrchestrationService: class extends actual.OrchestrationService {
      constructor(options: ConstructorParameters<typeof actual.OrchestrationService>[0]) {
        super({
          ...options,
          modelClient: scripted,
          modelProfiles: new actual.SkillModelProfiles(options.projectRoot, async () => [
            { provider: "faux", id: "fixture-model", name: "fixture-model" },
            { provider: "faux", id: "sol", name: "sol" },
            { provider: "faux", id: "terra", name: "terra" },
          ]),
        });
      }
    },
  };
});

interface SkillTool {
  readonly name: "skill";
  execute(
    toolCallId: string,
    params: Record<string, unknown>,
    signal: AbortSignal | undefined,
    onUpdate: unknown,
    context: unknown
  ): Promise<{
    readonly content: readonly ({ type: "text"; text: string } | { type: "image" })[];
    readonly details: SkillResult;
  }>;
}
function isSkillTool(value: unknown): value is SkillTool {
  return isRecord(value) && value.name === "skill" && typeof value.execute === "function";
}

const projectRoot = path.resolve(import.meta.dirname, "../../../../..");
const roots: string[] = [];
const originalProjectRoot = process.env.PROJECT_ROOT;
const originalStateRoot = process.env.PENNY_STATE_ROOT;
const originalObservability = process.env.PI_OBSERVABILITY_ENABLED;
afterEach(() => {
  scripted.reset();
  if (originalProjectRoot === undefined) delete process.env.PROJECT_ROOT;
  else process.env.PROJECT_ROOT = originalProjectRoot;
  if (originalStateRoot === undefined) delete process.env.PENNY_STATE_ROOT;
  else process.env.PENNY_STATE_ROOT = originalStateRoot;
  if (originalObservability === undefined) delete process.env.PI_OBSERVABILITY_ENABLED;
  else process.env.PI_OBSERVABILITY_ENABLED = originalObservability;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function harness(): { tool: SkillTool; owner: OrchestrationService } {
  const root = mkdtempSync(path.join(tmpdir(), "penny-skill-assurance-"));
  roots.push(root);
  process.env.PROJECT_ROOT = projectRoot;
  process.env.PENNY_STATE_ROOT = path.join(root, "state");
  process.env.PI_OBSERVABILITY_ENABLED = "false";
  initializePennyState(projectRoot, { env: process.env });
  const owner = new OrchestrationService({ projectRoot, env: process.env, playbookName: "plan" });
  let tool: SkillTool | undefined;
  createSkillExtension(
    createTestExtensionApi({
      onRegisterTool(value) {
        if (isSkillTool(value)) tool = value;
      },
    })
  );
  if (tool === undefined) throw new Error("skill tool was not registered");
  return { owner, tool };
}
function context() {
  return {
    cwd: projectRoot,
    isProjectTrusted: () => true,
    ui: { theme: { fg: (_color: string, text: string) => text }, notify: () => undefined },
  };
}
function summary(fields: Record<string, unknown>): string {
  return `Report.\nSUMMARY:${canonicalJson({ confidence: "CERTAIN", ...fields })}`;
}
const defineOrientation = summary({
  orientation_complete: true,
  gap_kind: "none",
  repair_owner: "none",
  selected_profile_id: "generic",
  profile_selection_basis: "Caller requested generic.",
  route: "author",
  route_reason: "No outstanding question.",
  clarification_questions: [],
  evidence_questions: [],
  findings: [],
  specification_delta: "Preserve all caller boundaries.",
});
const definePass = summary({
  verdict: "PASS",
  gap_kind: "none",
  repair_owner: "none",
  findings: [],
  evidence: ["Exact source checked."],
  specification_delta: "No change required.",
});
const defineApprove = summary({
  verdict: "APPROVE",
  gap_kind: "none",
  repair_owner: "none",
  findings: [],
  evidence: ["Latest specification checked."],
  specification_delta: "No revision required.",
});
function createOutputs(): string[] {
  return [
    defineOrientation,
    Buffer.from(persistedSpecificationDraft(genericSpecificationFixture().draft)).toString("utf8"),
    definePass,
    defineApprove,
  ];
}
const planRequest = {
  run_constraints: [],
  handoff: {
    consumer: "Planning consumers",
    fitness_target: "planning_input",
    clarification_tolerance: "Clarifying questions are acceptable.",
  },
  schema_version: 1,
  desired_outcomes: ["A bounded transition is ready for planning."],
  current_state: { status: "provided", facts: ["The reviewed specification is available."] },
  hard_constraints: [],
  non_goals: [],
  known_uncertainties: [],
  prior_decisions: [],
};
const strictPlan = {
  schema_version: 2,
  request: planRequest,
  specification_assurance: "reviewed_definition",
};
function planOutputs(specification: ReturnType<typeof validateSpecification>): string[] {
  const required = specificationStrategySourceItems(specification).flatMap((item, index) =>
    item.required ? [index] : []
  );
  const core: StrategyCore = {
    schema_version: 2,
    disposition: "ready",
    applicability_reason: "The reviewed specification supports a bounded plan.",
    outcomes: [
      {
        statement: "A bounded transition is ready for planning.",
        desired_outcome_indexes: [0],
        success_signal: "The specification requirements and acceptance conditions are covered.",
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
      hard_constraint_indexes: [],
      non_goal_indexes: [],
      uncertainty_indexes: [],
      prior_decision_indexes: [],
      blocked_desired_outcome_indexes: [],
    },
    blockers: [],
    confidence: "CERTAIN",
    source_item_coverage: required.map((source_item_index) => ({
      source_item_index,
      disposition: "addressed",
      strategy_outcome_indexes: [0],
      rationale: "The bounded outcome preserves the reviewed specification item.",
    })),
    unsupported_strategy_elements: [],
  };
  return [
    summary({
      orientation_complete: true,
      gap_kind: "none",
      repair_owner: "none",
      findings: [],
      strategy_delta: "Proceed to strategy.",
    }),
    `Bounded strategy.\nSTRATEGY_CORE:${canonicalJson(core)}\nSUMMARY:${canonicalJson({ confidence: "CERTAIN", complete: true })}`,
    summary({
      verdict: "PASS",
      gap_kind: "none",
      repair_owner: "none",
      findings: [],
      evidence: ["Exact reviewed strategy checked."],
      strategy_delta: "Proceed to quality review.",
    }),
    summary({
      verdict: "APPROVE",
      gap_kind: "none",
      repair_owner: "none",
      findings: [],
      evidence: ["Latest strategy checked."],
      strategy_delta: "Approve.",
    }),
  ];
}
function outputRef(result: Awaited<ReturnType<SkillTool["execute"]>>): ArtifactRef {
  expect(result.details.success, result.details.errors.join(", ")).toBe(true);
  const ref = result.details.output_artifact_ref;
  if (ref === undefined) throw new Error("complete skill omitted terminal core ref");
  return ref;
}
function readSpec(owner: OrchestrationService, ref: ArtifactRef) {
  expect(ref.kind).toBe("specification");
  expect(ref.content_schema).toEqual({ schema_id: "penny.specification.v1", schema_version: 1 });
  return validateSpecification(
    JSON.parse(owner.artifacts.readById(ref.artifact_id).toString("utf8"))
  );
}
function assertAssurance(owner: OrchestrationService, runId: string, ref: ArtifactRef): void {
  const run = owner.checkpointer.loadRunById(runId);
  if (run === undefined) throw new Error("consumer run missing");
  const assuranceRef = run.selectedArtifacts.find((item) => item.kind === "composition-assurance");
  if (assuranceRef === undefined) throw new Error("consumer assurance missing");
  const assurance = validateCompositionAssurance(
    JSON.parse(owner.artifacts.readById(assuranceRef.artifact_id).toString("utf8"))
  );
  expect(assurance).toMatchObject({
    mode: "reviewed_definition",
    specification_ref: ref,
    producer: { run_id: ref.run_id },
  });
  expect(assurance.checked_artifacts.flatMap((item) => item.roles)).toContain("trace");
  expect(owner.checkpointer.completionAdmission(runId)).toBeDefined();
}

const historicalFixture = genericSpecificationFixture();
const reviseConstraints = {
  schema_version: 2,
  request: { ...definitionRequestConstraints(historicalFixture.request), mode: "revise" },
  specification_assurance: "reviewed_definition",
};

async function historicalProducer(runId = "historical-definition"): Promise<ArtifactRef> {
  const current = DEFINE_PLAYBOOK_REGISTRATION;
  if (current.worker.kind !== "catalog-agent") throw new Error("Define registration missing");
  const phases = new Map(current.worker.phases);
  const phase = phases.get("verifying_specification");
  if (phase === undefined) throw new Error("Define review phase missing");
  phases.set("verifying_specification", { ...phase, allowed_tools: ["artifact_read"] });
  // Produce actual checkpoint, trace, graph and signed receipts under a different exact
  // registration. No post-hoc rewrite of a digest to manufacture historical evidence.
  using service = new OrchestrationService({
    projectRoot,
    playbookRegistration: { ...current, worker: { ...current.worker, phases } },
  });
  scripted.set(runId, createOutputs());
  const result = await service.execute({
    schema_version: 2,
    action: "start",
    identity: {
      schema_version: 2,
      run_id: runId,
      session_id: runId,
      playbook: "define",
      engine_owner: "typescript",
    },
    goal: historicalFixture.request.goal,
    project_root: projectRoot,
    trust_profile: "trusted-interactive",
    constraints: {
      schema_version: 2,
      request: definitionRequestConstraints(historicalFixture.request),
      specification_assurance: "semantic_only",
    },
  });
  expect(result.action, JSON.stringify(result)).toBe("complete");
  const output = result.action === "complete" ? result.result.output_artifact_ref : undefined;
  if (output === undefined) throw new Error("historical producer did not complete");
  expect(
    service.checkpointer.loadRunById(runId)?.registrationContractBinding?.registration_sha256
  ).toBe(runtimeRegistrationSha256(service.engine.registration));
  return validateContract(ArtifactRefSchema, output, "historical test producer output");
}

function revisePrior(prior: ArtifactRef, sessionId: string) {
  return {
    skill_name: "define",
    session_id: sessionId,
    goal: historicalFixture.request.goal,
    input_artifacts: [prior.artifact_id],
    constraints: reviseConstraints,
  };
}

function engineRevisionRequest(prior: ArtifactRef, runId: string): StartRequest {
  return {
    schema_version: 2,
    action: "start",
    identity: {
      schema_version: 2,
      run_id: runId,
      session_id: runId,
      playbook: "define",
      engine_owner: "typescript",
    },
    goal: historicalFixture.request.goal,
    project_root: projectRoot,
    trust_profile: "trusted-interactive",
    constraints: reviseConstraints,
    input_artifacts: { schema_version: 2, artifacts: [{ slot: "input-1", ref: prior }] },
  };
}

function tuiContext(keys: string[], inspect: () => void, mode = "tui") {
  const theme = { fg: (_color: string, text: string) => text };
  return {
    ...context(),
    mode,
    hasUI: true,
    ui: {
      ...context().ui,
      custom: async (
        factory: (
          tui: { requestRender(): void },
          theme: unknown,
          keybindings: unknown,
          done: (value: unknown) => void
        ) => { handleInput(data: string): void }
      ) => {
        inspect();
        return new Promise((resolve) => {
          const ui = factory({ requestRender() {} }, theme, undefined, resolve);
          for (const key of keys) ui.handleInput(key);
        });
      },
    },
  };
}

function scriptRevision(prior: ArtifactRef, runId: string) {
  const request = canonicalizeDefinitionRequest({
    goal: historicalFixture.request.goal,
    constraints: reviseConstraints.request,
    exactInputArtifactIds: [prior.artifact_id],
  });
  const core = genericSpecificationCore(genericDefinitionFrame(request));
  const draft = {
    ...core,
    specification_report: "This complete revision preserves the parent boundary.",
    objectives: core.objectives.map((entry, index) =>
      index === 0 ? { ...entry, source_item_indexes: [...entry.source_item_indexes, 6] } : entry
    ),
    source_coverage: [
      ...core.source_coverage,
      {
        source_item_index: 6,
        disposition: "incorporated" as const,
        rationale: "The exact parent anchors this revision.",
      },
    ],
  };
  scripted.set(runId, [
    defineOrientation,
    Buffer.from(persistedSpecificationDraft(draft, request)).toString("utf8"),
    definePass,
    defineApprove,
  ]);
}

describe("Define new-revision historical registration gate", () => {
  it("starts only after native Continue, preserving original proof and running fresh reviews", async () => {
    const { tool, owner } = harness();
    using _close = owner;
    const prior = await historicalProducer();
    const priorBinding = owner.checkpointer.loadRunById(prior.run_id)?.registrationContractBinding;
    const runId = "approved-new-revision";
    const params = { ...revisePrior(prior, runId), model: "fixture-model" };
    scriptRevision(prior, runId);
    let prompts = 0;
    const result = await tool.execute(
      "approved",
      params,
      undefined,
      undefined,
      tuiContext(["\x1b[B", "\r"], () => {
        prompts += 1;
        expect(owner.checkpointer.runExists(runId)).toBe(false);
        expect(
          scripted.invocations.filter((work) => work.workflowSession?.run_id === runId)
        ).toHaveLength(0);
      })
    );
    const output = outputRef(result);
    expect(prompts).toBe(1);
    assertAssurance(owner, runId, prior);
    const binding = owner.checkpointer.loadRunById(runId)?.registrationContractBinding;
    expect(binding?.contract_sha256).toBe(priorBinding?.contract_sha256);
    expect(binding?.registration_sha256).not.toBe(priorBinding?.registration_sha256);
    const assuranceRef = result.details.input_assurance?.assurance_ref;
    if (assuranceRef === undefined) throw new Error("reviewed assurance is absent");
    expect(JSON.parse(owner.artifacts.read(assuranceRef).toString("utf8"))).toMatchObject({
      producer: { registration_sha256: priorBinding?.registration_sha256 },
      consumer: { registration_sha256: binding?.registration_sha256 },
    });
    expect(
      scripted.invocations
        .filter((work) => work.workflowSession?.run_id === runId)
        .map((work) => [work.stateId, work.modelOverride])
    ).toEqual([
      ["framing_definition", "fixture-model"],
      ["authoring_specification", "fixture-model"],
      ["verifying_specification", "fixture-model"],
      ["critiquing_specification", "fixture-model"],
    ]);
    const calls = scripted.invocations.length;
    const replay = await tool.execute(
      "terminal-replay",
      params,
      undefined,
      undefined,
      tuiContext([], () => {
        throw new Error("terminal must not ask");
      })
    );
    expect(outputRef(replay)).toEqual(output);
    expect(scripted.invocations).toHaveLength(calls);
    expect(owner.checkpointer.loadRunById(prior.run_id)?.registrationContractBinding).toEqual(
      priorBinding
    );
  });

  it("does not start on Stop, escape, typed Continue, inquiry, print/RPC, or a different mode", async () => {
    const { tool, owner } = harness();
    using _close = owner;
    const prior = await historicalProducer();
    const calls = scripted.invocations.length;
    for (const [name, keys, inquiry] of [
      ["stop", ["\r"], false],
      ["cancel", ["\x1b"], false],
      ["typed", ["\x1b[B", "\x1b[B", "\r", "Continue", "\r"], true],
      ["details", ["\x1b[B", "\x1b[B", "\r", "Request details", "\r"], true],
    ] as const) {
      const result = await tool.execute(
        name,
        revisePrior(prior, name),
        undefined,
        undefined,
        tuiContext([...keys], () => undefined)
      );
      expect(result.details.success).toBe(false);
      expect(result.details.errors.join(" ")).toContain(
        inquiry ? "User inquiry (not approval" : "SPECIFICATION_REVISION_NOT_APPROVED"
      );
      expect(owner.checkpointer.runExists(name)).toBe(false);
    }
    const noQuestion = () => {
      throw new Error("ineligible request must not present a questionnaire");
    };
    for (const mode of ["print", "rpc"]) {
      const result = await tool.execute(
        mode,
        revisePrior(prior, mode),
        undefined,
        undefined,
        tuiContext([], noQuestion, mode)
      );
      expect(result.details.errors).toContain("SPECIFICATION_ASSURANCE_UNSUPPORTED");
      expect(owner.checkpointer.runExists(mode)).toBe(false);
    }
    const plan = await tool.execute(
      "plan",
      { ...revisePrior(prior, "historical-plan"), skill_name: "plan", constraints: strictPlan },
      undefined,
      undefined,
      tuiContext([], noQuestion)
    );
    expect(plan.details.errors).toContain("SPECIFICATION_ASSURANCE_UNSUPPORTED");
    expect(owner.checkpointer.runExists("historical-plan")).toBe(false);
    const parallel = await tool.execute(
      "parallel",
      { skills: [revisePrior(prior, "historical-parallel")] },
      undefined,
      undefined,
      tuiContext([], noQuestion)
    );
    expect(parallel.details.errors).toContain("SPECIFICATION_ASSURANCE_UNSUPPORTED");
    expect(owner.checkpointer.runExists("historical-parallel")).toBe(false);
    const chain = await tool.execute(
      "chain",
      { chain: [revisePrior(prior, "historical-chain")] },
      undefined,
      undefined,
      tuiContext([], noQuestion)
    );
    expect(chain.details.chain_results?.[0]?.errors).toContain(
      "SPECIFICATION_ASSURANCE_UNSUPPORTED"
    );
    const chainId = chain.details.chain_session_id;
    if (chainId === undefined) throw new Error("failed chain omitted checkpoint identity");
    const resumed = await tool.execute(
      "resume",
      { resume_chain: chainId },
      undefined,
      undefined,
      tuiContext([], noQuestion)
    );
    expect(resumed.details.success).toBe(false);
    expect(owner.checkpointer.runExists("historical-chain")).toBe(false);
    const controller = new AbortController();
    await expect(
      tool.execute(
        "abort",
        revisePrior(prior, "historical-abort"),
        controller.signal,
        undefined,
        tuiContext(["\x1b[B", "\r"], () => controller.abort())
      )
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(owner.checkpointer.runExists("historical-abort")).toBe(false);
    expect(scripted.invocations).toHaveLength(calls);
  });

  it("refuses unverifiable signed proof before asking and rechecks it after interactive Continue", async () => {
    const { tool, owner } = harness();
    using _close = owner;
    const prior = await historicalProducer();
    const calls = scripted.invocations.length;
    const verify = ReceiptAuthority.prototype.verify;
    let invalidate = true;
    const guard = vi.spyOn(ReceiptAuthority.prototype, "verify").mockImplementation(function (
      this: ReceiptAuthority,
      receipt: unknown
    ) {
      if (
        invalidate &&
        isRecord(receipt) &&
        receipt.run_id === prior.run_id &&
        typeof receipt.signature === "string"
      ) {
        const ending = receipt.signature.endsWith("0") ? "1" : "0";
        return verify.call(this, {
          ...receipt,
          signature: receipt.signature.slice(0, -1) + ending,
        });
      }
      return verify.call(this, receipt);
    });
    try {
      const invalid = await tool.execute(
        "invalid",
        revisePrior(prior, "invalid-signature"),
        undefined,
        undefined,
        tuiContext([], () => {
          throw new Error("invalid signature must not present a questionnaire");
        })
      );
      expect(invalid.details.errors).toContain("SPECIFICATION_ASSURANCE_BINDING_INVALID");
      expect(owner.checkpointer.runExists("invalid-signature")).toBe(false);
      invalidate = false;
      const stale = await tool.execute(
        "stale",
        revisePrior(prior, "proof-changed"),
        undefined,
        undefined,
        tuiContext(["\x1b[B", "\r"], () => {
          invalidate = true;
        })
      );
      expect(stale.details.errors).toContain("SPECIFICATION_ASSURANCE_BINDING_INVALID");
      expect(owner.checkpointer.runExists("proof-changed")).toBe(false);
      expect(scripted.invocations).toHaveLength(calls);
    } finally {
      guard.mockRestore();
    }
  });

  it("binds every start operand and model to a one-use continuation and refuses drift or request-supplied approval", async () => {
    const { owner } = harness();
    using _close = owner;
    const prior = await historicalProducer();
    using service = new OrchestrationService({ projectRoot, playbookName: "define" });
    const request = engineRevisionRequest(prior, "binding-test");
    const prepare = (input: StartRequest, model: string | null = null) =>
      service.engine.prepareDefineRevisionReview(input, model);
    const pending = prepare(request);
    const binding = pending.review.bindingSha256;
    expect(prepare(request, "other-model").review.bindingSha256).not.toBe(binding);
    expect(prepare({ ...request, goal: "Changed goal" }).review.bindingSha256).not.toBe(binding);
    const inputs = request.input_artifacts;
    if (inputs === undefined) throw new Error("fixture requires input selection");
    expect(
      prepare({
        ...request,
        input_artifacts: {
          ...inputs,
          artifacts: inputs.artifacts.map((entry) => ({ ...entry, slot: "changed-slot" })),
        },
      }).review.bindingSha256
    ).not.toBe(binding);
    expect(() => service.handle({ ...request, approval: "Continue" })).toThrow();
    expect(() =>
      service.handle({ ...request, constraints: { ...request.constraints, approval: "Continue" } })
    ).toThrow();
    expect(() => service.handle(request)).toThrow("SPECIFICATION_ASSURANCE_UNSUPPORTED");
    request.goal = "Changed after showing the native question";
    expect(() => pending.start()).toThrow("SPECIFICATION_REVISION_APPROVAL_STALE");
    request.goal = historicalFixture.request.goal;
    expect(() => pending.start()).toThrow("SPECIFICATION_REVISION_APPROVAL_STALE");
    expect(owner.checkpointer.runExists(request.identity.run_id)).toBe(false);
    const fresh = prepare(request);
    expect(fresh.start().action).toBe("invoke_agent");
    expect(() => fresh.start()).toThrow("SPECIFICATION_REVISION_APPROVAL_STALE");
    expect(
      owner.checkpointer
        .events(request.identity.run_id)
        .filter((event) => event.eventType === "run_started")
    ).toHaveLength(1);
  });
});

describe("Define/Plan real skill entrypoint assurance", () => {
  it("refuses strict Plan on an uncommitted exact Specification without creating a consumer run", async () => {
    const { owner, tool } = harness();
    using _disposable = owner;
    const specification: ArtifactRef = owner.artifacts.persist({
      metadata: {
        schema_version: 2,
        run_id: "uncommitted-definition",
        phase: "sealing_specification",
        branch_id: null,
        kind: "specification",
        operation_id: "uncommitted-product",
        version: 1,
        producer: "host:specification-sealer",
        media_type: "application/json",
        content_schema: { schema_id: "penny.specification.v1", schema_version: 1 },
        parent_ref: null,
        upstream_refs: [],
      },
      content: canonicalJson(genericSpecificationFixture().specification),
    });
    const result = await tool.execute(
      "strict-refusal",
      {
        skill_name: "plan",
        session_id: "strict-plan-refusal",
        goal: "Plan a bounded next step.",
        input_artifacts: [specification.artifact_id],
        constraints: strictPlan,
      },
      undefined,
      undefined,
      context()
    );
    expect(result.details.success).toBe(false);
    expect(result.details.errors).toContain("SPECIFICATION_ASSURANCE_UNAVAILABLE");
    expect(owner.checkpointer.runExists("strict-plan-refusal")).toBe(false);
    expect(scripted.invocations).toHaveLength(0);
  });

  it("completes real Define → strict Plan by exact single IDs and by chain {previous}", async () => {
    const { owner, tool } = harness();
    using _disposable = owner;
    const fixture = genericSpecificationFixture();
    const defineConstraints = {
      schema_version: 2,
      request: definitionRequestConstraints(fixture.request),
      specification_assurance: "reviewed_definition",
    };
    scripted.set("single-define", createOutputs());
    const defined = outputRef(
      await tool.execute(
        "single-define",
        {
          skill_name: "define",
          session_id: "single-define",
          goal: fixture.request.goal,
          constraints: defineConstraints,
        },
        undefined,
        undefined,
        context()
      )
    );
    const specification = readSpec(owner, defined);
    const traceRef = owner.checkpointer
      .loadRunById("single-define")
      ?.selectedArtifacts.find((item) => item.kind === "definition-trace");
    if (traceRef === undefined) throw new Error("completed Define omitted trace");
    expect(
      validateDefinitionTrace(
        JSON.parse(owner.artifacts.readById(traceRef.artifact_id).toString("utf8"))
      ).product_ref
    ).toEqual(defined);
    expect(owner.checkpointer.completionAdmission("single-define")).toBeDefined();
    expect(
      scripted.invocations
        .filter((item) => item.workflowSession?.run_id === "single-define")
        .map((item) => item.stateId)
    ).toEqual([
      "framing_definition",
      "authoring_specification",
      "verifying_specification",
      "critiquing_specification",
    ]);

    scripted.set("single-plan", planOutputs(specification));
    const planResult = await tool.execute(
      "single-plan",
      {
        skill_name: "plan",
        session_id: "single-plan",
        goal: "Plan the bounded transition.",
        input_artifacts: [defined.artifact_id],
        constraints: strictPlan,
      },
      undefined,
      undefined,
      context()
    );
    const strategy = outputRef(planResult);
    expect(strategy.content_schema).toEqual({ schema_id: "penny.strategy.v2", schema_version: 2 });
    expect(
      validateStrategy(JSON.parse(owner.artifacts.readById(strategy.artifact_id).toString("utf8")))
        .source_lineage.input_artifact_ids
    ).toContain(defined.artifact_id);
    expect(planResult.details.input_assurance).toMatchObject({
      mode: "reviewed_definition",
      specification_artifact_id: defined.artifact_id,
    });
    assertAssurance(owner, "single-plan", defined);
    const admittedPlan = owner.checkpointer.loadRunById("single-plan")?.snapshot();
    const callsBeforeReplay = scripted.invocations.length;
    const replay = await tool.execute(
      "single-plan-replay",
      {
        skill_name: "plan",
        session_id: "single-plan",
        goal: "Plan the bounded transition.",
        input_artifacts: [defined.artifact_id],
        constraints: strictPlan,
      },
      undefined,
      undefined,
      context()
    );
    expect(outputRef(replay)).toEqual(strategy);
    for (const changed of [
      {
        input_artifacts: [defined.artifact_id],
        constraints: {
          schema_version: 2,
          request: planRequest,
          specification_assurance: "semantic_only",
        },
      },
      { input_artifacts: [], constraints: strictPlan },
    ]) {
      const refused = await tool.execute(
        "single-plan-changed-admission",
        {
          skill_name: "plan",
          session_id: "single-plan",
          goal: "Plan the bounded transition.",
          ...changed,
        },
        undefined,
        undefined,
        context()
      );
      expect(refused.details.success).toBe(false);
      expect(
        refused.details.errors.some(
          (error) =>
            error.startsWith("SPECIFICATION_ASSURANCE_") ||
            error === "SKILL_RECOVERY_BINDING_INVALID"
        )
      ).toBe(true);
      expect(owner.checkpointer.loadRunById("single-plan")?.snapshot()).toEqual(admittedPlan);
    }
    expect(scripted.invocations).toHaveLength(callsBeforeReplay);
    const defineReplay = await tool.execute(
      "single-define-replay",
      {
        skill_name: "define",
        session_id: "single-define",
        goal: fixture.request.goal,
        constraints: defineConstraints,
      },
      undefined,
      undefined,
      context()
    );
    expect(outputRef(defineReplay)).toEqual(defined);
    expect(scripted.invocations).toHaveLength(callsBeforeReplay);
    expect(
      scripted.invocations
        .filter((item) => item.workflowSession?.run_id === "single-plan")
        .map((item) => item.stateId)
    ).toEqual(["orienting_strategy", "strategizing", "verifying_strategy", "critiquing_strategy"]);

    scripted.set("chain-define", createOutputs());
    scripted.set("chain-plan", planOutputs(specification));
    const chained = await tool.execute(
      "chain",
      {
        chain: [
          {
            skill_name: "define",
            goal: fixture.request.goal,
            session_id: "chain-define",
            constraints: defineConstraints,
          },
          {
            skill_name: "plan",
            goal: "Plan from {previous}",
            session_id: "chain-plan",
            constraints: strictPlan,
          },
        ],
      },
      undefined,
      undefined,
      context()
    );
    expect(chained.details.success, chained.details.errors.join(", ")).toBe(true);
    const chainTerminal = owner.checkpointer.loadRunById("chain-define")?.terminalDirective;
    if (chainTerminal?.action !== "complete") throw new Error("chain Define did not complete");
    const chainSpec = chainTerminal.result.output_artifact_ref;
    if (!isRecord(chainSpec) || typeof chainSpec.artifact_id !== "string")
      throw new Error("chain Define omitted core");
    const exactRef = owner.checkpointer
      .loadRunById("chain-define")
      ?.selectedArtifacts.find(
        (item) => item.kind === "specification" && item.artifact_id === chainSpec.artifact_id
      );
    if (exactRef === undefined)
      throw new Error("chain terminal core is not the selected specification");
    readSpec(owner, exactRef);
    assertAssurance(owner, "chain-plan", exactRef);
    const chainPlan = owner.checkpointer.loadRunById("chain-plan");
    const chainRequestRef = chainPlan?.selectedArtifacts.find(
      (item) => item.kind === "plan-request"
    );
    const chainStrategyRef = chainPlan?.selectedArtifacts.find((item) => item.kind === "strategy");
    if (chainRequestRef === undefined || chainStrategyRef === undefined)
      throw new Error("chain Plan omitted request or terminal strategy");
    expect(
      validatePlanRequest(
        JSON.parse(owner.artifacts.readById(chainRequestRef.artifact_id).toString("utf8"))
      )
    ).toMatchObject({
      goal: `Plan from ${exactRef.artifact_id}`,
      input_artifact_ids: [exactRef.artifact_id],
    });
    expect(
      validateStrategy(
        JSON.parse(owner.artifacts.readById(chainStrategyRef.artifact_id).toString("utf8"))
      ).source_lineage.input_artifact_ids
    ).toEqual([exactRef.artifact_id]);
    expect(
      scripted.invocations
        .filter((item) => item.workflowSession?.run_id === "chain-plan")[0]
        ?.inputArtifacts.map((ref) => ref.artifact_id)
    ).toContain(exactRef.artifact_id);

    // R19: resume the real completed chain through the public tool, not a mocked engine.
    const chainId = chained.details.chain_session_id;
    if (chainId === undefined) throw new Error("completed chain omitted checkpoint identity");
    const callsBeforeResume = scripted.invocations.length;
    const resumed = await tool.execute(
      "resume-reviewed-chain",
      { resume_chain: chainId },
      undefined,
      undefined,
      context()
    );
    expect(resumed.details).toMatchObject({ success: true, mode: "chain" });
    expect(scripted.invocations).toHaveLength(callsBeforeResume);
    expect(resumed.details.chain_results?.map((item) => item.output_artifact_ref)).toEqual(
      chained.details.chain_results?.map((item) => item.output_artifact_ref)
    );
    assertAssurance(owner, "chain-plan", exactRef);
  });

  it("completes strict Define revision from an exact reviewed parent", async () => {
    const { owner, tool } = harness();
    using _disposable = owner;
    const fixture = genericSpecificationFixture();
    scripted.set("revision-parent", createOutputs());
    const parent = outputRef(
      await tool.execute(
        "revision-parent",
        {
          skill_name: "define",
          session_id: "revision-parent",
          goal: fixture.request.goal,
          constraints: {
            schema_version: 2,
            request: definitionRequestConstraints(fixture.request),
            specification_assurance: "semantic_only",
          },
        },
        undefined,
        undefined,
        context()
      )
    );
    const constraints = { ...definitionRequestConstraints(fixture.request), mode: "revise" };
    const request = canonicalizeDefinitionRequest({
      goal: fixture.request.goal,
      constraints,
      exactInputArtifactIds: [parent.artifact_id],
    });
    const core = genericSpecificationCore(genericDefinitionFrame(request));
    const draft = {
      ...core,
      specification_report: "This complete revision preserves the parent boundary.",
      objectives: core.objectives.map((entry, index) =>
        index === 0 ? { ...entry, source_item_indexes: [...entry.source_item_indexes, 6] } : entry
      ),
      source_coverage: [
        ...core.source_coverage,
        {
          source_item_index: 6,
          disposition: "incorporated" as const,
          rationale: "The exact parent anchors this revision.",
        },
      ],
    };
    scripted.set("strict-revision", [
      defineOrientation,
      Buffer.from(persistedSpecificationDraft(draft, request)).toString("utf8"),
      definePass,
      defineApprove,
    ]);
    const revisedResult = await tool.execute(
      "strict-revision",
      {
        skill_name: "define",
        session_id: "strict-revision",
        goal: fixture.request.goal,
        input_artifacts: [parent.artifact_id],
        constraints: {
          schema_version: 2,
          request: constraints,
          specification_assurance: "reviewed_definition",
        },
      },
      undefined,
      undefined,
      context()
    );
    const revised = outputRef(revisedResult);
    const revisedSpec = validateSpecification(
      JSON.parse(owner.artifacts.readById(revised.artifact_id).toString("utf8")),
      { priorSpecification: readSpec(owner, parent) }
    );
    expect(revisedSpec.source_lineage.prior_specification_artifact_id).toBe(parent.artifact_id);
    const revisionTraceRef = owner.checkpointer
      .loadRunById("strict-revision")
      ?.selectedArtifacts.find((item) => item.kind === "definition-trace");
    if (revisionTraceRef === undefined) throw new Error("completed revision omitted trace");
    expect(
      validateDefinitionTrace(
        JSON.parse(owner.artifacts.readById(revisionTraceRef.artifact_id).toString("utf8"))
      ).product_ref
    ).toEqual(revised);
    expect(revisedResult.details.input_assurance).toMatchObject({
      mode: "reviewed_definition",
      specification_artifact_id: parent.artifact_id,
    });
    assertAssurance(owner, "strict-revision", parent);
    expect(
      scripted.invocations
        .filter((item) => item.workflowSession?.run_id === "strict-revision")
        .map((item) => item.stateId)
    ).toEqual([
      "framing_definition",
      "authoring_specification",
      "verifying_specification",
      "critiquing_specification",
    ]);
  });

  it("keeps an omitted Define question pending but completes a blocked specification after a mapped null", async () => {
    const { owner, tool } = harness();
    using _disposable = owner;
    const { request, draft } = genericSpecificationFixture();
    const runId = "define-clarification-omitted-then-declined";
    const invocation = {
      skill_name: "define",
      session_id: runId,
      goal: request.goal,
      constraints: {
        schema_version: 2,
        request: definitionRequestConstraints(request),
        specification_assurance: "semantic_only",
      },
    };
    const audience = "Which audience accepts the transition specification?";
    const window = "Which transition window applies?";
    const answer = "Transition planners accept the specification.";
    const clarify = summary({
      orientation_complete: true,
      gap_kind: "none",
      repair_owner: "none",
      selected_profile_id: "generic",
      profile_selection_basis: "Caller requested generic.",
      route: "clarify",
      route_reason: "Caller input needed.",
      clarification_questions: [audience, window],
      evidence_questions: [],
      findings: [],
      specification_delta: "Preserve all caller boundaries.",
    });
    scripted.set(runId, [clarify, clarify]);

    type ToolResponse = Awaited<ReturnType<SkillTool["execute"]>>;
    const execute = (callId: string, params: Record<string, unknown>) =>
      tool.execute(callId, params, undefined, undefined, context());
    const readJson = (ref: ArtifactRef): unknown =>
      JSON.parse(owner.artifacts.readById(ref.artifact_id).toString("utf8"));
    const readPause = (response: ToolResponse) => {
      const run = owner.checkpointer.loadRunById(runId);
      const gate = run?.pendingDirective;
      const continuation = response.details.continuation;
      const resume = continuation?.resume_invocation;
      const questions = response.details.escalation?.questions.map(({ id, prompt }) => ({
        id,
        prompt,
      }));
      if (
        run === undefined ||
        gate?.action !== "await_user" ||
        resume === undefined ||
        questions === undefined
      ) {
        throw new Error("Define did not return a durable, resumable clarification");
      }
      const challengeRef = run.selectedArtifacts.find(
        (ref) =>
          ref.kind === "definition-clarification-challenge" &&
          ref.content_digest === gate.payload_digest
      );
      if (challengeRef === undefined) throw new Error("paused gate omitted its challenge artifact");
      expect(run.status).toBe("awaiting_user");
      expect(response.details).toMatchObject({
        success: false,
        state: "awaiting_clarification",
        session_id: runId,
        errors: [],
      });
      expect(continuation).toMatchObject({
        identity: gate.identity,
        gate_id: gate.gate_id,
        challenge: gate.challenge,
      });
      expect(resume).toEqual(invocation);
      expect(questions).toEqual(gate.questions);
      const text = publicText(response);
      expect(text).toContain("define awaiting user input");
      expect(text).toContain('"user_response"');
      for (const { id, prompt } of gate.questions) expect(text).toContain(`[${id}] ${prompt}`);
      return { run, gate, resume, challengeRef, questions };
    };

    const first = readPause(await execute("define-clarification-start", invocation));
    const [audienceQuestion, windowQuestion] = first.questions;
    if (audienceQuestion === undefined || windowQuestion === undefined)
      throw new Error("expected two questions");
    expect(first.questions.map(({ prompt }) => prompt)).toEqual([audience, window]);

    const partialReply = await execute("define-clarification-omit", {
      ...first.resume,
      constraints: {
        ...first.resume.constraints,
        user_response: { [audienceQuestion.id]: answer },
      },
    });
    const second = readPause(partialReply);
    expect(second.gate.gate_id).not.toBe(first.gate.gate_id);
    expect(second.questions).toEqual([windowQuestion]);
    expect(publicText(partialReply)).not.toContain(`[${audienceQuestion.id}]`);
    expect(owner.checkpointer.completionAdmission(runId)).toBeUndefined();
    expect(scripted.invocations.map(({ stateId }) => stateId)).toEqual([
      "framing_definition",
      "framing_definition",
    ]);
    const partialRef = second.run.selectedArtifacts.find(
      (ref) => ref.kind === "definition-clarification-response"
    );
    if (partialRef === undefined) throw new Error("partial reply was not retained");
    expect(readJson(partialRef)).toMatchObject({
      schema_id: "penny.definition-clarification-response.v1",
      challenge_ref: first.challengeRef,
      answers: [
        { question_id: audienceQuestion.id, disposition: "answered", answer_text: answer },
        { question_id: windowQuestion.id, disposition: "not_answered", answer_text: null },
      ],
    });

    const blockedDraft = {
      ...draft,
      disposition: "blocked" as const,
      planning_readiness_reason: "The caller explicitly declined to choose a transition window.",
      open_questions: [
        { question: window, owner: "caller" as const, blocking: true, source_item_indexes: [0] },
      ],
    };
    scripted.set(runId, [
      clarify,
      Buffer.from(
        persistedSpecificationDraft(blockedDraft, request, [
          {
            target: { kind: "discovered_question", question_id: audienceQuestion.id },
            status: "resolved",
            claim: answer,
            rationale: "The first clarification response supplies the acceptance audience.",
            support: [
              {
                support_slot: 0,
                locator: { kind: "json_pointer", pointer: "/answers/0/answer_text" },
              },
            ],
          },
          {
            target: { kind: "discovered_question", question_id: windowQuestion.id },
            status: "declined",
            claim: "The transition window remains open.",
            rationale: "The second clarification response records the caller's decline.",
            support: [],
          },
        ])
      ).toString("utf8"),
      definePass,
      defineApprove,
    ]);
    const completed = await execute("define-clarification-decline", {
      ...second.resume,
      constraints: { ...second.resume.constraints, user_response: { [windowQuestion.id]: null } },
    });
    const product = outputRef(completed);
    expect(completed.details).toMatchObject({ session_id: runId, state: "complete", errors: [] });
    expect(completed.details.continuation).toBeUndefined();
    expect(publicText(completed)).toContain("define completed");
    expect(publicText(completed)).toContain(`Exact output artifact: ${product.artifact_id}`);
    expect(readSpec(owner, product)).toMatchObject({
      disposition: "blocked",
      planning_handoff: { planning_ready: false },
      open_questions: [{ question: window, owner: "caller", blocking: true }],
    });
    const finalRun = owner.checkpointer.loadRunById(runId);
    expect(finalRun?.terminalDirective).toMatchObject({
      action: "complete",
      met: true,
      result: { output_artifact_ref: product },
    });
    expect(owner.checkpointer.completionAdmission(runId)).toBeDefined();
    const replies = finalRun?.selectedArtifacts.filter(
      (ref) => ref.kind === "definition-clarification-response"
    );
    const declineRef = replies?.find((ref) => ref.artifact_id !== partialRef.artifact_id);
    if (declineRef === undefined) throw new Error("decline was not retained");
    expect(replies).toEqual([partialRef, declineRef]);
    expect(readJson(declineRef)).toMatchObject({
      schema_id: "penny.definition-clarification-response.v1",
      challenge_ref: second.challengeRef,
      answers: [{ question_id: windowQuestion.id, disposition: "declined", answer_text: null }],
    });
  });
});

const verificationLimitation =
  "The independent observation needed for verification is unavailable.";
function unableToVerify(deltaKey: "specification_delta" | "strategy_delta"): string {
  return summary({
    verdict: "UNVERIFIABLE",
    gap_kind: "verification_incomplete",
    repair_owner: "none",
    findings: [verificationLimitation],
    evidence: ["Host checks alone do not establish the claim."],
    [deltaKey]: "Retain exact evidence without author repair.",
  });
}

function assertNegativeReport(
  owner: OrchestrationService,
  result: SkillResult,
  runId: string,
  field: "feedback_artifact_refs" | "feedback_report_refs",
  reportBody: string,
  text: string
): void {
  const terminal = owner.checkpointer.loadRunById(runId)?.terminalDirective;
  if (terminal?.action !== "incomplete") throw new Error("expected durable incomplete terminal");
  const refs = terminal.result[field];
  if (!Array.isArray(refs) || refs.length !== 1) throw new Error("expected one retained report");
  const report = currentArtifactRef(refs[0]);
  const partial = currentArtifactRef(terminal.result.output_artifact_ref);
  expect(owner.artifacts.readById(report.artifact_id).toString("utf8")).toBe(reportBody);
  expect(owner.artifacts.readById(partial.artifact_id).length).toBeGreaterThan(0);
  expect(owner.checkpointer.completionAdmission(runId)).toBeUndefined();
  expect(result).toMatchObject({
    success: false,
    state: "incomplete",
    output_artifact_ref: partial,
    best_partial_artifact_refs: [partial],
    feedback_report_refs: [report],
  });
  expect(text).toContain(`Feedback report artifact: ${report.artifact_id}`);
  expect(text.split(report.artifact_id)).toHaveLength(2);
  expect(text).toMatch(/Exact output artifact .*best partial/u);
  expect(text).toContain(partial.artifact_id);
  expect(text).not.toContain(verificationLimitation);
}

function publicText(response: Awaited<ReturnType<SkillTool["execute"]>>): string {
  return response.content.flatMap((item) => (item.type === "text" ? [item.text] : [])).join("\n");
}

describe("negative feedback through registered skill.execute", () => {
  it.each(["single", "parallel"] as const)(
    "delivers exact Define feedback separately from the partial in %s mode",
    async (mode) => {
      const { owner, tool } = harness();
      using _disposable = owner;
      const fixture = genericSpecificationFixture();
      const failed = {
        skill_name: "define",
        session_id: `define-feedback-${mode}`,
        goal: fixture.request.goal,
        constraints: {
          schema_version: 2,
          request: definitionRequestConstraints(fixture.request),
          specification_assurance: "semantic_only",
        },
      };
      const reportBody = unableToVerify("specification_delta");
      scripted.set(failed.session_id, [...createOutputs().slice(0, 2), reportBody]);
      const sibling = { ...failed, session_id: "define-successful-sibling" };
      if (mode === "parallel") scripted.set(sibling.session_id, createOutputs());
      const response = await tool.execute(
        `negative-${mode}`,
        mode === "single" ? failed : { skills: [sibling, failed] },
        undefined,
        undefined,
        context()
      );
      expect(response.details).toMatchObject({ success: false, mode });
      const text = publicText(response);
      if (mode === "single") {
        assertNegativeReport(
          owner,
          response.details,
          failed.session_id,
          "feedback_artifact_refs",
          reportBody,
          text
        );
      } else {
        const [accepted, incomplete] = response.details.parallel_results ?? [];
        if (accepted === undefined || incomplete === undefined)
          throw new Error("parallel children missing");
        expect(accepted.success).toBe(true);
        const ref = currentArtifactRef(accepted.output_artifact_ref);
        expect(text).toContain(`Exact output artifact (parallel 1: define): ${ref.artifact_id}`);
        expect(owner.checkpointer.completionAdmission(sibling.session_id)).toBeDefined();
        expect(text).toContain("(parallel 2: define)");
        assertNegativeReport(
          owner,
          incomplete,
          failed.session_id,
          "feedback_artifact_refs",
          reportBody,
          text
        );
      }
    }
  );

  it("delivers failed Plan step feedback without changing the successful Define handoff", async () => {
    const { owner, tool } = harness();
    using _disposable = owner;
    const fixture = genericSpecificationFixture();
    const reportBody = unableToVerify("strategy_delta");
    scripted.set("chain-feedback-parent", createOutputs());
    scripted.set("chain-feedback-plan", (first) => {
      const predecessor = first.inputArtifacts.find((ref) => ref.kind === "specification");
      if (predecessor === undefined) throw new Error("Plan worker omitted exact predecessor");
      return [...planOutputs(readSpec(owner, predecessor)).slice(0, 2), reportBody];
    });
    const response = await tool.execute(
      "chain-feedback",
      {
        chain: [
          {
            skill_name: "define",
            session_id: "chain-feedback-parent",
            goal: fixture.request.goal,
            constraints: {
              schema_version: 2,
              request: definitionRequestConstraints(fixture.request),
              specification_assurance: "semantic_only",
            },
          },
          {
            skill_name: "plan",
            session_id: "chain-feedback-plan",
            goal: "Plan from {previous}",
            constraints: strictPlan,
          },
          { skill_name: "plan", session_id: "chain-feedback-unstarted", goal: "Must not run" },
        ],
      },
      undefined,
      undefined,
      context()
    );
    expect(response.details).toMatchObject({
      success: false,
      state: "failed",
      chain_error_step: 1,
      resumable: true,
    });
    const [accepted, incomplete] = response.details.chain_results ?? [];
    if (accepted === undefined || incomplete === undefined)
      throw new Error("chain children missing");
    expect(response.details.chain_results).toHaveLength(2);
    expect(accepted.success).toBe(true);
    const prior = currentArtifactRef(accepted.output_artifact_ref);
    const plan = owner.checkpointer.loadRunById("chain-feedback-plan");
    const request = plan?.selectedArtifacts.find((item) => item.kind === "plan-request");
    if (request === undefined) throw new Error("failed Plan omitted admitted request");
    expect(
      validatePlanRequest(
        JSON.parse(owner.artifacts.readById(request.artifact_id).toString("utf8"))
      )
    ).toMatchObject({
      goal: `Plan from ${prior.artifact_id}`,
      input_artifact_ids: [prior.artifact_id],
    });
    expect(owner.checkpointer.runExists("chain-feedback-unstarted")).toBe(false);
    expect(response.details.output_artifact_ref).toEqual(incomplete.output_artifact_ref);
    const text = publicText(response);
    expect(text).toContain(`Exact output artifact (chain step 1: define): ${prior.artifact_id}`);
    expect(text).toContain("(chain step 2: plan)");
    assertNegativeReport(
      owner,
      incomplete,
      "chain-feedback-plan",
      "feedback_report_refs",
      reportBody,
      text
    );
  });
});
