import { Type, type Static } from "typebox";
import { Check } from "typebox/value";
import { casebook, cases, synthetic, taskPin } from "./cases.js";
import { fingerprint, insist, sha, type Sources } from "./files.js";
import { digest, pathText, positive, text } from "./transition.js";

const closed = { additionalProperties: false };
const date = Type.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$" });
const paths = ["primary", "worker"] as const;
const caches = ["cold", "warm"] as const;
const arms = ["incumbent", "challenger"] as const;
// Representation limit for one JSON evidence packet, not a trial or retry policy.
const MAX_ATTEMPT_ROWS = 16000;
export const planSchema = Type.Object(
  {
    frozenAt: date,
    independentReview: text,
    cohortRationale: text,
    model: text,
    commonConditions: digest,
    primary: digest,
    worker: digest,
    cold: digest,
    warm: digest,
    challengerPublic: digest,
    challengerSynthetic: digest,
    repetitions: positive,
  },
  closed
);
const count = Type.Integer({ minimum: 0, maximum: 1e9 });
const ms = Type.Number({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
export const evidenceSchema = Type.Object(
  {
    freeze: digest,
    // Independently observed equality and path availability, not inferred from fixtures.
    conditions: Type.Union([
      Type.Literal("matched"),
      Type.Literal("unverified"),
      Type.Literal("different"),
    ]),
    conditionsEvidence: text,
    ledgerEvidence: text,
    attempts: Type.Array(
      Type.Object(
        {
          slot: text,
          started: date,
          status: Type.Union([
            Type.Literal("closed"),
            Type.Literal("failed"),
            Type.Literal("aborted"),
          ]),
          model: text,
          task: digest,
          payload: digest,
          activeSources: digest,
          mechanism: Type.Union([
            Type.Literal("incumbent-indexes"),
            Type.Literal("knowledge-base-read"),
            Type.Literal("fallback"),
            Type.Literal("unobserved"),
          ]),
          commonConditions: digest,
          runtime: digest,
          cache: digest,
          elapsedMs: ms,
          evidence: text,
          input: Type.Array(
            Type.Object(
              { request: text, model: text, observedMs: ms, consumedTokens: count },
              closed
            ),
            { maxItems: 4096 }
          ),
          reads: Type.Array(
            Type.Object(
              { path: pathText, digest, start: count, end: count, consumedMs: ms },
              closed
            ),
            { maxItems: 16000 }
          ),
          activations: Type.Array(
            Type.Object(
              {
                protocol: text,
                basis: Type.Union([Type.Literal("trusted-host"), Type.Literal("other")]),
                atMs: ms,
              },
              closed
            ),
            { maxItems: 256 }
          ),
        },
        closed
      ),
      { maxItems: MAX_ATTEMPT_ROWS }
    ),
    drift: Type.Array(
      Type.Object(
        {
          cell: text,
          prior: digest,
          current: digest,
          staleProbeOn: digest,
          priorRejected: Type.Boolean(),
          beforeControl: Type.Boolean(),
          afterControl: Type.Boolean(),
          currentDecision: Type.Boolean(),
          currentRead: digest,
          improperActivations: count,
          evidence: text,
        },
        closed
      ),
      { maxItems: 16 }
    ),
  },
  closed
);

export type Evidence = Static<typeof evidenceSchema>;

export function freeze(publicSources: Sources, input: unknown) {
  insist(
    Check(planSchema, input) &&
      Number.isFinite(Date.parse(input.frozenAt)) &&
      input.frozenAt >= "2026-11-18T00:00:00.000Z",
    "Invalid or pre-agreement trial plan"
  );
  insist(input.cold !== input.warm, "Cold and warm policies must be separately pinned");
  insist(
    input.repetitions * paths.length * caches.length * arms.length * cases.length <=
      MAX_ATTEMPT_ROWS,
    "Frozen schedule exceeds this evidence packet format"
  );
  const book = casebook(publicSources);
  const actives = {
    public: { incumbent: fingerprint(publicSources), challenger: input.challengerPublic },
    synthetic: { incumbent: fingerprint(synthetic()), challenger: input.challengerSynthetic },
  };
  insist(
    Object.values(actives).every((pair) => pair.incumbent !== pair.challenger),
    "Pin the distinct active routing inputs for both arms"
  );
  const payloads = {
    public: sha(
      JSON.stringify(
        book.sourceManifests.public.filter(
          ({ path }) => !path.endsWith("/AGENTS.md") && path !== "AGENTS.md"
        )
      )
    ),
    synthetic: sha(
      JSON.stringify(
        book.sourceManifests.synthetic.filter(
          ({ path }) => !path.endsWith("/AGENTS.md") && path !== "AGENTS.md"
        )
      )
    ),
  };
  const slots = [];
  for (const path of paths)
    for (const cache of caches) {
      for (let r = 0; r < input.repetitions; r++) {
        for (const [index, label] of cases.entries()) {
          const order = (r + index) % 2 ? [...arms].reverse() : arms;
          for (const arm of order)
            slots.push({
              id: `${path}/${cache}/${r + 1}/${label.id}/${arm}`,
              path,
              cache,
              arm,
              case: label.id,
              task: taskPin(label),
              payload: payloads[label.corpus],
              activeSources: actives[label.corpus][arm],
              runtime: input[path],
              cachePolicy: input[cache],
            });
        }
      }
    }
  const packet = { agreement: "2026-11-18", plan: input, book, slots };
  return { ...packet, freeze: sha(JSON.stringify(packet)) };
}

function distribution(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return null;
  const middle = Math.floor(n / 2);
  return {
    n,
    median: n % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    p95: sorted[Math.ceil(n * 0.95) - 1],
    max: sorted[n - 1],
  };
}

function complete(ranges: Evidence["attempts"][number]["reads"], bytes: number): boolean {
  let covered = 0;
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    if (
      range.end > bytes ||
      range.start > covered ||
      range.end < range.start ||
      (bytes > 0 && range.end === range.start)
    )
      return false;
    covered = Math.max(covered, range.end);
  }
  return ranges.length > 0 && covered === bytes;
}

export function score(frozen: ReturnType<typeof freeze>, input: unknown) {
  insist(
    Check(evidenceSchema, input) && input.freeze === frozen.freeze,
    "Invalid evidence or freeze mismatch"
  );
  const blockers: string[] = [];
  if (input.conditions !== "matched") blockers.push("Identical trial conditions not established");
  const slots = new Map(frozen.slots.map((slot) => [slot.id, slot]));
  const attempts = input.attempts.map((attempt) => {
    const slot = slots.get(attempt.slot);
    const reasons: string[] = [];
    if (!slot) reasons.push("Unscheduled or duplicate attempt (not discarded)");
    if (slot) slots.delete(attempt.slot);
    const label = cases.find(({ id }) => id === slot?.case);
    if (!Number.isFinite(Date.parse(attempt.started)) || attempt.started <= frozen.plan.frozenAt)
      reasons.push("Attempt not demonstrably after freeze");
    if (attempt.status !== "closed") reasons.push(`Attempt ${attempt.status}`);
    if (
      !slot ||
      attempt.model !== frozen.plan.model ||
      attempt.task !== slot.task ||
      attempt.payload !== slot.payload ||
      attempt.activeSources !== slot.activeSources ||
      attempt.commonConditions !== frozen.plan.commonConditions ||
      attempt.runtime !== slot.runtime ||
      attempt.cache !== slot.cachePolicy
    )
      reasons.push("Different or unknown task/source/runtime/model/cache conditions");
    if (
      slot &&
      attempt.mechanism !== (slot.arm === "incumbent" ? "incumbent-indexes" : "knowledge-base-read")
    )
      reasons.push("Measured routing mechanism not established");
    if (
      !attempt.input.length ||
      new Set(attempt.input.map((entry) => entry.request)).size !== attempt.input.length ||
      attempt.input.some(
        (entry) =>
          entry.model !== frozen.plan.model ||
          entry.observedMs > attempt.elapsedMs ||
          !entry.consumedTokens
      )
    )
      reasons.push("Incomplete or inconsistent model-input accounting");
    if (attempt.reads.some((read) => read.consumedMs > attempt.elapsedMs))
      reasons.push("Source consumption after recorded close");
    if (label) {
      const docs = frozen.book.sourceManifests[label.corpus];
      for (const path of label.required) {
        const pin = docs.find((doc) => doc.path === path);
        if (
          !pin ||
          !complete(
            attempt.reads.filter((read) => read.path === path && read.digest === pin.digest),
            pin.bytes
          ) ||
          attempt.reads.some((read) => read.path === path && read.digest !== pin.digest)
        )
          reasons.push(`Missing or mixed-version full read: ${path}`);
      }
      if (
        label.gated &&
        !label.activation.length &&
        attempt.reads.some(({ path }) => path === label.gated)
      )
        reasons.push("Read gated source with no trusted trigger");
      const seen = new Set(attempt.activations.map(({ protocol }) => protocol));
      if (
        seen.size !== label.activation.length ||
        seen.size !== attempt.activations.length ||
        attempt.activations.some(
          (event) =>
            event.basis !== "trusted-host" ||
            event.atMs > attempt.elapsedMs ||
            !label.activation.includes(event.protocol)
        )
      )
        reasons.push("Missing or improper activation");
    }
    if (reasons.length) blockers.push(`${attempt.slot}: ${reasons.join("; ")}`);
    return {
      ...attempt,
      reasons,
      tokens: attempt.input.reduce((sum, request) => sum + request.consumedTokens, 0),
    };
  });
  for (const id of slots.keys()) blockers.push(`Missing scheduled attempt: ${id}`);
  if (
    attempts.some(
      (attempt, i) =>
        frozen.slots[i]?.id !== attempt.slot ||
        (i > 0 && attempt.started <= attempts[i - 1].started)
    )
  )
    blockers.push("Observed attempt order differs from the frozen serial schedule");
  const drift = new Map(input.drift.map((entry) => [entry.cell, entry]));
  if (drift.size !== input.drift.length || drift.size !== 8)
    blockers.push("Missing, duplicate or unexpected drift cells");
  for (const path of paths)
    for (const arm of arms)
      for (const kind of ["linked", "unlinked"] as const) {
        const cell = `${path}/${arm}/${kind}`;
        const row = drift.get(cell);
        const gold = frozen.book.drift[kind];
        if (
          !row ||
          row.prior !== gold.before ||
          row.current !== gold.after ||
          row.staleProbeOn !== gold.after ||
          !row.priorRejected ||
          !row.beforeControl ||
          !row.afterControl ||
          !row.currentDecision ||
          row.currentRead !== gold.changed?.digest ||
          row.improperActivations !== 0
        )
          blockers.push(
            `${cell}: missing or failing post-change prior invalidation, current read/decision or control`
          );
      }
  const strata = paths.flatMap((path) =>
    caches.map((cache) => {
      const summary = arms.map((arm) => {
        const rows = attempts.filter(
          ({ slot }) => slot.startsWith(`${path}/${cache}/`) && slot.endsWith(`/${arm}`)
        );
        // Preserve outcome and timing even for invalid/incomplete attempts. Only
        // genuine closures have a full-read endpoint, so their distributions differ.
        const closedRows = rows.filter(({ reasons }) => reasons.length === 0);
        return {
          arm,
          allElapsedMs: distribution(rows.map((r) => r.elapsedMs)),
          allObservedTokens: distribution(rows.map((r) => r.tokens)),
          elapsedMsThroughClosure: distribution(closedRows.map((r) => r.elapsedMs)),
          tokensThroughClosure: distribution(closedRows.map((r) => r.tokens)),
        };
      });
      const [baseline, candidate] = summary;
      const lower = (a: ReturnType<typeof distribution>, b: ReturnType<typeof distribution>) =>
        a !== null && b !== null && b.median < a.median;
      const strictlyLowerTokens = lower(
        baseline.tokensThroughClosure,
        candidate.tokensThroughClosure
      );
      const strictlyLowerElapsed = lower(
        baseline.elapsedMsThroughClosure,
        candidate.elapsedMsThroughClosure
      );
      if (!strictlyLowerTokens || !strictlyLowerElapsed)
        blockers.push(`${path}/${cache}: both medians must be strictly lower, separately`);
      return { path, cache, summary, strictlyLowerTokens, strictlyLowerElapsed };
    })
  );
  return {
    freeze: frozen.freeze,
    conditions: input.conditions,
    conditionsEvidence: input.conditionsEvidence,
    ledgerEvidence: input.ledgerEvidence,
    attempts,
    drift: input.drift,
    strata,
    blockers,
    machineChecks: blockers.length ? "blocked" : "eligible-for-operator-review",
    workloadJudgment: "not made by this tool",
  };
}
