import { afterEach, describe, expect, it } from "vitest";

import { canonicalJson } from "../dist/canonical-json.js";
import type { Directive } from "../dist/contracts.js";
import type { AgentCompletion, AgentInvocation, ModelClient } from "../dist/model-client.js";
import { IMAGEGEN_PLAYBOOK_REGISTRATION } from "../dist/playbooks/imagegen.js";
import {
  buildRoutingRepairGuidance,
  OrchestrationRunner,
  parsePersistedRoutingSummary,
  WorkerExecutor,
} from "../dist/worker.js";
import { closeLifecycleFixture, lifecycleFixture } from "./helpers/imagegen-lifecycle-fixture.js";
import type { ReviewCritic } from "./helpers/imagegen-review-fixtures.js";

afterEach(closeLifecycleFixture);

type Fixture = ReturnType<typeof lifecycleFixture>;
type Summary = NonNullable<ReturnType<typeof parsePersistedRoutingSummary>>;

class CriticRoutingClient implements ModelClient {
  readonly invocations: AgentInvocation[] = [];
  readonly summaries = new Map<string, Summary>();
  readonly sourceBytes = new Map<string, string>();

  constructor(
    private readonly active: Fixture,
    private readonly malformed: readonly ReviewCritic[],
    private readonly repeatMalformed = false
  ) {}

  async runAgent(invocation: AgentInvocation): Promise<AgentCompletion> {
    this.invocations.push(invocation);
    if (invocation.executionPurpose !== "routing_repair") {
      const completion = await this.active.model.runAgent(invocation);
      if (invocation.stateId !== "critiquing_candidates") return completion;
      const summary = parsePersistedRoutingSummary(completion.text);
      if (summary === undefined) throw new Error("fixture critic SUMMARY absent");
      this.summaries.set(invocation.agent, summary);
      if (!this.malformed.some((agent) => agent === invocation.agent)) return completion;
      // Keep the complete semantic report; only its routing footer is malformed.
      const text = `${canonicalJson(summary.details)}\nSUMMARY:not-json`;
      this.sourceBytes.set(invocation.agent, text);
      return { text };
    }

    const worker = IMAGEGEN_PLAYBOOK_REGISTRATION.worker;
    if (worker.kind !== "catalog-agent") throw new Error("catalog worker absent");
    const phase = worker.phases.get(`critiquing_candidates_${invocation.agent}`);
    if (phase === undefined) throw new Error("critic alias absent");
    expect(invocation.stateId).toBe("critiquing_candidates");
    expect(invocation.workflowSession).toMatchObject({
      branch_id: invocation.agent,
      purpose: "routing_repair",
    });
    expect(invocation.registration).toMatchObject({
      allowed_tools: ["artifact_read"],
      guidance_state_id: "critiquing_candidates",
      requires_image_input: true,
    });
    expect(invocation.routingRepairGuidance).toContain(
      `REGISTERED_PHASE_DETAILS_SCHEMA:${canonicalJson(phase.schema)}`
    );
    expect(invocation.inputArtifacts).toHaveLength(1);
    const source = invocation.inputArtifacts[0];
    if (source === undefined) throw new Error("repair source absent");
    expect(source).toMatchObject({
      kind: invocation.agent === "vera" ? "image-validity-report" : "image-quality-report",
      branch_id: invocation.agent,
      producer: `agent:${invocation.agent}`,
    });
    expect(this.active.artifacts.readById(source.artifact_id).toString("utf8")).toBe(
      this.sourceBytes.get(invocation.agent)
    );
    const summary = this.summaries.get(invocation.agent);
    if (summary === undefined) throw new Error("repair summary absent");
    return {
      text: this.repeatMalformed
        ? "SUMMARY:not-json"
        : `SUMMARY:${canonicalJson({ confidence: summary.confidence, ...summary.details })}`,
    };
  }
}

function routingFixture(malformed: readonly ReviewCritic[], repeatMalformed = false) {
  const active = lifecycleFixture({ count: 2 });
  const model = new CriticRoutingClient(active, malformed, repeatMalformed);
  const workers = new WorkerExecutor(model, active.artifacts, {
    projectRoot: active.root,
    parallelConcurrency: 2,
    registration: IMAGEGEN_PLAYBOOK_REGISTRATION,
  });
  const runner = new OrchestrationRunner(active.engine, workers, undefined, active.hostOperations);
  return { active, model, workers, runner };
}

async function reachCritics(active: Fixture) {
  let next = active.start();
  while (next.action !== "invoke_agents_parallel") {
    if (next.action === "invoke_host_operation") {
      next = await active.hostOperations.dispatch(active.engine, next);
    } else if (next.action === "invoke_agent") {
      next = active.engine.acceptWorkerResults(active.identity, await active.workers.execute(next));
    } else throw new Error(`unexpected pre-critic boundary '${next.action}'`);
  }
  expect(next.state_id).toBe("critiquing_candidates");
  return next;
}

function recover(active: Fixture): Directive {
  return active.engine.handle({ schema_version: 2, action: "recover", identity: active.identity });
}

describe("assignment-aware imagegen routing repair", () => {
  it.each([
    { critics: ["vera"] },
    { critics: ["carren"] },
    { critics: ["vera", "carren"] },
  ] satisfies Array<{ critics: ReviewCritic[] }>)(
    "corrects malformed critics $critics without rerunning accepted work",
    async ({ critics }) => {
      const { active, model, runner } = routingFixture(critics);
      const terminal = await runner.runUntilBoundary(active.start());
      expect(terminal).toMatchObject({ action: "complete", met: true });
      for (const agent of ["vera", "carren"]) {
        const calls = model.invocations.filter((invocation) => invocation.agent === agent);
        expect(calls.map((invocation) => invocation.executionPurpose)).toEqual(
          critics.some((critic) => critic === agent) ? ["phase", "routing_repair"] : ["phase"]
        );
      }
      expect(active.calls.map(({ slot, revision }) => ({ slot, revision }))).toEqual([
        { slot: 0, revision: 0 },
        { slot: 1, revision: 0 },
      ]);
      const beforeReplay = model.invocations.length;
      expect(recover(active)).toEqual(terminal);
      expect(model.invocations).toHaveLength(beforeReplay);
    }
  );

  it("retains a corrected branch while only its malformed sibling remains pending", async () => {
    const { active, model, workers, runner } = routingFixture(["vera", "carren"]);
    const fan = await reachCritics(active);
    const correction = active.engine.acceptWorkerResults(
      active.identity,
      await workers.execute(fan)
    );
    if (correction.action !== "invoke_agents_parallel") throw new Error("correction fan absent");
    expect(correction.branches.map((branch) => branch.execution_purpose)).toEqual([
      "routing_repair",
      "routing_repair",
    ]);
    const veraOnly = {
      ...correction,
      branches: correction.branches.filter((branch) => branch.branch_id === "vera"),
    };
    const pending = active.engine.acceptWorkerResults(
      active.identity,
      await workers.execute(veraOnly)
    );
    if (pending.action !== "invoke_agents_parallel") throw new Error("pending sibling absent");
    expect(pending.branches.map((branch) => branch.branch_id)).toEqual(["carren"]);
    expect(recover(active)).toEqual(pending);
    expect(await runner.runUntilBoundary(pending)).toMatchObject({ action: "complete", met: true });
    expect(
      model.invocations
        .filter((call) => call.executionPurpose === "routing_repair")
        .map((call) => call.agent)
    ).toEqual(["vera", "carren"]);
  });

  it.each([
    ["critiquing_candidates_vera", "carren"],
    ["critiquing_candidates_carren", "vera"],
    ["critiquing_candidates", "annie"],
    ["unknown_critic_alias", "vera"],
  ])("refuses mismatched %s/%s before model execution", async (stateId, agent) => {
    const { active, model, workers } = routingFixture([]);
    const fan = await reachCritics(active);
    const branch = fan.branches[0];
    if (branch === undefined) throw new Error("critic branch absent");
    const invalid = { ...fan, branches: [{ ...branch, state_id: stateId, agent }] };
    await expect(workers.execute(invalid)).rejects.toThrow(/state\/agent mismatch/u);
    expect(model.invocations).toHaveLength(0);
    expect(() =>
      buildRoutingRepairGuidance(IMAGEGEN_PLAYBOOK_REGISTRATION, stateId, agent)
    ).toThrow();
  });

  it("refuses missing or ambiguous fan aliases rather than choosing an arbitrary critic schema", () => {
    const base = IMAGEGEN_PLAYBOOK_REGISTRATION;
    const worker = base.worker;
    if (worker.kind !== "catalog-agent") throw new Error("catalog worker absent");
    const vera = worker.phases.get("critiquing_candidates_vera");
    if (vera === undefined) throw new Error("Vera alias absent");
    expect(() => buildRoutingRepairGuidance(base, "critiquing_candidates")).toThrow();
    expect(() =>
      buildRoutingRepairGuidance(
        {
          ...base,
          worker: {
            ...worker,
            phases: new Map(worker.phases).set("duplicate_vera_alias", vera),
          },
        },
        "critiquing_candidates",
        "vera"
      )
    ).toThrow(/state\/agent mismatch/u);
  });

  it.each(["vera", "carren"] as const)(
    "refuses the other critic's correction schema for %s",
    async (critic) => {
      const { active, model, workers } = routingFixture([critic]);
      const fan = await reachCritics(active);
      const correction = active.engine.acceptWorkerResults(
        active.identity,
        await workers.execute(fan)
      );
      if (correction.action !== "invoke_agents_parallel") throw new Error("correction fan absent");
      expect(correction.branches.map((branch) => branch.branch_id)).toEqual([critic]);
      const other = model.summaries.get(critic === "vera" ? "carren" : "vera");
      if (other === undefined) throw new Error("other critic summary absent");
      model.summaries.set(critic, other);
      const refused = active.engine.acceptWorkerResults(
        active.identity,
        await workers.execute(correction)
      );
      expect(refused.action).toBe("invoke_agents_parallel");
      expect(
        active.checkpointer
          .events(active.identity.run_id)
          .filter((event) => event.eventType === "routing_repair_malformed")
      ).toHaveLength(1);
      expect(model.invocations.filter((call) => call.agent !== critic)).toHaveLength(1);
    }
  );

  it("terminalizes repeated malformed correction under the explicitly bound test policy", async () => {
    const { active, model, runner } = routingFixture(["vera"], true);
    const resolve = IMAGEGEN_PLAYBOOK_REGISTRATION.liveness.resolve;
    // Exercise existing finite-policy handling, not a new production default/cap.
    active.engine.liveness.setPolicyResolver((context, bound) => {
      const policy = resolve(context, bound);
      if (policy === undefined) throw new Error("imagegen liveness policy absent");
      expect(policy.identical_malformed_digest_limit).toBeNull();
      return { ...policy, identical_malformed_digest_limit: 3 };
    });
    const terminal = await runner.runUntilBoundary(active.start());
    expect(terminal).toMatchObject({ action: "incomplete", met: false });
    expect(canonicalJson(terminal)).toContain("identical_error_stall");
    expect(model.invocations.filter((call) => call.agent === "carren")).toHaveLength(1);
    expect(
      model.invocations.filter((call) => call.executionPurpose === "routing_repair")
    ).toHaveLength(2);
    expect(
      active.checkpointer
        .events(active.identity.run_id)
        .filter((event) => event.eventType === "liveness_malformed_charged")
    ).toHaveLength(3);
    expect(recover(active)).toEqual(terminal);
  });
});
