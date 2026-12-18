/**
 * Regression for a worker that mistypes one character of an assigned artifact ID, gets
 * ARTIFACT_MISSING and reports `missing_input:`. The research host routes such UNCERTAIN
 * results to the caller, so a copying error once became a user clarification. The owner now
 * restates the worker's own assigned IDs once in the same session.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  InMemoryCredentialStore,
  InMemoryModelsStore,
  type Context,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import { ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PiAgentClient, type AgentInvocation } from "../dist/model-client.js";
import { ArtifactStore, initializePennyState, type ArtifactRef } from "../dist/index.js";
import { continuationReader } from "../../../.pi/lib/tests/artifact-read-continuation-fixture.js";
import { loadArtifactRuntimeConfig } from "../../../.pi/extensions/artifacts/artifact-runtime.js";

const FEEDBACK = "penny.artifact-read-unassigned-id.v1";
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

/** Flip one hex character, as the observed worker did (`b` read as `f`). */
function mistype(id: string): string {
  const index = 30;
  const replacement = id[index] === "f" ? "e" : "f";
  return `${id.slice(0, index)}${replacement}${id.slice(index + 1)}`;
}

function texts(context: Context): string {
  return context.messages
    .map((message) =>
      typeof message.content === "string"
        ? message.content
        : message.content
            .filter((part) => part.type === "text")
            .map((part) => part.text)
            .join("")
    )
    .join("\n");
}

async function fixture(stubborn: boolean) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-unassigned-id-"));
  roots.push(root);
  const projectRoot = path.join(root, "project");
  mkdirSync(projectRoot, { recursive: true, mode: 0o700 });
  const env = { PENNY_STATE_ROOT: path.join(root, "state") };
  const state = initializePennyState(projectRoot, { env });
  let ref: ArtifactRef;
  {
    using store = new ArtifactStore(state.paths.artifacts.root, { projectId: state.projectId });
    ref = store.persist({
      metadata: {
        schema_version: 2,
        run_id: "predecessor",
        phase: "intake",
        branch_id: null,
        kind: "research-request",
        operation_id: "research-request",
        version: 1,
        producer: "fixture",
        media_type: "text/plain; charset=utf-8",
        parent_ref: null,
        upstream_refs: [],
      },
      content: "Admitted research scope.",
    });
  }
  const typo = mistype(ref.artifact_id);
  const agentDir = path.join(root, "agent");
  mkdirSync(agentDir);
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  mkdirSync(path.join(projectRoot, ".pi/agents"), { recursive: true });
  mkdirSync(path.join(projectRoot, "guidance"));
  cpSync(
    path.resolve(import.meta.dirname, "../../../.pi/SYSTEM.md"),
    path.join(projectRoot, ".pi/SYSTEM.md")
  );
  writeFileSync(path.join(projectRoot, "AGENTS.md"), "Fixture project index");
  writeFileSync(
    path.join(projectRoot, ".pi/agents/reader.md"),
    "---\nname: reader\nmodel: unassigned-id\nprovider: faux\ntools: artifact_read\n---\nRead exact inputs.\n<agent_boundary>\nRole ends.\n</agent_boundary>"
  );
  writeFileSync(path.join(projectRoot, "guidance/reader.md"), "Return the exact assigned result.");

  const faux = fauxProvider({
    tokensPerSecond: 0,
    models: [{ id: "unassigned-id", contextWindow: 131072, maxTokens: 4096 }],
  });
  let calls = 0;
  const router: FauxResponseStep = (context) => {
    faux.appendResponses([router]);
    calls += 1;
    const all = texts(context);
    const corrected = all.includes("ARTIFACT_ID_NOT_ASSIGNED:");
    const results = context.messages.filter(
      (message) => message.role === "toolResult" && message.toolName === "artifact_read"
    );
    const last = results[results.length - 1];
    if (last === undefined) {
      return fauxAssistantMessage(
        fauxToolCall("artifact_read", { artifact: typo }, { id: "typo" })
      );
    }
    if (last.role === "toolResult" && last.isError) {
      if (!corrected) return fauxAssistantMessage(`missing_input: ${typo}`);
      if (stubborn && results.length === 1) {
        return fauxAssistantMessage(
          fauxToolCall("artifact_read", { artifact: typo }, { id: "typo-again" })
        );
      }
      if (stubborn) return fauxAssistantMessage(`missing_input: ${typo}`);
      // A cooperative worker copies the restated assigned ID exactly.
      return fauxAssistantMessage(
        fauxToolCall("artifact_read", { artifact: ref.artifact_id }, { id: "recopied" })
      );
    }
    return fauxAssistantMessage("Read the admitted research scope.");
  };
  faux.setResponses([router]);
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(),
    modelsStore: new InMemoryModelsStore(),
    modelsPath: null,
    refreshOnCreate: false,
    allowModelNetwork: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  const config = loadArtifactRuntimeConfig(projectRoot, env);
  const manager = SessionManager.inMemory(projectRoot);
  const client = new PiAgentClient({
    resolveModel: () => faux.getModel(),
    workerExtensions: [continuationReader(config)],
    testOnlySessionManagerFactory: () => manager,
    sessionRuntime: {
      settingsManager: SettingsManager.inMemory({ retry: { enabled: false }, cacheWarming: "off" }),
      noAmbientExtensions: true,
      attach: (session) => {
        session.modelRuntime.registerNativeProvider(faux.provider);
        session.agent.streamFunction = modelRuntime.streamSimple.bind(modelRuntime);
        return () => {};
      },
    },
  });
  const invocation: AgentInvocation = {
    agent: "reader",
    stateId: "researching",
    task: "Read the exact research request, then return the assigned result.",
    projectRoot,
    trustProfile: "trusted-interactive",
    inputArtifacts: [ref],
    registration: {
      playbook_name: "fixture",
      workflow_name: "fixture",
      guidance: { skill_root: "guidance", resolution: "per_agent" },
      result_transport: "persisted_summary",
      opening_policy: "registration_guidance_task_artifacts",
      model_policy: "directive_override_or_runtime_default",
    },
  };
  const feedbackEntries = () =>
    manager
      .getBranch()
      .filter((entry) => entry.type === "custom_message" && entry.customType === FEEDBACK);
  return { client, invocation, ref, typo, feedbackEntries, calls: () => calls };
}

describe("worker mistypes an assigned artifact ID", () => {
  it("restates the assigned ID once in the same session, so the worker recovers", async () => {
    const f = await fixture(false);
    await expect(f.client.runAgent(f.invocation)).resolves.toEqual({
      text: "Read the admitted research scope.",
    });
    const feedback = f.feedbackEntries();
    expect(feedback).toHaveLength(1);
    const content = JSON.stringify(feedback[0]);
    expect(content).toContain(f.typo);
    expect(content).toContain(f.ref.artifact_id);
    expect(f.calls()).toBe(4);
  });

  it("corrects only once; a repeated miss is returned as the worker's honest report", async () => {
    const f = await fixture(true);
    await expect(f.client.runAgent(f.invocation)).resolves.toEqual({
      text: `missing_input: ${f.typo}`,
    });
    expect(f.feedbackEntries()).toHaveLength(1);
    expect(f.calls()).toBe(4);
  });
});
