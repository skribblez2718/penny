import { describe, expect, it } from "vitest";
import {
  createCandidateProcessor,
  describeCandidateRun,
  type ProcessorCheckpoint,
  type ProcessorControls,
  type ProcessorInput,
  type ProcessorPolicy,
  type ProcessorReceipt,
  type ProcessorSelection,
  type ProcessorSubmission,
  type ProcessorTransport,
} from "../src/ingestion/processor.js";
import type { SemanticProposal } from "../src/ingestion/semantics.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";

const path = "docs/agents/synthetic-lamp.md";
const otherPath = "docs/agents/synthetic-other.md";
const omitted = "Unselected preface. 🕯️\r\n";
const lamp = "# Lamp\r\nÉcho is a lamp.\r\n";
const bench = "# Bench\nA bench stands nearby.\n";
const spare = "# Spare\nA spare lamp.\n";
const finalUsage = { knownUnits: 3, knownSpend: 2, uncertain: false };

function input(
  policy: Partial<ProcessorPolicy> = {},
  text = omitted + lamp + bench + spare
): ProcessorInput {
  const originals = Object.entries({
    [path]: text,
    [otherPath]: "# Second original\nDo not transfer.\n",
  }).map(([sourcePath, originalText]) => ({
    path: sourcePath,
    text: originalText,
    digest: sha256(originalText),
  }));
  const { documents, sections } = buildProvenanceGraph(originals);
  const document = documents.find((entry) => entry.path === path);
  if (!document) throw new Error("Missing synthetic document");
  return {
    runId: "synthetic-run",
    namespace: "synthetic-corpus",
    selection: {
      adapter: "test-binding",
      version: "v1",
      config: "test-config-revision",
      recipient: "test-recipient",
    },
    policy: {
      maxSubmissions: 4,
      maxInputBytes: 4000,
      maxInputBytesPerSubmission: 1200,
      maxResponseBytes: 4096,
      maxProposals: 4,
      usageUnit: "test-work-unit",
      maxUsage: 16,
      maxUsagePerSubmission: 4,
      spendUnit: "test-spend-unit",
      maxSpend: 12,
      maxSpendPerSubmission: 3,
      ...policy,
    },
    work: {
      pins: { baseline: "baseline", config: "pipeline", corpus: "corpus", vocabulary: "vocab" },
      documents,
      sections,
    },
    originals,
    sectionIds: document.sectionIds.slice(1),
    vocabulary: {
      entityTypes: new Set(["lamp"]),
      relationships: new Map(),
      reviewedSenses: new Map(),
    },
  };
}

function at<T>(values: readonly T[], index: number): T {
  const value = values[index];
  if (value === undefined) throw new Error("Missing synthetic item");
  return value;
}

function payload(request: ProcessorSubmission) {
  const value: unknown = JSON.parse(request.body);
  if (
    !value ||
    typeof value !== "object" ||
    !("inputPin" in value) ||
    typeof value.inputPin !== "string" ||
    !("namespace" in value) ||
    typeof value.namespace !== "string"
  )
    throw new Error("Missing processor payload binding");
  return { value, inputPin: value.inputPin, namespace: value.namespace };
}

function complete(
  request: ProcessorSubmission,
  proposals: readonly unknown[] = [],
  usage = finalUsage
): ProcessorReceipt {
  const { inputPin, namespace } = payload(request);
  return {
    status: "complete",
    bytes: Buffer.from(JSON.stringify({ version: 1, inputPin, namespace, proposals })),
    usage,
  };
}

function proposal(request: ProcessorSubmission, quote = "Écho is a lamp."): SemanticProposal {
  const start = Buffer.byteLength("# Lamp\r\n");
  const end = start + Buffer.byteLength(quote);
  const byteStart = Buffer.byteLength(omitted);
  return {
    kind: "sense",
    id: "test-lamp",
    label: "Écho",
    definition: "Synthetic lamp",
    scope: "room",
    entityType: "lamp",
    evidence: [
      {
        role: "support",
        path,
        digest: sha256(omitted + lamp + bench + spare),
        sectionId: request.attempt.sectionId,
        quote,
        section: { start, end },
        absolute: { start: byteStart + start, end: byteStart + end },
      },
    ],
  };
}

type Simulate = ProcessorTransport["submit"];
function harness(
  approvedInput: ProcessorInput,
  simulate: Simulate = async (request) => complete(request)
) {
  const approved = describeCandidateRun(approvedInput);
  const revoke = new AbortController();
  const cancelRun = new AbortController();
  let selected: ProcessorSelection = { ...approved.selection };
  let checkpoint: ProcessorCheckpoint | undefined;
  let afterSave: (() => void) | undefined;
  let afterAdmission: (() => void | Promise<void>) | undefined;
  let allowed = true;
  let entered = 0;
  const sends: ProcessorSubmission[] = [];
  const deps = {
    cancelled: cancelRun.signal,
    authority: {
      revoked: revoke.signal,
      isCurrent: (scope: typeof approved) =>
        allowed && scope.runId === approved.runId && scope.runPin === approved.runPin,
    },
    store: {
      load: () => structuredClone(checkpoint),
      save: (_runId: string, next: ProcessorCheckpoint) => {
        afterSave?.();
        checkpoint = structuredClone(next);
      },
    },
    transport: {
      binding: () => ({ ...selected }),
      async submit(request: ProcessorSubmission, controls: ProcessorControls) {
        entered++;
        const waiting = afterAdmission?.();
        if (waiting) await waiting;
        if (!controls.start()) return undefined;
        sends.push(request);
        return await simulate(request, controls);
      },
    },
  };
  return {
    open: (values = approvedInput) => createCandidateProcessor(values, deps),
    revoke,
    cancelRun,
    sends,
    entered: () => entered,
    select: (binding: ProcessorSelection) => {
      selected = binding;
    },
    authorize: (value: boolean) => {
      allowed = value;
    },
    afterSave: (callback: () => void) => {
      afterSave = callback;
    },
    afterAdmission: (callback: () => void | Promise<void>) => {
      afterAdmission = callback;
    },
    checkpoint: () => checkpoint,
  };
}

const request = (values: ProcessorInput, index = 0) => ({
  sectionId: at(values.sectionIds, index),
});

describe("candidate processor use-time binding", () => {
  it("persists intent before guarded transfer, sends only the exact selected section, and returns typed pending proposals", async () => {
    const values = input();
    const sim = harness(values, async (submission) => complete(submission, [proposal(submission)]));
    const processor = sim.open();
    sim.afterAdmission(() => {
      expect(sim.checkpoint()?.work.entries).toEqual([
        {
          sectionId: request(values).sectionId,
          record: {
            kind: "attempted",
            attempts: [
              {
                state: { kind: "in-flight" },
                usage: { knownUnits: 0, knownSpend: 0, uncertain: true },
              },
            ],
          },
        },
      ]);
    });
    const result = await processor.submit(request(values));
    const send = at(sim.sends, 0);
    const { inputPin, value } = payload(send);
    expect(value).toEqual({
      version: 1,
      namespace: values.namespace,
      inputPin,
      section: {
        sectionId: request(values).sectionId,
        path,
        digest: sha256(omitted + lamp + bench + spare),
        byteStart: Buffer.byteLength(omitted),
        byteEnd: Buffer.byteLength(omitted + lamp),
      },
      text: lamp,
    });
    expect(send).toMatchObject({
      selection: values.selection,
      usage: { unit: "test-work-unit", max: 4 },
      spend: { unit: "test-spend-unit", max: 3 },
      maxResponseBytes: 4096,
    });
    if (result.status !== "recorded" || result.semantic.status !== "candidates")
      throw new Error("Expected pending candidates");
    const candidate = at(result.semantic.candidates, 0);
    expect(candidate).toMatchObject({ status: "pending", issues: [], proposal: proposal(send) });
    expect(sim.checkpoint()?.work.entries[0]).toMatchObject({
      record: {
        attempts: [
          {
            state: { kind: "finished", outcome: { kind: "valid", resultRefs: [candidate.ref] } },
            usage: finalUsage,
          },
        ],
      },
    });
    expect(result.disposition).toBe("results-awaiting-review");
    expect(processor.coverage()).toMatchObject({
      attempts: 1,
      dispositions: { untouched: 4, "reviewed-results": 0, "results-awaiting-review": 1 },
      usage: { knownUnits: 3n, knownSpend: 2n, uncertainAttempts: 0 },
    });
    expect(await sim.open().submit(request(values))).toEqual({
      status: "existing",
      disposition: "results-awaiting-review",
    });
    expect(sim.sends).toHaveLength(1);
  });

  it("rejects caller prose, forged config/recipient/limits, and an unselected in-inventory section", async () => {
    const values = input();
    const sim = harness(values);
    const processor = sim.open();
    for (const extra of [
      { prompt: "user prose" },
      { text: "replace section" },
      { config: "forged" },
      { recipient: "forged" },
      { policy: {} },
      { runId: values.runId },
      { runPin: describeCandidateRun(values).runPin },
    ]) {
      expect(await processor.submit({ ...request(values), ...extra })).toEqual({
        status: "invalid-request",
      });
    }
    const unselected = values.work.sections.find(({ id }) => !values.sectionIds.includes(id));
    if (!unselected) throw new Error("Missing unselected section");
    expect(await processor.submit({ sectionId: unselected.id })).toEqual({ status: "denied" });
    expect(sim.entered()).toBe(0);
    expect(sim.checkpoint()).toBeUndefined();
    expect(await processor.submit(request(values))).toMatchObject({ status: "recorded" });
  });

  it("rejects changed actual source, work pins, vocabulary, policy, and target under old approval", async () => {
    const values = input();
    const sim = harness(values);
    const changed = input({}, omitted + lamp.replace("is a lamp", "is a flute") + bench + spare);
    const variants: ProcessorInput[] = [
      changed,
      { ...values, sectionIds: values.sectionIds.slice(1) },
      { ...values, namespace: "other-corpus" },
      {
        ...values,
        work: { ...values.work, pins: { ...values.work.pins, config: "other-revision" } },
      },
      { ...values, vocabulary: { ...values.vocabulary, entityTypes: new Set(["flute"]) } },
      { ...values, policy: { ...values.policy, maxSpend: values.policy.maxSpend + 1 } },
      { ...values, selection: { ...values.selection, config: "other-config" } },
    ];
    for (const variant of variants) {
      sim.select(variant.selection);
      expect(await sim.open(variant).submit(request(variant))).toEqual({ status: "denied" });
    }
    expect(() =>
      sim.open({
        ...values,
        originals: changed.originals.map((original) => ({
          ...original,
          digest:
            values.originals.find((entry) => entry.path === original.path)?.digest ?? "missing",
        })),
      })
    ).toThrow("does not match");
    expect(sim.entered()).toBe(0);
    expect(sim.checkpoint()).toBeUndefined();
    sim.select(values.selection);
    expect(await sim.open().submit(request(values))).toMatchObject({ status: "recorded" });
    expect(() => sim.open(changed)).toThrow("checkpoint binding changed");
  });

  it.each(["adapter", "version", "config", "recipient"] as const)(
    "rechecks actual %s at deferred dispatch and before subsequent work",
    async (field) => {
      const values = input();
      const sim = harness(values);
      const processor = sim.open();
      sim.afterAdmission(() => {
        sim.select({ ...values.selection, [field]: "changed" });
      });
      expect(await processor.submit(request(values))).toMatchObject({
        status: "withheld",
        disposition: "withheld",
      });
      expect(sim.entered()).toBe(1);
      expect(sim.sends).toHaveLength(0);
      expect(await processor.submit(request(values, 1))).toEqual({ status: "denied" });
      expect(processor.coverage()).toMatchObject({
        usage: { knownSpend: 0n, uncertainAttempts: 0 },
      });
    }
  );
});

describe("candidate processor metering and retirement", () => {
  it("cancels the entire run while a transfer is queued and denies new submissions", async () => {
    const values = input();
    const queued = Promise.withResolvers<void>();
    const sim = harness(values);
    sim.afterAdmission(() => queued.promise);
    const processor = sim.open();
    const pending = processor.submit(request(values));
    expect(sim.entered()).toBe(1);
    sim.cancelRun.abort();
    expect(await pending).toMatchObject({ status: "withheld", disposition: "withheld" });
    queued.resolve();
    await queued.promise;
    expect(sim.sends).toHaveLength(0);
    expect(await processor.submit(request(values, 1))).toEqual({ status: "denied" });
  });

  it.each(["revocation", "cancellation"] as const)(
    "does not send after %s while persisting a new intent",
    async (reason) => {
      const values = input();
      const sim = harness(values);
      const cancel = new AbortController();
      sim.afterSave(() => {
        (reason === "revocation" ? sim.revoke : cancel).abort();
      });
      const result = await sim.open().submit(request(values), cancel.signal);
      expect(result).toMatchObject({ status: "withheld", disposition: "withheld" });
      expect(sim.entered()).toBe(0);
      expect(sim.checkpoint()?.work.entries).toMatchObject([
        { record: { attempts: [{ usage: { knownUnits: 0, knownSpend: 0, uncertain: false } }] } },
      ]);
    }
  );

  it.each(["revocation", "cancellation"] as const)(
    "cuts off outstanding work on %s, accounts for known usage, and ignores late output",
    async (reason) => {
      const values = input();
      const cancel = new AbortController();
      const hook = Promise.withResolvers<ProcessorControls>();
      const late = Promise.withResolvers<unknown>();
      const sim = harness(values, async (_submission, controls) => {
        expect(controls.reportUsage({ knownUnits: 2, knownSpend: 1, uncertain: true })).toBe(true);
        hook.resolve(controls);
        return await late.promise;
      });
      const processor = sim.open();
      const running = processor.submit(request(values), cancel.signal);
      const controls = await hook.promise;
      expect(await processor.submit(request(values, 1))).toEqual({ status: "busy" });
      (reason === "revocation" ? sim.revoke : cancel).abort("not provider data");
      expect(await running).toMatchObject({ status: "unresolved", disposition: "unresolved" });
      expect(controls.signal.aborted).toBe(true);
      expect(controls.signal.reason).not.toBe("not provider data");
      expect(controls.reportUsage(finalUsage)).toBe(false);
      expect(controls.start()).toBe(false);
      const send = at(sim.sends, 0);
      late.resolve(complete(send, [proposal(send)]));
      await late.promise;
      expect(processor.coverage()).toMatchObject({
        attempts: 1,
        dispositions: { unresolved: 1, "results-awaiting-review": 0 },
        usage: { knownUnits: 2n, knownSpend: 1n, uncertainAttempts: 1 },
      });
      expect(await processor.submit(request(values, 1))).toMatchObject({
        status: reason === "revocation" ? "denied" : "reconciliation-required",
      });
      expect(sim.sends).toHaveLength(1);
    }
  );

  it("does not release a result when authority changes quietly before delivery", async () => {
    const values = input();
    const finish = Promise.withResolvers<unknown>();
    const sim = harness(values, () => finish.promise);
    const processor = sim.open();
    const running = processor.submit(request(values));
    const send = at(sim.sends, 0);
    sim.authorize(false);
    finish.resolve(complete(send, [proposal(send)]));
    expect(await running).toMatchObject({ status: "unresolved", disposition: "unresolved" });
    expect(processor.coverage().dispositions["results-awaiting-review"]).toBe(0);
  });

  it("does not hand off proposals if authority is withdrawn during the ledger commit", async () => {
    const values = input();
    const sim = harness(values, async (submission) => {
      sim.afterSave(() => sim.revoke.abort());
      return complete(submission, [proposal(submission)]);
    });
    const processor = sim.open();
    const result = await processor.submit(request(values));
    expect(result).toMatchObject({ status: "withheld" });
    expect(result).not.toHaveProperty("semantic");
    expect(processor.coverage().usage).toEqual({
      knownUnits: 3n,
      knownSpend: 2n,
      uncertainAttempts: 0,
    });
    expect(await processor.submit(request(values))).toEqual({ status: "denied" });
  });

  it.each([
    ["submission count", { maxSubmissions: 1 }],
    ["cumulative usage", { maxUsage: 6 }],
    ["cumulative spend", { maxSpend: 4 }],
    ["cumulative UTF-8 bytes", { maxInputBytes: 550 }],
  ] satisfies [string, Partial<ProcessorPolicy>][])(
    "enforces the run's %s after reopening",
    async (_name, policy) => {
      const values = input(policy);
      const sim = harness(values);
      expect(await sim.open().submit(request(values))).toMatchObject({ status: "recorded" });
      expect(await sim.open().submit(request(values, 1))).toEqual({
        status: "budget-exhausted",
        disposition: "untouched",
      });
      expect(sim.sends).toHaveLength(1);
      expect(sim.open().coverage().attempts).toBe(1);
    }
  );

  it("does not truncate an over-limit input or attempt transmission", async () => {
    const values = input({ maxInputBytesPerSubmission: 1 });
    const sim = harness(values);
    expect(await sim.open().submit(request(values))).toEqual({
      status: "budget-exhausted",
      disposition: "untouched",
    });
    expect(sim.entered()).toBe(0);
  });

  it("does not retry a dropped receipt without final totals, reconciliation, and separate approval", async () => {
    const values = input();
    const sim = harness(values, async (submission, controls) => {
      if (submission.attempt.number === 1) {
        controls.reportUsage({ knownUnits: 2, knownSpend: 1, uncertain: true });
        throw new Error("synthetic lost receipt");
      }
      return complete(submission);
    });
    const interrupted = await sim.open().submit(request(values));
    if (interrupted.status !== "unresolved") throw new Error("Expected interrupted work");
    const processor = sim.open();
    const next = { ...request(values), attempt: 2 };
    expect(await processor.submit(request(values))).toEqual({
      status: "existing",
      disposition: "unresolved",
    });
    expect(await processor.submit(next)).toEqual({
      status: "reconciliation-required",
      disposition: "unresolved",
    });
    expect(() => processor.approveRetry(interrupted.attempt, "test-approval")).toThrow(
      "reconciliation"
    );
    expect(() =>
      processor.reconcileForRetry(interrupted.attempt, "test-no-result", {
        ...finalUsage,
        uncertain: true,
      })
    ).toThrow("final usage and spend");
    expect(() =>
      processor.reconcileForRetry(interrupted.attempt, "test-no-result", {
        ...finalUsage,
        knownSpend: 0,
      })
    ).toThrow("regressing");
    processor.reconcileForRetry(interrupted.attempt, "test-no-result", finalUsage);
    expect(await processor.submit(next)).toEqual({ status: "blocked", disposition: "unresolved" });
    expect(processor.approveRetry(interrupted.attempt, "test-approval")).toBe(2);
    expect(await sim.open().submit(next)).toMatchObject({
      status: "recorded",
      disposition: "valid-zero-awaiting-review",
    });
    expect(sim.sends.map(({ attempt }) => attempt.number)).toEqual([1, 2]);
    expect(sim.open().coverage().usage).toEqual({
      knownUnits: 6n,
      knownSpend: 4n,
      uncertainAttempts: 0,
    });
  });

  it.each([
    [5, 2],
    [2, 4],
  ])(
    "stops for a reported ceiling violation (%i usage, %i spend) and keeps the lower bound",
    async (knownUnits, knownSpend) => {
      const values = input();
      const sim = harness(values, async (submission, controls) => {
        expect(controls.reportUsage({ knownUnits, knownSpend, uncertain: true })).toBe(false);
        expect(controls.signal.aborted).toBe(true);
        return complete(submission, [proposal(submission)], {
          knownUnits,
          knownSpend,
          uncertain: false,
        });
      });
      const processor = sim.open();
      const result = await processor.submit(request(values));
      if (result.status !== "unresolved") throw new Error("Expected a fenced overage");
      expect(processor.coverage().usage).toEqual({
        knownUnits: BigInt(knownUnits),
        knownSpend: BigInt(knownSpend),
        uncertainAttempts: 1,
      });
      processor.reconcileForRetry(result.attempt, "test-meter", {
        knownUnits,
        knownSpend,
        uncertain: false,
      });
      expect(await processor.submit(request(values, 1))).toMatchObject({
        status: "budget-exhausted",
      });
      expect(sim.sends).toHaveLength(1);
    }
  );

  it("cannot reconcile another run's attempt, even for identical pinned work", async () => {
    const values = input();
    const otherValues = { ...values, runId: "second-synthetic-run" };
    const processor = harness(values, async () => undefined).open();
    const other = harness(otherValues, async () => undefined).open();
    const lost = await processor.submit(request(values));
    const otherLost = await other.submit(request(otherValues));
    if (lost.status !== "unresolved" || otherLost.status !== "unresolved")
      throw new Error("Expected interrupted work");
    expect(lost.attempt.buildId).toBe(otherLost.attempt.buildId);
    expect(() => other.reconcileForRetry(lost.attempt, "test-evidence", finalUsage)).toThrow(
      "another run"
    );
    expect(await other.submit({ ...request(otherValues), attempt: 2 })).toMatchObject({
      status: "reconciliation-required",
    });
  });

  it("does not use a missing or non-final receipt to finalize a valid-looking zero", async () => {
    for (const reply of [
      undefined,
      { status: "complete", bytes: Buffer.from("{}") },
      { status: "complete", bytes: "not bytes", usage: finalUsage },
    ]) {
      const values = input();
      const sim = harness(values, async () => reply);
      expect(await sim.open().submit(request(values))).toMatchObject({ status: "unresolved" });
    }
    const values = input();
    const sim = harness(values, async (submission) =>
      complete(submission, [], { ...finalUsage, uncertain: true })
    );
    expect(await sim.open().submit(request(values))).toMatchObject({ status: "unresolved" });
    expect(sim.open().coverage().usage).toEqual({
      knownUnits: 3n,
      knownSpend: 2n,
      uncertainAttempts: 1,
    });
  });

  it("does not dispatch on a storage failure or release uncommitted proposals", async () => {
    const values = input();
    const early = harness(values);
    early.afterSave(() => {
      throw new Error("failed intent write");
    });
    const processor = early.open();
    expect(await processor.submit(request(values))).toEqual({ status: "storage-error" });
    expect(await processor.submit(request(values, 1))).toEqual({ status: "storage-error" });
    expect(early.entered()).toBe(0);
    const late = harness(values, async (submission) => {
      late.afterSave(() => {
        throw new Error("failed finish write");
      });
      return complete(submission, [proposal(submission)]);
    });
    expect(await late.open().submit(request(values))).toEqual({ status: "storage-error" });
    expect(await late.open().submit(request(values))).toEqual({
      status: "existing",
      disposition: "unresolved",
    });
    expect(await late.open().submit(request(values, 1))).toEqual({
      status: "reconciliation-required",
      disposition: "untouched",
    });
    expect(late.sends).toHaveLength(1);
  });
});

describe("candidate processor semantic isolation", () => {
  it.each([
    [
      "empty batch",
      "valid-zero-awaiting-review",
      "valid-zero",
      (submission: ProcessorSubmission) => complete(submission),
    ],
    [
      "incomplete transport",
      "partial",
      "partial",
      () => ({ status: "partial", usage: finalUsage }),
    ],
    ["failed transport", "failed", "failed", () => ({ status: "failed", usage: finalUsage })],
    [
      "invalid JSON",
      "malformed",
      "malformed",
      () => ({ status: "complete", bytes: Buffer.from("{"), usage: finalUsage }),
    ],
    [
      "unbound zero",
      "malformed",
      "malformed",
      () => ({
        status: "complete",
        bytes: Buffer.from(
          JSON.stringify({
            version: 1,
            namespace: "synthetic-corpus",
            inputPin: "wrong",
            proposals: [],
          })
        ),
        usage: finalUsage,
      }),
    ],
    [
      "all proposals rejected",
      "malformed",
      "malformed",
      (submission: ProcessorSubmission) =>
        complete(submission, [proposal(submission, "a different quote")]),
    ],
    [
      "response bytes exceeded",
      "malformed",
      "malformed",
      () => ({ status: "complete", bytes: Buffer.alloc(4097), usage: finalUsage }),
    ],
    [
      "proposal count exceeded",
      "malformed",
      "malformed",
      (submission: ProcessorSubmission) => complete(submission, [null, null, null, null, null]),
    ],
  ] satisfies [string, string, string, (submission: ProcessorSubmission) => unknown][])(
    "keeps %s separate and does not treat it as reviewed",
    async (_label, disposition, status, response) => {
      const values = input();
      const sim = harness(values, async (submission) => response(submission));
      const processor = sim.open();
      const result = await processor.submit(request(values));
      expect(result).toMatchObject({ status: "recorded", disposition, semantic: { status } });
      if (result.status !== "recorded") throw new Error("Expected recorded disposition");
      expect(result.semantic).not.toHaveProperty("candidates");
      expect(processor.coverage()).toMatchObject({
        dispositions: { "reviewed-zero": 0, "reviewed-results": 0 },
        usage: { knownUnits: 3n, knownSpend: 2n, uncertainAttempts: 0 },
      });
    }
  );

  it("returns only verified-in-scope pending evidence from a partial batch, without claiming clean results", async () => {
    const values = input();
    const sim = harness(values, async (submission) =>
      complete(submission, [
        proposal(submission),
        { ...proposal(submission, "Unselected preface."), id: "other" },
      ])
    );
    const processor = sim.open();
    const result = await processor.submit(request(values));
    expect(result).toMatchObject({
      status: "recorded",
      disposition: "partial",
      semantic: {
        status: "partial",
        reason: "rejected-proposals",
        candidates: [{ status: "pending", proposal: { id: "test-lamp" } }],
        rejected: [{ index: 1, reason: "invalid-evidence" }],
      },
    });
    expect(processor.coverage().dispositions["results-awaiting-review"]).toBe(0);
  });
});
