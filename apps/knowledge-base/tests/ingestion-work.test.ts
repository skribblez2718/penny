import { describe, expect, it } from "vitest";
import {
  createWorkLedger,
  reopenWorkLedger,
  type AttemptOutcome,
  type BuildPins,
  type WorkInputs,
  type WorkLedger,
} from "../src/ingestion/work.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";

const pins: BuildPins = {
  baseline: "base-1",
  config: "config-1",
  corpus: "corpus-1",
  vocabulary: "vocab-1",
};
const completeUsage = { knownUnits: 4, knownSpend: 0, uncertain: false };

function input(sources: Record<string, string>): WorkInputs {
  const { documents, sections } = buildProvenanceGraph(
    Object.entries(sources).map(([path, text]) => ({ path, text, digest: sha256(text) }))
  );
  return { pins, documents, sections };
}

function sectionId(work: WorkInputs, document = 0, section = 0): string {
  const id = work.documents[document]?.sectionIds[section];
  if (!id) throw new Error("Missing synthetic section");
  return id;
}

function start(ledger: WorkLedger, id: string, number = 1) {
  const admission = ledger.beginAttempt(id, number);
  if (admission.status !== "started")
    throw new Error(`Expected a new attempt, got ${admission.status}`);
  return admission.attempt;
}

function persist(ledger: WorkLedger): unknown {
  return JSON.parse(JSON.stringify(ledger.checkpoint()));
}

function dispositions(ledger: WorkLedger) {
  return ledger
    .coverage()
    .documents.flatMap((document) => document.sections.map((section) => section.disposition));
}

describe("pinned ingestion work ledger", () => {
  it("enumerates documents and disjoint UTF-16/byte ranges, including nesting and empty text", () => {
    const work = input({
      "docs/agents/example-z.md": "",
      "docs/agents/example-a.md": "π\n# Parent\n## Child\n",
      "docs/agents/example-m.md": "No headings",
    });
    const ledger = createWorkLedger(work);
    expect(
      ledger
        .coverage()
        .documents.map(({ path, sections }) => [
          path,
          sections.map(({ locator: { start, end, byteStart, byteEnd } }) => [
            start,
            end,
            byteStart,
            byteEnd,
          ]),
        ])
    ).toEqual([
      [
        "docs/agents/example-a.md",
        [
          [0, 2, 0, 3],
          [2, 11, 3, 12],
          [11, 20, 12, 21],
        ],
      ],
      ["docs/agents/example-m.md", [[0, 11, 0, 11]]],
      ["docs/agents/example-z.md", [[0, 0, 0, 0]]],
    ]);
    expect(ledger.coverage()).toMatchObject({ attempts: 0, dispositions: { untouched: 5 } });
    const parentId = sectionId(work, 0, 1);
    for (const badEnd of [10, 12]) {
      expect(() =>
        createWorkLedger({
          ...work,
          sections: work.sections.map((section) =>
            section.id === parentId
              ? { ...section, locator: { ...section.locator, end: badEnd, byteEnd: badEnd + 1 } }
              : section
          ),
        })
      ).toThrow("partition");
    }
    expect(() => createWorkLedger({ ...work, sections: work.sections.slice(1) })).toThrow(
      "membership"
    );
  });

  it("counts attempts separately from section dispositions and does not claim unreviewed zero or results", () => {
    const work = input({
      "docs/agents/example-a.md":
        "# One\n# Two\n# Three\n# Four\n# Five\n# Six\n# Seven\n# Eight\n# Nine\n",
    });
    const ledger = createWorkLedger(work);
    expect(ledger.coverage().dispositions.untouched).toBe(9);
    ledger.withholdSection(sectionId(work, 0, 1), "policy:withheld");
    expect(ledger.beginAttempt(sectionId(work, 0, 1))).toEqual({ status: "blocked" });
    const outcomes: AttemptOutcome[] = [
      { kind: "malformed" },
      { kind: "failed" },
      { kind: "partial", resultRefs: ["draft"] },
      { kind: "unresolved" },
      { kind: "valid", resultRefs: [] },
      { kind: "valid", resultRefs: ["item-1"] },
    ];
    const keys = outcomes.map((outcome, index) => {
      const key = start(ledger, sectionId(work, 0, index + 2));
      ledger.finishAttempt(key, outcome, completeUsage);
      return key;
    });
    const withheld = start(ledger, sectionId(work, 0, 8));
    ledger.finishAttempt(
      withheld,
      { kind: "withheld" },
      { knownUnits: 0, knownSpend: 0, uncertain: true }
    );
    expect(dispositions(ledger)).toEqual([
      "untouched",
      "withheld",
      "malformed",
      "failed",
      "partial",
      "unresolved",
      "valid-zero-awaiting-review",
      "results-awaiting-review",
      "withheld",
    ]);
    const [malformed, , partial, , empty, result] = keys;
    expect(() => ledger.reviewAttempt(malformed, "review:bad")).toThrow("valid outcome");
    expect(() => ledger.reviewAttempt(partial, "review:partial")).toThrow("valid outcome");
    expect(
      ledger
        .coverage()
        .documents.flatMap((doc) => doc.sections.flatMap((section) => section.reviewedResultRefs))
    ).toEqual([]);
    ledger.reviewAttempt(empty, "review:empty");
    ledger.reviewAttempt(result, "review:result");
    expect(ledger.coverage()).toMatchObject({
      attempts: 7,
      documents: [
        { attempts: 7, dispositions: { withheld: 2, "reviewed-zero": 1, "reviewed-results": 1 } },
      ],
      usage: { knownUnits: 24n, knownSpend: 0n, uncertainAttempts: 1 },
    });
    expect(
      ledger
        .coverage()
        .documents.flatMap((doc) => doc.sections.flatMap((section) => section.reviewedResultRefs))
    ).toEqual(["item-1"]);
  });

  it("reopens JSON without repeating completed work; interrupted work needs reconciliation and then approval", () => {
    const work = input({
      "docs/agents/example-a.md": "# Completed\n# Lost\n# Recoverable\n# Unrelated\n",
    });
    const ledger = createWorkLedger(work);
    const completed = start(ledger, sectionId(work));
    const lost = start(ledger, sectionId(work, 0, 1));
    const recoverable = start(ledger, sectionId(work, 0, 2));
    const outcome = { kind: "valid", resultRefs: ["kept"] } satisfies AttemptOutcome;
    ledger.finishAttempt(completed, outcome, completeUsage);
    ledger.reviewAttempt(completed, "review:kept");
    ledger.recordUsage(lost, { knownUnits: 3, knownSpend: 0, uncertain: true });
    expect(() =>
      ledger.recordUsage(lost, { knownUnits: 2, knownSpend: 0, uncertain: false })
    ).toThrow("regressing");
    expect(dispositions(ledger)).toEqual([
      "reviewed-results",
      "in-flight",
      "in-flight",
      "untouched",
    ]);

    const reopened = reopenWorkLedger(work, persist(ledger));
    expect(dispositions(reopened)).toEqual([
      "reviewed-results",
      "unresolved",
      "unresolved",
      "untouched",
    ]);
    expect(reopened.coverage().usage).toEqual({
      knownUnits: 7n,
      knownSpend: 0n,
      uncertainAttempts: 2,
    });
    expect(reopened.beginAttempt(completed.sectionId)).toEqual({
      status: "existing",
      attempt: completed,
    });
    expect(reopened.beginAttempt(lost.sectionId)).toEqual({ status: "existing", attempt: lost });
    expect(reopened.beginAttempt(lost.sectionId, 2)).toEqual({ status: "blocked" });
    expect(() => reopened.finishAttempt(lost, outcome, completeUsage)).toThrow("not in flight");
    expect(() => reopened.approveRetry(lost, "approval:too-early")).toThrow("reconciliation");

    reopened.reconcileInterrupted(recoverable, {
      evidenceRef: "receipt:recovered",
      usage: completeUsage,
      outcome: { kind: "valid", resultRefs: [] },
    });
    reopened.reviewAttempt(recoverable, "review:recovered");
    expect(reopened.beginAttempt(recoverable.sectionId, 2)).toEqual({ status: "blocked" });
    expect(() =>
      reopened.reconcileInterrupted(lost, {
        evidenceRef: "receipt:closed-no-result",
        usage: { knownUnits: 3, knownSpend: 0, uncertain: true },
        outcome: "no-reusable-outcome",
      })
    ).toThrow("final usage and spend");
    expect(() => reopened.approveRetry(lost, "approval:retry")).toThrow("reconciliation");
    reopened.reconcileInterrupted(lost, {
      evidenceRef: "receipt:closed-no-result",
      usage: { knownUnits: 3, knownSpend: 0, uncertain: false },
      outcome: "no-reusable-outcome",
    });
    expect(reopened.beginAttempt(lost.sectionId, 2)).toEqual({ status: "blocked" });
    const ordinal = reopened.approveRetry(lost, "approval:retry");
    expect(ordinal).toBe(2);

    const resumed = reopenWorkLedger(work, persist(reopened));
    expect(resumed.beginAttempt(lost.sectionId)).toEqual({ status: "existing", attempt: lost });
    const retry = start(resumed, lost.sectionId, ordinal);
    expect(resumed.beginAttempt(lost.sectionId, ordinal)).toEqual({
      status: "existing",
      attempt: retry,
    });
    expect(() =>
      resumed.finishAttempt(lost, outcome, { knownUnits: 3, knownSpend: 0, uncertain: false })
    ).toThrow("not in flight");
    resumed.finishAttempt(retry, { kind: "valid", resultRefs: ["new"] }, completeUsage);
    resumed.reviewAttempt(retry, "review:new");
    resumed.finishAttempt(completed, outcome, completeUsage);
    resumed.reviewAttempt(completed, "review:kept");
    const final = reopenWorkLedger(work, persist(resumed));
    expect(final.beginAttempt(lost.sectionId, ordinal)).toEqual({
      status: "existing",
      attempt: retry,
    });
    expect(final.beginAttempt(lost.sectionId, 3)).toEqual({ status: "blocked" });
    expect(final.coverage()).toMatchObject({
      attempts: 4,
      usage: { knownUnits: 15n, knownSpend: 0n, uncertainAttempts: 0 },
      documents: [
        {
          sections: [
            { attempts: 1, disposition: "reviewed-results", reviewedResultRefs: ["kept"] },
            { attempts: 2, disposition: "reviewed-results", reviewedResultRefs: ["new"] },
            { attempts: 1, disposition: "reviewed-zero", reviewedResultRefs: [] },
            { attempts: 0, disposition: "untouched", reviewedResultRefs: [] },
          ],
        },
      ],
    });
    expect(final.checkpoint()).toEqual(resumed.checkpoint());
  });

  it("preserves partial work and exact known usage without exposing mutable ledger state", () => {
    const work = input({ "docs/agents/example-a.md": "# Partial\n# Interrupted\n" });
    const ledger = createWorkLedger(work);
    const partial = start(ledger, sectionId(work));
    const interrupted = start(ledger, sectionId(work, 0, 1));
    const draft = { kind: "partial", resultRefs: ["draft:v1"] } satisfies AttemptOutcome;
    const knownUsage = {
      knownUnits: Number.MAX_SAFE_INTEGER,
      knownSpend: Number.MAX_SAFE_INTEGER,
      uncertain: false,
    };
    ledger.finishAttempt(partial, draft, knownUsage);
    draft.resultRefs.push("not-recorded");
    ledger.recordUsage(interrupted, { knownUnits: 1, knownSpend: 1, uncertain: true });
    ledger.interruptAttempt(interrupted);
    expect(dispositions(ledger)).toEqual(["partial", "unresolved"]);
    expect(ledger.coverage().usage).toEqual({
      knownUnits: 9007199254740992n,
      knownSpend: 9007199254740992n,
      uncertainAttempts: 1,
    });
    expect(ledger.beginAttempt(interrupted.sectionId, 2)).toEqual({ status: "blocked" });
    expect(() => ledger.finishAttempt(partial, draft, knownUsage)).toThrow("not in flight");

    const checkpoint = ledger.checkpoint();
    const reopened = reopenWorkLedger(work, checkpoint);
    checkpoint.entries.length = 0;
    expect(ledger.coverage().attempts).toBe(2);
    expect(reopened.coverage().attempts).toBe(2);
    expect(reopened.checkpoint().entries).toContainEqual({
      sectionId: partial.sectionId,
      record: {
        kind: "attempted",
        attempts: [
          {
            usage: knownUsage,
            state: { kind: "finished", outcome: { kind: "partial", resultRefs: ["draft:v1"] } },
          },
        ],
      },
    });
  });

  it("refuses every changed pin, changed inventory, and inconsistent checkpoint history", () => {
    const work = input({ "docs/agents/example-a.md": "# Review\n" });
    const ledger = createWorkLedger(work);
    const key = start(ledger, sectionId(work));
    ledger.finishAttempt(key, { kind: "valid", resultRefs: [] }, completeUsage);
    const checkpoint = ledger.checkpoint();
    for (const pin of Object.keys(pins)) {
      expect(() =>
        reopenWorkLedger({ ...work, pins: { ...pins, [pin]: "changed" } }, persist(ledger))
      ).toThrow("pins or inventory changed");
    }
    expect(() =>
      reopenWorkLedger(input({ "docs/agents/example-a.md": "# Review\nchanged" }), persist(ledger))
    ).toThrow("pins or inventory changed");
    expect(() => reopenWorkLedger(work, { ...checkpoint, version: 1 })).toThrow(
      "Invalid work checkpoint"
    );
    expect(() =>
      reopenWorkLedger(work, {
        ...checkpoint,
        entries: [...checkpoint.entries, ...checkpoint.entries],
      })
    ).toThrow("checkpoint section");
    const entry = checkpoint.entries[0];
    if (entry?.record.kind !== "attempted") throw new Error("Missing recorded attempt");
    const [attempt] = entry.record.attempts;
    const withAttempts = (attempts: unknown[]) => ({
      ...checkpoint,
      entries: [{ ...entry, record: { kind: "attempted", attempts } }],
    });
    expect(() => reopenWorkLedger(work, withAttempts([attempt, attempt]))).toThrow(
      "attempt history"
    );
    const uncertainRetry = {
      usage: { ...completeUsage, uncertain: true },
      state: {
        kind: "reconciled-for-retry",
        reconciliationRef: "receipt:incomplete",
        approvalRef: "approval:premature",
      },
    };
    for (const history of [[uncertainRetry], [uncertainRetry, attempt]]) {
      expect(() => reopenWorkLedger(work, withAttempts(history))).toThrow("attempt history");
    }
    expect(() =>
      reopenWorkLedger(
        work,
        withAttempts([{ ...attempt, usage: { knownUnits: -1, knownSpend: 0, uncertain: false } }])
      )
    ).toThrow("Invalid work checkpoint");
    expect(() =>
      reopenWorkLedger(
        work,
        withAttempts([
          {
            ...attempt,
            state: {
              kind: "finished",
              reviewRef: "review:invented",
              outcome: { kind: "malformed" },
            },
          },
        ])
      )
    ).toThrow("attempt history");
    expect(() =>
      reopenWorkLedger(
        work,
        withAttempts([
          {
            ...attempt,
            state: { kind: "finished", outcome: { kind: "valid", resultRefs: ["dup", "dup"] } },
          },
        ])
      )
    ).toThrow("attempt history");
    expect(() =>
      reopenWorkLedger(work, { ...checkpoint, entries: [{ ...entry, sectionId: "other" }] })
    ).toThrow("checkpoint section");
  });
});
