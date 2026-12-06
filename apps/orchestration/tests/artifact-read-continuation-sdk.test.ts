import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SessionManager,
  SettingsManager,
  type AgentSession,
} from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PiAgentClient, type AgentInvocation } from "../dist/model-client.js";
import { assertArtifactReadsComplete, SkillModelProfiles } from "../dist/index.js";
import { OrchestrationService } from "../dist/service.js";
import { PLAYBOOK_REGISTRY, type PlaybookRegistration } from "../dist/playbooks/registry.js";
import type { RunIdentity } from "../dist/contracts.js";
import { CORE_ONLY_REGISTRATION } from "./fixtures/core-only-playbook.js";
import {
  continuationInput,
  continuationProvider,
  continuationReader,
  MALFORMED_FIRST_READS,
  type MalformedFirstRead,
} from "../../../.pi/lib/tests/artifact-read-continuation-fixture.js";

const roots: string[] = [];
beforeEach(() =>
  vi.stubGlobal("fetch", () => {
    throw new Error("network forbidden");
  })
);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
async function fixture(
  premature: string,
  mode: "finish" | "stall" | "abort" | "unavailable" = "finish",
  cancelOnFeedback = false,
  swallowBoundary = false,
  malformedFirst?: MalformedFirstRead
) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-read-sdk-"));
  roots.push(root);
  const input = continuationInput(root);
  const agentDir = path.join(root, "agent");
  mkdirSync(agentDir);
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  mkdirSync(path.join(input.projectRoot, ".pi/agents"), { recursive: true });
  mkdirSync(path.join(input.projectRoot, "guidance"));
  cpSync(
    path.resolve(import.meta.dirname, "../../../.pi/SYSTEM.md"),
    path.join(input.projectRoot, ".pi/SYSTEM.md")
  );
  writeFileSync(path.join(input.projectRoot, "AGENTS.md"), "Fixture project index");
  writeFileSync(
    path.join(input.projectRoot, ".pi/agents/reader.md"),
    "---\nname: reader\nmodel: read-continuation\nprovider: faux\ntools: artifact_read\n---\nRead exact inputs.\n<agent_boundary>\nRole ends.\n</agent_boundary>"
  );
  writeFileSync(
    path.join(input.projectRoot, "guidance/reader.md"),
    "Return the exact assigned result."
  );
  const controller = new AbortController();
  const provider = await continuationProvider(input.ref, premature, mode, () => {
    if (cancelOnFeedback) controller.abort();
  });
  const manager = SessionManager.inMemory(input.projectRoot);
  let captured: AgentSession | undefined;
  const client = new PiAgentClient({
    resolveModel: () => provider.faux.getModel(),
    workerExtensions: [
      continuationReader(
        input.config,
        mode === "unavailable"
          ? { ...input.config, artifactRoot: path.join(root, "observed-unavailable-store") }
          : undefined,
        malformedFirst
      ),
    ],
    testOnlySessionManagerFactory: () => manager,
    sessionRuntime: {
      settingsManager: SettingsManager.inMemory({ retry: { enabled: false }, cacheWarming: "off" }),
      noAmbientExtensions: true,
      attach: (session) => {
        captured = session;
        session.modelRuntime.registerNativeProvider(provider.faux.provider);
        session.agent.streamFunction = provider.modelRuntime.streamSimple.bind(
          provider.modelRuntime
        );
        if (swallowBoundary) {
          const emit = session.extensionRunner.emitBoundary.bind(session.extensionRunner);
          vi.spyOn(session.extensionRunner, "emitBoundary").mockImplementation(
            async (event, buildContext) => {
              if (event.type === "agent_before_settle")
                return {
                  entries: [],
                  continue: false,
                  context: await buildContext([]),
                  valid: true,
                };
              return emit(event, buildContext);
            }
          );
        }
        return () => {};
      },
    },
  });
  const invocation: AgentInvocation = {
    agent: "reader",
    stateId: "read",
    task: "Read the exact artifact, then return the assigned result.",
    projectRoot: input.projectRoot,
    trustProfile: "trusted-interactive",
    inputArtifacts: [input.ref],
    signal: controller.signal,
    registration: {
      playbook_name: "fixture",
      workflow_name: "fixture",
      guidance: { skill_root: "guidance", resolution: "per_agent" },
      result_transport: "persisted_summary",
      opening_policy: "registration_guidance_task_artifacts",
      model_policy: "directive_override_or_runtime_default",
    },
  };
  return { root, input, client, invocation, manager, provider, session: () => captured };
}

describe("catalog worker native settlement continuation", () => {
  it.each(["PASS: accepted", "UNVERIFIABLE: insufficient evidence"])(
    "continues %s in the same real SDK session before canonical capture",
    async (premature) => {
      const f = await fixture(premature);
      await expect(f.client.runAgent(f.invocation)).resolves.toEqual({
        text: "Complete exact result🙂",
      });
      expect(f.provider.feedbackSeen()).toBe(true);
      expect(f.provider.faux.state.callCount).toBeGreaterThan(4);
      expect(() => assertArtifactReadsComplete(f.manager)).not.toThrow();
      expect(
        f.manager
          .getBranch()
          .filter(
            (entry) =>
              entry.type === "custom_message" &&
              entry.customType === "penny.artifact-read-continuation.v1"
          )
      ).toHaveLength(1);
    }
  );

  it("rejects a repeatedly premature provider without a successful worker result", async () => {
    const f = await fixture("PASS-looking final", "stall");
    await expect(f.client.runAgent(f.invocation)).rejects.toMatchObject({
      code: "ARTIFACT_READ_STALLED",
    });
    expect(f.provider.faux.state.callCount).toBe(3);
  });

  it.each(MALFORMED_FIRST_READS)(
    "refuses capture after a malformed first successful observation (%s), not a provider parse error",
    async (malformedFirst) => {
      const premature = "PASS-looking premature final";
      const f = await fixture(premature, "finish", false, false, malformedFirst);
      await expect(f.client.runAgent(f.invocation)).rejects.toMatchObject({
        code: "ARTIFACT_READ_OBSERVATION_INVALID",
      });
      const session = f.session();
      if (session === undefined) throw new Error("fixture did not create a session");
      expect(session.getLastAssistantText()).toBe(premature);
      expect(f.provider.faux.state.callCount).toBe(2);
      expect(f.provider.feedbackSeen()).toBe(false);
      const observations = f.manager
        .getBranch()
        .filter((entry) => entry.type === "message" && entry.message.role === "toolResult");
      expect(observations).toHaveLength(1);
      expect(observations[0]).toMatchObject({
        message: { toolName: "artifact_read", toolCallId: "initial", isError: false },
      });
      expect(() => assertArtifactReadsComplete(f.manager)).toThrow(
        "ARTIFACT_READ_OBSERVATION_INVALID"
      );
    }
  );

  it("owner refuses capture even if SDK boundary processing is lost", async () => {
    const f = await fixture("PASS-looking final", "finish", false, true);
    await expect(f.client.runAgent(f.invocation)).rejects.toMatchObject({
      code: "ARTIFACT_READ_INCOMPLETE",
    });
    expect(f.provider.faux.state.callCount).toBe(2);
  });

  it("preserves genuine UNVERIFIABLE after observed reader unavailability", async () => {
    const f = await fixture("UNVERIFIABLE-looking premature final", "unavailable");
    await expect(f.client.runAgent(f.invocation)).resolves.toEqual({
      text: "UNVERIFIABLE: observed artifact_read failure.",
    });
    expect(f.provider.feedbackSeen()).toBe(true);
    expect(f.provider.faux.state.callCount).toBe(4);
    expect(() => assertArtifactReadsComplete(f.manager)).not.toThrow();
  });

  it("does not continue an aborted provider terminal", async () => {
    const f = await fixture("UNVERIFIABLE-looking final", "abort");
    await expect(f.client.runAgent(f.invocation)).rejects.toMatchObject({
      name: "AgentTerminalError",
      stopReason: "aborted",
    });
    expect(f.provider.faux.state.callCount).toBe(3);
  });

  it("keeps failed capture pending without admission or automatic retry, then executes only explicit recovery", async () => {
    const f = await fixture("PASS-looking premature final", "stall");
    // Service start admission also binds the ordinary Define assurance catalog.
    const define = PLAYBOOK_REGISTRY.get("define");
    if (define === undefined) throw new Error("expected Define assurance registration");
    for (const relative of [".pi/agents", define.worker.guidance.skill_root])
      cpSync(
        path.resolve(import.meta.dirname, "../../..", relative),
        path.join(f.input.projectRoot, relative),
        { recursive: true }
      );
    // Reuse the real core-only playbook, changing only its temporary catalog/guidance location.
    // Its faux cognition starts a read; the guard does not require an attached-input declaration.
    writeFileSync(
      path.join(f.input.projectRoot, ".pi/agents/piper.md"),
      "---\nname: piper\nmodel: read-continuation\nprovider: faux\ntools: artifact_read\n---\nRead exact inputs.\n<agent_boundary>\nRole ends.\n</agent_boundary>"
    );
    writeFileSync(
      path.join(f.input.projectRoot, "guidance/piper.md"),
      "Return the fixture SUMMARY."
    );
    if (CORE_ONLY_REGISTRATION.worker.kind !== "catalog-agent")
      throw new Error("expected catalog core-only registration");
    const contract = {
      ...CORE_ONLY_REGISTRATION.contract,
      guidance: { skill_root: "guidance", resolution: "per_agent" as const },
    };
    const registration: PlaybookRegistration = {
      ...CORE_ONLY_REGISTRATION,
      contract,
      worker: { ...CORE_ONLY_REGISTRATION.worker, guidance: contract.guidance },
    };
    const identity: RunIdentity = {
      schema_version: 2,
      run_id: "read-continuation-owner",
      session_id: "read-continuation-session",
      playbook: registration.name,
      engine_owner: "typescript",
    };
    const options = {
      projectRoot: f.input.projectRoot,
      env: f.input.env,
      playbookRegistration: registration,
      modelProfiles: new SkillModelProfiles(f.input.projectRoot, async () => [
        { provider: "faux", id: "read-continuation", name: "read-continuation" },
      ]),
    };
    const opening = {
      schema_version: 2,
      action: "start",
      identity,
      goal: "Exercise failed exact-read capture and owner-controlled recovery.",
      constraints: {},
      project_root: f.input.projectRoot,
      trust_profile: "trusted-interactive",
    };
    const request = (action: "status" | "recover") => ({ schema_version: 2, action, identity });
    const progress: string[] = [];
    const failedInvocations = vi.spyOn(f.client, "runAgent");
    using first = new OrchestrationService({ ...options, modelClient: f.client });
    const pending = first.handle(opening);
    expect(pending).toMatchObject({ action: "invoke_agent", state_id: "planning", attempt: 1 });
    const before = first.checkpointer.loadRun(identity).snapshot();
    try {
      await expect(
        first.runner.runUntilBoundary(pending, undefined, (event) => progress.push(event.event))
      ).rejects.toMatchObject({ code: "ARTIFACT_READ_STALLED" });
      expect(failedInvocations).toHaveBeenCalledTimes(1);
      expect(f.provider.faux.state.callCount).toBe(3);
      expect(() => assertArtifactReadsComplete(f.manager)).toThrow("ARTIFACT_READ_STALLED");
      expect(progress.filter((event) => event === "phase_started")).toHaveLength(1);
      expect(progress).toContain("worker_failed");
      expect(progress).not.toContain("worker_completed");
      expect(progress).not.toContain("boundary_reached");
      expect(first.checkpointer.loadRun(identity).snapshot()).toEqual(before);
      expect(first.checkpointer.compositionEvidence(identity.run_id).receipts).toEqual([]);
      expect(first.checkpointer.completionAdmission(identity.run_id)).toBeUndefined();
      if (pending.action !== "invoke_agent") throw new Error("expected pending worker");
      const output = pending.output_artifact;
      expect(
        first.artifacts.lastVersion(
          output.run_id,
          output.phase,
          output.branch_id,
          output.kind,
          output.operation_id
        )
      ).toBe(0);
      expect(first.artifacts.selected(identity.run_id, "planning", null)).toBeUndefined();
      expect(first.engine.liveness.snapshot(identity.run_id).open_workers).toBe(0);
      expect(first.handle(request("status"))).toMatchObject({
        action: "status",
        status: "running",
      });
      expect(f.provider.faux.state.callCount).toBe(3);
    } finally {
      first.close();
    }

    const completedText =
      'Complete exact result🙂\nSUMMARY:{"confidence":"CERTAIN","complete":true}';
    const recoveredProvider = await continuationProvider(
      f.input.ref,
      "PASS-looking premature final",
      "finish",
      undefined,
      completedText
    );
    const recoveredManagers: SessionManager[] = [];
    const recoveredClient = new PiAgentClient({
      resolveModel: () => recoveredProvider.faux.getModel(),
      workerExtensions: [continuationReader(f.input.config)],
      testOnlySessionManagerFactory: () => {
        const manager = SessionManager.inMemory(f.input.projectRoot);
        recoveredManagers.push(manager);
        return manager;
      },
      sessionRuntime: {
        settingsManager: SettingsManager.inMemory({
          retry: { enabled: false },
          cacheWarming: "off",
        }),
        noAmbientExtensions: true,
        attach: (session) => {
          session.modelRuntime.registerNativeProvider(recoveredProvider.faux.provider);
          session.agent.streamFunction = recoveredProvider.modelRuntime.streamSimple.bind(
            recoveredProvider.modelRuntime
          );
          return () => {};
        },
      },
    });
    const recoveredInvocations = vi.spyOn(recoveredClient, "runAgent");
    using recovered = new OrchestrationService({ ...options, modelClient: recoveredClient });
    const restored = recovered.checkpointer.loadRun(identity);
    expect(restored.snapshot()).toEqual(before);
    expect(restored.pendingDirective).toEqual(pending);
    expect(restored.terminalDirective).toBeNull();
    expect(restored.selectedArtifacts).toEqual([]);
    expect(restored.met).toBe(false);
    expect(recovered.checkpointer.compositionEvidence(identity.run_id).receipts).toEqual([]);
    expect(recovered.checkpointer.completionAdmission(identity.run_id)).toBeUndefined();
    // handle(recover) returns exact pending work without dispatch; execute(recover) is explicit retry.
    expect(recovered.handle(request("recover"))).toEqual(pending);
    expect(recoveredManagers).toHaveLength(0);
    expect(recoveredProvider.faux.state.callCount).toBe(0);
    expect(recoveredInvocations).not.toHaveBeenCalled();
    expect(failedInvocations).toHaveBeenCalledTimes(1);
    expect(f.provider.faux.state.callCount).toBe(3);

    const terminal = await recovered.execute(request("recover"));
    expect(terminal).toMatchObject({ action: "complete", status: "complete", met: true });
    expect(recoveredManagers).toHaveLength(1);
    const manager = recoveredManagers[0];
    if (manager === undefined) throw new Error("recovery did not create a native SDK session");
    expect(manager).not.toBe(f.manager);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
    expect(() => assertArtifactReadsComplete(f.manager)).toThrow("ARTIFACT_READ_STALLED");
    expect(recoveredProvider.feedbackSeen()).toBe(true);
    const output = recovered.artifacts.selected(identity.run_id, "planning", null);
    if (output === undefined) throw new Error("explicit recovery did not select an output");
    expect(output.version).toBe(1);
    expect(recovered.artifacts.readById(output.artifact_id).toString("utf8")).toBe(completedText);
    expect(recovered.checkpointer.compositionEvidence(identity.run_id).receipts).toHaveLength(1);
    expect(
      recovered.checkpointer
        .events(identity.run_id)
        .filter((event) => event.eventType === "phase_result_accepted")
    ).toHaveLength(1);
    expect(recovered.checkpointer.completionAdmission(identity.run_id)).toBeDefined();
    const callsAtTerminal = recoveredProvider.faux.state.callCount;
    // Replay only this newly admitted fixture terminal, not historical/legacy verdicts.
    expect(await recovered.execute(request("recover"))).toEqual(terminal);
    expect(recoveredProvider.faux.state.callCount).toBe(callsAtTerminal);
    expect(recoveredManagers).toHaveLength(1);
    expect(recoveredInvocations).toHaveBeenCalledTimes(1);
    expect(failedInvocations).toHaveBeenCalledTimes(1);
  });

  it("honors owner cancellation during continuation", async () => {
    const f = await fixture("premature", "finish", true);
    await expect(f.client.runAgent(f.invocation)).rejects.toBeInstanceOf(Error);
    const session = f.session();
    if (session === undefined) throw new Error("fixture did not create a session");
    expect(f.provider.feedbackSeen()).toBe(true);
    expect(session.isStreaming).toBe(false);
    expect(f.provider.faux.state.callCount).toBe(3);
  });
});
