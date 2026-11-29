import { RunContext } from "../dist/context.js";
import { Checkpointer } from "../dist/checkpointer.js";
import {
  bindGenericChildYamlAuthority,
  runtimeRegistrationSha256,
  skillContractSha256,
  validateRegistrationContract,
} from "../dist/playbooks/registry.js";
import { describe, expect, it, vi } from "vitest";
import { join } from "node:path";
import { canonicalJson } from "../dist/canonical-json.js";
import { validateDirective } from "../dist/contracts.js";
import { validateSkillSchema } from "../dist/skill-contracts/common.js";
import {
  HostOperationReceiptV1Schema,
  HostOperationResultV1Schema,
  validateHostOperationCallRecord,
} from "../dist/host-operations/contracts.js";
import {
  HostEffectIntentV1Schema,
  HostReceiptedResultV1Schema,
  hostEffectOperationId,
  prepareHostEffectArtifacts,
  verifyHostEffectBinding,
  verifyHostResultWrapper,
} from "../dist/host-operations/effect-protocol.js";
import {
  HostOperationSimulatedCrashError,
  HostOperationStateOwner,
  type HostOperationFaultPointV1,
} from "../dist/host-operations/owner.js";
import { HostOperationArtifactCustody } from "../dist/host-operations/storage.js";
import { parseJson, requireValue } from "./helpers/narrowing.js";
import {
  EFFECT_REQUEST_SCHEMA,
  HostEffectFixture,
  effectAdapter,
  effectDeclaration,
} from "./helpers/host-effect-fixture.js";

function required<T>(value: T | null | undefined): T {
  return requireValue(value, "host-effect fixture value");
}

function preparation(f: HostEffectFixture) {
  return {
    store: f.store,
    identity: f.identity(),
    request_contract: f.declaration.request,
    request_schema: EFFECT_REQUEST_SCHEMA,
    request: {
      schema_id: f.declaration.request.schema_id,
      schema_version: 1,
      value: "exact input",
    },
    input_refs: [],
    budget_reservation_ref: f.ref({ held: "fixture" }),
    expected_output_contract_ref: f.ref(f.declaration.result),
  };
}
function counter() {
  return { submitted: 0, runs: 0, recoveries: 0 };
}

describe("host request-intent and post-receipt recovery", () => {
  it("writes exact request before intent, with stable logical identity and no self-reference", () => {
    using f = new HostEffectFixture();
    const input = preparation(f),
      writes: string[] = [],
      persist = f.store.persist.bind(f.store);
    const observed = vi.spyOn(f.store, "persist").mockImplementation((value) => {
      writes.push(value.metadata.kind);
      return persist(value);
    });
    const prepared = prepareHostEffectArtifacts(input);
    expect(writes).toEqual(["effect-fixture-request", "host-effect-intent"]);
    const request: unknown = JSON.parse(f.store.read(prepared.request_ref).toString("utf8"));
    expect(request).toEqual({
      ...input.request,
      operation_id: hostEffectOperationId(input.identity),
    });
    expect(request).not.toHaveProperty("effect_intent_ref");
    const intent = validateSkillSchema(
      HostEffectIntentV1Schema,
      JSON.parse(f.store.read(prepared.effect_intent_ref).toString("utf8")),
      "intent"
    );
    expect(intent.request_ref).toEqual(prepared.request_ref);
    expect(prepareHostEffectArtifacts(input)).toEqual(prepared);
    expect(writes).toHaveLength(2);
    expect(() =>
      prepareHostEffectArtifacts({ ...input, request: { ...input.request, value: "changed" } })
    ).toThrow(/conflict/u);
    observed.mockRestore();
  });
  it.each(["ref", "body"] as const)(
    "refuses the wrong effect intent schema in the %s before journal or adapter",
    async (where) => {
      using f = new HostEffectFixture();
      const prepared = f.prepare();
      const ref = prepared.effect_intent_ref;
      const intent = validateSkillSchema(
        HostEffectIntentV1Schema,
        parseJson(f.store.read(ref).toString("utf8")),
        "fixture intent"
      );
      const schema_id = "penny.other-effect-intent.v1";
      const wrongRef = f.store.persist({
        metadata: {
          ...f.store.metadata(ref),
          branch_id: "wrong-schema",
          ...(where === "ref" ? { content_schema: { schema_id, schema_version: 1 } } : {}),
        },
        content: canonicalJson(where === "body" ? { ...intent, schema_id } : intent),
      });
      const directive = f.start({ ...prepared, effect_intent_ref: wrongRef });
      const count = counter();
      await expect(f.owner(effectAdapter(count)).dispatch(f.engine, directive)).rejects.toThrow(
        where === "ref" ? "effect intent ref identity mismatch" : "effect intent failed validation"
      );
      expect(count).toEqual(counter());
      expect(f.checkpointer.hostOperationCallsForRun(f.runId)).toHaveLength(0);
    }
  );
  it("refuses an undeclared operation even with an exact request and intent", async () => {
    using f = new HostEffectFixture();
    const kind = "fixture_undeclared";
    const prepared = f.prepare({ identity: { ...f.identity(), kind } });
    const directive = { ...f.start(prepared), operation_kind: kind };
    const context = f.checkpointer.loadRun(directive.identity);
    context.pendingDirective = directive;
    f.checkpointer.saveRun(context, "fixture_undeclared_operation", {});
    expect(verifyHostEffectBinding(f.store, f.projectId, directive)).toMatchObject({ kind });
    const count = counter();
    await expect(f.owner(effectAdapter(count)).dispatch(f.engine, directive)).rejects.toThrow(
      `host operation '${kind}' is not registered`
    );
    expect(count).toEqual(counter());
    expect(f.checkpointer.hostOperationCallsForRun(f.runId)).toHaveLength(0);
  });
  it("refuses an orphan request after a request-before-intent crash, including reopened stores", () => {
    using f = new HostEffectFixture();
    const input = preparation(f);
    const persist = f.store.persist.bind(f.store);
    const crash = vi.spyOn(f.store, "persist").mockImplementation((value) => {
      if (value.metadata.kind === "host-effect-intent")
        throw new Error("injected request/intent crash");
      return persist(value);
    });
    expect(() => prepareHostEffectArtifacts(input)).toThrow(/injected/u);
    crash.mockRestore();
    f.reopen();
    expect(() => prepareHostEffectArtifacts({ ...input, store: f.store })).toThrow(/orphan/u);
    expect(f.checkpointer.hostOperationCallsForRun(f.runId)).toHaveLength(0);
  });
  it.each(["operation", "request", "intent", "identity", "missing-pair"] as const)(
    "refuses %s linkage drift before journal/effect",
    async (drift) => {
      using f = new HostEffectFixture();
      const d = f.start(),
        count = counter();
      const other = f.prepare({ identity: { ...required(d.effect_identity), slot: "other-slot" } });
      const { effect_intent_ref: _removedIntent, effect_identity: _removedIdentity, ...legacy } = d;
      const bad = validateDirective(
        drift === "operation"
          ? { ...d, operation_id: "wrong" }
          : drift === "request"
            ? {
                ...d,
                request_ref: other.request_ref,
                request_sha256: other.request_ref.content_digest,
              }
            : drift === "intent"
              ? { ...d, effect_intent_ref: other.effect_intent_ref }
              : drift === "identity"
                ? { ...d, effect_identity: { ...d.effect_identity, visit: 2 } }
                : legacy
      );
      if (bad.action !== "invoke_host_operation") throw new Error("host fixture directive lost");
      await expect(
        f.owner(effectAdapter(count)).dispatch(f.engine, bad, new AbortController().signal)
      ).rejects.toThrow();
      expect(count.submitted).toBe(0);
      expect(f.checkpointer.hostOperationCallsForRun(f.runId)).toHaveLength(0);
    }
  );
  it("rejects a mutually matching request/intent whose visit was never committed in the parent", async () => {
    using f = new HostEffectFixture();
    const prepared = f.prepare({ identity: { ...f.identity(), visit: 2 } });
    const d = f.start(prepared),
      count = counter();
    await expect(f.owner(effectAdapter(count)).dispatch(f.engine, d)).rejects.toThrow(
      /durable current state visit/u
    );
    expect(count.submitted).toBe(0);
    expect(f.checkpointer.hostOperationCallsForRun(f.runId)).toHaveLength(0);
  });
  const boundaries = [
    "after_remote_checkpoint",
    "after_fetch",
    "after_raw_plan",
    "after_raw_artifacts",
    "after_persist",
    "after_receipt",
    "after_wrapper_plan",
    "after_wrapper_persist",
    "after_wrapper",
    "before_consume",
    "after_consume",
  ] as const satisfies readonly HostOperationFaultPointV1[];
  it.each(boundaries)(
    "reopens at %s and consumes one exact receipt/result without a second submission",
    async (point) => {
      using f = new HostEffectFixture();
      const d = f.start(),
        count = counter();
      let tripped = false;
      const owner = f.owner(effectAdapter(count), (where) => {
        if (!tripped && where === point) {
          tripped = true;
          throw new HostOperationSimulatedCrashError(where);
        }
      });
      await expect(owner.dispatch(f.engine, d, new AbortController().signal)).rejects.toThrow(
        HostOperationSimulatedCrashError
      );
      expect(tripped).toBe(true);
      const prior = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
      f.reopen();
      expect(
        await f.owner(effectAdapter(count)).dispatch(f.engine, d, new AbortController().signal)
      ).toMatchObject({ action: point === "after_consume" ? "status" : "await_user" });
      const record = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
      expect(record.lifecycle).toBe("consumed");
      expect(count.submitted).toBe(1);
      expect(record.directive.effect_intent_ref).toEqual(d.effect_intent_ref);
      if (prior.host_receipt_ref !== null)
        expect(record.host_receipt_ref).toEqual(prior.host_receipt_ref);
      if (prior.operation_result_ref !== null)
        expect(record.operation_result_ref).toEqual(prior.operation_result_ref);
      if (prior.result_wrapper?.ref != null)
        expect(record.result_wrapper).toEqual(prior.result_wrapper);
      verifyHostEffectBinding(f.store, f.projectId, record.directive);
      verifyHostResultWrapper(f.store, record);
      const wrapperRef = required(record.result_wrapper?.ref),
        rawRef = required(record.operation_result_ref);
      const wrapper = validateSkillSchema(
        HostReceiptedResultV1Schema,
        JSON.parse(f.store.read(wrapperRef).toString("utf8")),
        "wrapper"
      );
      expect(wrapper.raw_result_ref).toEqual(rawRef);
      expect(wrapper.receipt_ref).toEqual(record.host_receipt_ref);
      const receipt = validateSkillSchema(
        HostOperationReceiptV1Schema,
        JSON.parse(f.store.read(required(record.host_receipt_ref)).toString("utf8")),
        "receipt"
      );
      expect(receipt.result_sha256).toBe(rawRef.content_digest);
      expect(receipt.output_bytes).toBe(rawRef.byte_length);
      const platform = validateSkillSchema(
        HostOperationResultV1Schema,
        JSON.parse(f.store.read(required(record.platform_result_ref)).toString("utf8")),
        "platform result"
      );
      expect(platform.operation_result_ref).toEqual(rawRef);
      expect(canonicalJson(platform)).not.toContain(wrapperRef.artifact_id);
      expect(
        f.checkpointer
          .events(f.runId)
          .filter((event) => event.eventType === "host_operation_consumed")
      ).toHaveLength(1);
      expect(f.checkpointer.loadRun(d.identity).selectedArtifacts).toContainEqual(wrapperRef);
      expect(
        await f.owner(effectAdapter(count)).dispatch(f.engine, d, new AbortController().signal)
      ).toMatchObject({ action: "status" });
      expect(count.submitted).toBe(1);
    }
  );
  it("makes wrapper plans and prior settled evidence immutable, and rejects forged wrapper coordinates", async () => {
    using f = new HostEffectFixture();
    const d = f.start();
    await expect(
      f
        .owner(effectAdapter(counter()), (point) => {
          if (point === "after_wrapper_plan") throw new HostOperationSimulatedCrashError(point);
        })
        .dispatch(f.engine, d, new AbortController().signal)
    ).rejects.toThrow();
    const record = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
    const state = new HostOperationStateOwner(f.checkpointer, f.store);
    const { result_wrapper: _removed, ...withoutWrapper } = record;
    expect(() => state.transition(record, validateHostOperationCallRecord(withoutWrapper))).toThrow(
      /immutable/u
    );
    const wrapper = required(record.result_wrapper);
    expect(() =>
      state.transition(
        record,
        validateHostOperationCallRecord({
          ...record,
          result_wrapper: { ...wrapper, plan: { ...wrapper.plan, operation_id: "changed-plan" } },
        })
      )
    ).toThrow(/immutable/u);
    await f.owner(effectAdapter(counter())).dispatch(f.engine, d, new AbortController().signal);
    const consumed = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
    expect(() =>
      verifyHostResultWrapper(f.store, {
        ...consumed,
        result_wrapper: {
          ...required(consumed.result_wrapper),
          ref: required(consumed.operation_result_ref),
        },
      })
    ).toThrow();
  });
  it("does not overwrite a durable parent selection changed after continuation preparation", async () => {
    using f = new HostEffectFixture();
    const d = f.start(),
      count = counter();
    const consume = f.checkpointer.consumeHostOperationCall.bind(f.checkpointer);
    const fence = vi
      .spyOn(f.checkpointer, "consumeHostOperationCall")
      .mockImplementationOnce((input) => {
        const current = f.checkpointer.loadRun(d.identity);
        current.playbookData.revoked = true;
        f.checkpointer.saveRun(current, "fixture_revocation", {});
        return consume(input);
      });
    await expect(
      f.owner(effectAdapter(count)).dispatch(f.engine, d, new AbortController().signal)
    ).rejects.toThrow(/parent selections/u);
    fence.mockRestore();
    expect(f.checkpointer.loadRun(d.identity).playbookData.revoked).toBe(true);
    expect(required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]).lifecycle).toBe("settled");
    f.reopen();
    await f.owner(effectAdapter(count)).dispatch(f.engine, d, new AbortController().signal);
    expect(f.checkpointer.loadRun(d.identity).playbookData.revoked).toBe(true);
    expect(count.submitted).toBe(1);
  });
  it("retains exact binary fixture output and its receipt after a post-receipt crash", async () => {
    const output = {
      ...effectDeclaration().result,
      port_name: "copy",
      artifact_kind: "effect-fixture-copy",
      schema_id: "penny.effect-fixture-copy.v1",
    };
    using f = new HostEffectFixture({ ...effectDeclaration(), output_contracts: [output] });
    const bytes = Buffer.from([0, 9, 127, 255]);
    const source = f.ref(
      bytes,
      "penny.effect-fixture-bytes.v1",
      "fixture-bytes",
      "application/octet-stream"
    );
    const inputs = [{ slot: "source", ref: source }];
    const directive = f.start(f.prepare({ input_refs: [source] }), inputs);
    const count = counter();
    const adapter = effectAdapter(count, { slot: "source", contract: output });
    await expect(
      f
        .owner(adapter, (point) => {
          if (point === "after_receipt") throw new HostOperationSimulatedCrashError(point);
        })
        .dispatch(f.engine, directive)
    ).rejects.toBeInstanceOf(HostOperationSimulatedCrashError);
    const prior = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
    f.reopen();
    await f.owner(adapter).dispatch(f.engine, directive);
    const record = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
    expect(count).toEqual({ submitted: 1, runs: 1, recoveries: 0 });
    expect(record.lifecycle).toBe("consumed");
    expect(record.host_receipt_ref).toEqual(required(prior.host_receipt_ref));
    expect(record.output_artifacts).toEqual(prior.output_artifacts);
    expect(f.store.read(required(record.output_artifacts[0]))).toEqual(bytes);
    verifyHostResultWrapper(f.store, record);
  });
});

describe("runtime registration shape", () => {
  it("refuses unknown top-level fields at binding, validation and hashing", () => {
    using f = new HostEffectFixture();
    const registration = { ...f.registration, unexpected_policy: undefined };
    expect(() => bindGenericChildYamlAuthority(registration, f.root)).toThrow(
      "registration declares an unsupported field"
    );
    expect(() => validateRegistrationContract(registration)).toThrow(
      "registration declares an unsupported field"
    );
    expect(() => runtimeRegistrationSha256(registration)).toThrow(
      "registration declares an unsupported field"
    );
  });

  it("refuses inherited registration fields", () => {
    using f = new HostEffectFixture();
    const registration = { ...f.registration };
    Object.setPrototypeOf(registration, { unexpected_policy: true });
    expect(() => validateRegistrationContract(registration)).toThrow("plain object");
    expect(() => runtimeRegistrationSha256(registration)).toThrow("plain object");
  });
});

describe("durable owner composition and dependency retention", () => {
  it("accepts exact retained call artifacts only from their owning project store", async () => {
    using f = new HostEffectFixture();
    using foreign = new HostEffectFixture();
    const directive = f.start();
    await f.owner(effectAdapter(counter())).dispatch(f.engine, directive);
    const record = required(f.checkpointer.hostOperationCallsForRun(f.runId)[0]);
    const custody = HostOperationArtifactCustody.fromArtifactStore(f.store);
    expect(custody.verifyForProject(f.projectId, record)).toEqual(record);
    const foreignCustody = HostOperationArtifactCustody.fromArtifactStore(foreign.store);
    expect(() => foreignCustody.verifyForProject(f.projectId, record)).toThrow();
  });
  it("pins an older producer while an active consumer retains its exact handoff, then prunes both after settlement", () => {
    using f = new HostEffectFixture();
    const d = f.start();
    const producer = RunContext.create({
      identity: { ...d.identity, run_id: "older-producer", session_id: "older-producer" },
      goal: "retained producer",
      constraints: {},
      projectRoot: f.root,
      trustProfile: "trusted-interactive",
      maxSteps: 20,
      registrationContractBinding: {
        schema_version: 1,
        registration_name: f.registration.name,
        contract_sha256: skillContractSha256(f.registration.contract),
        registration_sha256: runtimeRegistrationSha256(f.registration),
      },
    });
    const finish = (c: RunContext) => {
      c.status = "incomplete";
      c.pendingDirective = null;
      c.terminalDirective = {
        schema_version: 2,
        action: "incomplete",
        identity: c.identity,
        status: "incomplete",
        met: false,
        result: { fixture: "settled" },
        artifacts: c.selectedArtifacts,
        unresolved: ["fixture only"],
      };
    };
    finish(producer);
    f.checkpointer.createRun(producer, "fixture_producer_settled", {});
    const source = f.ref({ value: "exact retained bytes" });
    const handoff = f.store.persist({
      metadata: {
        ...f.store.metadata(source),
        run_id: producer.identity.run_id,
        operation_id: "retained-handoff",
      },
      content: f.store.read(source),
    });
    const consumer = f.checkpointer.loadRun(d.identity);
    consumer.selectedArtifacts.push(handoff);
    f.checkpointer.saveRun(consumer, "fixture_handoff_selected", {});
    using retention = new Checkpointer(join(f.root, "control.db"), undefined, {
      projectId: f.projectId,
      maxRetainedRuns: 0,
    });
    expect(retention.pruneTerminalRuns()).toEqual([]);
    expect(retention.hasRunById(producer.identity.run_id)).toBe(true);
    finish(consumer);
    f.checkpointer.saveRun(consumer, "fixture_consumer_settled", {});
    expect(new Set(retention.pruneTerminalRuns())).toEqual(
      new Set([producer.identity.run_id, d.identity.run_id])
    );
    expect(f.store.read(handoff)).toEqual(f.store.read(source));
  });
});
