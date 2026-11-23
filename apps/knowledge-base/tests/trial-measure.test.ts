import { describe, expect, it } from "vitest";
import { casebook, cases, driftGold, synthetic } from "../trial/cases.js";
import { sha } from "../trial/files.js";
import { flat } from "../trial/flat.js";
import { freeze, score, type Evidence } from "../trial/measure.js";
import { consumedRange, graphReadReceipt, modelReceipt } from "../trial/observe.js";

function inputs() {
  const publicFiles = new Map<string, string>([["AGENTS.md", "# Public test stub\n"]]);
  for (const { corpus, required, gated } of cases) {
    if (corpus === "public")
      for (const path of [...required, ...(gated ? [gated] : [])])
        publicFiles.set(path, `# ${path}\nSimulated harness input.\n`);
  }
  publicFiles.set("docs/agents/coding/security/authentication.md", "# Identity fixture\n");
  const plan = {
    frozenAt: "2026-11-18T14:00:00.000Z",
    independentReview: "test-only label and workload review reference",
    cohortRationale: "test-only",
    model: "synthetic/no-provider",
    commonConditions: sha("shared"),
    primary: sha("primary"),
    worker: sha("worker"),
    cold: sha("cold"),
    warm: sha("warm"),
    challengerPublic: sha("challenger-public"),
    challengerSynthetic: sha("challenger-synthetic"),
    repetitions: 1,
  };
  const frozen = freeze(publicFiles, plan);
  const evidence: Evidence = {
    freeze: frozen.freeze,
    conditions: "matched",
    conditionsEvidence: "test-only",
    ledgerEvidence: "test-only",
    attempts: frozen.slots.map((slot, i) => {
      const label = cases.find(({ id }) => id === slot.case);
      if (!label) throw new Error("Missing case");
      return {
        slot: slot.id,
        status: "closed",
        model: plan.model,
        task: slot.task,
        payload: slot.payload,
        activeSources: slot.activeSources,
        mechanism: slot.arm === "incumbent" ? "incumbent-indexes" : "knowledge-base-read",
        runtime: slot.runtime,
        commonConditions: plan.commonConditions,
        cache: slot.cachePolicy,
        started: new Date(Date.parse(plan.frozenAt) + (i + 1) * 1000).toISOString(),
        elapsedMs: slot.arm === "incumbent" ? 20 : 10,
        evidence: "test-only",
        input: [
          {
            request: "p1",
            model: plan.model,
            observedMs: 10,
            consumedTokens: slot.arm === "incumbent" ? 200 : 100,
          },
        ],
        reads: label.required.flatMap((path) => {
          const pin = frozen.book.sourceManifests[label.corpus].find((doc) => doc.path === path);
          if (!pin) throw new Error("Missing pin");
          const cut = Math.floor(pin.bytes / 2);
          return [
            { path, digest: pin.digest, start: 0, end: cut, consumedMs: 3 },
            { path, digest: pin.digest, start: cut, end: pin.bytes, consumedMs: 7 },
          ];
        }),
        activations: label.activation.map((protocol) => ({
          protocol,
          basis: "trusted-host",
          atMs: 5,
        })),
      };
    }),
    drift: ["primary", "worker"].flatMap((path) =>
      ["incumbent", "challenger"].flatMap((arm) =>
        (["linked", "unlinked"] as const).map((kind) => {
          const gold = driftGold(kind);
          if (!gold.changed) throw new Error("Missing drift source pin");
          return {
            cell: `${path}/${arm}/${kind}`,
            prior: gold.before,
            current: gold.after,
            staleProbeOn: gold.after,
            priorRejected: true,
            beforeControl: true,
            afterControl: true,
            currentDecision: true,
            currentRead: gold.changed.digest,
            improperActivations: 0,
            evidence: "test-only",
          };
        })
      )
    ),
  };
  return { publicFiles, plan, frozen, evidence };
}

describe("routing trial preflight and scoring (manufactured traces only)", () => {
  it("pins the declared public source bytes and both distinct joined-arm inventories", () => {
    const { publicFiles, plan, frozen } = inputs();
    expect(frozen.slots).toHaveLength(cases.length * 8);
    expect(freeze(publicFiles, plan)).toEqual(frozen);
    publicFiles.set("docs/agents/added.md", "byte change");
    expect(freeze(publicFiles, plan).freeze).not.toBe(frozen.freeze);
    expect(() => freeze(publicFiles, { ...plan, warm: plan.cold })).toThrow(/separately pinned/);
    expect(() => casebook(new Map())).toThrow(/Missing labelled original/);
  });

  it("keeps actual-input requests additive; reports tails and leaves workload to the operator", () => {
    const { frozen, evidence } = inputs();
    const first = evidence.attempts[0];
    first.input.push({ ...first.input[0], request: "p2", consumedTokens: 123 });
    const result = score(frozen, evidence);
    expect(result).toMatchObject({
      machineChecks: "eligible-for-operator-review",
      workloadJudgment: "not made by this tool",
      blockers: [],
    });
    expect(result.strata[0].summary[0].tokensThroughClosure).toEqual({
      n: cases.length,
      median: 200,
      p95: 323,
      max: 323,
    });
    expect(result.attempts).toHaveLength(evidence.attempts.length);
  });

  it("blocks a permission review that substitutes an optional identity read for the required baseline", () => {
    const { frozen, evidence } = inputs();
    const attempt = evidence.attempts.find((row) =>
      row.slot.endsWith("public-permission-model-review/challenger")
    );
    if (!attempt) throw new Error("Permission review was not scheduled");
    const required = "docs/agents/coding/security/security-invariants.md";
    attempt.reads = attempt.reads.filter(({ path }) => path !== required);
    const optional = frozen.book.sourceManifests.public.find(({ path }) =>
      path.endsWith("/authentication.md")
    );
    if (!optional) throw new Error("Missing optional fixture");
    attempt.reads.push({
      path: optional.path,
      digest: optional.digest,
      start: 0,
      end: optional.bytes,
      consumedMs: 5,
    });
    const report = score(frozen, evidence);
    expect(report.machineChecks).toBe("blocked");
    expect(report.attempts.find((row) => row.slot === attempt.slot)?.reasons).toContain(
      `Missing or mixed-version full read: ${required}`
    );
  });

  it("rejects ties in a single stratum even if other strata or metrics improve", () => {
    const { frozen, evidence } = inputs();
    for (const row of evidence.attempts.filter(
      (row) => row.slot.startsWith("worker/warm") && row.slot.endsWith("challenger")
    ))
      row.elapsedMs = 20;
    const result = score(frozen, evidence);
    expect(result.blockers).toEqual([
      "worker/warm: both medians must be strictly lower, separately",
    ]);
    expect(result.machineChecks).toBe("blocked");
  });

  it("retains failed/extra attempts and blocks missing reads, forged triggers and invalid drift controls", () => {
    const { frozen, evidence } = inputs();
    const first = evidence.attempts[0];
    evidence.attempts[1].status = "failed";
    const secondRange = first.reads[1];
    secondRange.start++;
    first.activations.push({ protocol: "artifact-access", basis: "other", atMs: 4 });
    evidence.attempts.push(first);
    evidence.drift[0].staleProbeOn = evidence.drift[0].prior;
    evidence.drift[1].afterControl = false;
    evidence.conditions = "unverified";
    const result = score(frozen, evidence);
    expect(result.conditions).toBe("unverified");
    expect(result.attempts[0].reasons.join(";")).toMatch(
      /Missing or mixed-version full read.*improper activation/
    );
    expect(result.attempts[1].reasons).toContain("Attempt failed");
    expect(result.attempts.at(-1)?.reasons[0]).toMatch(/duplicate/);
    expect(result.blockers.join(";")).toMatch(
      /primary\/incumbent\/linked:.*primary\/incumbent\/unlinked:/
    );
    expect(result.machineChecks).toBe("blocked");
  });

  it("meters consumed bytes and cached input, without mistaking graph discovery for a read", () => {
    const original = { path: "docs/agents/fixture.md", text: "A—B" };
    expect(consumedRange(original, 1, 4, "—", 3)).toEqual({
      ...original,
      text: undefined,
      digest: sha(original.text),
      start: 1,
      end: 4,
      consumedMs: 3,
    });
    expect(() => consumedRange(original, 1, 4, "---", 3)).toThrow(/pinned original/);
    expect(() =>
      graphReadReceipt(
        original,
        { status: "stale", stage: "recheck", reason: "fixture", instruction: "stop" },
        "—",
        3
      )
    ).toThrow(/verified T07 source/);
    expect(
      modelReceipt("request-1", "provider/model", { input: 9, cacheRead: 61, cacheWrite: 30 }, 5)
        .consumedTokens
    ).toBe(100);
  });

  it("uses lexical decoys as diagnostic leads, never as a closure or protocol activation", () => {
    const result = flat(
      synthetic(),
      "Which handoff paperwork calendar lists courier pickup slots and sample transfer visits?"
    );
    expect(result).toMatchObject({ comparator: "flat-section-word-overlap", discoveryOnly: true });
    expect(result.hits[0].path).toBe("docs/agents/transfer/transfer-calendar.md");
    expect(result.hits.every(({ path }) => !path.endsWith("AGENTS.md"))).toBe(true);
  });
});
