import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { identity } from "../provenance-source.js";
import { denseList } from "./capture-contract.js";
import { requireOwnerDirectory } from "./pilot-files.js";
import {
  PILOT_FIXTURE_BYTES,
  PILOT_OUTPUT_BYTES,
  pilotRequestRef,
  pilotSelection,
  preparePilot,
} from "./pilot-input.js";
import {
  createProtectedIngestionPreview,
  type PreviewAccess,
  type PreviewResumePoint,
} from "./preview.js";
import { createCandidateProcessor, type ProcessorTransport } from "./processor.js";
import { zeroUsage } from "./processor-exchange.js";
import { createProtectedSemanticDiff } from "./recheck-diff.js";
import type { RecheckScan } from "./recheck.js";
import { isKey } from "./reviews-contract.js";
import { createReviewHistory, type ReviewHistory } from "./reviews.js";
import { openProcessorRunStore } from "./run-store.js";
import { reference } from "./work-checkpoint.js";

const closed = { additionalProperties: false };
const replySchema = Type.Union([
  Type.Object({ requestRef: reference, responseText: Type.String() }, closed),
  // Explicit fake loss of a receipt after the durable first attempt is admitted.
  Type.Object({ requestRef: reference, interrupted: Type.Literal(true) }, closed),
]);

type Prepared = ReturnType<typeof preparePilot>;
export type PilotCommand = Readonly<
  | { action: "inspect" }
  | { action: "start"; sectionId: string; readReply(): unknown }
  | { action: "resume"; sectionId: string; point: unknown; readReply(): unknown }
>;
const resumePointSchema = Type.Object({ pin: Type.Unknown(), checkpointRef: reference }, closed);

/** A bounded, complete proposed view from the owner, not candidate output or published state. */
export interface PilotProposedTarget {
  readonly revisions: readonly string[];
  /** Owner-recorded per-original examinations; only an exact plan pin selects a scan.
   * A plan with no scan remains incomplete, never implicitly checked. */
  readonly rechecks: readonly RecheckScan[];
  /** Live owner authorization for the whole joined view at this pin and action (including
   * originals, journal records, rechecks and derived counts). Synchronous and read-only. */
  canRead(reference: string, access: PreviewAccess): boolean;
}

/** Optional trusted view for the local callable API. The history must come from the actual
 * review owner. The CLI has no review inputs or approval capability. */
export interface PilotReviewBaseline {
  readonly history: Pick<ReviewHistory, "read" | "eligibility">;
  readonly readReference: string;
  readonly assertions: readonly { revisionPin: string; decisionPin: string }[];
  readonly proposedTarget?: PilotProposedTarget;
}

const maxReviewRevisions = 512; // Same local inventory ceiling as Pilot sections.
const assertionRef = Type.Object({ revisionPin: reference, decisionPin: reference }, closed);
const scanRef = Type.Object({ planPin: reference, sources: Type.Unknown() }, closed);
const sourceFields = {
  path: Type.String({ minLength: 1, maxLength: 512 }),
  digest: Type.String({ pattern: "^[a-f0-9]{64}$" }),
};
const quoteList = Type.Array(
  Type.Object(
    {
      ...sourceFields,
      start: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      end: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
      quote: Type.String({ minLength: 1, maxLength: 4096 }),
    },
    closed
  ),
  { maxItems: 16 } // Match the Pilot's review evidence limit per role.
);
const scannedSource = Type.Union([
  Type.Object(
    {
      ...sourceFields,
      status: Type.Literal("checked"),
      evidence: Type.Object(
        { support: quoteList, context: quoteList, contrary: quoteList },
        closed
      ),
    },
    closed
  ),
  Type.Object(
    { ...sourceFields, status: Type.Union([Type.Literal("incomplete"), Type.Literal("withheld")]) },
    closed
  ),
]);

function prepareReviewComparison(prepared: Prepared, reviewed?: PilotReviewBaseline) {
  try {
    const {
      assertions: originalAssertions = [],
      proposedTarget: proposed,
      readReference,
      history,
    } = reviewed ?? {};
    const revisions = proposed === undefined ? [] : proposed.revisions;
    const scans = proposed === undefined ? [] : proposed.rechecks;
    if (
      originalAssertions.length > maxReviewRevisions ||
      revisions.length > maxReviewRevisions ||
      scans.length > originalAssertions.length + revisions.length ||
      !denseList(originalAssertions) ||
      !originalAssertions.every((item) => Value.Check(assertionRef, item)) ||
      !denseList(revisions) ||
      !revisions.every((item) => isKey(item) && Value.Check(reference, item)) ||
      !denseList(scans) ||
      (reviewed !== undefined &&
        (!isKey(readReference) ||
          typeof history?.read !== "function" ||
          typeof history.eligibility !== "function")) ||
      (proposed !== undefined && typeof proposed.canRead !== "function")
    )
      return;

    const rechecks = new Map<string, RecheckScan>();
    // Bound the whole examination input before cloning or hashing it. Source/digest coverage
    // and semantics are still assessed by the dependency recheck, not by this envelope check.
    let remaining = PILOT_FIXTURE_BYTES;
    for (const scan of scans) {
      if (
        !Value.Check(scanRef, scan) ||
        !isKey(scan.planPin) ||
        rechecks.has(scan.planPin) ||
        scan.sources.length > prepared.delta.target.sources.length ||
        !denseList(scan.sources)
      )
        return;
      remaining -= Buffer.byteLength(scan.planPin);
      if (remaining < 0) return;
      for (const source of scan.sources) {
        if (
          !Value.Check(scannedSource, source) ||
          (source.status === "checked" &&
            !Object.values(source.evidence).every((quotes) => denseList(quotes)))
        )
          return;
        remaining -= Buffer.byteLength(JSON.stringify(source));
        if (remaining < 0) return;
      }
      rechecks.set(scan.planPin, structuredClone(scan));
    }

    const assertions = structuredClone(originalAssertions);
    const targetRevisions = [...revisions];
    const recordedScans = [...rechecks.values()];
    // The ordered batch and exact scans are selectors. Live decisions and the read grant
    // are evaluated by their owners, not persisted in the processor checkpoint.
    const comparisonId = proposed
      ? identity(
          "offline-pilot-proposed-comparison-v1",
          prepared.pin.comparisonId,
          assertions,
          targetRevisions,
          recordedScans
        )
      : assertions.length
        ? identity("offline-pilot-reviewed-comparison-v1", prepared.pin.comparisonId, assertions)
        : prepared.pin.comparisonId;
    return {
      history,
      assertions,
      revisions: targetRevisions,
      pin: { ...prepared.pin, comparisonId },
      readReference,
      recheck: (planPin: string) => rechecks.get(planPin),
      canRead(access: PreviewAccess) {
        if (proposed === undefined) return true;
        // Host callbacks can revoke or replace the proposed observation during a read or
        // while supplying a reply. Keep using only the data pinned at entry, or refuse.
        return (
          readReference !== undefined &&
          proposed.canRead(readReference, access) === true &&
          reviewed?.readReference === readReference &&
          reviewed.history === history &&
          reviewed.proposedTarget === proposed &&
          isDeepStrictEqual(reviewed.assertions, assertions) &&
          isDeepStrictEqual(proposed.revisions, targetRevisions) &&
          isDeepStrictEqual(proposed.rechecks, recordedScans)
        );
      },
    };
  } catch {
    return undefined;
  }
}

/** Returns correlation data only (no request/response body or bearer authority). */
export function describeOfflinePilot(fixture: unknown) {
  const {
    scope,
    pin,
    requests,
    input: { namespace },
  } = preparePilot(fixture);
  return { runPin: scope.runPin, pin, namespace, requests: [...requests.values()] };
}

function scopedFake(prepared: Prepared, command: PilotCommand) {
  let receipt: { sectionId: string; requestRef: string; bytes: Buffer | null } | undefined;
  const transport: ProcessorTransport = {
    binding: () => pilotSelection,
    async submit(request, controls) {
      const { sectionId, number, runPin } = request.attempt;
      if (
        !receipt ||
        sectionId !== receipt.sectionId ||
        number !== 1 ||
        runPin !== prepared.scope.runPin ||
        pilotRequestRef(runPin, sectionId, request.body) !== receipt.requestRef ||
        (receipt.bytes !== null && receipt.bytes.byteLength > request.maxResponseBytes)
      )
        throw new Error("Offline reply does not match the request");
      const { bytes } = receipt;
      receipt = undefined;
      if (!controls.start() || bytes === null) throw new Error("Offline reply not delivered");
      return { status: "complete", bytes, usage: zeroUsage };
    },
  };
  return {
    transport,
    admitReply() {
      if (command.action === "inspect") throw new Error("Inspection cannot load replies");
      const request = prepared.requests.get(command.sectionId);
      const input = command.readReply();
      if (!request || !Value.Check(replySchema, input) || input.requestRef !== request.requestRef)
        throw new Error("Offline reply does not match the request");
      if (
        "responseText" in input &&
        (Buffer.byteLength(input.responseText) > prepared.scope.policy.maxResponseBytes ||
          !input.responseText.isWellFormed())
      )
        throw new Error("Offline reply exceeds the response envelope");
      const bytes = "responseText" in input ? Buffer.from(input.responseText, "utf8") : null;
      receipt = { sectionId: command.sectionId, requestRef: request.requestRef, bytes };
    },
  };
}

const withheld = () => ({ status: "withheld" }) as const;

/** Local owner composition only. No graph, real adapter, review-write or retry port. Start is
 * new-run only. Resume may start ordinal 1 of an untouched section under a matching preview point;
 * the store CAS on that same loaded snapshot must succeed before the fake can start. */
export async function runOfflinePilot(
  fixture: unknown,
  stateRoot: string,
  command: PilotCommand,
  reviewed?: PilotReviewBaseline
) {
  const prepared = preparePilot(fixture);
  const comparisonContext = prepareReviewComparison(prepared, reviewed);
  if (!comparisonContext) return withheld();
  const { pin, assertions, revisions, recheck, canRead, history: reviewReads } = comparisonContext;
  const { scope, delta, originals } = prepared;
  const signal = new AbortController().signal;
  const fake = scopedFake(prepared, command);
  // Only start may provision. Existing SQLite storage retains its own crash-recovery behavior.
  requireOwnerDirectory(stateRoot);
  if (command.action !== "start") requireOwnerDirectory(join(stateRoot, "ingestion-runs"));
  const store = openProcessorRunStore(stateRoot, scope.runId);
  try {
    const restored = store.load(scope.runId);
    if ((command.action === "start") !== (restored === undefined)) return withheld();
    const processor = createCandidateProcessor(prepared.input, {
      store: {
        load: () => restored,
        save(runId, snapshot) {
          if (command.action === "inspect") throw new Error("Inspection cannot save checkpoints");
          store.save(runId, snapshot);
        },
      },
      transport: fake.transport,
      cancelled: signal,
      authority: { revoked: signal, isCurrent: (actual) => isDeepStrictEqual(actual, scope) },
    });
    const coverage = processor.coverage();
    const deniedHistory = createReviewHistory(pin.comparisonId, {
      verify: () => undefined,
      canRead: () => false,
      current: () => undefined,
    });
    const history: ReviewHistory = reviewReads
      ? {
          ...deniedHistory,
          read: (record, reference) => reviewReads.read(record, reference),
          eligibility: (record, reference) => reviewReads.eligibility(record, reference),
        }
      : deniedHistory;
    const accessRef = randomUUID(); // Internal owner invocation only; neither CLI input nor output.
    const diffRef = comparisonContext.readReference ?? accessRef;
    function readDiff(access: PreviewAccess) {
      const request = Object.freeze(access);
      const diff = createProtectedSemanticDiff(
        {
          canRead: (reference, access) =>
            reference === diffRef &&
            access.surface === "preview" &&
            access.comparisonId === pin.comparisonId &&
            canRead(request),
          observe: (comparisonId) =>
            comparisonId === pin.comparisonId
              ? {
                  comparisonId,
                  historical: {
                    manifest: delta.historical,
                    assertions,
                    sourceText: (path) =>
                      originals.historical.find((original) => original.path === path)?.text,
                  },
                  target: {
                    manifest: delta.target,
                    mode: "proposed",
                    revisions,
                    sourceText: (path) =>
                      originals.target.find((original) => original.path === path)?.text,
                    recheck,
                  },
                }
              : undefined,
        },
        history
      );
      return diff.read("preview", pin.comparisonId, diffRef);
    }
    const checkpointRef =
      restored === undefined ? null : identity("offline-pilot-checkpoint-v1", restored);
    const recoverable =
      coverage.usage.uncertainAttempts === 0 && coverage.dispositions.unresolved === 0;
    const resumePoint: PreviewResumePoint | undefined =
      checkpointRef && recoverable ? { pin, checkpointRef } : undefined;
    const preview = createProtectedIngestionPreview({
      canAccess: (reference, access) =>
        reference === accessRef &&
        isDeepStrictEqual(access.pin, pin) &&
        (access.action === "preview"
          ? command.action === "inspect"
          : command.action === "resume" && access.checkpointRef === checkpointRef) &&
        canRead(access),
      observe: (reference, expected) => {
        if (reference !== accessRef || !isDeepStrictEqual(expected, pin)) return;
        const comparison = readDiff({ action: "preview", pin: expected });
        if (comparison.status !== "available") return;
        const candidates = [];
        // Bound the material that can expand into HTML, including repeated quote markup.
        let remaining = PILOT_OUTPUT_BYTES / 8;
        for (const row of comparison.rows) {
          remaining -= Buffer.byteLength(JSON.stringify(row));
          if (remaining < 0) return;
        }
        for (const { attempt, semantic } of processor.recordedResults()) {
          for (const candidate of semantic.candidates) {
            remaining -= Buffer.byteLength(JSON.stringify(candidate));
            if (remaining < 0) return;
            candidates.push({ sectionId: attempt.sectionId, candidate });
          }
        }
        return {
          pin,
          coverage,
          candidates,
          diff: comparison,
          originals,
          checkpointRef: resumePoint?.checkpointRef ?? null,
        };
      },
      observeResume: (reference, expected) =>
        reference === accessRef &&
        isDeepStrictEqual(expected, pin) &&
        resumePoint &&
        readDiff({ action: "resume", pin: expected, checkpointRef: resumePoint.checkpointRef })
          .status === "available"
          ? resumePoint
          : undefined,
    });
    if (command.action === "inspect") {
      const report = preview.preview(pin, accessRef);
      return report.status === "available" && Buffer.byteLength(report.html) <= PILOT_OUTPUT_BYTES
        ? {
            ...report,
            attempts: coverage.attempts,
            uncertainAttempts: coverage.usage.uncertainAttempts,
          }
        : withheld();
    }
    function canAdmit() {
      if (command.action === "start") return true;
      if (command.action !== "resume" || !Value.Check(resumePointSchema, command.point))
        return false;
      const result = preview.prepareResume(
        command.point.pin,
        command.point.checkpointRef,
        accessRef
      );
      return (
        result.status === "ready" &&
        isDeepStrictEqual(result.intent.pin, pin) &&
        result.intent.checkpointRef === checkpointRef
      );
    }
    if (!canAdmit()) return withheld();
    if (!prepared.requests.has(command.sectionId)) return withheld();
    const section = coverage.documents
      .flatMap(({ sections }) => sections)
      .find(({ id }) => id === command.sectionId);
    if (section?.attempts) return { status: "existing" as const, disposition: section.disposition };
    fake.admitReply();
    // Reauthorize after loading the reply. The processor reserves the first attempt with a
    // CAS against this handle's original load before the fake can physically start.
    if (!canAdmit()) return withheld();
    const result = await processor.submit({ sectionId: command.sectionId });
    return "disposition" in result
      ? { status: result.status, disposition: result.disposition }
      : { status: result.status };
  } finally {
    store.close();
  }
}
