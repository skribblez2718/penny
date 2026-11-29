import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const closed = { additionalProperties: false };
// Opaque version and evidence references, not content or filesystem handles.
export const reference = Type.String({ minLength: 1, maxLength: 512, pattern: "^\\S+$" });
export const pinsSchema = Type.Object(
  { baseline: reference, config: reference, corpus: reference, vocabulary: reference },
  closed
);
export const usageSchema = Type.Object(
  {
    knownUnits: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    knownSpend: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    uncertain: Type.Boolean(),
  },
  closed
);
const outcomeSchema = Type.Union([
  Type.Object(
    {
      kind: Type.Union([Type.Literal("valid"), Type.Literal("partial")]),
      resultRefs: Type.Array(reference),
    },
    closed
  ),
  Type.Object(
    {
      kind: Type.Union([
        Type.Literal("malformed"),
        Type.Literal("failed"),
        Type.Literal("withheld"),
        Type.Literal("unresolved"),
      ]),
    },
    closed
  ),
]);
const attemptSchema = Type.Object(
  {
    usage: usageSchema,
    state: Type.Union([
      Type.Object(
        { kind: Type.Union([Type.Literal("in-flight"), Type.Literal("interrupted")]) },
        closed
      ),
      Type.Object(
        {
          kind: Type.Literal("finished"),
          outcome: outcomeSchema,
          reviewRef: Type.Optional(reference),
          reconciliationRef: Type.Optional(reference),
        },
        closed
      ),
      Type.Object(
        {
          kind: Type.Literal("reconciled-for-retry"),
          reconciliationRef: reference,
          approvalRef: Type.Optional(reference),
        },
        closed
      ),
    ]),
  },
  closed
);
const sectionRecordSchema = Type.Union([
  Type.Object({ kind: Type.Literal("withheld"), reasonRef: reference }, closed),
  Type.Object(
    { kind: Type.Literal("attempted"), attempts: Type.Array(attemptSchema, { minItems: 1 }) },
    closed
  ),
]);
export const WORK_CHECKPOINT_VERSION = 2;
const checkpointSchema = Type.Object(
  {
    version: Type.Literal(WORK_CHECKPOINT_VERSION),
    pins: pinsSchema,
    worksetId: reference,
    entries: Type.Array(Type.Object({ sectionId: reference, record: sectionRecordSchema }, closed)),
  },
  closed
);

export type BuildPins = Readonly<Static<typeof pinsSchema>>;
/** Cumulative usage and spend in configured units; `uncertain: false` finalizes both totals. */
export type AttemptUsage = Readonly<Static<typeof usageSchema>>;
export type AttemptOutcome = Static<typeof outcomeSchema>;
export type Attempt = Static<typeof attemptSchema>;
export type SectionRecord = Static<typeof sectionRecordSchema>;
export type WorkCheckpoint = Static<typeof checkpointSchema>;

export function validOutcome(outcome: unknown): outcome is AttemptOutcome {
  return (
    Value.Check(outcomeSchema, outcome) &&
    (!("resultRefs" in outcome) || new Set(outcome.resultRefs).size === outcome.resultRefs.length)
  );
}

export function usageAdvances(before: AttemptUsage, after: AttemptUsage): boolean {
  return before.uncertain
    ? after.knownUnits >= before.knownUnits && after.knownSpend >= before.knownSpend
    : !after.uncertain &&
        after.knownUnits === before.knownUnits &&
        after.knownSpend === before.knownSpend;
}

export function readEntries(
  checkpoint: unknown,
  pins: BuildPins,
  worksetId: string,
  sectionIds: ReadonlySet<string>
): Map<string, SectionRecord> {
  if (!Value.Check(checkpointSchema, checkpoint)) throw new Error("Invalid work checkpoint");
  if (
    checkpoint.worksetId !== worksetId ||
    checkpoint.pins.baseline !== pins.baseline ||
    checkpoint.pins.config !== pins.config ||
    checkpoint.pins.corpus !== pins.corpus ||
    checkpoint.pins.vocabulary !== pins.vocabulary
  )
    throw new Error("Work checkpoint pins or inventory changed");

  const records = new Map<string, SectionRecord>();
  for (const { sectionId, record } of checkpoint.entries) {
    if (!sectionIds.has(sectionId) || records.has(sectionId))
      throw new Error("Invalid work checkpoint section");
    const copy = structuredClone(record);
    if (copy.kind === "attempted") {
      for (const [index, attempt] of copy.attempts.entries()) {
        const { state } = attempt;
        if (
          (index < copy.attempts.length - 1 &&
            (state.kind !== "reconciled-for-retry" || !state.approvalRef)) ||
          (state.kind === "reconciled-for-retry" && attempt.usage.uncertain) ||
          (state.kind === "finished" &&
            (!validOutcome(state.outcome) ||
              (state.reviewRef !== undefined && state.outcome.kind !== "valid")))
        )
          throw new Error("Invalid work checkpoint attempt history");
        if (state.kind === "in-flight") attempt.state = { kind: "interrupted" };
      }
    }
    records.set(sectionId, copy);
  }
  return records;
}
