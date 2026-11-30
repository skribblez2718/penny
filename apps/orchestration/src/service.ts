import { assertCurrentShippingBuild } from "./build-provenance.js";
import { ArtifactStore } from "./artifact-store.js";
import { ProjectRetentionOwner } from "./catalog-session-retention.js";
import { Checkpointer } from "./checkpointer.js";
import { loadRuntimeConfig, type RuntimeConfig } from "./config.js";
import { OrchestrationRequestSchema, validateContract, type Directive } from "./contracts.js";
import { SkillModelProfiles } from "./model-profiles.js";
import { OrchestrationEngine, type DefineRevisionReview } from "./engine.js";
import { CompositionAssuranceAdmissionError } from "./composition-assurance.js";
import { ChildWorkflowRuntimeOwner } from "./child-workflows/owner.js";
import type { HostOperationAdapterV1 } from "./host-operations/contracts.js";
import type { HostOperationResultCacheV1 } from "./host-operations/result-cache.js";
import {
  HostCapacityProjectAuthority,
  HostOperationCapacityAuthority,
} from "./host-operations/capacity-authority.js";
import {
  HostOperationCapacityRuntimeBinding,
  type HostOperationCapacityRuntimeOptions,
} from "./host-operations/capacity-runtime.js";
import { HostOperationLeaseAuthority } from "./host-operations/lease-authority.js";
import {
  HostOperationRuntimeOwner,
  type HostOperationFaultPointV1,
  type HostOperationUseValidatorV1,
} from "./host-operations/owner.js";
import {
  PiAgentClient,
  type ModelClient,
  type InlineExtension,
  type WorkerExtensionSourceReplacement,
} from "./model-client.js";
import { ReceiptAuthority } from "./receipts.js";
import type { EffectEvidenceProviderV1 } from "./skill-contracts/effects.js";
import { ResearchContextOwner, type ResearchContextProviderHandlers } from "./research-context.js";
import { ObservabilityClient } from "./observability.js";
import { OrchestrationRunner, WorkerExecutor, type OrchestrationProgressSink } from "./worker.js";
import {
  PLAYBOOK_REGISTRY,
  resolvePlaybook,
  validateRegistrationContract,
  type PlaybookRegistration,
  type PlaybookRegistry,
  type OrdinaryHostFaultV1,
} from "./playbooks/registry.js";

export interface OrchestrationServiceOptions {
  readonly browserDispatcher?: import("./browser-dispatcher.js").BrowserDispatcher;
  readonly projectRoot: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Host-owned Penny installation root, never an input artifact or downstream target. */
  readonly profileProjectRoot?: string;
  /** Host-owned profile resolver seam for deterministic tests. */
  readonly modelProfiles?: SkillModelProfiles;
  readonly modelClient?: ModelClient;
  /** Caller-approved override for every worker in this invocation, including child workflows. */
  readonly modelOverride?: string;
  readonly dispatchMode?: () => string | undefined;
  /** Owner-supplied worker extension factories (e.g. worker-read memory). Not a tool list. */
  readonly workerExtensions?: readonly InlineExtension[];
  /** Exact ambient entry files replaced before loading by their host-owned scoped providers. */
  readonly workerExtensionReplacements?: readonly WorkerExtensionSourceReplacement[];
  /** Which registered playbook this service drives. Defaults to research. */
  readonly playbookName?: string;
  /** Optional exact registration injection for tests and dedicated host entrypoints. */
  readonly playbookRegistration?: PlaybookRegistration;
  /** Identifier-only document/approved-KB context resolvers owned by the host. */
  readonly researchContextProviders?: ResearchContextProviderHandlers;
  /** Optional trusted immutable effect-trace snapshot provider. Absence means unknown. */
  readonly effectEvidenceProvider?: EffectEvidenceProviderV1;
  /** Enable/disable internal depth-one child execution. Ordinary skill services default on. */
  readonly enableChildWorkflows?: boolean;
  /** @deprecated Compatibility alias; true still enables the same production owner. */
  readonly enableCandidateChildWorkflows?: true;
  /** Exact registry used by the depth-one child owner; tests may supply isolated fixtures. */
  readonly childWorkflowRegistry?: PlaybookRegistry;
  /** Trusted host adapters. Registration remains the authority; an absent adapter fails closed. */
  readonly hostOperationAdapters?: ReadonlyMap<string, HostOperationAdapterV1>;
  /** Host-owned durable exact-result cache required by no-repeat operation adapters. */
  readonly hostOperationResultCache?: HostOperationResultCacheV1;
  /** Host-selected use-time authority applied before every host-operation recovery/cache path. */
  readonly hostOperationUseValidator?: HostOperationUseValidatorV1;
  /** Host-only opt-in for every driven operation. Reads installed policy; never configures state. */
  readonly hostOperationCapacity?: HostOperationCapacityRuntimeOptions;
  /**
   * Narrow host-only interruption seam threaded to the host-operation owner. Only a trusted
   * in-process qualification runner sets it; it is absent from every request, directive,
   * registration, model, and skill surface, so no caller or model can select an interruption.
   */
  readonly hostOperationFault?: (point: HostOperationFaultPointV1, operation_kind: string) => void;
  /** Host-only ordinary-skill fault injection, absent from public requests and environment. */
  readonly hostFault?: OrdinaryHostFaultV1;
  /** Legacy Research-only injection, mutually exclusive with hostFault. */
  readonly researchHostFault?: (point: string) => void;
}

export class OrchestrationService implements Disposable {
  readonly config: RuntimeConfig;
  readonly checkpointer: Checkpointer;
  readonly artifacts: ArtifactStore;
  readonly retention: ProjectRetentionOwner;
  readonly engine: OrchestrationEngine;
  readonly researchContext: ResearchContextOwner | undefined;
  readonly workers: WorkerExecutor;
  readonly childWorkflows: ChildWorkflowRuntimeOwner | undefined;
  readonly hostOperations: HostOperationRuntimeOwner | undefined;
  private readonly hostOperationCapacity: HostOperationCapacityAuthority | undefined;
  private readonly hostOperationLeases: HostOperationLeaseAuthority | undefined;
  readonly runner: OrchestrationRunner;
  private readonly revisionModel: string | null;
  private activeExecutions = 0;
  private closed = false;

  constructor(options: OrchestrationServiceOptions) {
    assertCurrentShippingBuild();
    if (options.hostFault !== undefined && options.researchHostFault !== undefined) {
      throw new Error("ambiguous host fault hooks: choose hostFault or researchHostFault");
    }
    this.revisionModel = options.modelOverride ?? null;
    const env = options.env ?? process.env;
    this.config = loadRuntimeConfig(options.projectRoot, env);
    const profiles =
      options.modelProfiles ??
      new SkillModelProfiles(options.profileProjectRoot ?? this.config.projectRoot);
    const profileRuntime = {
      profiles,
      catalogRoot: this.config.projectRoot,
      ...(options.modelOverride === undefined ? {} : { legacyModel: options.modelOverride }),
    };
    const selectedName = options.playbookName ?? options.playbookRegistration?.name ?? "research";
    const observability = new ObservabilityClient({ env });
    using onFailure = new DisposableStack();
    let constructed = false;
    this.checkpointer = Checkpointer.openExisting(this.config.dbPath, observability.observe, {
      maxRetainedRuns: this.config.maxRetainedRuns,
      projectId: this.config.projectId,
    });
    onFailure.defer(() => {
      if (!constructed) this.checkpointer.close();
    });
    this.artifacts = ArtifactStore.openExisting(this.config.artifactRoot, {
      projectId: this.config.projectId,
    });
    onFailure.defer(() => {
      if (!constructed) this.artifacts.close();
    });
    const selectedRegistration = options.playbookRegistration ?? resolvePlaybook(selectedName);
    if (selectedRegistration === undefined || selectedRegistration.name !== selectedName) {
      throw new Error(`playbook '${selectedName}' is not available for service construction`);
    }
    validateRegistrationContract(selectedRegistration);
    const childTargets = new Set(
      (selectedRegistration.generic_child?.parent_policy.targets ?? []).map((t) => t.child_name)
    );
    const childRegistry = new Map(
      [...(options.childWorkflowRegistry ?? PLAYBOOK_REGISTRY)].filter(
        ([name]) => name === selectedName || childTargets.has(name)
      )
    );
    childRegistry.set(selectedName, selectedRegistration);
    this.retention = new ProjectRetentionOwner(this.checkpointer, {
      projectId: this.config.projectId,
      sessionRoot: this.config.subagentSessionRoot,
    });
    const client =
      options.modelClient ??
      new PiAgentClient({
        ...(options.browserDispatcher === undefined
          ? {}
          : { browserDispatcher: options.browserDispatcher }),
        ...(options.workerExtensionReplacements === undefined
          ? {}
          : { workerExtensionReplacements: options.workerExtensionReplacements }),
        catalogSessions: {
          projectId: this.config.projectId,
          root: this.config.subagentSessionRoot,
        },
        ...(options.workerExtensions ? { workerExtensions: options.workerExtensions } : {}),
      });
    const activeRegistration = selectedRegistration;
    const configuredContextProviders = options.researchContextProviders;
    const callerInput: NonNullable<ResearchContextProviderHandlers["callerInput"]> =
      configuredContextProviders?.callerInput ??
      (async (_source, runId, control) => {
        if (control.signal.aborted) {
          throw new Error("caller context recovery was cancelled");
        }
        const run = this.checkpointer.loadRunById(runId);
        if (run === undefined) {
          throw new Error(`caller context run '${runId}' is unavailable`);
        }
        return run.research.report_format;
      });
    const currentContextProviders: ResearchContextProviderHandlers =
      configuredContextProviders === undefined
        ? {
            resolver_contract_version: 2,
            provider_execution: "trusted_in_process",
            admission_resolutions: [],
            callerInput,
          }
        : { ...configuredContextProviders, callerInput };
    this.researchContext =
      selectedRegistration.ingress === "skill"
        ? new ResearchContextOwner(this.artifacts, currentContextProviders)
        : undefined;
    this.engine = new OrchestrationEngine(this.checkpointer, {
      projectRoot: this.config.projectRoot,
      maxSteps: this.config.maxSteps,
      maxIterations: this.config.maxIterations,
      receiptAuthority: ReceiptAuthority.loadExisting(this.config.receiptKeyPath),
      artifactRevisions: this.artifacts,
      artifactStore: this.artifacts,
      artifactReader: this.artifacts,
      assuranceProjectId: this.config.projectId,
      ...(this.researchContext === undefined ? {} : { researchContext: this.researchContext }),
      ...(options.dispatchMode ? { dispatchMode: options.dispatchMode } : {}),
      ...(options.effectEvidenceProvider === undefined
        ? {}
        : { effectEvidenceProvider: options.effectEvidenceProvider }),
      playbookName: selectedName,
      playbookRegistration: activeRegistration,
      ...(options.hostFault === undefined ? {} : { hostFault: options.hostFault }),
      ...(options.researchHostFault === undefined
        ? {}
        : { researchHostFault: options.researchHostFault }),
    });
    this.workers = new WorkerExecutor(client, this.artifacts, {
      projectRoot: this.config.projectRoot,
      parallelConcurrency: this.config.parallelConcurrency,
      registration: this.engine.registration,
      ...(options.modelOverride === undefined ? {} : { modelOverride: options.modelOverride }),
      ...(this.researchContext === undefined ? {} : { researchContext: this.researchContext }),
    });
    // The workers sign receipts with the engine's authority so the engine can
    // verify them. Without this wiring, every agent-driven run fails open at the
    // receipt gate.
    this.workers.setReceiptAuthority(this.engine.receiptAuthority);
    this.workers.setLivenessController(this.engine.liveness);
    const capacityOptions = options.hostOperationCapacity;
    let capacityRuntime: HostOperationCapacityRuntimeBinding | undefined;
    if (capacityOptions !== undefined) {
      try {
        const project = new HostCapacityProjectAuthority(
          this.config.projectId,
          this.checkpointer,
          this.artifacts,
          capacityOptions.measurements,
          capacityOptions.productive
        );
        this.hostOperationCapacity = new HostOperationCapacityAuthority({
          stateRoot: this.config.stateRoot,
          policy: capacityOptions.policy,
          projects: [project],
          ...(capacityOptions.now === undefined ? {} : { now: capacityOptions.now }),
        });
        capacityRuntime = new HostOperationCapacityRuntimeBinding(
          this.hostOperationCapacity,
          project,
          capacityOptions.demands
        );
      } catch (error) {
        this.artifacts.close();
        this.checkpointer.close();
        throw error;
      }
    } else this.hostOperationCapacity = undefined;
    const hostOperationAdapters =
      options.hostOperationAdapters ??
      (capacityOptions === undefined ? undefined : new Map<string, HostOperationAdapterV1>());
    this.hostOperationLeases =
      hostOperationAdapters === undefined
        ? undefined
        : new HostOperationLeaseAuthority(this.config.stateRoot);
    this.hostOperations =
      this.hostOperationLeases === undefined || hostOperationAdapters === undefined
        ? undefined
        : new HostOperationRuntimeOwner({
            projectId: this.config.projectId,
            checkpointer: this.checkpointer,
            artifacts: this.artifacts,
            leaseAuthority: this.hostOperationLeases,
            adapters: hostOperationAdapters,
            ...(capacityRuntime === undefined ? {} : { capacityRuntime }),
            ...(capacityOptions?.now === undefined ? {} : { now: capacityOptions.now }),
            ...(options.hostOperationResultCache !== undefined
              ? { resultCache: options.hostOperationResultCache }
              : {}),
            ...(options.hostOperationUseValidator === undefined
              ? {}
              : { useValidator: options.hostOperationUseValidator }),
            ...(options.hostOperationFault === undefined
              ? {}
              : { fault: options.hostOperationFault }),
          });
    const childWorkflowsEnabled =
      options.enableChildWorkflows ??
      (options.enableCandidateChildWorkflows === true || selectedRegistration.ingress === "skill");
    this.childWorkflows =
      childWorkflowsEnabled && selectedRegistration.ingress === "skill"
        ? new ChildWorkflowRuntimeOwner({
            checkpointer: this.checkpointer,
            artifacts: this.artifacts,
            registry: childRegistry,
            projectRoot: this.config.projectRoot,
            executionEnabled: true,
            engines: {
              create: ({ registration, maxSteps, parentRunId }) => {
                const parentLegacy =
                  parentRunId === undefined
                    ? undefined
                    : this.checkpointer.loadRunById(parentRunId)?.modelSelection?.model;
                const childProfileRuntime =
                  parentLegacy === undefined
                    ? profileRuntime
                    : { ...profileRuntime, legacyModel: parentLegacy };
                const childMaxSteps = maxSteps ?? this.config.maxSteps;
                const childEngine = new OrchestrationEngine(this.checkpointer, {
                  projectRoot: this.config.projectRoot,
                  maxSteps: childMaxSteps,
                  maxIterations: this.config.maxIterations ?? null,
                  receiptAuthority: this.engine.receiptAuthority,
                  artifactRevisions: this.artifacts,
                  artifactStore: this.artifacts,
                  artifactReader: this.artifacts,
                  assuranceProjectId: this.config.projectId,
                  ...(this.researchContext === undefined
                    ? {}
                    : { researchContext: this.researchContext }),
                  ...(options.dispatchMode ? { dispatchMode: options.dispatchMode } : {}),
                  ...(options.effectEvidenceProvider === undefined
                    ? {}
                    : { effectEvidenceProvider: options.effectEvidenceProvider }),
                  playbookRegistration: registration,
                  playbookRegistry: childRegistry,
                });
                const childWorkers = new WorkerExecutor(client, this.artifacts, {
                  projectRoot: this.config.projectRoot,
                  parallelConcurrency: this.config.parallelConcurrency,
                  registration: childEngine.registration,
                  ...(options.modelOverride === undefined
                    ? {}
                    : { modelOverride: options.modelOverride }),
                  ...(this.researchContext === undefined
                    ? {}
                    : { researchContext: this.researchContext }),
                });
                childWorkers.setReceiptAuthority(childEngine.receiptAuthority);
                childWorkers.setLivenessController(childEngine.liveness);
                return {
                  engine: childEngine,
                  runner: new OrchestrationRunner(
                    childEngine,
                    childWorkers,
                    undefined,
                    this.hostOperations,
                    childProfileRuntime
                  ),
                  maxSteps: childMaxSteps,
                };
              },
            },
          })
        : undefined;
    this.runner = new OrchestrationRunner(
      this.engine,
      this.workers,
      this.childWorkflows,
      this.hostOperations,
      profileRuntime
    );
    constructed = true;
  }

  handle(request: unknown): Directive {
    assertCurrentShippingBuild();
    return this.engine.handle(request);
  }

  async execute(
    request: unknown,
    signal?: AbortSignal,
    onProgress?: OrchestrationProgressSink
  ): Promise<Directive> {
    const parsed = validateContract(OrchestrationRequestSchema, request, "orchestration request");
    if (parsed.action === "status") return this.handle(parsed);
    if (parsed.action === "cancel") {
      const cancellation = this.handle(parsed);
      // Propagate only an admitted durable cancellation, without entering the dispatch loop.
      if (cancellation.action === "cancelled") {
        this.childWorkflows?.cancelParent(cancellation.identity.run_id);
      }
      return cancellation;
    }
    if (
      parsed.action === "start" &&
      parsed.model_profile !== undefined &&
      this.revisionModel !== null
    ) {
      throw new Error(
        "Choose either model or model_profile at the same invocation level, not both."
      );
    }
    return this.executeFrom(() => this.engine.handle(parsed), signal, onProgress);
  }

  /** Only the trusted single-skill TUI adapter supplies this callback. There is no request flag. */
  async executeWithDefineRevisionReview(
    request: unknown,
    confirm: (review: DefineRevisionReview) => Promise<boolean>,
    signal?: AbortSignal,
    onProgress?: OrchestrationProgressSink
  ): Promise<Directive> {
    return this.executeFrom(
      async () => {
        signal?.throwIfAborted();
        let pending;
        try {
          return this.engine.handle(request);
        } catch (error) {
          if (
            !(error instanceof CompositionAssuranceAdmissionError) ||
            error.refusal.code !== "SPECIFICATION_ASSURANCE_UNSUPPORTED" ||
            error.refusal.requested_mode !== "reviewed_definition"
          )
            throw error;
          pending = this.engine.prepareDefineRevisionReview(request, this.revisionModel);
        }
        if ((await confirm(pending.review)) !== true)
          throw new Error("SPECIFICATION_REVISION_NOT_APPROVED: no interactive Continue selection");
        assertCurrentShippingBuild();
        return pending.start(signal);
      },
      signal,
      onProgress
    );
  }

  private async executeFrom(
    initial: () => Directive | Promise<Directive>,
    signal?: AbortSignal,
    onProgress?: OrchestrationProgressSink
  ): Promise<Directive> {
    assertCurrentShippingBuild();
    this.activeExecutions += 1;
    try {
      const first = initial();
      return await this.runner.runUntilBoundary(
        first instanceof Promise ? await first : first,
        signal,
        onProgress
      );
    } finally {
      this.activeExecutions -= 1;
    }
  }

  close(): void {
    if (this.closed) return;
    if (this.activeExecutions !== 0) {
      throw new Error("orchestration service cannot finalize retention while workers are active");
    }
    this.closed = true;
    const failures: unknown[] = [];
    try {
      this.retention.run();
    } catch (error) {
      failures.push(error);
    }
    try {
      this.hostOperationCapacity?.close();
    } catch (error) {
      failures.push(error);
    }
    try {
      this.hostOperationLeases?.close();
    } catch (error) {
      failures.push(error);
    }
    try {
      this.artifacts.close();
    } catch (error) {
      failures.push(error);
    }
    try {
      this.checkpointer.close();
    } catch (error) {
      failures.push(error);
    }
    const first = failures[0];
    if (failures.length === 1 && first !== undefined) throw first;
    if (failures.length > 1) {
      throw new AggregateError(failures, "orchestration service finalization failed");
    }
  }

  [Symbol.dispose](): void {
    this.close();
  }
}
