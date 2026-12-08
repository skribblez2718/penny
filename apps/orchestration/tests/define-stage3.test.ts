import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFINE_PLAYBOOK_REGISTRATION,
  DefinePlaybook,
  OrchestrationService,
  RunContext,
  canonicalJson,
  sha256,
  definitionRequestConstraints,
  definitionQuestionId,
  evaluateDefineLatestReviewedSpecificationDod,
  initializePennyState,
  validateDefinitionTrace,
  validateEvidenceAdmissionV2,
  validateReviewReceiptV2,
  validateSpecificationProductIntegrity,
  validateSpecificationProductEnvelope,
  type AgentCompletion,
  type AgentInvocation,
  type ModelClient,
} from "../dist/index.js";
import {
  genericSpecificationFixture,
  persistedSpecificationDraft,
} from "./fixtures/define-fixtures.js";
import { stubCatalogModelFixture } from "./helpers/model-selection-fixture.js";

const projectRoot = path.resolve(import.meta.dirname, "../../..");
const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function environment(): NodeJS.ProcessEnv {
  const root = mkdtempSync(path.join(tmpdir(), "penny-define-stage3-"));
  roots.push(root);
  stubCatalogModelFixture(root, projectRoot);
  const env = {
    ...process.env,
    PENNY_STATE_ROOT: path.join(root, "state"),
    PI_OBSERVABILITY_ENABLED: "false",
    PI_OBSERVABILITY_AUTO_START: "false",
  };
  initializePennyState(projectRoot, { env });
  return env;
}
function start(runId: string) {
  const request = genericSpecificationFixture().request;
  return {
    schema_version: 2 as const,
    action: "start" as const,
    identity: {
      schema_version: 2 as const,
      run_id: runId,
      session_id: runId,
      playbook: "define",
      engine_owner: "typescript" as const,
    },
    goal: request.goal,
    constraints: {
      schema_version: 2,
      request: definitionRequestConstraints(request),
      specification_assurance: "semantic_only",
    },
    project_root: projectRoot,
    trust_profile: "hardened-untrusted" as const,
  };
}
class Client implements ModelClient {
  readonly invocations: AgentInvocation[] = [];
  constructor(private readonly outputs: readonly string[]) {}
  async runAgent(invocation: AgentInvocation): Promise<AgentCompletion> {
    this.invocations.push(invocation);
    const text = this.outputs[this.invocations.length - 1];
    if (text === undefined) throw new Error("unexpected Define worker");
    return { text };
  }
}
const orientation = (route: "author" | "evidence" = "author") =>
  `Framed from the request.\nSUMMARY:${canonicalJson({
    confidence: "CERTAIN",
    orientation_complete: true,
    gap_kind: "none",
    repair_owner: "none",
    selected_profile_id: "generic",
    profile_selection_basis: "Caller requested generic.",
    route,
    route_reason: "The route follows the outstanding question.",
    clarification_questions: [],
    evidence_questions: route === "evidence" ? ["Which exact standard applies?"] : [],
    findings: [],
    specification_delta: "Preserve all caller boundaries.",
  })}`;
const pass = `Specification is valid.\nSUMMARY:${canonicalJson({
  confidence: "CERTAIN",
  verdict: "PASS",
  gap_kind: "none",
  repair_owner: "none",
  findings: [],
  evidence: ["Exact source, support and product were checked."],
  specification_delta: "No change required.",
})}`;
const approve = `Specification is usable.\nSUMMARY:${canonicalJson({
  confidence: "CERTAIN",
  verdict: "APPROVE",
  gap_kind: "none",
  repair_owner: "none",
  findings: [],
  evidence: ["Latest valid specification is coherent."],
  specification_delta: "No revision required.",
})}`;
const echo = `Evidence is unavailable.\nSUMMARY:${canonicalJson({
  confidence: "POSSIBLE",
  evidence_complete: false,
  findings: [],
  unresolved: ["No exact answer is established."],
})}`;
function blockedDraft(): Uint8Array {
  const fixture = genericSpecificationFixture();
  const question = "Which exact standard applies?";
  return persistedSpecificationDraft(
    {
      ...fixture.draft,
      disposition: "blocked",
      planning_readiness_reason: "A material evidence question remains open.",
      open_questions: [{ question, owner: "evidence", blocking: true, source_item_indexes: [0] }],
    },
    fixture.request,
    [
      {
        target: {
          kind: "discovered_question",
          question_id: definitionQuestionId({
            requestId: fixture.request.request_id,
            question,
            owner: "evidence",
            sourceItemIndex: null,
            material: true,
          }),
        },
        status: "pending",
        claim: "Evidence did not resolve this question.",
        rationale: "The admitted Echo output reports the gap.",
        support: [],
      },
    ]
  );
}
function readyOutputs(): string[] {
  return [
    orientation(),
    Buffer.from(persistedSpecificationDraft(genericSpecificationFixture().draft)).toString("utf8"),
    pass,
    approve,
  ];
}
function completionInput(service: OrchestrationService, runId: string) {
  const context = service.checkpointer.loadRunById(runId);
  if (context === undefined || context.terminalDirective?.action !== "complete")
    throw new Error("positive Define run missing");
  const terminal = context.terminalDirective;
  const product = terminal.artifacts.find((ref) => ref.kind === "specification");
  if (product === undefined) throw new Error("product missing");
  return {
    checkpointer: service.checkpointer,
    context,
    terminal,
    originState: "admitting_specification",
    latestProduct: {
      selector: "terminal_artifact" as const,
      schema_id: "penny.specification.v1",
      product_schema_version: 1,
      product_id: product.artifact_id,
      sha256: product.content_digest,
    },
    artifactReader: service.artifacts,
    projectRoot,
  };
}

describe("active trace-bound Define review and completion", () => {
  it("admits a reviewed ready product only with exact V2 receipts, integrity, envelope and trace", async () => {
    using service = new OrchestrationService({
      projectRoot,
      env: environment(),
      modelClient: new Client(readyOutputs()),
      playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
    });
    const runId = "define-stage3-ready";
    const terminal = await service.execute(start(runId));
    if (terminal.action !== "complete") throw new Error("Define did not complete");
    const input = completionInput(service, runId);
    expect(service.checkpointer.completionAdmission(runId)).toBeDefined();
    expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(true);
    const ref = (kind: string, branchId: string | null = null) => {
      const found = terminal.artifacts.find(
        (row) => row.kind === kind && row.branch_id === branchId
      );
      if (found === undefined) throw new Error(`${kind} missing`);
      return found;
    };
    const trace = ref("definition-trace", "trace");
    const product = ref("specification");
    expect(
      validateDefinitionTrace(
        JSON.parse(service.artifacts.readById(trace.artifact_id).toString("utf8"))
      ).product_ref
    ).toEqual(product);
    for (const kind of ["validity", "quality"]) {
      const receipt = validateReviewReceiptV2(
        JSON.parse(
          service.artifacts.readById(ref("review-receipt", kind).artifact_id).toString("utf8")
        )
      );
      expect(receipt.subject.trace_ref).toEqual(trace);
      expect(service.artifacts.metadata(receipt.review_report_ref).upstream_refs).toContainEqual(
        trace
      );
    }
    const integrity = validateSpecificationProductIntegrity(
      JSON.parse(
        service.artifacts
          .readById(ref("specification-product-integrity", "integrity").artifact_id)
          .toString("utf8")
      )
    );
    const envelope = validateSpecificationProductEnvelope(
      JSON.parse(
        service.artifacts
          .readById(ref("specification-product-envelope").artifact_id)
          .toString("utf8")
      )
    );
    expect(integrity.trace_ref).toEqual(trace);
    expect(envelope.trace_ref).toEqual(trace);
    expect(envelope.integrity_ref).toEqual(ref("specification-product-integrity", "integrity"));
    const selected = [...input.context.selectedArtifacts];
    const reviewer = new DefinePlaybook(undefined, service.artifacts, service.checkpointer);
    input.context.stateId = "verifying_specification";
    input.context.selectedArtifacts = selected.filter((row) => row.kind !== "definition-trace");
    expect(reviewer.dispatch(RunContext.fromSnapshot(input.context.snapshot()))).toMatchObject({
      action: "incomplete",
      met: false,
      result: { incomplete_reason: "host_mechanical_check_failed" },
    });
    expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(false);
    input.context.selectedArtifacts = selected.map((row) =>
      row.kind === "definition-trace" ? { ...row, content_digest: "f".repeat(64) } : row
    );
    input.context.stateId = "verifying_specification";
    expect(reviewer.dispatch(RunContext.fromSnapshot(input.context.snapshot()))).toMatchObject({
      action: "incomplete",
      met: false,
      result: { incomplete_reason: "host_mechanical_check_failed" },
    });
    expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(false);
    input.context.selectedArtifacts = selected;
    input.context.stateId = "complete";
    expect(
      evaluateDefineLatestReviewedSpecificationDod({
        ...input,
        terminal: {
          ...input.terminal,
          artifacts: input.terminal.artifacts.filter((row) => row.kind !== "definition-trace"),
        },
      }).passed
    ).toBe(false);
  });

  it("completes a reviewed blocked specification without turning an unsupported question into ready", async () => {
    const client = new Client([
      orientation("evidence"),
      echo,
      Buffer.from(blockedDraft()).toString("utf8"),
      pass,
      approve,
    ]);
    using service = new OrchestrationService({
      projectRoot,
      env: environment(),
      modelClient: client,
      playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
    });
    const runId = "define-stage3-blocked";
    const terminal = await service.execute(start(runId));
    if (terminal.action !== "complete") throw new Error("Define did not complete");
    const input = completionInput(service, runId);
    const product = terminal.artifacts.find((ref) => ref.kind === "specification");
    const traceRef = terminal.artifacts.find((ref) => ref.kind === "definition-trace");
    if (product === undefined || traceRef === undefined) throw new Error("blocked graph missing");
    const specification: unknown = JSON.parse(
      service.artifacts.readById(product.artifact_id).toString("utf8")
    );
    expect(specification).toMatchObject({
      disposition: "blocked",
      planning_handoff: { planning_ready: false },
    });
    const trace = validateDefinitionTrace(
      JSON.parse(service.artifacts.readById(traceRef.artifact_id).toString("utf8"))
    );
    expect(trace.readiness.blocking_question_ids).toHaveLength(1);
    expect(trace.question_resolutions[0]?.status).toBe("pending");
    expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(true);
  });

  it.each(["author", "evidence"] as const)(
    "after reframing to %s completes with only evidence from the current assignment",
    async (route) => {
      const blocked = Buffer.from(blockedDraft()).toString("utf8");
      const fail = `The framing needs revision.\nSUMMARY:${canonicalJson({
        confidence: "CERTAIN",
        verdict: "FAIL",
        gap_kind: route === "evidence" ? "evidence_gap" : "analysis_gap",
        repair_owner: route === "evidence" ? "echo" : "piper",
        findings: ["Revisit the current question before handoff."],
        evidence: ["The transition still must not be executed."],
        specification_delta: "Preserve the blocker without inventing a standard.",
      })}`;
      const newEcho = echo.replace(
        "Evidence is unavailable.",
        "The follow-up also found no evidence."
      );
      const client = new Client([
        orientation("evidence"),
        echo,
        blocked,
        fail,
        orientation(route),
        ...(route === "evidence" ? [newEcho] : []),
        blocked,
        pass,
        approve,
      ]);
      using service = new OrchestrationService({
        projectRoot,
        env: environment(),
        modelClient: client,
        playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
      });
      const runId = `define-stage3-reframe-${route}`;
      const terminal = await service.execute(start(runId));
      const input = completionInput(service, runId);
      const reports = input.context.selectedArtifacts.filter(
        (ref) => ref.phase === "gathering_definition_evidence" && ref.kind === "agent-output"
      );
      const earlier = reports[0];
      if (terminal.action !== "complete" || earlier === undefined)
        throw new Error("Current blocked graph missing");
      expect(service.artifacts.readById(earlier.artifact_id).toString()).toBe(echo);
      const current = route === "evidence" ? reports[1] : undefined;
      if (route === "evidence" && current === undefined) throw new Error("New Echo report missing");
      const wanted = current === undefined ? [] : [current];
      const isEcho = (ref: { phase: string }) => ref.phase === "gathering_definition_evidence";
      expect(terminal.artifacts.filter(isEcho)).toEqual(wanted);
      for (const invocation of client.invocations.slice(-3)) {
        expect(invocation.inputArtifacts.filter(isEcho)).toEqual(wanted);
      }
      const ref = terminal.artifacts.find((item) => item.kind === "definition-trace");
      if (ref === undefined) throw new Error("Current trace missing");
      const trace = validateDefinitionTrace(
        JSON.parse(service.artifacts.readById(ref.artifact_id).toString())
      );
      expect(trace.support_refs.filter(isEcho)).toEqual(wanted);
      expect(trace.readiness).toMatchObject({ disposition: "blocked" });
      expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(true);
      if (current !== undefined) {
        input.context.selectedArtifacts = input.context.selectedArtifacts.filter(
          (item) => item.artifact_id !== current.artifact_id
        );
        expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(false);
      }
    }
  );

  it("changes a reviewed-ready candidate to a blocked candidate through a fresh evidence assignment", async () => {
    const fail = `An external requirement remains unknown.\nSUMMARY:${canonicalJson({
      confidence: "CERTAIN",
      verdict: "FAIL",
      gap_kind: "evidence_gap",
      repair_owner: "echo",
      findings: ["Find the exact standard or mark this question as blocking."],
      evidence: ["No current source establishes the applicable standard."],
      specification_delta: "Reframe and preserve the unknown if still unresolved.",
    })}`;
    const client = new Client([
      ...readyOutputs().slice(0, 2),
      fail,
      orientation("evidence"),
      echo,
      Buffer.from(blockedDraft()).toString("utf8"),
      pass,
      approve,
    ]);
    using service = new OrchestrationService({
      projectRoot,
      env: environment(),
      modelClient: client,
      playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
    });
    const runId = "define-stage3-ready-to-evidence";
    const terminal = await service.execute(start(runId));
    expect(terminal.action).toBe("complete");
    expect(client.invocations.map((invocation) => invocation.agent)).toEqual([
      "piper",
      "rhea",
      "vera",
      "piper",
      "echo",
      "rhea",
      "vera",
      "carren",
    ]);
    const input = completionInput(service, runId);
    expect(
      JSON.parse(service.artifacts.readById(input.latestProduct.product_id).toString())
    ).toMatchObject({
      disposition: "blocked",
      planning_handoff: { planning_ready: false },
      execution_started: false,
    });
    expect(evaluateDefineLatestReviewedSpecificationDod(input).passed).toBe(true);
  });

  it.each([false, true])(
    "reopens a second admission write (substitute older report: %s)",
    async (substitute) => {
      const env = environment();
      const runId = `define-stage3-acquisition-restart-${substitute}`;
      const blocked = Buffer.from(blockedDraft()).toString("utf8");
      const fail = `Reframe before publishing.\nSUMMARY:${canonicalJson({
        confidence: "CERTAIN",
        verdict: "FAIL",
        gap_kind: "evidence_gap",
        repair_owner: "echo",
        findings: ["The first search did not settle the question."],
        evidence: ["The source is not yet established."],
        specification_delta: "Try the newly authorized exact assignment.",
      })}`;
      let writes = 0;
      const registration = {
        ...DEFINE_PLAYBOOK_REGISTRATION,
        construct: (options: Parameters<typeof DEFINE_PLAYBOOK_REGISTRATION.construct>[0]) =>
          new DefinePlaybook(
            options.artifactRevisions,
            options.artifactStore,
            options.checkpointer,
            (point) => {
              if (point === "gathering_definition_evidence:admission-persistence" && ++writes === 2)
                throw new Error("second admission crash");
            }
          ),
      };
      using first = new OrchestrationService({
        projectRoot,
        env,
        modelClient: new Client([
          orientation("evidence"),
          echo,
          blocked,
          fail,
          orientation("evidence"),
          echo,
        ]),
        playbookRegistration: registration,
      });
      await expect(first.execute(start(runId))).rejects.toThrow("second admission crash");
      const before = first.checkpointer.loadRunById(runId);
      if (before === undefined) throw new Error("No checkpoint at the acquisition crash");
      expect(before.pendingDirective).toBeNull();
      const assignment = before.selectedArtifacts
        .filter((ref) => ref.kind === "evidence-admission")
        .at(-1);
      const reports = before.selectedArtifacts.filter(
        (ref) => ref.phase === "gathering_definition_evidence" && ref.kind === "agent-output"
      );
      const [earlier, current] = reports;
      if (assignment === undefined || earlier === undefined || current === undefined)
        throw new Error("Both acquisitions must be retained");
      expect(earlier.artifact_id).not.toBe(current.artifact_id);
      expect(earlier.content_digest).toBe(current.content_digest);
      const orphan = first.artifacts.refFor(
        runId,
        assignment.phase,
        assignment.branch_id,
        assignment.kind,
        assignment.operation_id,
        2
      );
      if (orphan === null)
        throw new Error("No final admission orphan at the selected assignment coordinate");
      expect(
        validateEvidenceAdmissionV2(
          JSON.parse(first.artifacts.readById(orphan.artifact_id).toString())
        ).support_slots[0]?.ref
      ).toEqual(current);
      if (substitute) {
        // Only the older, same-byte report remains selected; it cannot fill the current slot.
        before.selectedArtifacts = before.selectedArtifacts.filter(
          (ref) => ref.artifact_id !== current.artifact_id
        );
        first.checkpointer.saveRun(before, "fixture_stale_echo_selection", { run_id: runId });
      }
      const client = new Client([blocked, pass, approve]);
      using reopened = new OrchestrationService({
        projectRoot,
        env,
        modelClient: client,
        playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
      });
      const request = {
        schema_version: 2 as const,
        action: "recover" as const,
        identity: start(runId).identity,
      };
      if (substitute) {
        expect(await reopened.execute(request)).toMatchObject({
          action: "incomplete",
          met: false,
          result: { incomplete_reason: "definition_evidence_assignment_invalid" },
        });
        expect(reopened.checkpointer.completionAdmission(runId)).toBeUndefined();
        expect(client.invocations).toEqual([]);
        return;
      }
      const terminal = await reopened.execute(request);
      if (terminal.action !== "complete") throw new Error("Reopened acquisition did not complete");
      expect(client.invocations.map((call) => call.agent)).toEqual(["rhea", "vera", "carren"]);
      expect(terminal.artifacts.filter((ref) => ref.kind === "evidence-admission")).toEqual([
        orphan,
      ]);
      expect(
        terminal.artifacts.filter((ref) => ref.phase === "gathering_definition_evidence")
      ).toEqual([current]);
      expect(await reopened.execute(request)).toEqual(terminal);
      expect(
        evaluateDefineLatestReviewedSpecificationDod(completionInput(reopened, runId)).passed
      ).toBe(true);
    }
  );

  it("refuses fresh assurance without a target-bound contract and preserves checkpoints across registration changes", async () => {
    const env = environment();
    const terminalId = "define-stage3-retained-terminal-binding";
    const runningId = "define-stage3-retained-pending-binding";
    using service = new OrchestrationService({
      projectRoot,
      env,
      modelClient: new Client(readyOutputs()),
      playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
    });
    const terminal = await service.execute(start(terminalId));
    const before = completionInput(service, terminalId);
    const binding = before.context.registrationContractBinding;
    if (binding === undefined) throw new Error("No active Define binding");
    const priorContract = {
      ...DEFINE_PLAYBOOK_REGISTRATION.contract,
      objective:
        "Produce one evidence-grounded specification assessment through separate orientation, specification authorship, host sealing, objective verification, and quality critique without taskification or execution.",
    };
    // Exercise independent replay, not a rewrite of an already admitted terminal.
    const unbound = RunContext.fromSnapshot({
      ...before.context.snapshot(),
      registration_contract_binding: {
        ...binding,
        contract_sha256: sha256(canonicalJson(priorContract)),
      },
    });
    expect(
      evaluateDefineLatestReviewedSpecificationDod({ ...before, context: unbound }).passed
    ).toBe(false);
    expect(service.handle(start(runningId)).action).toBe("invoke_agent");
    const pending = service.checkpointer.loadRun(start(runningId).identity).snapshot();
    const envelope = service.checkpointer.completionAdmission(terminalId);
    const reader = new Client([]);
    using changed = new OrchestrationService({
      projectRoot,
      env,
      modelClient: reader,
      playbookRegistration: { ...DEFINE_PLAYBOOK_REGISTRATION, contract: priorContract },
    });
    for (const action of ["status", "recover"] as const) {
      expect(
        await changed.execute({ schema_version: 2, action, identity: start(terminalId).identity })
      ).toEqual(terminal);
      expect(
        await changed.execute({ schema_version: 2, action, identity: start(runningId).identity })
      ).toMatchObject({
        action: "error",
        result: { code: "REGISTRATION_CONTRACT_MISMATCH", checkpoint_unchanged: true },
      });
    }
    expect(changed.checkpointer.completionAdmission(terminalId)).toEqual(envelope);
    expect(changed.checkpointer.loadRun(start(runningId).identity).snapshot()).toEqual(pending);
    expect(reader.invocations).toEqual([]);
  });

  it("recovers after a V2 receipt write without replacing it or skipping the review order", async () => {
    const vars = environment();
    const runId = "define-stage3-recovery";
    let fault = true;
    const registration = {
      ...DEFINE_PLAYBOOK_REGISTRATION,
      construct: (options: Parameters<typeof DEFINE_PLAYBOOK_REGISTRATION.construct>[0]) =>
        new DefinePlaybook(
          options.artifactRevisions,
          options.artifactStore,
          options.checkpointer,
          (point) => {
            if (point === "verifying_specification:receipt-persistence" && fault) {
              fault = false;
              throw new Error("receipt crash");
            }
          }
        ),
    };
    using first = new OrchestrationService({
      projectRoot,
      env: vars,
      modelClient: new Client(readyOutputs()),
      playbookRegistration: registration,
    });
    await expect(first.execute(start(runId))).rejects.toThrow("receipt crash");
    const before = first.checkpointer.loadRunById(runId);
    expect(before?.selectedArtifacts.some((ref) => ref.kind === "review-receipt")).toBe(false);
    const receipt = first.artifacts.refFor(
      runId,
      "verifying_specification",
      "validity",
      "review-receipt",
      `define-review-receipt-validity:${sha256(runId).slice(0, 32)}`,
      1
    );
    if (receipt === null) throw new Error("orphan validity receipt missing");
    expect(
      validateReviewReceiptV2(
        JSON.parse(first.artifacts.readById(receipt.artifact_id).toString("utf8"))
      ).review_kind
    ).toBe("validity");
    using recovered = new OrchestrationService({
      projectRoot,
      env: vars,
      modelClient: new Client([approve]),
      playbookRegistration: DEFINE_PLAYBOOK_REGISTRATION,
    });
    expect(
      (
        await recovered.execute({
          schema_version: 2,
          action: "recover",
          identity: start(runId).identity,
        })
      ).action
    ).toBe("complete");
    const context = recovered.checkpointer.loadRunById(runId);
    expect(
      context?.selectedArtifacts.filter(
        (ref) => ref.kind === "review-receipt" && ref.branch_id === "validity"
      )
    ).toEqual([receipt]);
    expect(
      evaluateDefineLatestReviewedSpecificationDod(completionInput(recovered, runId)).passed
    ).toBe(true);
  });
});
