import { registerModelProfileTool } from "./model-profile-tool.js";
import { registerTool } from "../../lib/pi-tool-registration.js";
/**
 * Skill Invocation Extension
 *
 * Drives TypeScript state-machine skills through the shared orchestration service.
 *
 * Architecture:
 *   Penny → skill tool → TypeScript OrchestrationService → Pi SDK workers →
 *   immutable owner artifacts → durable TypeScript checkpoints → terminal result.
 *
 * Key principle: Penny's context window stays clean without making semantic
 * memory the output authority. The execution owner persists exact final-output
 * bytes before parsing SUMMARY and passes only the trusted ref plus bounded
 * routing/evidence metadata to the orchestrator.
 *
 * Agent invocation: The shared orchestration service dispatches registered
 * workers through PiAgentClient and isolated Pi SDK sessions. The direct
 * subagent tool's subprocess runner is separate; this extension does not
 * invoke another tool through ExtensionContext. Worker progress reaches the
 * caller through the skill tool's partial updates.
 */

import {
  requestBrowserDispatcher,
  type BrowserDispatcher,
} from "@penny/orchestration/browser-dispatcher";
import * as path from "path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "crypto";
import type {
  BeforeAgentStartEvent,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  SessionStartEvent,
  Theme,
  AgentToolResult,
  AgentToolUpdateCallback,
  ToolRenderResultOptions,
} from "@earendil-works/pi-coding-agent";
import { Container, Spacer, Text } from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";
import {
  PRODUCT_IDENTITY,
  composeModelSelector,
  ModelProfileError,
  PROFILE_NAME_PATTERN,
  validateModelSelector,
  type ModelProfileSelector,
  OrchestrationService,
  PLAYBOOK_REGISTRY,
  selectedCompositionAssurance,
  validateCompositionAssurance,
  assertExistingStartAssurance,
  CompositionAssuranceAdmissionError,
  canonicalJson,
  nativeArtifactInputs,
  nativeStartRequest,
  recoverAdmittedArtifactInputs,
  JsonValueSchema,
  validateContract,
  acquireProjectStateAccess,
  PennyStateResolutionError,
  ProjectStateBusyError,
  resolvePennyRuntimeState,
  resolvePngMediaLimits,
  type OrchestrationProgressEvent,
  type RunContext,
} from "@penny/orchestration";
import {
  SkillResult,
  formatResult,
  formatNegativeDiagnostics,
  truncateForPrevious,
  getFinalOutputFromSkillResult,
  detectSkillMode,
  reconstructResumeChain,
  isClarificationEscalation,
  isSkillProgressDetails,
  parseRepairDiagnostics,
  parseSealDiagnostics,
  type ActiveSkillProgress,
  type SkillProgressDetails,
  type SkillProgressMode,
  type SkillToolDetails,
} from "./skill-utils.js";
import {
  ArtifactClientError,
  parseArtifactRef,
  readArtifactsById,
  readArtifactOutput,
  type ArtifactRef,
} from "./artifact-client.js";
import { parseInputArtifacts, type InputArtifactsV2 } from "./input-artifacts.js";
import { skillArtifactInputs } from "./skill-context-inputs.js";
import { parseArtifactDispatchPause } from "./dispatch-control.js";
import {
  readChainCheckpoint,
  saveChainCheckpoint,
  type ChainCheckpoint,
} from "./chain-checkpoint.js";
import {
  persistSkillChainHandoff,
  skillChainInput,
  validateSkillChainHandoff,
} from "./skill-chain-artifacts.js";
import {
  discoverSkillsFromDirectory,
  modelInvocableSkills,
  validateUnifiedSkillRegistryPackages,
  type SkillDiscovery,
} from "./skill-discovery.js";
import { alignNativeSkillInstruction } from "./skill-prompt.js";
import { resolveSkillIngress, type SkillIngressResolution } from "./skill-ingress.js";
import { terminalImagePresentation } from "./terminal-image.js";
import { PlaybookUiOwner } from "./playbook-ui.js";
import { confirmDefineRevision, DefineRevisionInquiry } from "./define-revision-review.js";

import {
  parseCurrentSkillResult,
  skillFeedbackReportRefs,
  skillResultNodes,
} from "@penny/orchestration";
import { createLogger, setSessionId } from "../../lib/logger/logger.js";

const logger = createLogger("skill");

import { mapWithConcurrencyLimit } from "../subagent/agent-runner.js";

type SkillIngressResolver = typeof resolveSkillIngress;

function stateFailureDiagnostic(error: PennyStateResolutionError): string {
  if (error.code === "STATE_MAINTENANCE_BUSY") return error.message;
  const details = error.details;
  const versions =
    details.actualSchemaVersion === undefined || details.requiredSchemaVersion === undefined
      ? ""
      : ` (${details.actualSchemaVersion} → ${details.requiredSchemaVersion})`;
  const recovery =
    details.recoveryAction === undefined ? "" : `; recovery=${details.recoveryAction}`;
  return `${error.code}: ${details.component ?? "retained"} state unavailable${versions}${recovery}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Abort one TypeScript skill invocation without converting it to success. */
function abortError(skillName: string): Error {
  return Object.assign(new Error(`Skill '${skillName}' invocation was interrupted`), {
    name: "AbortError",
    code: "SKILL_ABORTED" as const,
  });
}

// ============================================================
// Configuration
// ============================================================

interface SkillConfig {
  skillsDir: string;
}

let config: SkillConfig;

// ============================================================
// Skill Discovery
// ============================================================

function discoverSkills(): SkillDiscovery[] {
  const discovered = discoverSkillsFromDirectory(config.skillsDir, {
    onMetadataError: (skill) =>
      logger.debug("Skill metadata parse failed; unified package validation will refuse", {
        skill,
      }),
  });
  return [
    ...validateUnifiedSkillRegistryPackages({
      skillsDir: config.skillsDir,
      registry: PLAYBOOK_REGISTRY,
      discoveredSkills: discovered,
    }),
  ];
}

// ============================================================
// TypeScript orchestration
// ============================================================

interface SkillRunProgress {
  readonly stage: SkillProgressDetails["stage"];
  readonly message: string;
  readonly skill_name: string;
  readonly session_id: string;
  readonly state_id?: string;
  readonly agents?: readonly string[];
  readonly workers_completed?: number;
  readonly workers_total?: number;
  readonly boundary_action?: string;
}

type SkillRunProgressSink = (progress: SkillRunProgress) => void;
type SkillToolUpdate = AgentToolUpdateCallback<SkillToolDetails | undefined>;

function emitSkillProgress(
  onUpdate: SkillToolUpdate | undefined,
  details: SkillProgressDetails
): void {
  onUpdate?.({
    content: [{ type: "text", text: details.message }],
    details,
  });
}

function runProgressFromOrchestration(
  skillName: string,
  sessionId: string,
  event: OrchestrationProgressEvent
): SkillRunProgress {
  if (event.event === "phase_started") {
    const agents = [...new Set(event.workers.map((worker) => worker.agent))];
    const displayedAgents = agents.slice(0, 3);
    const moreAgents = agents.length > displayedAgents.length ? `, +${agents.length - 3} more` : "";
    const workerLabel =
      event.workers.length === 1
        ? (agents[0] ?? "agent")
        : `${event.workers.length} workers (${displayedAgents.join(", ")}${moreAgents})`;
    const repair = event.workers.every((worker) => worker.execution_purpose === "routing_repair")
      ? " routing repair"
      : "";
    return {
      stage: "phase_started",
      message: `${skillName} — ${event.state_id}${repair} with ${workerLabel}`,
      skill_name: skillName,
      session_id: sessionId,
      state_id: event.state_id,
      agents,
      workers_completed: 0,
      workers_total: event.workers.length,
    };
  }
  if (event.event === "worker_completed") {
    return {
      stage: "worker_completed",
      message: `${skillName} — ${event.worker.agent} finished ${event.state_id} (${event.completed_workers}/${event.total_workers})`,
      skill_name: skillName,
      session_id: sessionId,
      state_id: event.state_id,
      agents: [event.worker.agent],
      workers_completed: event.completed_workers,
      workers_total: event.total_workers,
    };
  }
  if (event.event === "worker_failed") {
    return {
      stage: "worker_failed",
      message: `${skillName} — ${event.state_id} stopped after ${event.failed_workers}/${event.total_workers} worker failures`,
      skill_name: skillName,
      session_id: sessionId,
      state_id: event.state_id,
      workers_total: event.total_workers,
    };
  }
  if (event.event === "host_operation_progress") {
    const completed =
      event.progress.completed_units === undefined
        ? ""
        : event.progress.total_units === undefined
          ? ` (${event.progress.completed_units})`
          : ` (${event.progress.completed_units}/${event.progress.total_units})`;
    return {
      stage: "host_operation_progress",
      message: `${skillName} — ${event.state_id} ${event.operation_kind}: ${event.progress.progress_class}${completed}`,
      skill_name: skillName,
      session_id: sessionId,
      state_id: event.state_id,
    };
  }
  const labels: Record<
    Extract<OrchestrationProgressEvent, { event: "boundary_reached" }>["action"],
    string
  > = {
    await_user: "awaiting user input",
    complete: "engine complete; checking output",
    incomplete: "incomplete",
    error: "stopped with an error",
    cancelled: "cancelled",
    paused: "paused",
    status: "status returned",
  };
  return {
    stage: "boundary_reached",
    message: `${skillName} — ${labels[event.action]}`,
    skill_name: skillName,
    session_id: sessionId,
    ...(event.state_id ? { state_id: event.state_id } : {}),
    boundary_action: event.action,
  };
}

/** Recovery reuses admission; it never replaces it. Compare the immutable intake
 * request and its upstream refs, not the changing selected-artifact set.
 * No retry materialization, selection, or checkpoint mutation occurs here. */
function assertExistingInputAdmission(input: {
  service: OrchestrationService;
  existing: RunContext;
  registration: Extract<SkillIngressResolution, { ok: true }>["registration"];
  goal: string;
  constraints: Record<string, unknown>;
  inputArtifacts: InputArtifactsV2 | undefined;
}): void {
  const { service, existing, registration } = input;
  const admission = registration.start_admission;
  if (admission === undefined) throw new Error("SKILL_RECOVERY_BINDING_INVALID: no admission");
  const kind = existing.identity.playbook === "research" ? "research-request" : "decision-request";
  const operationId = `${kind}:${createHash("sha256").update(existing.identity.run_id).digest("hex").slice(0, 32)}`;
  const requestRef = service.artifacts.refFor(
    existing.identity.run_id,
    "intake",
    null,
    kind,
    operationId,
    1
  );
  if (
    requestRef === null ||
    requestRef.content_schema?.schema_id !== admission.schema_id ||
    requestRef.content_schema.schema_version !== admission.schema_version ||
    !existing.selectedArtifacts.some((ref) => canonicalJson(ref) === canonicalJson(requestRef)) ||
    service.artifacts.lastVersion(existing.identity.run_id, "intake", null, kind, operationId) !== 1
  ) {
    throw new Error("SKILL_RECOVERY_BINDING_INVALID: original request unavailable");
  }
  const metadata = service.artifacts.metadata(requestRef);
  if (metadata.producer !== "host:request-admission" || metadata.parent_ref !== null)
    throw new Error("SKILL_RECOVERY_BINDING_INVALID: original request metadata");
  // Research also binds host-owned context envelopes. They are not caller
  // composition inputs and must remain selected, exact and readable.
  const originalRefs = metadata.upstream_refs.filter((ref) => {
    service.artifacts.read(ref);
    if (
      existing.identity.playbook === "research" &&
      ref.kind === "context-source-ref" &&
      ref.phase === "context_binding" &&
      ref.run_id === existing.identity.run_id
    ) {
      if (
        !existing.selectedArtifacts.some(
          (selected) => canonicalJson(selected) === canonicalJson(ref)
        )
      )
        throw new Error("SKILL_RECOVERY_BINDING_INVALID: original context unavailable");
      return false;
    }
    return true;
  });
  const retryRefs = (nativeArtifactInputs(input.inputArtifacts)?.artifacts ?? []).map(
    (binding) => binding.ref
  );
  const sortedRefs = (refs: readonly ArtifactRef[]) =>
    [...refs].sort((left, right) => left.artifact_id.localeCompare(right.artifact_id));
  if (canonicalJson(sortedRefs(retryRefs)) !== canonicalJson(sortedRefs(originalRefs)))
    throw new Error(
      "SKILL_RECOVERY_BINDING_INVALID: input_artifacts differ from original admission"
    );
  const prepared = admission.prepare(
    {
      schema_version: 2,
      action: "start",
      identity: existing.identity,
      goal: input.goal,
      constraints: validateContract(
        Type.Record(Type.String(), JsonValueSchema),
        input.constraints,
        "skill retry constraints"
      ),
      project_root: existing.projectRoot,
      trust_profile: existing.trustProfile,
      ...(input.inputArtifacts === undefined ? {} : { input_artifacts: input.inputArtifacts }),
    },
    { artifactReader: service.artifacts }
  );
  if (
    canonicalJson(prepared.admission_data) !== service.artifacts.read(requestRef).toString("utf8")
  )
    throw new Error("SKILL_RECOVERY_BINDING_INVALID: request differs from original admission");
}

async function executeTypeScriptSkillUnchecked(
  skillName: string,
  params: {
    goal: string;
    session_id?: string;
    constraints?: Record<string, unknown>;
    /** Caller-approved override applied to every worker without changing SSOT defaults. */
    model?: string;
    model_profile?: string;
    model_selector_origin?: ModelProfileSelector["model_selector_origin"];
    /** Exact IDs supplied explicitly by the caller, from any run. */
    input_artifacts?: string[];
    context_artifacts?: string[];
    previous_artifact_designation?: "binding" | "context";
    /** Exact predecessor inserted automatically by skill-chain composition. */
    chain_input_artifacts?: InputArtifactsV2;
  },
  cwd: string,
  signal: AbortSignal | undefined,
  ctx: ExtensionContext,
  onRunProgress: SkillRunProgressSink | undefined,
  ingressResolver: SkillIngressResolver = resolveSkillIngress,
  hostRuntime: SkillInvocationRuntime = {}
): Promise<SkillResult> {
  if (signal?.aborted) {
    throw abortError(skillName);
  }
  const projectRoot = path.resolve(cwd);
  const ingress: SkillIngressResolution = ingressResolver({
    projectRoot,
    skillsDir: config.skillsDir,
    name: skillName,
  });
  if (!ingress.ok) {
    return {
      success: false,
      session_id: params.session_id || "",
      skill_name: skillName,
      state: "error",
      requires_approval: false,
      steps_total: 0,
      agents_invoked: [],
      errors: [`${ingress.code}: ${ingress.message}`],
      refusal_code: ingress.code,
    };
  }
  const sessionId = params.session_id || `skill-${randomUUID()}`;
  const runId = sessionId;
  hostRuntime.ui?.assertAvailable(projectRoot, runId);
  onRunProgress?.({
    stage: "preparing",
    message: `Preparing ${skillName}`,
    skill_name: skillName,
    session_id: sessionId,
  });
  const constraints =
    params.constraints && typeof params.constraints === "object" ? params.constraints : {};
  const { user_response: clarificationResponse, ...workflowConstraints } = constraints;
  const chainInput = params.chain_input_artifacts
    ? parseInputArtifacts(params.chain_input_artifacts)
    : undefined;
  const explicitRefs = (
    await readArtifactsById({
      artifactIds: params.input_artifacts ?? [],
      projectRoot,
      env: process.env,
    })
  ).map((read) => read.ref);
  const contextRefs = (
    await readArtifactsById({
      artifactIds: params.context_artifacts ?? [],
      projectRoot,
      env: process.env,
    })
  ).map((read) => read.ref);
  let inputArtifacts = skillArtifactInputs({ nativeRefs: explicitRefs, contextRefs, chainInput });
  const trustedProject =
    typeof ctx.isProjectTrusted === "function" ? ctx.isProjectTrusted() : false;
  // Always register the worker-read memory provider because every catalog
  // agent declares its exact memory.read surface. Missing service configuration
  // becomes a typed tool-call error; it never removes declared tools.
  const memory = await import("@penny/memory-extension");
  const readEnv: Record<string, string> = {};
  const copy = (name: string) => {
    const value = process.env[name];
    if (value && value.trim().length > 0) readEnv[name] = value;
  };
  for (const name of [
    "PENNY_MEMORY_MCP_ENDPOINT",
    "PENNY_MEMORY_PALACE_ID",
    "PENNY_MEMORY_PRINCIPAL_ID",
    "PENNY_MEMORY_TRUST_MODE",
    "PENNY_MEMORY_ISOLATION_BOUNDARY_ID",
    "PENNY_MEMORY_DATA_ROOT_ID",
    "PENNY_MEMORY_MAX_RESPONSE_BYTES",
    "PENNY_MEMORY_REQUEST_TIMEOUT_MS",
  ]) {
    copy(name);
  }
  const tokenFile = process.env.PENNY_MEMORY_MCP_TOKEN_FILE;
  const tokenEnvName = process.env.PENNY_MEMORY_MCP_TOKEN_ENV;
  if (tokenFile?.trim()) {
    readEnv.PENNY_MEMORY_MCP_TOKEN_FILE = tokenFile;
  } else if (tokenEnvName?.trim()) {
    readEnv.PENNY_MEMORY_MCP_TOKEN_ENV = tokenEnvName;
    const secret = process.env[tokenEnvName];
    if (secret?.trim()) readEnv[tokenEnvName] = secret;
  }
  readEnv.PENNY_RUNTIME_ROLE = "worker-read";
  const workerExtensionReplacements = [
    {
      // The skill host owns this capability and its exact ambient source identity.
      // Composition happens before factories, not by hiding/filtering registered tools.
      source: memory.memoryExtensionSource,
      extension: {
        name: "memory-worker-read",
        factory: memory.createMemoryExtension({ env: readEnv }),
        hidden: true,
      },
    },
  ];
  const service = new OrchestrationService({
    projectRoot,
    env: process.env,
    profileProjectRoot: pennyProfileRoot(),
    ...(params.model === undefined ? {} : { modelOverride: params.model }),
    workerExtensionReplacements,
    ...(hostRuntime.browserDispatcher === undefined
      ? {}
      : { browserDispatcher: hostRuntime.browserDispatcher }),
    playbookName: skillName,
  });
  let serviceRetained = false;
  try {
    const identity = {
      schema_version: 2 as const,
      run_id: runId,
      session_id: sessionId,
      playbook: skillName,
      engine_owner: "typescript" as const,
    };
    const onOrchestrationProgress = (event: OrchestrationProgressEvent): void => {
      onRunProgress?.(runProgressFromOrchestration(skillName, sessionId, event));
    };

    const existing = service.checkpointer.loadRunById(runId);
    const modelSelection = {
      ...(params.model === undefined ? {} : { model: params.model }),
      ...(params.model_profile === undefined ? {} : { model_profile: params.model_profile }),
      ...(params.model_selector_origin === undefined
        ? {}
        : { model_selector_origin: params.model_selector_origin }),
    };
    validateModelSelector(modelSelection);
    if (
      existing !== undefined &&
      (params.model_profile !== undefined ||
        (existing.modelSelection !== undefined && params.model !== undefined)) &&
      (existing.modelSelection?.model_profile !== params.model_profile ||
        existing.modelSelection?.model !== params.model)
    ) {
      throw new Error(
        "SKILL_RECOVERY_BINDING_INVALID: reuse the original model selector for this run; edit its publication or start a new run"
      );
    }
    if (inputArtifacts !== undefined && existing === undefined) {
      for (const binding of inputArtifacts.artifacts) service.artifacts.read(binding.ref);
    }
    if (existing?.admittedInputArtifacts !== undefined)
      inputArtifacts = parseInputArtifacts(
        recoverAdmittedArtifactInputs(existing.admittedInputArtifacts, inputArtifacts)
      );
    const nativeInputs = nativeArtifactInputs(inputArtifacts);
    if (existing !== undefined && (skillName === "define" || skillName === "plan")) {
      const admission = ingress.registration.start_admission;
      const binding = existing.registrationContractBinding;
      if (admission === undefined || binding?.registration_sha256 === undefined)
        throw new Error("SPECIFICATION_ASSURANCE_BINDING_INVALID: missing run binding");
      const retryConstraints = validateContract(
        Type.Record(Type.String(), JsonValueSchema),
        workflowConstraints,
        "skill retry constraints"
      );
      const requestedAssurance = retryConstraints.specification_assurance;
      if (requestedAssurance !== "reviewed_definition" && requestedAssurance !== "semantic_only") {
        throw new Error("SPECIFICATION_ASSURANCE_BINDING_INVALID: missing or invalid retry policy");
      }
      const existingAssurance = selectedCompositionAssurance(existing, service.artifacts).value;
      const supportedDefineRegistrationSha256 =
        existingAssurance.mode === "reviewed_definition"
          ? existingAssurance.producer.registration_sha256
          : null;
      const projectId = resolvePennyRuntimeState(projectRoot, { env: process.env }).projectId;
      const retry = {
        schema_version: 2 as const,
        action: "start" as const,
        identity,
        goal: params.goal,
        constraints: retryConstraints,
        project_root: projectRoot,
        trust_profile: existing.trustProfile,
        ...(inputArtifacts === undefined ? {} : { input_artifacts: inputArtifacts }),
      };
      const prepared = admission.prepare(nativeStartRequest(retry), {
        artifactReader: service.artifacts,
        assurance: {
          artifacts: service.artifacts,
          checkpointer: service.checkpointer,
          project_id: projectId,
          project_root: projectRoot,
          supported_define_registration_sha256: supportedDefineRegistrationSha256,
          consumer: {
            run_id: runId,
            registration_name: skillName,
            contract_sha256: binding.contract_sha256,
            registration_sha256: binding.registration_sha256,
          },
        },
      });
      const data = prepared.admission_data;
      if (typeof data !== "object" || data === null || !("native" in data))
        throw new Error("SPECIFICATION_ASSURANCE_BINDING_INVALID: missing native retry");
      const refs =
        nativeInputs?.artifacts
          .map((item) => item.ref)
          .filter(
            (ref) => ref.content_schema?.schema_id === PRODUCT_IDENTITY.specification.schema_id
          ) ?? [];
      if (refs.length > 1) throw new Error("SPECIFICATION_ASSURANCE_BINDING_INVALID: inputs");
      assertExistingStartAssurance({
        artifacts: service.artifacts,
        checkpointer: service.checkpointer,
        project_id: projectId,
        project_root: projectRoot,
        supported_define_registration_sha256: supportedDefineRegistrationSha256,
        consumer: {
          run_id: runId,
          registration_name: skillName,
          contract_sha256: binding.contract_sha256,
          registration_sha256: binding.registration_sha256,
        },
        invocation: retryConstraints,
        request_bytes: canonicalJson(data.native),
        request_schema: {
          schema_id: admission.schema_id,
          schema_version: admission.schema_version,
        },
        specification_ref: refs[0] ?? null,
        mode: refs.length === 0 ? "not_applicable" : requestedAssurance,
      });
    } else if (existing !== undefined && (skillName === "research" || skillName === "decide")) {
      assertExistingInputAdmission({
        service,
        existing,
        registration: ingress.registration,
        goal: params.goal,
        constraints: workflowConstraints,
        inputArtifacts: nativeInputs,
      });
    } else if (nativeInputs !== undefined && existing !== undefined) {
      throw new Error(
        `run '${runId}' already exists; input_artifacts cannot be changed on recovery`
      );
    }
    let directive;
    if (existing !== undefined && clarificationResponse !== undefined) {
      const gate = existing.pendingDirective;
      if (gate?.action !== "await_user") {
        throw new Error(`run '${runId}' is not awaiting clarification`);
      }
      directive = await service.execute(
        {
          schema_version: 2,
          action: "respond",
          identity,
          gate_id: gate.gate_id,
          challenge: gate.challenge,
          response: clarificationResponse,
        },
        signal,
        onOrchestrationProgress
      );
    } else if (existing !== undefined) {
      directive = await service.execute(
        {
          schema_version: 2,
          action: "recover",
          identity,
        },
        signal,
        onOrchestrationProgress
      );
    } else {
      const request = {
        schema_version: 2,
        action: "start",
        identity,
        goal: params.goal,
        constraints: workflowConstraints,
        project_root: projectRoot,
        trust_profile: trustedProject ? "trusted-interactive" : "hardened-untrusted",
        ...modelSelection,
        ...(inputArtifacts ? { input_artifacts: inputArtifacts } : {}),
      };
      const revisionSignal = hostRuntime.singleRevisionSession;
      if (
        revisionSignal !== undefined &&
        skillName === "define" &&
        trustedProject &&
        ctx.hasUI &&
        ctx.mode === "tui" &&
        clarificationResponse === undefined &&
        workflowConstraints.schema_version === 2 &&
        workflowConstraints.specification_assurance === "reviewed_definition" &&
        isRecord(workflowConstraints.request) &&
        workflowConstraints.request.mode === "revise"
      ) {
        const gateSignal =
          signal === undefined ? revisionSignal : AbortSignal.any([signal, revisionSignal]);
        directive = await service.executeWithDefineRevisionReview(
          request,
          (review) => confirmDefineRevision(review, ctx, gateSignal),
          gateSignal,
          onOrchestrationProgress
        );
      } else {
        directive = await service.execute(request, signal, onOrchestrationProgress);
      }
    }

    // The returned directive is durable engine truth; an aborted signal must not
    // hide a terminal that settled during execution.
    const currentRun = service.checkpointer.loadRunById(runId);
    const inputAssuranceRef = currentRun?.selectedArtifacts.find(
      (ref) => ref.kind === "composition-assurance"
    );
    const inputAssurance =
      inputAssuranceRef === undefined || currentRun === undefined
        ? undefined
        : (() => {
            const { ref, value } = selectedCompositionAssurance(currentRun, service.artifacts);
            return {
              mode: value.mode,
              specification_artifact_id: value.specification_ref?.artifact_id ?? null,
              assurance_ref: ref,
            };
          })();
    const agentsInvoked = service.checkpointer
      .events(runId)
      .map((event) => event.payload.agent)
      .filter((agent): agent is string => typeof agent === "string");

    if (directive.action === "await_user") {
      const nativeUi =
        trustedProject && ctx.hasUI && ctx.mode === "tui"
          ? await hostRuntime.ui?.prepare({ service, directive, projectRoot })
          : undefined;
      serviceRetained = nativeUi !== undefined;
      return {
        success: false,
        session_id: sessionId,
        skill_name: skillName,
        state: directive.state_id,
        requires_approval: false,
        steps_total: agentsInvoked.length,
        agents_invoked: agentsInvoked,
        errors: [],
        ...(inputAssurance === undefined ? {} : { input_assurance: inputAssurance }),
        continuation: {
          kind: "clarification",
          identity: directive.identity,
          gate_id: directive.gate_id,
          challenge: directive.challenge,
          resume_invocation: {
            skill_name: skillName,
            session_id: sessionId,
            goal: params.goal,
            constraints: validateContract(
              Type.Record(Type.String(), JsonValueSchema),
              workflowConstraints,
              "skill resume constraints"
            ),
            ...(inputArtifacts?.artifacts.some((binding) => binding.designation === "context")
              ? {
                  input_artifacts: inputArtifacts.artifacts
                    .filter((binding) => binding.designation !== "context")
                    .map((binding) => binding.ref.artifact_id),
                  context_artifacts: inputArtifacts.artifacts
                    .filter((binding) => binding.designation === "context")
                    .map((binding) => binding.ref.artifact_id),
                }
              : params.input_artifacts === undefined
                ? {}
                : { input_artifacts: params.input_artifacts }),
            ...((existing?.modelSelection?.model ?? params.model)
              ? { model: existing?.modelSelection?.model ?? params.model }
              : {}),
            ...((existing?.modelSelection?.model_profile ?? params.model_profile)
              ? { model_profile: existing?.modelSelection?.model_profile ?? params.model_profile }
              : {}),
          },
        },
        escalation: {
          questions: directive.questions.map((question, index) => ({
            id: question.id,
            label: `Clarification ${index + 1}`,
            prompt: question.prompt,
            options: [],
            allowOther: true,
          })),
          ...(nativeUi === undefined ? {} : { trustedTransportCapability: nativeUi.capability }),
          unknown_reason:
            nativeUi?.text ?? `The TypeScript ${skillName} run requires user clarification.`,
          previous_state: existing?.previousState || undefined,
        },
      };
    }

    if (directive.action === "paused") {
      const pause = parseArtifactDispatchPause(directive);
      return {
        success: false,
        session_id: pause.identity.session_id,
        skill_name: pause.identity.playbook,
        state: pause.state_id,
        requires_approval: false,
        steps_total: agentsInvoked.length,
        agents_invoked: agentsInvoked,
        errors: [],
        retriable: pause.retryable,
        dispatch_pause: pause,
        recovery: pause.recovery,
        ...(inputAssurance === undefined ? {} : { input_assurance: inputAssurance }),
      };
    }

    if (
      directive.action === "complete" ||
      directive.action === "incomplete" ||
      directive.action === "error" ||
      directive.action === "cancelled"
    ) {
      const outputRefValue = directive.result.output_artifact_ref;
      const outputRef =
        outputRefValue === null || outputRefValue === undefined
          ? undefined
          : parseArtifactRef(outputRefValue);
      const partialRefValue = directive.result.best_partial_artifact_refs;
      const partialRefs = Array.isArray(partialRefValue)
        ? partialRefValue.map((value) => parseArtifactRef(value))
        : [];
      const repairDiagnostics = directive.result.repair_diagnostics;
      const sealDiagnostics = directive.result.seal_diagnostics;
      const result: SkillResult = {
        success: directive.action === "complete" && directive.met === true,
        session_id: sessionId,
        skill_name: skillName,
        state: directive.status,
        requires_approval: false,
        steps_total: agentsInvoked.length,
        agents_invoked: agentsInvoked,
        errors: directive.unresolved.map(String),
        // Some shared negative terminals record met only on the directive.
        result:
          directive.result.met === undefined
            ? { ...directive.result, met: directive.met }
            : directive.result,
        ...(inputAssurance === undefined ? {} : { input_assurance: inputAssurance }),
        output_artifact_ref: outputRef,
        ...(partialRefs.length > 0 ? { best_partial_artifact_refs: partialRefs } : {}),
        ...(directive.action !== "complete" &&
        directive.met === false &&
        repairDiagnostics !== undefined
          ? { repair_diagnostics: parseRepairDiagnostics(repairDiagnostics) }
          : {}),
        ...(directive.action !== "complete" &&
        directive.met === false &&
        sealDiagnostics !== undefined
          ? { seal_diagnostics: parseSealDiagnostics(sealDiagnostics) }
          : {}),
      };
      const reports = skillFeedbackReportRefs(result, directive.identity.run_id);
      return reports.length === 0 ? result : { ...result, feedback_report_refs: reports };
    }

    throw new Error(`TypeScript orchestration stopped at unexpected action '${directive.action}'`);
  } finally {
    if (!serviceRetained) service.close();
  }
}

function pennyProfileRoot(): string {
  return process.env.PROJECT_ROOT || fileURLToPath(new URL("../../..", import.meta.url));
}

/** Admission/recovery binding refusals are failed invocations, never downgraded runs. */
async function executeTypeScriptSkill(
  ...args: Parameters<typeof executeTypeScriptSkillUnchecked>
): Promise<SkillResult> {
  try {
    return await executeTypeScriptSkillUnchecked(...args);
  } catch (error) {
    const code =
      error instanceof ModelProfileError
        ? "MODEL_PROFILE_REFUSED"
        : error instanceof DefineRevisionInquiry
          ? error.message
          : error instanceof CompositionAssuranceAdmissionError
            ? error.refusal.code
            : error instanceof Error &&
                /^(?:SPECIFICATION_(?:ASSURANCE|REVISION)_|SKILL_RECOVERY_BINDING_INVALID:)/u.test(
                  error.message
                )
              ? error.message.split(":")[0]
              : undefined;
    if (code === undefined) throw error;
    return {
      success: false,
      session_id: args[1].session_id ?? "",
      skill_name: args[0],
      state: "refused",
      requires_approval: false,
      steps_total: 0,
      agents_invoked: [],
      errors: [error instanceof ModelProfileError ? error.message : code],
      ...(error instanceof ModelProfileError
        ? { refusal_code: "MODEL_PROFILE_REFUSED" as const }
        : {}),
    };
  }
}

// ============================================================
// Formatting
// ============================================================

// ============================================================
// Skill Invocation Limits
// ============================================================

const MAX_PARALLEL_SKILLS = 3;
const MAX_CHAIN_STEPS = 10;

// ============================================================
// Skill Parameter Schema
// ============================================================

const ArtifactIdSchema = Type.String({
  pattern: "^art_[a-f0-9]{64}$",
  description: "Exact immutable artifact ID from any prior run",
});
const InputArtifactIdsSchema = Type.Array(ArtifactIdSchema, {
  uniqueItems: true,
  description: "Unique exact artifact IDs verified before the skill run starts",
});

/**
 * Single skill step shape — used in both skills[] and chain[] arrays.
 */
const ModelProfileName = Type.String({
  pattern: PROFILE_NAME_PATTERN,
  description:
    "Exact registered skill profile name, or 'default' for its local default/ordinary selection. Never a path; cannot be combined with model at the same level.",
});

const SkillStep = Type.Object({
  skill_name: Type.String({
    description: "Name of the skill to invoke (e.g., 'research')",
  }),
  goal: Type.String({
    description:
      "The goal or objective for the skill to accomplish. " +
      "In chain mode, {previous} becomes the prior skill's exact terminal artifact ID; payload bytes are never substituted.",
  }),
  input_artifacts: Type.Optional(InputArtifactIdsSchema),
  context_artifacts: Type.Optional(
    Type.Array(ArtifactIdSchema, {
      uniqueItems: true,
      description:
        "Exact accepted current terminal products as NONBINDING context; never native required inputs, evidence, approval or tool authority",
    })
  ),
  previous_artifact_designation: Type.Optional(
    Type.Union([Type.Literal("binding"), Type.Literal("context")], {
      description:
        "Chain only: explicitly designate the automatic prior terminal as NONBINDING context or native binding input. Default binding preserves typed native ports; no type-based fallback.",
    })
  ),
  session_id: Type.Optional(
    Type.String({
      description: "Override auto-generated session identifier",
    })
  ),
  constraints: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), {
      description:
        "Per-step registered invocation. Define and Plan require {schema_version:2,request:<native constraints>,specification_assurance:'reviewed_definition'|'semantic_only'}. Chain inputs do not select the assurance policy.",
    })
  ),
  model_profile: Type.Optional(ModelProfileName),
  model: Type.Optional(
    Type.String({ description: "Override the model for all agents in this skill step" })
  ),
});

const StepOverride = Type.Object({
  goal: Type.Optional(
    Type.String({
      description: "Override the failed step's goal",
    })
  ),
  constraints: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), {
      description:
        "Override the failed step's caller-admitted constraints. Define and Plan still require the V2 wrapper and explicit assurance; an existing run requires the original invocation. Host liveness and inactivity controls cannot be raised here.",
    })
  ),
});

const SkillParams = Type.Object({
  // Single mode (skill_name + goal are optional because parallel/chain mode
  // doesn't use them; mutual exclusion is enforced in detectSkillMode()).
  skill_name: Type.Optional(
    Type.String({
      description: "Name of the skill to invoke (single mode)",
    })
  ),
  goal: Type.Optional(
    Type.String({
      description: "The goal or objective for the skill to accomplish (single mode)",
    })
  ),
  input_artifacts: Type.Optional(InputArtifactIdsSchema),
  context_artifacts: Type.Optional(
    Type.Array(ArtifactIdSchema, {
      uniqueItems: true,
      description:
        "Exact accepted current terminal products as NONBINDING context; never native required inputs, evidence, approval or tool authority",
    })
  ),
  session_id: Type.Optional(
    Type.String({
      description: "Unique session identifier (auto-generated if not provided)",
    })
  ),
  constraints: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), {
      description:
        "Registered invocation constraints. Define and Plan require {schema_version:2,request:<native constraints>,specification_assurance:'reviewed_definition'|'semantic_only'}. The policy is required even without a Specification input.",
    })
  ),
  model_profile: Type.Optional(ModelProfileName),
  model: Type.Optional(
    Type.String({
      description:
        "Test/caller model override applied to every agent in this invocation; production defaults remain in agent SSOT frontmatter.",
    })
  ),
  // Parallel mode — invoke multiple skills concurrently (max 3).
  skills: Type.Optional(
    Type.Array(SkillStep, {
      description:
        "Invoke multiple skills in parallel. " + `Max ${MAX_PARALLEL_SKILLS} concurrent skills.`,
    })
  ),

  // Chain mode — invoke skills sequentially with exact terminal-artifact handoff.
  chain: Type.Optional(
    Type.Array(SkillStep, {
      description:
        "Invoke skills sequentially with exact terminal artifact IDs; {previous} is an artifact marker, not payload text. " +
        `Max ${MAX_CHAIN_STEPS} steps. Stops on first error — use resume_chain to recover.`,
    })
  ),

  // Resume a failed chain from its checkpoint.
  resume_chain: Type.Optional(
    Type.String({
      description:
        "Resume a failed chain by its chain_session_id. " +
        "Skips completed steps, resumes from the failed step. " +
        "Use step_overrides to modify the failed step's goal or constraints.",
    })
  ),

  // Override parameters for a specific step when resuming a chain.
  step_overrides: Type.Optional(
    Type.Record(Type.Number({ minimum: 0 }), StepOverride, {
      description:
        "Per-step overrides when resuming a chain. " +
        "Key is the step index (0-based). Only the failed step is applied; others are ignored.",
    })
  ),
});

/** Statically-derived shape of the `skill` tool's validated parameters. */
type SkillToolParams = Static<typeof SkillParams>;

export { detectSkillMode } from "./skill-utils.js";

// ============================================================
// TypeScript composition
// ============================================================

/**
 * Run multiple skills concurrently with concurrency limiting.
 *
 * Each parallel skill gets an independent session and independent exact inputs.
 * On abort, pending skills are cancelled and partial results returned.
 */
async function executeSkillsParallel(
  skills: Array<{
    skill_name: string;
    goal: string;
    input_artifacts?: string[];
    context_artifacts?: string[];
    previous_artifact_designation?: "binding" | "context";
    session_id?: string;
    constraints?: Record<string, unknown>;
    model?: string;
    model_profile?: string;
    model_selector_origin?: ModelProfileSelector["model_selector_origin"];
  }>,
  cwd: string,
  signal: AbortSignal | undefined,
  ctx: ExtensionContext,
  onUpdate: SkillToolUpdate | undefined,
  ingressResolver: SkillIngressResolver = resolveSkillIngress,
  hostRuntime: SkillInvocationRuntime = {}
): Promise<SkillResult> {
  if (skills.some((skill) => skill.previous_artifact_designation !== undefined))
    throw new Error("previous_artifact_designation is only valid for a chain step");
  const parallelSessionId = `parallel-${Date.now()}`;
  let finished = 0;
  const total = skills.length;
  const active = new Map<number, SkillRunProgress>();
  const emitAggregate = (
    stage: SkillProgressDetails["stage"],
    latest?: { readonly index: number; readonly progress: SkillRunProgress }
  ): void => {
    const activeSkills: ActiveSkillProgress[] = [...active.entries()].map(([index, progress]) => ({
      index,
      skill_name: progress.skill_name,
      ...(progress.state_id ? { state_id: progress.state_id } : {}),
      agents: progress.agents ?? [],
    }));
    const activeText = [...active.entries()]
      .map(([index, progress]) => `${index + 1}:${progress.message}`)
      .join(" · ");
    const statusText = activeText
      ? ` · ${activeText}`
      : finished === 0
        ? ` · preparing ${total} skills`
        : "";
    emitSkillProgress(onUpdate, {
      kind: "progress",
      mode: "parallel",
      stage,
      message: `Parallel ${finished}/${total} finished${statusText}`,
      skill_name: "parallel",
      session_id: parallelSessionId,
      skills_finished: finished,
      skills_total: total,
      active_skills: activeSkills,
      ...(latest?.progress.state_id ? { state_id: latest.progress.state_id } : {}),
      ...(latest?.progress.agents ? { agents: latest.progress.agents } : {}),
    });
  };

  emitAggregate("composition_started");
  const results = await mapWithConcurrencyLimit(
    skills,
    MAX_PARALLEL_SKILLS,
    async (skill, index) => {
      const result = await executeTypeScriptSkill(
        skill.skill_name,
        {
          goal: skill.goal,
          input_artifacts: skill.input_artifacts,
          context_artifacts: skill.context_artifacts,
          previous_artifact_designation: skill.previous_artifact_designation,
          session_id: skill.session_id,
          constraints: skill.constraints,
          model: skill.model,
          model_profile: skill.model_profile,
          model_selector_origin: skill.model_selector_origin,
        },
        cwd,
        signal,
        ctx,
        (progress) => {
          active.set(index, progress);
          emitAggregate(progress.stage, { index, progress });
        },
        ingressResolver,
        hostRuntime
      );
      active.delete(index);
      finished += 1;
      emitAggregate("item_finished");
      return result;
    }
  );

  const allSucceeded = results.every((r) => r.success);
  const allErrors = results.flatMap((r) => r.errors);
  const allAgents = results.flatMap((r) => r.agents_invoked);

  return {
    success: allSucceeded,
    session_id: parallelSessionId,
    skill_name: "parallel",
    state: allSucceeded ? "complete" : "partial",
    requires_approval: false,
    session_room: undefined,
    steps_total: total,
    agents_invoked: allAgents,
    errors: allErrors,
    mode: "parallel",
    parallel_results: results,
  };
}

/**
 * Run skills sequentially with exact terminal-artifact handoff and durable
 * owner-only XDG checkpoint/resume state. A bounded preview may be retained for
 * display, but it never replaces the canonical ref.
 */
async function executeSkillsChain(
  chain: Array<{
    skill_name: string;
    goal: string;
    input_artifacts?: string[];
    context_artifacts?: string[];
    previous_artifact_designation?: "binding" | "context";
    session_id?: string;
    constraints?: Record<string, unknown>;
    model?: string;
    model_profile?: string;
    model_selector_origin?: ModelProfileSelector["model_selector_origin"];
  }>,
  cwd: string,
  signal: AbortSignal | undefined,
  ctx: ExtensionContext,
  onUpdate: SkillToolUpdate | undefined,
  resumeFrom?: string,
  stepOverrides?: Record<number, { goal?: string; constraints?: Record<string, unknown> }>,
  ingressResolver: SkillIngressResolver = resolveSkillIngress,
  hostRuntime: SkillInvocationRuntime = {}
): Promise<SkillResult> {
  const results: SkillResult[] = [];
  let startStep = 0;
  let chainSessionId: string;
  let checkpoint: ChainCheckpoint;
  let previousHandoffRef: ReturnType<typeof parseArtifactRef> | undefined;
  let finalOutputRef: ReturnType<typeof parseArtifactRef> | undefined;
  const projectRoot = path.resolve(cwd);
  const projectState = resolvePennyRuntimeState(projectRoot, { env: process.env });
  const progressMode: SkillProgressMode = resumeFrom ? "resume" : "chain";

  if (resumeFrom) {
    const recovered = readChainCheckpoint(resumeFrom, projectRoot, process.env);
    if (!recovered) {
      return {
        success: false,
        session_id: resumeFrom,
        skill_name: "chain",
        state: "error",
        requires_approval: false,
        steps_total: 0,
        agents_invoked: [],
        errors: [`Checkpoint not found: ${resumeFrom}`],
        mode: "chain",
      };
    }
    checkpoint = recovered;
    chainSessionId = recovered.chain_session_id;
    for (const storedStep of recovered.steps) {
      const resolved = ingressResolver({
        projectRoot,
        skillsDir: config.skillsDir,
        name: storedStep.skill_name,
      });
      const missingDigest = storedStep.contract_sha256 === undefined;
      const staleBinding =
        resolved.ok && !missingDigest && storedStep.contract_sha256 !== resolved.contract_sha256;
      if (!resolved.ok || missingDigest || staleBinding) {
        const detail = !resolved.ok
          ? `${resolved.code}: ${resolved.message}`
          : missingDigest
            ? "legacy checkpoint has no immutable contract digest"
            : "checkpoint contract digest is stale";
        return {
          success: false,
          session_id: chainSessionId,
          skill_name: "chain",
          state: "failed",
          requires_approval: false,
          steps_total: recovered.total_steps,
          agents_invoked: [],
          errors: [`Chain registration binding failed at step ${storedStep.index + 1}: ${detail}`],
          mode: "chain",
          chain_step: storedStep.index,
          chain_total: recovered.total_steps,
          chain_session_id: chainSessionId,
          chain_error_step: storedStep.index,
          resumable: true,
        };
      }
    }
    const completedSteps = [...recovered.steps]
      .filter((step) => step.status === "complete")
      .sort((left, right) => left.index - right.index);
    for (const done of completedSteps) {
      if (done.input_assurance !== undefined) {
        const bytes = await readArtifactOutput({
          ref: done.input_assurance.assurance_ref,
          projectRoot,
          env: process.env,
        });
        const value = validateCompositionAssurance(JSON.parse(bytes.toString("utf8")));
        using completedService = new OrchestrationService({
          projectRoot,
          env: process.env,
          playbookName: done.skill_name,
        });
        const completedRun = completedService.checkpointer.loadRunById(done.session_id);
        if (completedRun === undefined)
          throw new Error("skill-chain completed assurance has no run");
        const selected = selectedCompositionAssurance(completedRun, completedService.artifacts);
        if (
          selected.ref.artifact_id !== done.input_assurance.assurance_ref.artifact_id ||
          selected.value.binding_sha256 !== value.binding_sha256 ||
          value.consumer.run_id !== done.session_id ||
          value.consumer.registration_name !== done.skill_name ||
          value.mode !== done.input_assurance.mode ||
          (value.specification_ref?.artifact_id ?? null) !==
            done.input_assurance.specification_artifact_id
        ) {
          throw new Error("skill-chain completed step input assurance is stale");
        }
      }
      results.push({
        ...(done.input_assurance === undefined ? {} : { input_assurance: done.input_assurance }),
        success: true,
        session_id: done.session_id,
        skill_name: done.skill_name,
        state: "complete",
        requires_approval: false,
        steps_total: 1,
        agents_invoked: [],
        errors: [],
        mode: "chain",
        chain_step: done.index,
        chain_total: recovered.total_steps,
        chain_session_id: chainSessionId,
        plan: done.result_preview ? { plan_summary: done.result_preview } : undefined,
        output_artifact_ref: done.output_artifact_ref,
      });
      if (done.handoff_artifact_ref) previousHandoffRef = done.handoff_artifact_ref;
      if (done.output_artifact_ref) finalOutputRef = done.output_artifact_ref;
    }

    if (recovered.chain_status === "complete") {
      return {
        success: true,
        session_id: chainSessionId,
        skill_name: "chain",
        state: "complete",
        requires_approval: false,
        steps_total: recovered.total_steps,
        agents_invoked: [],
        errors: [],
        mode: "chain",
        chain_step: recovered.total_steps - 1,
        chain_total: recovered.total_steps,
        chain_session_id: chainSessionId,
        chain_results: results,
        output_artifact_ref: finalOutputRef,
      };
    }

    const reconstruction = reconstructResumeChain(recovered, stepOverrides);
    chain = reconstruction.chain;
    startStep = reconstruction.startStep;
    logger.info("Resuming chain from durable checkpoint", {
      chainSessionId,
      startStep,
      stepsToRun: chain.length,
    });
    emitSkillProgress(onUpdate, {
      kind: "progress",
      mode: "resume",
      stage: "resuming",
      message: `Resuming chain from step ${startStep + 1}/${recovered.total_steps}`,
      skill_name: "chain",
      session_id: chainSessionId,
      skills_finished: startStep,
      skills_total: recovered.total_steps,
      chain_step: startStep,
      chain_total: recovered.total_steps,
    });
  } else {
    chainSessionId = `chain-${randomUUID()}`;
    const createdAt = new Date().toISOString();
    const resolvedChain = chain.map((step) => ({
      step,
      resolution: ingressResolver({
        projectRoot,
        skillsDir: config.skillsDir,
        name: step.skill_name,
      }),
    }));
    const refused = resolvedChain.find((item) => !item.resolution.ok);
    if (refused !== undefined && !refused.resolution.ok) {
      return {
        success: false,
        session_id: chainSessionId,
        skill_name: "chain",
        state: "failed",
        requires_approval: false,
        steps_total: chain.length,
        agents_invoked: [],
        errors: [`${refused.resolution.code}: ${refused.resolution.message}`],
        refusal_code: refused.resolution.code,
        mode: "chain",
        chain_step: resolvedChain.indexOf(refused),
        chain_total: chain.length,
        chain_session_id: chainSessionId,
        chain_error_step: resolvedChain.indexOf(refused),
        resumable: false,
      };
    }
    const steps = resolvedChain.map(({ step, resolution }, index) => {
      if (!resolution.ok) throw new Error("resolved chain registration vanished");
      return {
        index,
        skill_name: step.skill_name,
        contract_sha256: resolution.contract_sha256,
        goal: step.goal,
        input_artifacts: step.input_artifacts,
        context_artifacts: step.context_artifacts,
        previous_artifact_designation: step.previous_artifact_designation,
        session_id: step.session_id || `${step.skill_name}-${randomUUID()}`,
        status: "pending" as const,
        model: step.model,
        model_profile: step.model_profile,
        model_selector_origin: step.model_selector_origin,
        constraints: step.constraints,
      };
    });
    checkpoint = {
      schema_version: 3,
      state_layout_version: 1,
      project_id: projectState.projectId,
      chain_session_id: chainSessionId,
      chain_run_id: chainSessionId,
      chain_goal_summary: chain.map((step) => step.skill_name).join(" → "),
      steps,
      current_step: 0,
      total_steps: steps.length,
      chain_status: "running",
      pending_steps: steps.map((step) => ({
        index: step.index,
        skill_name: step.skill_name,
        contract_sha256: step.contract_sha256,
        goal: step.goal,
        input_artifacts: step.input_artifacts,
        context_artifacts: step.context_artifacts,
        previous_artifact_designation: step.previous_artifact_designation,
        session_id: step.session_id,
        model: step.model,
        model_profile: step.model_profile,
        model_selector_origin: step.model_selector_origin,
        constraints: step.constraints,
      })),
      created_at: createdAt,
      updated_at: createdAt,
    };
    emitSkillProgress(onUpdate, {
      kind: "progress",
      mode: "chain",
      stage: "composition_started",
      message: `Starting chain with ${steps.length} steps`,
      skill_name: "chain",
      session_id: chainSessionId,
      skills_finished: 0,
      skills_total: steps.length,
      chain_step: 0,
      chain_total: steps.length,
    });
  }

  for (let index = 0; index < chain.length; index++) {
    const step = chain[index];
    const stepIndex = startStep + index;
    const stepEntry = checkpoint.steps.find((candidate) => candidate.index === stepIndex);
    if (!stepEntry) {
      throw new ArtifactClientError(
        "ARTIFACT_CONTRACT_INVALID",
        `skill-chain checkpoint is missing step ${stepIndex}`
      );
    }

    let chainInputArtifacts: InputArtifactsV2 | undefined;
    if (previousHandoffRef) {
      try {
        await validateSkillChainHandoff(previousHandoffRef, path.resolve(cwd), process.env);
        chainInputArtifacts = skillChainInput({
          targetRunId: stepEntry.session_id,
          handoffRef: previousHandoffRef,
          designation: step.previous_artifact_designation ?? "binding",
        });
      } catch (error) {
        const code = error instanceof ArtifactClientError ? error.code : "ARTIFACT_MISSING";
        stepEntry.status = "failed";
        stepEntry.error = `Exact predecessor artifact is unavailable (${code})`;
        checkpoint.current_step = stepIndex;
        checkpoint.chain_status = "failed";
        saveChainCheckpoint(checkpoint, projectRoot, process.env);
        return {
          success: false,
          session_id: chainSessionId,
          skill_name: "chain",
          state: "failed",
          requires_approval: false,
          steps_total: checkpoint.total_steps,
          agents_invoked: results.flatMap((result) => result.agents_invoked),
          errors: [stepEntry.error],
          mode: "chain",
          chain_step: stepIndex,
          chain_total: checkpoint.total_steps,
          chain_session_id: chainSessionId,
          chain_error_step: stepIndex,
          chain_results: results,
          resumable: true,
          output_artifact_ref: finalOutputRef,
        };
      }
    }

    checkpoint.current_step = stepIndex;
    checkpoint.chain_status = "running";
    stepEntry.status = "running";
    saveChainCheckpoint(checkpoint, projectRoot, process.env);

    const previousMarker = chainInputArtifacts?.artifacts[0]?.ref.artifact_id ?? "";
    const resolvedGoal = step.goal.replaceAll("{previous}", previousMarker);
    emitSkillProgress(onUpdate, {
      kind: "progress",
      mode: progressMode,
      stage: "composition_started",
      message: `Chain step ${stepIndex + 1}/${checkpoint.total_steps}: ${step.skill_name}`,
      skill_name: "chain",
      session_id: chainSessionId,
      skills_finished: stepIndex,
      skills_total: checkpoint.total_steps,
      chain_step: stepIndex,
      chain_total: checkpoint.total_steps,
    });

    const result = await executeTypeScriptSkill(
      step.skill_name,
      {
        goal: resolvedGoal,
        input_artifacts: step.input_artifacts,
        context_artifacts: step.context_artifacts,
        previous_artifact_designation: step.previous_artifact_designation,
        session_id: stepEntry.session_id,
        constraints: step.constraints,
        model: step.model,
        model_profile: step.model_profile,
        model_selector_origin: step.model_selector_origin,
        chain_input_artifacts: chainInputArtifacts,
      },
      cwd,
      signal,
      ctx,
      (progress) => {
        emitSkillProgress(onUpdate, {
          kind: "progress",
          mode: progressMode,
          stage: progress.stage,
          message: `Chain step ${stepIndex + 1}/${checkpoint.total_steps} · ${progress.message}`,
          skill_name: "chain",
          session_id: chainSessionId,
          ...(progress.state_id ? { state_id: progress.state_id } : {}),
          ...(progress.agents ? { agents: progress.agents } : {}),
          ...(progress.workers_completed === undefined
            ? {}
            : { workers_completed: progress.workers_completed }),
          ...(progress.workers_total === undefined
            ? {}
            : { workers_total: progress.workers_total }),
          ...(progress.boundary_action ? { boundary_action: progress.boundary_action } : {}),
          skills_finished: stepIndex,
          skills_total: checkpoint.total_steps,
          chain_step: stepIndex,
          chain_total: checkpoint.total_steps,
        });
      },
      ingressResolver,
      hostRuntime
    );
    result.mode = "chain";
    // Chain transport is artifact/checkpoint-only; legacy playbook rooms are
    // neither exposed nor retained as chain authority.
    result.session_room = undefined;
    result.chain_step = stepIndex;
    result.chain_total = checkpoint.total_steps;
    result.chain_session_id = chainSessionId;
    results.push(result);

    if (!result.success && result.dispatch_pause) {
      const recovery = result.dispatch_pause.recovery;
      const chainCanResume = recovery.kind !== "saved_but_ineligible";
      // Dispatch pauses preserve exact owner facts. Recoverable runs and unstarted
      // steps remain pending; an ineligible saved run is retained but never called resumable.
      stepEntry.status = chainCanResume ? "running" : "failed";
      if (chainCanResume) {
        delete stepEntry.error;
        delete stepEntry.error_detail;
      } else {
        stepEntry.error = `${result.dispatch_pause.code}: ${result.dispatch_pause.reason}`;
      }
      checkpoint.chain_status = chainCanResume ? "running" : "failed";
      saveChainCheckpoint(checkpoint, projectRoot, process.env);
      return {
        success: false,
        session_id: chainSessionId,
        skill_name: "chain",
        state: "paused",
        requires_approval: false,
        steps_total: checkpoint.total_steps,
        agents_invoked: results.flatMap((item) => item.agents_invoked),
        errors: [],
        mode: "chain",
        chain_step: stepIndex,
        chain_total: checkpoint.total_steps,
        chain_session_id: chainSessionId,
        chain_error_step: stepIndex,
        chain_results: results.slice(0, -1),
        resumable: chainCanResume,
        retriable: result.dispatch_pause.retryable,
        dispatch_pause: result.dispatch_pause,
        recovery,
        ...(result.input_assurance === undefined
          ? {}
          : { input_assurance: result.input_assurance }),
        output_artifact_ref: finalOutputRef,
      };
    }

    if (!result.success) {
      stepEntry.status = "failed";
      stepEntry.error = result.errors.join("; ") || `Step ${stepIndex + 1} failed`;
      stepEntry.error_detail = {
        agent: result.agents_invoked.at(-1) || "unknown",
        stop_reason: result.state,
        timestamp: new Date().toISOString(),
      };
      checkpoint.chain_status = "failed";
      saveChainCheckpoint(checkpoint, projectRoot, process.env);
      emitSkillProgress(onUpdate, {
        kind: "progress",
        mode: progressMode,
        stage: "item_finished",
        message: `Chain step ${stepIndex + 1}/${checkpoint.total_steps} stopped: ${step.skill_name}`,
        skill_name: "chain",
        session_id: chainSessionId,
        skills_finished: stepIndex + 1,
        skills_total: checkpoint.total_steps,
        chain_step: stepIndex,
        chain_total: checkpoint.total_steps,
      });

      const escalation = result.escalation;
      if (isClarificationEscalation(result) && escalation) {
        return {
          success: false,
          session_id: chainSessionId,
          skill_name: "chain",
          state: "awaiting_clarification",
          requires_approval: false,
          steps_total: checkpoint.total_steps,
          agents_invoked: results.flatMap((item) => item.agents_invoked),
          errors: [],
          mode: "chain",
          chain_step: stepIndex,
          chain_total: checkpoint.total_steps,
          chain_session_id: chainSessionId,
          chain_error_step: stepIndex,
          chain_results: results.slice(0, -1),
          resumable: true,
          ...(result.input_assurance === undefined
            ? {}
            : { input_assurance: result.input_assurance }),
          output_artifact_ref: finalOutputRef,
          continuation: result.continuation,
          escalation: {
            questions: escalation.questions,
            ...(escalation.trustedTransportCapability === undefined
              ? {}
              : { trustedTransportCapability: escalation.trustedTransportCapability }),
            unknown_reason:
              `Step ${stepIndex + 1}/${checkpoint.total_steps} (${step.skill_name}) needs clarification before the chain can continue.` +
              (escalation.unknown_reason ? ` ${escalation.unknown_reason}` : ""),
            previous_state: escalation.previous_state,
          },
        };
      }

      return {
        success: false,
        session_id: chainSessionId,
        skill_name: "chain",
        state: "failed",
        requires_approval: false,
        steps_total: checkpoint.total_steps,
        agents_invoked: results.flatMap((item) => item.agents_invoked),
        errors: [
          `Chain stopped at step ${stepIndex + 1}/${checkpoint.total_steps} (${step.skill_name}): ${result.errors.join("; ")}`,
        ],
        mode: "chain",
        chain_step: stepIndex,
        chain_total: checkpoint.total_steps,
        chain_session_id: chainSessionId,
        chain_error_step: stepIndex,
        chain_results: results,
        resumable: true,
        output_artifact_ref: result.output_artifact_ref ?? finalOutputRef,
      };
    }

    const terminalRef = result.output_artifact_ref;
    if (terminalRef) finalOutputRef = terminalRef;
    const hasNextStep = stepIndex + 1 < checkpoint.total_steps;
    if (hasNextStep && !terminalRef) {
      stepEntry.status = "failed";
      stepEntry.error = "Successful skill step has no exact terminal output artifact ref";
      checkpoint.chain_status = "failed";
      saveChainCheckpoint(checkpoint, projectRoot, process.env);
      return {
        success: false,
        session_id: chainSessionId,
        skill_name: "chain",
        state: "failed",
        requires_approval: false,
        steps_total: checkpoint.total_steps,
        agents_invoked: results.flatMap((item) => item.agents_invoked),
        errors: [stepEntry.error],
        mode: "chain",
        chain_step: stepIndex,
        chain_total: checkpoint.total_steps,
        chain_session_id: chainSessionId,
        chain_error_step: stepIndex,
        chain_results: results.slice(0, -1),
        resumable: true,
        output_artifact_ref: finalOutputRef,
      };
    }

    let handoffRef: ReturnType<typeof parseArtifactRef> | undefined;
    if (hasNextStep && terminalRef) {
      try {
        const nextStep = checkpoint.steps.find((candidate) => candidate.index === stepIndex + 1);
        if (!nextStep) {
          throw new ArtifactClientError(
            "ARTIFACT_CONTRACT_INVALID",
            `skill-chain checkpoint is missing target step ${stepIndex + 1}`
          );
        }
        handoffRef = await persistSkillChainHandoff({
          chainRunId: checkpoint.chain_run_id,
          completedStepIndex: stepIndex,
          targetRunId: nextStep.session_id,
          skillName: step.skill_name,
          terminalRef,
          projectRoot: path.resolve(cwd),
          env: process.env,
        });
      } catch (error) {
        const code = error instanceof ArtifactClientError ? error.code : "ARTIFACT_PERSIST_FAILED";
        stepEntry.status = "failed";
        stepEntry.output_artifact_ref = terminalRef;
        stepEntry.error = `Exact skill-chain handoff persistence failed (${code})`;
        checkpoint.chain_status = "failed";
        saveChainCheckpoint(checkpoint, projectRoot, process.env);
        return {
          success: false,
          session_id: chainSessionId,
          skill_name: "chain",
          state: "failed",
          requires_approval: false,
          steps_total: checkpoint.total_steps,
          agents_invoked: results.flatMap((item) => item.agents_invoked),
          errors: [stepEntry.error],
          mode: "chain",
          chain_step: stepIndex,
          chain_total: checkpoint.total_steps,
          chain_session_id: chainSessionId,
          chain_error_step: stepIndex,
          chain_results: results.slice(0, -1),
          resumable: true,
          output_artifact_ref: finalOutputRef,
        };
      }
    }

    stepEntry.status = "complete";
    stepEntry.result_preview = truncateForPrevious(getFinalOutputFromSkillResult(result));
    stepEntry.input_assurance = result.input_assurance;
    stepEntry.output_artifact_ref = terminalRef;
    stepEntry.handoff_artifact_ref = handoffRef;
    previousHandoffRef = handoffRef;
    checkpoint.pending_steps = checkpoint.pending_steps.filter(
      (pending) => pending.index !== stepIndex
    );
    saveChainCheckpoint(checkpoint, projectRoot, process.env);
    emitSkillProgress(onUpdate, {
      kind: "progress",
      mode: progressMode,
      stage: "item_finished",
      message: `Chain step ${stepIndex + 1}/${checkpoint.total_steps} completed: ${step.skill_name}`,
      skill_name: "chain",
      session_id: chainSessionId,
      skills_finished: stepIndex + 1,
      skills_total: checkpoint.total_steps,
      chain_step: stepIndex,
      chain_total: checkpoint.total_steps,
    });
  }

  checkpoint.chain_status = "complete";
  saveChainCheckpoint(checkpoint, projectRoot, process.env);
  return {
    success: true,
    session_id: chainSessionId,
    skill_name: "chain",
    state: "complete",
    requires_approval: false,
    steps_total: checkpoint.total_steps,
    agents_invoked: results.flatMap((result) => result.agents_invoked),
    errors: [],
    mode: "chain",
    chain_step: checkpoint.total_steps - 1,
    chain_total: checkpoint.total_steps,
    chain_session_id: chainSessionId,
    chain_results: results,
    output_artifact_ref: finalOutputRef,
  };
}
// ============================================================
// Extension Registration
// ============================================================

interface SkillInvocationRuntime {
  readonly browserDispatcher?: BrowserDispatcher;
  readonly ui?: PlaybookUiOwner;
  /** Set only by single dispatch, not inherited by chain/parallel/recovery. */
  readonly singleRevisionSession?: AbortSignal;
}

export interface SkillExtensionTestDependencies {
  /** TEST-ONLY registry/config resolution seam for deterministic generic-ingress E2E coverage. */
  readonly skillIngressResolver?: SkillIngressResolver;
}

export default function skillExtension(
  pi: ExtensionAPI,
  testDependencies: SkillExtensionTestDependencies = {}
): void {
  const ui = new PlaybookUiOwner();
  const revisionSession = new AbortController();
  pi.on("session_shutdown", () => {
    revisionSession.abort();
    ui.close();
  });
  config = {
    skillsDir:
      process.env.PENNY_SKILLS_DIR ||
      path.join(process.env.PROJECT_ROOT || process.cwd(), ".pi", "skills"),
  };

  if (process.env.PENNY_RUNTIME_ROLE !== "worker-read") {
    registerModelProfileTool(pi, pennyProfileRoot());
  }

  const discoveredSkills = discoverSkills();
  const ingressResolver: SkillIngressResolver =
    testDependencies.skillIngressResolver ??
    ((input) =>
      resolveSkillIngress({
        ...input,
        skillsDir: config.skillsDir,
        discoveredSkills,
      }));

  // The parsed disable flag alone controls Penny's model-facing listing.
  // Pi discovers all packages normally and filters its own model advertising by that flag.
  const skills = modelInvocableSkills(discoveredSkills);

  pi.on("session_start", async (_event: SessionStartEvent, ctx: ExtensionContext) => {
    const sessionId = ctx.sessionManager.getSessionId();
    setSessionId(sessionId);
  });

  pi.on("before_agent_start", (event: BeforeAgentStartEvent) => {
    const systemPrompt = alignNativeSkillInstruction(event.systemPrompt);
    return systemPrompt === event.systemPrompt ? undefined : { systemPrompt };
  });

  /** Terminal outputs and feedback reports are communicated only after an exact re-read. */
  const verifyTerminalArtifact = async (
    result: SkillResult,
    projectRoot: string
  ): Promise<{
    readonly result: SkillResult;
    readonly terminalImage?: { readonly ref: ArtifactRef; readonly bytes: Buffer };
  }> => {
    const refs = [
      ...(result.output_artifact_ref ? [result.output_artifact_ref] : []),
      ...(result.best_partial_artifact_refs ?? []),
      ...(result.parallel_results ?? []).flatMap((child) =>
        child.output_artifact_ref ? [child.output_artifact_ref] : []
      ),
      ...(result.chain_results ?? []).flatMap((child) =>
        child.output_artifact_ref ? [child.output_artifact_ref] : []
      ),
    ];
    if (result.success && refs.length === 0) {
      throw new ArtifactClientError(
        "ARTIFACT_PERSIST_FAILED",
        "successful skill result is missing its terminal output artifact"
      );
    }
    let terminalImage: { readonly ref: ArtifactRef; readonly bytes: Buffer } | undefined;
    for (const ref of new Map(refs.map((value) => [value.artifact_id, value])).values()) {
      const bytes = await readArtifactOutput({ ref, projectRoot, env: process.env });
      if (
        result.success &&
        result.output_artifact_ref?.artifact_id === ref.artifact_id &&
        ref.media_type === "image/png"
      ) {
        terminalImage = { ref, bytes };
      }
    }
    // Verify each terminal's selected feedback independently of product/image delivery.
    for (const node of skillResultNodes(result)) {
      for (const ref of skillFeedbackReportRefs(node)) {
        await readArtifactOutput({ ref, projectRoot, env: process.env });
      }
    }
    return {
      result,
      ...(terminalImage === undefined ? {} : { terminalImage }),
    };
  };

  registerTool<typeof SkillParams, SkillToolDetails>(pi, {
    name: "skill",
    label: "Invoke Skill",
    description: [
      "Invoke a skill with durable TypeScript state-machine orchestration.",
      "Skills define workflows (phases, transitions, subagent order).",
      "Penny decides WHEN to invoke; skills decide HOW to execute.",
      "Exact agent output is owner-persisted and re-read before SUMMARY routing; single and step inputs may include exact IDs from any run.",
      "Use for engine-backed skills whose listed description matches the task or whose model-hidden contract the user explicitly invokes; do not use for a skill with a dedicated typed Pi-tool entrypoint.",
      "Select an exact per-skill model_profile name, or default; omit it for the local default. Use skill_model_profiles to inspect or manage these lineups. Do not guess a name or combine model and model_profile at the same level.",
      "Use a registered skill name from Pi's <available_skills> system catalog or an explicitly user-invoked model-hidden /skill:<name> contract; descriptions are not repeated here. Before invoking an unfamiliar generic skill, read its SKILL.md Invocation contract (already supplied by native command expansion when explicitly invoked) and supply only its compatible fields. Hidden visibility does not grant registration, private activation, approval or execution authority.",
      "",
      "Modes:",
      "  - Single:  skill({ skill_name, goal })",
      "  - Parallel: skill({ skills: [{ skill_name, goal }, ...] })",
      `    Max ${MAX_PARALLEL_SKILLS} concurrent skills. Each skill runs independently.`,
      "  - Chain:   skill({ chain: [{ skill_name, goal }, ...] })",
      `    Max ${MAX_CHAIN_STEPS} steps. {previous} points to the prior terminal ID; each step may add native input_artifacts and NONBINDING context_artifacts. Set previous_artifact_designation: context to use the automatic predecessor as context (default binding).`,
      "    Stops on first error — use resume_chain to recover from the failed step.",
      "  - Resume:  skill({ resume_chain: chain_session_id, step_overrides?: {...} })",
      "    Skips completed steps, resumes from the failed step.",
    ].join("\n"),
    parameters: SkillParams,
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const browserDispatcher = requestBrowserDispatcher(pi.events, ctx.sessionManager);
      const invocationRuntime: SkillInvocationRuntime = {
        ui,
        ...(browserDispatcher === undefined ? {} : { browserDispatcher }),
      };
      // Every final public result, including early errors, crosses the shared
      // parser before formatting/readback. Rejection is a communication failure;
      // never truncate or return a permissive replacement. Durable engine and
      // chain checkpoints/artifacts remain available for exact recovery.
      const textResult = (value: SkillResult) => {
        const details = parseCurrentSkillResult(value);
        return {
          content: [
            {
              type: "text" as const,
              text: formatResult(details, ctx.ui.theme.fg.bind(ctx.ui.theme)),
            },
          ],
          details,
        };
      };
      // ── Mode detection + routing ──
      const detected = detectSkillMode(params);

      let selectionError: string | undefined;
      try {
        validateModelSelector(params);
        for (const step of [...(params.skills ?? []), ...(params.chain ?? [])])
          validateModelSelector(step);
        if (
          detected.mode === "resume" &&
          (params.model !== undefined || params.model_profile !== undefined)
        ) {
          throw new Error(
            "Chain resume uses the saved selector; edit its publication or start a new chain."
          );
        }
      } catch (error) {
        selectionError = error instanceof Error ? error.message : "Invalid model selector";
      }
      const invocationError = detected.error ?? selectionError;
      if (invocationError !== undefined) {
        const errorResult: SkillResult = {
          success: false,
          session_id: "error",
          skill_name: "skill",
          state: "error",
          requires_approval: false,
          steps_total: 0,
          agents_invoked: [],
          errors: [invocationError],
        };
        return textResult(errorResult);
      }

      let result: SkillResult;
      // Keep the lease through chain publication, including between successive services.
      using access = new DisposableStack();
      try {
        const binding = resolvePennyRuntimeState(path.resolve(ctx.cwd), { env: process.env });
        access.use(acquireProjectStateAccess(binding));
      } catch (failure) {
        const error =
          failure instanceof ProjectStateBusyError
            ? new PennyStateResolutionError(failure.code, failure.message, failure, {
                retryable: true,
              })
            : failure;
        if (!(error instanceof PennyStateResolutionError)) throw error;
        const errorResult: SkillResult = {
          success: false,
          session_id: params.session_id ?? "",
          skill_name: params.skill_name ?? detected.mode,
          state: "error",
          requires_approval: false,
          steps_total: 0,
          agents_invoked: [],
          errors: [stateFailureDiagnostic(error)],
          state_failure: {
            code: error.code,
            details: {
              component: error.details.component ?? "state",
              ...(error.details.recoveryAction === undefined
                ? {}
                : { recoveryAction: error.details.recoveryAction }),
              ...(error.details.actualSchemaVersion === undefined
                ? {}
                : { actualSchemaVersion: error.details.actualSchemaVersion }),
              ...(error.details.requiredSchemaVersion === undefined
                ? {}
                : { requiredSchemaVersion: error.details.requiredSchemaVersion }),
              ...(error.details.upgradeSupported === undefined
                ? {}
                : { upgradeSupported: error.details.upgradeSupported }),
            },
          },
          ...(detected.mode === "single" ? { mode: "single" as const } : {}),
          ...(detected.mode === "parallel" ? { mode: "parallel" as const } : {}),
          ...(detected.mode === "chain" || detected.mode === "resume"
            ? { mode: "chain" as const }
            : {}),
        };
        return textResult(errorResult);
      }

      switch (detected.mode) {
        case "single": {
          // detectSkillMode guarantees skill_name+goal in single mode; re-check
          // defensively since params cross the untyped tool boundary.
          const skillName = params.skill_name;
          const goal = params.goal;
          if (!skillName || !goal) {
            throw new Error("single mode requires skill_name and goal");
          }
          // Reconstruct clean single-mode parameters at the tool boundary.
          const cleanParams = {
            goal,
            input_artifacts: params.input_artifacts,
            context_artifacts: params.context_artifacts,
            session_id: params.session_id,
            constraints: params.constraints,
            model: params.model,
            model_profile: params.model_profile,
          };
          result = await executeTypeScriptSkill(
            skillName,
            cleanParams,
            ctx.cwd,
            signal,
            ctx,
            (progress) => {
              emitSkillProgress(onUpdate, {
                kind: "progress",
                mode: "single",
                ...progress,
              });
            },
            ingressResolver,
            { ...invocationRuntime, singleRevisionSession: revisionSession.signal }
          );
          result.mode = "single";
          break;
        }
        case "parallel": {
          const parallelSkills = (params.skills ?? []).map((step) => ({
            ...step,
            ...composeModelSelector(step, params),
          }));
          if (parallelSkills.length > MAX_PARALLEL_SKILLS) {
            const errResult: SkillResult = {
              success: false,
              session_id: "error",
              skill_name: "parallel",
              state: "error",
              requires_approval: false,
              steps_total: 0,
              agents_invoked: [],
              errors: [
                `Too many parallel skills (${parallelSkills.length}). Max is ${MAX_PARALLEL_SKILLS}.`,
              ],
            };
            return textResult(errResult);
          }
          result = await executeSkillsParallel(
            parallelSkills,
            ctx.cwd,
            signal,
            ctx,
            onUpdate,
            ingressResolver,
            invocationRuntime
          );
          break;
        }
        case "chain": {
          const chainSteps = (params.chain ?? []).map((step) => ({
            ...step,
            ...composeModelSelector(step, params),
          }));
          if (chainSteps.length > MAX_CHAIN_STEPS) {
            const errResult: SkillResult = {
              success: false,
              session_id: "error",
              skill_name: "chain",
              state: "error",
              requires_approval: false,
              steps_total: 0,
              agents_invoked: [],
              errors: [`Too many chain steps (${chainSteps.length}). Max is ${MAX_CHAIN_STEPS}.`],
            };
            return textResult(errResult);
          }
          result = await executeSkillsChain(
            chainSteps,
            ctx.cwd,
            signal,
            ctx,
            onUpdate,
            undefined,
            undefined,
            ingressResolver,
            invocationRuntime
          );
          break;
        }
        case "resume": {
          result = await executeSkillsChain(
            [], // chain steps are reconstructed from checkpoint
            ctx.cwd,
            signal,
            ctx,
            onUpdate,
            params.resume_chain,
            params.step_overrides,
            ingressResolver,
            invocationRuntime
          );
          break;
        }
        default:
          throw new Error(`Unknown mode: ${String(detected.mode)}`);
      }

      const verified = await verifyTerminalArtifact(parseCurrentSkillResult(result), ctx.cwd);
      if (verified.terminalImage !== undefined) {
        const presentation = terminalImagePresentation({
          skillName: verified.result.skill_name,
          ref: verified.terminalImage.ref,
          bytes: verified.terminalImage.bytes,
          limits: resolvePngMediaLimits(process.env),
        });
        return {
          content: presentation.content,
          details: verified.result,
        };
      }
      return textResult(verified.result);
    },

    renderCall(args: SkillToolParams, theme: Theme) {
      // ── Parallel mode ──
      if (args.skills && Array.isArray(args.skills)) {
        const names = args.skills
          .slice(0, 3)
          .map((s) => s.skill_name)
          .join(" + ");
        const more = args.skills.length > 3 ? ` ...+${args.skills.length - 3} more` : "";
        const text =
          theme.fg("toolTitle", "skill ") +
          theme.fg("dim", "[parallel] ") +
          theme.fg("accent", names) +
          theme.fg("dim", more);
        return new Text(text, 0, 0);
      }

      // ── Chain mode ──
      if (args.chain && Array.isArray(args.chain)) {
        const names = args.chain
          .slice(0, 3)
          .map((s) => s.skill_name)
          .join(" → ");
        const more = args.chain.length > 3 ? ` ...+${args.chain.length - 3} more` : "";
        const text =
          theme.fg("toolTitle", "skill ") +
          theme.fg("dim", "[chain] ") +
          theme.fg("accent", names) +
          theme.fg("dim", more);
        return new Text(text, 0, 0);
      }

      // ── Resume mode ──
      if (args.resume_chain) {
        const text =
          theme.fg("toolTitle", "skill ") +
          theme.fg("dim", "[resume] ") +
          theme.fg("accent", args.resume_chain.slice(0, 20));
        return new Text(text, 0, 0);
      }

      // ── Single mode (unchanged) ──
      const skill = skills.find((s) => s.name === args.skill_name);
      const name = skill?.name || args.skill_name || "skill";
      const goal = args.goal?.slice(0, 50) || "...";
      const text =
        theme.fg("toolTitle", "skill ") +
        theme.fg("accent", name) +
        theme.fg("dim", ` "${goal}..."`);
      return new Text(text, 0, 0);
    },

    renderResult(
      result: AgentToolResult<SkillToolDetails | undefined>,
      { expanded, isPartial }: ToolRenderResultOptions,
      theme: Theme
    ) {
      const details = result.details;
      if (isSkillProgressDetails(details)) {
        if (details.stage === "worker_failed") {
          return new Text(theme.fg("error", `Stopping · ${details.message}`), 0, 0);
        }
        if (details.stage === "boundary_reached") {
          if (details.boundary_action === "complete") {
            return new Text(theme.fg("accent", `Finalizing · ${details.message}`), 0, 0);
          }
          if (details.boundary_action === "await_user" || details.boundary_action === "paused") {
            return new Text(theme.fg("warning", `Paused · ${details.message}`), 0, 0);
          }
          if (details.boundary_action === "status") {
            return new Text(theme.fg("accent", `Status · ${details.message}`), 0, 0);
          }
          return new Text(theme.fg("error", `Stopped · ${details.message}`), 0, 0);
        }
        return new Text(theme.fg("accent", `Running · ${details.message}`), 0, 0);
      }
      if (isPartial || !details) {
        const text = result.content.find((item) => item.type === "text");
        return new Text(theme.fg("muted", text?.type === "text" ? text.text : "Running…"), 0, 0);
      }
      if (details.dispatch_pause) {
        return new Text(formatResult(details, theme.fg.bind(theme)), 0, 0);
      }

      // All clarification views share the public text formatter: rendering is read-only and
      // cannot consume/rebind a branch's one-time trusted questionnaire capability.
      if (expanded && details.escalation) {
        return new Text(formatResult(details, theme.fg.bind(theme)), 0, 0);
      }

      // ── Parallel mode ──
      if (details.mode === "parallel" && details.parallel_results) {
        const waiting = details.parallel_results.filter(
          (item) => item.continuation !== undefined
        ).length;
        if (expanded && waiting > 0)
          return new Text(formatResult(details, theme.fg.bind(theme)), 0, 0);
        if (expanded) {
          const container = new Container();
          container.addChild(
            new Text(
              theme.fg(
                details.success ? "success" : "warning",
                `${details.success ? "✓" : "⚠"} ${details.parallel_results.length} skills`
              ),
              0,
              0
            )
          );
          container.addChild(new Text(theme.fg("muted", `Session: ${details.session_id}`), 0, 0));
          container.addChild(new Spacer(1));
          for (const child of details.parallel_results) {
            const icon = child.success ? "✓" : child.dispatch_pause ? "⏸" : "✗";
            const color = child.success ? "success" : child.dispatch_pause ? "warning" : "error";
            container.addChild(new Text(theme.fg(color, `  ${icon} ${child.skill_name}`), 0, 0));
            container.addChild(new Text(theme.fg("muted", `     ${child.session_id}`), 0, 0));
            if (child.dispatch_pause) {
              container.addChild(
                new Text(
                  theme.fg("muted", `     ${child.dispatch_pause.code}: ${child.state}`),
                  0,
                  0
                )
              );
            }
            const diagnostics = formatNegativeDiagnostics(child, theme.fg.bind(theme));
            if (diagnostics) container.addChild(new Text(diagnostics, 0, 0));
          }
          return container;
        }
        const paused = details.parallel_results.filter((item) => item.dispatch_pause).length;
        const pending = waiting + paused;
        const status = details.success ? "✓" : pending > 0 ? "⏸" : "✗";
        return new Text(
          theme.fg(
            details.success ? "success" : pending > 0 ? "warning" : "error",
            waiting > 0
              ? `${status} ${waiting}/${details.parallel_results.length} awaiting user input — expand for branch questionnaires`
              : paused > 0
                ? `${status} ${paused}/${details.parallel_results.length} dispatch paused`
                : `${status} ${details.parallel_results.length} skills`
          ),
          0,
          0
        );
      }

      // ── Chain mode ──
      if (details.mode === "chain") {
        if (!expanded) {
          if (details.success) {
            return new Text(
              theme.fg("success", `✓ chain ${details.chain_total || "?"} steps`),
              0,
              0
            );
          }
          const errorStep = (details.chain_error_step ?? 0) + 1;
          const resumableTag = details.resumable ? " (resumable)" : "";
          return new Text(
            theme.fg(
              "error",
              `✗ chain step ${errorStep}/${details.chain_total || "?"}${resumableTag}`
            ),
            0,
            0
          );
        }
        const container = new Container();
        if (details.success) {
          container.addChild(new Text(theme.fg("success", `✓ chain completed`), 0, 0));
          container.addChild(new Text(theme.fg("muted", `Session: ${details.session_id}`), 0, 0));
          container.addChild(new Text(theme.fg("muted", `Steps: ${details.chain_total}`), 0, 0));
          if (details.chain_results) {
            container.addChild(new Spacer(1));
            for (const r of details.chain_results) {
              container.addChild(
                new Text(
                  theme.fg("text", `  ✓ step ${(r.chain_step ?? 0) + 1}: ${r.skill_name}`),
                  0,
                  0
                )
              );
            }
          }
        } else {
          container.addChild(new Text(theme.fg("error", `✗ chain failed`), 0, 0));
          container.addChild(new Text(theme.fg("muted", `Session: ${details.session_id}`), 0, 0));
          if (details.chain_error_step !== undefined) {
            container.addChild(
              new Text(
                theme.fg(
                  "error",
                  `Failed at step ${details.chain_error_step + 1}/${details.chain_total}`
                ),
                0,
                0
              )
            );
          }
          if (details.resumable) {
            container.addChild(
              new Text(
                theme.fg("warning", `  Resumable via resume_chain: "${details.chain_session_id}"`),
                0,
                0
              )
            );
          }
          if (details.chain_results) {
            container.addChild(new Spacer(1));
            container.addChild(new Text(theme.fg("muted", "Chain steps:"), 0, 0));
            for (const r of details.chain_results) {
              container.addChild(
                new Text(
                  theme.fg(
                    r.success ? "text" : "warning",
                    `  ${r.success ? "✓" : "✗"} step ${(r.chain_step ?? 0) + 1}: ${r.skill_name}`
                  ),
                  0,
                  0
                )
              );
              const diagnostics = formatNegativeDiagnostics(r, theme.fg.bind(theme));
              if (diagnostics) container.addChild(new Text(diagnostics, 0, 0));
            }
          }
        }
        return container;
      }

      if (expanded && details.success && details.session_room) {
        const container = new Container();
        container.addChild(
          new Text(theme.fg("success", `✓ ${details.skill_name} completed`), 0, 0)
        );
        container.addChild(new Spacer(1));
        container.addChild(new Text(theme.fg("muted", `Session: ${details.session_id}`), 0, 0));
        container.addChild(
          new Text(theme.fg("muted", `Phases: ${details.agents_invoked.join(" → ")}`), 0, 0)
        );
        container.addChild(new Text(theme.fg("muted", `Room: ${details.session_room}`), 0, 0));

        // Show approval-required banner when plan needs review
        if (details.requires_approval) {
          container.addChild(new Spacer(1));
          container.addChild(
            new Text(theme.fg("warning", "⛔ APPROVAL REQUIRED — Present to user for review"), 0, 0)
          );
          container.addChild(
            new Text(theme.fg("muted", "Use questionnaire tool: Approve / Refine / Deny"), 0, 0)
          );
        }

        // Show plan steps with details
        const planSteps = details.plan_steps || [];
        if (planSteps.length > 0) {
          container.addChild(new Spacer(1));
          container.addChild(new Text(theme.fg("toolTitle", "Plan Steps:"), 0, 0));
          for (const step of planSteps.slice(0, 15)) {
            const title = step["title"] || String(step);
            const num = step["step"] || step["id"] || "•";
            container.addChild(
              new Text(theme.fg("text", `  ${String(num)}. ${String(title)}`), 0, 0)
            );
          }
          if (planSteps.length > 15) {
            container.addChild(
              new Text(theme.fg("dim", `  ... and ${planSteps.length - 15} more`), 0, 0)
            );
          }
        } else if (details.plan) {
          const steps = details.plan["steps"] || details.plan["tasks"] || [];
          if (isUnknownArray(steps) && steps.length > 0) {
            container.addChild(new Spacer(1));
            container.addChild(new Text(theme.fg("toolTitle", "Steps:"), 0, 0));
            for (const rawStep of steps.slice(0, 15)) {
              const step = isRecord(rawStep) ? rawStep : {};
              const title = step["title"] || step["description"] || rawStep;
              container.addChild(
                new Text(
                  theme.fg(
                    "text",
                    `  ${String(step["id"] || step["step"] || "•")}. ${String(title)}`
                  ),
                  0,
                  0
                )
              );
            }
            if (steps.length > 15) {
              container.addChild(
                new Text(theme.fg("dim", `  ... and ${steps.length - 15} more`), 0, 0)
              );
            }
          }
        }
        return container;
      }

      const text = formatResult(details, theme.fg.bind(theme));
      return new Text(text, 0, 0);
    },
  });

  pi.registerCommand("skills", {
    description: "List available skills",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      const skillList = skills.map((s) => `  ${s.name}: ${s.description}`).join("\n");
      ctx.ui.notify(`Available skills:\n${skillList}`, "info");
    },
  });
}
