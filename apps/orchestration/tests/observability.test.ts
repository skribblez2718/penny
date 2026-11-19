import { requireValue } from "./helpers/narrowing.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { ArtifactStore } from "../dist/artifact-store.js";
import { Checkpointer, canonicalJson, type CheckpointObserver } from "../dist/checkpointer.js";
import type {
  ArtifactRef,
  Directive,
  JsonValue,
  LivenessSnapshotV1,
  RunIdentity,
} from "../dist/contracts.js";
import { OrchestrationEngine } from "../dist/engine.js";
import { LivenessController } from "../dist/liveness.js";
import type { AgentCompletion, AgentInvocation, ModelClient } from "../dist/model-client.js";
import { ObservabilityClient } from "../dist/observability.js";
import { OrchestrationRunner, WorkerExecutor } from "../dist/worker.js";
import { TEST_RECEIPT_AUTHORITY } from "./fixtures/test-receipt-authority.js";
import { researchSemanticDraftFixture } from "./helpers/research-semantic-draft.js";

// Full TypeScript verification runs this I/O-heavy matrix beside other SQLite cohorts.
const MATRIX_TEST_TIMEOUT_MS = 60_000;
const OBSERVER_TIMEOUT_MS = 10;
const OBSERVER_SETTLEMENT_MS = 20;
const FIXED_CLOCK_MS = 10_000;
const FIXED_TIMESTAMP = "2026-08-16T00:00:00.000Z";
const SESSION = "session_observability";

const identity = {
  schema_version: 2 as const,
  run_id: "obs-run",
  session_id: "obs-session",
  playbook: "research",
  engine_owner: "typescript" as const,
};

function observation(eventType = "run_started") {
  return {
    identity,
    status: "running",
    stateId: "planning",
    eventType,
    payload: {
      run_id: identity.run_id,
      goal_sha256: "a".repeat(64),
      goal_bytes: 24,
    },
    sequence: 1,
    timestamp: FIXED_TIMESTAMP,
  };
}

async function settleObserver(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, OBSERVER_SETTLEMENT_MS));
}

async function expectObserverEquivalence<T>(
  scenario: (observer?: CheckpointObserver) => Promise<T>
): Promise<T> {
  const withoutObserver = await scenario();
  const throwing = await scenario(() => {
    throw new Error("observer unavailable");
  });

  const failingFetch = vi.fn<typeof fetch>(
    async () => new Response("unavailable", { status: 503 })
  );
  const client = new ObservabilityClient({
    env: { PI_OBSERVABILITY_REST_URL: "http://observability.invalid" },
    fetchImpl: failingFetch,
    timeoutMs: OBSERVER_TIMEOUT_MS,
  });
  const endpointFailure = await scenario(client.observe);
  await vi.waitFor(() => expect(failingFetch.mock.calls.length).toBeGreaterThan(0));
  await settleObserver();
  const failureCalls = failingFetch.mock.calls.length;

  const circuitOpen = await scenario(client.observe);
  await settleObserver();

  expect(throwing).toEqual(withoutObserver);
  expect(endpointFailure).toEqual(withoutObserver);
  expect(circuitOpen).toEqual(withoutObserver);
  expect(failingFetch).toHaveBeenCalledTimes(failureCalls);
  return withoutObserver;
}

function researchIdentity(runId: string): RunIdentity {
  return {
    schema_version: 2,
    run_id: runId,
    session_id: SESSION,
    playbook: "research",
    engine_owner: "typescript",
  };
}

function researchStart(projectRoot: string, runIdentity: RunIdentity): unknown {
  return {
    schema_version: 2,
    action: "start",
    identity: runIdentity,
    goal: "Synthetic observability equivalence research",
    constraints: { mode: "quick" },
    project_root: projectRoot,
    trust_profile: "trusted-interactive",
  };
}

function successfulResearchCompletion(stateId: string): AgentCompletion {
  const completions: Record<string, AgentCompletion> = {
    researching: {
      text: 'deterministic research findings\nSUMMARY:{"confidence":"PROBABLE","explore_complete":true}',
      confidence: "PROBABLE",
      details: { explore_complete: true },
    },
    validating: {
      text: 'deterministic grounding verdict\nSUMMARY:{"confidence":"CERTAIN","verdict":"PASS","unsupported_claims":[],"evidence":[{"claim":"claim-observability","source":"source-observability"}]}',
      confidence: "CERTAIN",
      details: {
        verdict: "PASS",
        unsupported_claims: [],
        evidence: [{ claim: "claim-observability", source: "source-observability" }],
      },
    },
  };
  return requireValue(
    completions[stateId],
    `observability research completion for state '${stateId}'`
  );
}

class ResearchMatrixClient implements ModelClient {
  private artifacts: ArtifactStore | undefined;
  private malformedRepairReturned = false;

  constructor(
    private readonly outcome: "success" | "malformed",
    private readonly elapse: (milliseconds: number) => void = () => {
      throw new Error("malformed fixture requires a host-controlled clock");
    }
  ) {}

  bindArtifacts(artifacts: ArtifactStore): void {
    this.artifacts = artifacts;
  }

  async runAgent(invocation: AgentInvocation): Promise<AgentCompletion> {
    invocation.liveness?.({ kind: "model_turn", source: "turn_start" });
    if (this.outcome === "malformed") {
      if (invocation.executionPurpose === "routing_repair") {
        if (!this.malformedRepairReturned) {
          this.malformedRepairReturned = true;
          return {
            text: 'SUMMARY:{"confidence":"UNCERTAIN"}',
            confidence: "UNCERTAIN",
            details: {},
          };
        }
        const budget = invocation.livenessBudget;
        if (budget === undefined || invocation.liveness === undefined) {
          throw new Error("malformed fixture requires the current worker inactivity lease");
        }
        // Two identical schema failures no longer imply a default quota. Measure
        // a real inactivity interval before a late progress signal instead.
        this.elapse(budget.inactivity_lease.remaining_ms);
        invocation.liveness({
          kind: "activity",
          activity_class: "assistant_text_delta",
          observed_units: 1,
        });
        throw new Error("late progress must not revive an expired routing-repair lease");
      }
      if (invocation.stateId !== "researching") {
        throw new Error(`malformed output advanced to '${invocation.stateId}'`);
      }
      return { text: "malformed research output", confidence: "UNCERTAIN", details: {} };
    }
    if (invocation.stateId === "researching") {
      invocation.liveness?.({ kind: "tool_call", tool_name: "web_search" });
    }
    if (invocation.stateId === "synthesizing") {
      if (this.artifacts === undefined) throw new Error("observability artifacts are unbound");
      const draft = researchSemanticDraftFixture(invocation, this.artifacts, {
        title: "Observability-equivalent synthesis",
        executiveSummary: "Workflow truth is independent of observability.",
        claimStatement: "Observability does not determine workflow truth.",
        sectionHeading: "Truth",
        sectionBody: "Deterministic host products are identical with observability unavailable.",
      });
      return {
        text: `${canonicalJson(draft)}\nSUMMARY:{"confidence":"PROBABLE","synthesis_complete":true}`,
        confidence: "PROBABLE",
        details: { synthesis_complete: true },
      };
    }
    return successfulResearchCompletion(invocation.stateId);
  }
}

interface ResearchProjection {
  readonly terminal: Directive;
  readonly status: Directive;
  readonly recover: Directive;
  readonly cancel: Directive;
  readonly selected_artifact_refs: readonly ArtifactRef[];
  readonly liveness: LivenessSnapshotV1;
}

function researchRuntime(input: {
  projectRoot: string;
  stateRoot: string;
  observer: CheckpointObserver | undefined;
  client: ModelClient;
  clock?: () => number;
}): {
  artifacts: ArtifactStore;
  checkpointer: Checkpointer;
  engine: OrchestrationEngine;
  workers: WorkerExecutor;
} {
  const checkpointer = new Checkpointer(
    path.join(input.stateRoot, "orchestration-v2.db"),
    input.observer
  );
  const liveness = new LivenessController(checkpointer, input.clock ?? (() => FIXED_CLOCK_MS));
  const artifacts = new ArtifactStore(path.join(input.stateRoot, "artifacts"));
  if (input.client instanceof ResearchMatrixClient) input.client.bindArtifacts(artifacts);
  const engine = new OrchestrationEngine(checkpointer, {
    projectRoot: input.projectRoot,
    receiptAuthority: TEST_RECEIPT_AUTHORITY,
    livenessController: liveness,
    artifactRevisions: artifacts,
    artifactStore: artifacts,
    artifactReader: artifacts,
  });
  const workers = new WorkerExecutor(input.client, artifacts, {
    projectRoot: input.projectRoot,
    parallelConcurrency: 1,
  });
  return { artifacts, checkpointer, engine, workers };
}

async function runResearchToTerminal(input: {
  projectRoot: string;
  observer: CheckpointObserver | undefined;
  outcome: "success" | "malformed";
}): Promise<ResearchProjection & { readonly malformed_digests: readonly string[] }> {
  const stateRoot = mkdtempSync(path.join(input.projectRoot, "research-state-"));
  const timestamp = vi.spyOn(Date.prototype, "toISOString").mockReturnValue(FIXED_TIMESTAMP);
  const runIdentity = researchIdentity(`research-${input.outcome}`);
  let now = FIXED_CLOCK_MS;
  const runtime = researchRuntime({
    projectRoot: input.projectRoot,
    stateRoot,
    observer: input.observer,
    client: new ResearchMatrixClient(input.outcome, (milliseconds) => {
      now += milliseconds;
    }),
    clock: () => now,
  });
  try {
    const runner = new OrchestrationRunner(runtime.engine, runtime.workers);
    const terminal = await runner.runUntilBoundary(
      runtime.engine.handle(researchStart(input.projectRoot, runIdentity))
    );
    const status = runtime.engine.handle({
      schema_version: 2,
      action: "status",
      identity: runIdentity,
    });
    const recover = runtime.engine.handle({
      schema_version: 2,
      action: "recover",
      identity: runIdentity,
    });
    const cancel = runtime.engine.handle({
      schema_version: 2,
      action: "cancel",
      identity: runIdentity,
      reason: "late cancellation must replay terminal truth",
    });
    const durable = requireValue(
      runtime.checkpointer.loadRunById(runIdentity.run_id),
      "observability research terminal run"
    );
    return {
      terminal,
      status,
      recover,
      cancel,
      selected_artifact_refs: durable.selectedArtifacts,
      liveness: runtime.engine.liveness.snapshot(runIdentity.run_id),
      malformed_digests: runtime.checkpointer
        .events(runIdentity.run_id)
        .filter((event) => event.eventType === "liveness_malformed_charged")
        .map((event) => {
          const digest = event.payload["digest"];
          if (typeof digest !== "string") throw new Error("malformed digest is absent");
          return digest;
        }),
    };
  } finally {
    timestamp.mockRestore();
    runtime.artifacts.close();
    runtime.checkpointer.close();
    rmSync(stateRoot, { recursive: true, force: true });
  }
}

async function runResearchCancellation(
  projectRoot: string,
  observer?: CheckpointObserver
): Promise<
  ResearchProjection & { readonly pending: Directive; readonly pre_cancel_status: Directive }
> {
  const stateRoot = mkdtempSync(path.join(projectRoot, "research-cancel-state-"));
  const runIdentity = researchIdentity("research-cancel");
  const runtime = researchRuntime({
    projectRoot,
    stateRoot,
    observer,
    client: new ResearchMatrixClient("success"),
  });
  runtime.workers.setReceiptAuthority(runtime.engine.receiptAuthority);
  runtime.workers.setLivenessController(runtime.engine.liveness);
  try {
    const initial = runtime.engine.handle(researchStart(projectRoot, runIdentity));
    const completed = await runtime.workers.execute(initial);
    const pending = runtime.engine.acceptWorkerResults(runIdentity, completed);
    for (const result of completed) runtime.workers.acceptArtifact(result);
    const preCancelStatus = runtime.engine.handle({
      schema_version: 2,
      action: "status",
      identity: runIdentity,
    });
    const recover = runtime.engine.handle({
      schema_version: 2,
      action: "recover",
      identity: runIdentity,
    });
    const terminal = runtime.engine.handle({
      schema_version: 2,
      action: "cancel",
      identity: runIdentity,
      reason: "deterministic cancellation",
    });
    const status = runtime.engine.handle({
      schema_version: 2,
      action: "status",
      identity: runIdentity,
    });
    const cancel = runtime.engine.handle({
      schema_version: 2,
      action: "cancel",
      identity: runIdentity,
      reason: "idempotent cancellation",
    });
    const durable = requireValue(
      runtime.checkpointer.loadRunById(runIdentity.run_id),
      "observability research cancelled run"
    );
    return {
      pending,
      pre_cancel_status: preCancelStatus,
      terminal,
      status,
      recover,
      cancel,
      selected_artifact_refs: durable.selectedArtifacts,
      liveness: runtime.engine.liveness.snapshot(runIdentity.run_id),
    };
  } finally {
    runtime.artifacts.close();
    runtime.checkpointer.close();
    rmSync(stateRoot, { recursive: true, force: true });
  }
}

function terminalResult(directive: Directive, label: string): Record<string, JsonValue> {
  if (!("result" in directive)) throw new Error(`${label} is not a terminal directive`);
  return directive.result;
}

describe("TypeScript orchestration structured logging", () => {
  it("emits one digest-only correlated canonical log", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      calls.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response("{}", { status: 200 });
    });
    const client = new ObservabilityClient({
      env: { PI_OBSERVABILITY_REST_URL: "http://observability.test" },
      fetchImpl,
      timeoutMs: 100,
    });
    client.observe(observation());
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(requireValue(calls[0], "observability log call").url).toBe(
      "http://observability.test/logs"
    );
    expect(JSON.stringify(calls)).not.toContain("PRIVATE_RAW_GOAL");
    expect(requireValue(calls[0], "observability log body").body).toContain("goal_sha256");
    expect(requireValue(calls[0], "observability correlated body").body).toContain("obs-session");
  });

  it(
    "keeps quick research success truth, counters, refs, status, and replay observer-independent",
    async () => {
      const projectRoot = mkdtempSync(path.join(tmpdir(), "penny-observability-research-success-"));
      try {
        const baseline = await expectObserverEquivalence((observer) =>
          runResearchToTerminal({ projectRoot, observer, outcome: "success" })
        );
        expect(baseline.terminal).toMatchObject({
          action: "complete",
          status: "complete",
          met: true,
        });
        expect(baseline.status).toEqual(baseline.terminal);
        expect(baseline.recover).toEqual(baseline.terminal);
        expect(baseline.cancel).toEqual(baseline.terminal);
        expect(baseline.selected_artifact_refs).toHaveLength(12);
        expect(baseline.liveness).toMatchObject({
          policy_state: "bound",
          preset: "quick",
          phase_invocations: 3,
          repair_invocations: 0,
          model_turns: 3,
          tool_calls: 1,
          external_calls: 1,
          malformed_results: 0,
          open_workers: 0,
        });
      } finally {
        rmSync(projectRoot, { recursive: true, force: true });
      }
    },
    MATRIX_TEST_TIMEOUT_MS
  );

  it(
    "keeps malformed-output inactivity expiry, terminal truth, and exact partial refs observer-independent",
    async () => {
      const projectRoot = mkdtempSync(path.join(tmpdir(), "penny-observability-research-stall-"));
      try {
        const baseline = await expectObserverEquivalence((observer) =>
          runResearchToTerminal({ projectRoot, observer, outcome: "malformed" })
        );
        expect(baseline.terminal).toMatchObject({
          action: "incomplete",
          status: "incomplete",
          met: false,
          result: { terminal_reason: "worker_inactivity_lease_expired" },
        });
        expect(baseline.status).toEqual(baseline.terminal);
        expect(baseline.recover).toEqual(baseline.terminal);
        expect(baseline.cancel).toEqual(baseline.terminal);
        expect(
          terminalResult(baseline.terminal, "malformed research terminal")[
            "best_partial_artifact_refs"
          ]
        ).toEqual(
          baseline.selected_artifact_refs.filter((artifact) => artifact.kind === "agent-output")
        );
        expect(
          baseline.selected_artifact_refs.filter((ref) => ref.kind === "agent-output")
        ).toHaveLength(1);
        expect(
          baseline.selected_artifact_refs.some((ref) =>
            ["semantic-core", "product-envelope", "deterministic-render"].includes(ref.kind)
          )
        ).toBe(false);
        expect(baseline.malformed_digests).toHaveLength(2);
        expect(new Set(baseline.malformed_digests).size).toBe(1);
        expect(baseline.liveness).toMatchObject({
          phase_invocations: 3,
          repair_invocations: 2,
          model_turns: 3,
          malformed_results: 2,
          open_workers: 0,
          terminal_reason: "worker_inactivity_lease_expired",
        });
      } finally {
        rmSync(projectRoot, { recursive: true, force: true });
      }
    },
    MATRIX_TEST_TIMEOUT_MS
  );

  it(
    "keeps research cancellation, recovery, counters, and earlier-stage partial refs observer-independent",
    async () => {
      const projectRoot = mkdtempSync(path.join(tmpdir(), "penny-observability-research-cancel-"));
      try {
        const baseline = await expectObserverEquivalence((observer) =>
          runResearchCancellation(projectRoot, observer)
        );
        expect(baseline.pending.action).toBe("invoke_agent");
        expect(baseline.pre_cancel_status.action).toBe("status");
        expect(baseline.recover).toEqual(baseline.pending);
        expect(baseline.terminal).toMatchObject({
          action: "cancelled",
          status: "cancelled",
          met: false,
        });
        expect(baseline.status).toEqual(baseline.terminal);
        expect(baseline.cancel).toEqual(baseline.terminal);
        expect(baseline.selected_artifact_refs).toHaveLength(2);
        expect(
          terminalResult(baseline.terminal, "cancelled research terminal")[
            "best_partial_artifact_refs"
          ]
        ).toEqual(
          baseline.selected_artifact_refs.filter((artifact) => artifact.kind === "agent-output")
        );
        expect(baseline.liveness).toMatchObject({
          phase_invocations: 1,
          model_turns: 1,
          tool_calls: 1,
          external_calls: 1,
          open_workers: 0,
        });
      } finally {
        rmSync(projectRoot, { recursive: true, force: true });
      }
    },
    MATRIX_TEST_TIMEOUT_MS
  );

  it("opens a fail-silent circuit after an outage", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("server down");
    });
    const client = new ObservabilityClient({
      env: { PI_OBSERVABILITY_ENABLED: "true" },
      fetchImpl,
      timeoutMs: OBSERVER_TIMEOUT_MS,
    });
    expect(() => client.observe(observation("phase_result_accepted"))).not.toThrow();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    client.observe({ ...observation("run_cancelled"), sequence: 2 });
    await settleObserver();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
