import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import {
  compareText,
  identity,
  sha256,
  sourceCoordinates,
  validateDocument,
} from "../provenance-source.js";
import {
  policySchema,
  selectionSchema,
  type ProcessorPolicy,
  type ProcessorScope,
  type ProcessorSelection,
} from "./processor-contract.js";
import type { SemanticContext, SemanticOriginal, SemanticSectionPin } from "./semantics.js";
import type { WorkInputs } from "./work.js";
import { reference } from "./work-checkpoint.js";
import { buildInventory } from "./work-inventory.js";

/** Supplied by the trusted composer from admitted public inputs, never by a submit caller. */
export interface ProcessorInput {
  readonly runId: string;
  readonly selection: ProcessorSelection;
  readonly policy: ProcessorPolicy;
  readonly work: WorkInputs;
  readonly sectionIds: readonly string[];
  readonly originals: readonly SemanticOriginal[];
  readonly namespace: string;
  readonly vocabulary: SemanticContext["vocabulary"];
}

interface PreparedSection {
  readonly context: SemanticContext;
  readonly body: string;
  readonly bytes: number;
}

function orderedEntries<T>(entries: Iterable<readonly [string, T]>) {
  return [...entries].sort(([a], [b]) => compareText(a, b));
}

/** For trusted approval tooling only. An observed scope is not itself a grant. */
export function describeCandidateRun(input: ProcessorInput): ProcessorScope {
  return prepareRun(input).scope;
}

export function prepareRun(input: ProcessorInput) {
  const { runId, namespace } = input;
  const selection = Object.freeze({ ...input.selection });
  const policy = Object.freeze({ ...input.policy });
  if (
    !Value.Check(reference, runId) ||
    !Value.Check(reference, namespace) ||
    !namespace.isWellFormed() ||
    !Value.Check(selectionSchema, selection) ||
    !Value.Check(policySchema, policy) ||
    policy.maxUsagePerSubmission > policy.maxUsage ||
    policy.maxSpendPerSubmission > policy.maxSpend
  )
    throw new Error("Invalid candidate processor binding or policy");

  const work = structuredClone(input.work);
  const inventory = buildInventory(work);
  const selected = new Set(input.sectionIds);
  if (!selected.size || selected.size !== input.sectionIds.length)
    throw new Error("Invalid candidate section selection");

  const originals = new Map(input.originals.map((original) => [original.path, original]));
  if (originals.size !== input.originals.length) throw new Error("Duplicate candidate original");
  const vocabulary = structuredClone(input.vocabulary);
  const vocabularyPin = identity(
    "candidate-vocabulary-v1",
    [...vocabulary.entityTypes].sort(compareText),
    orderedEntries(vocabulary.relationships).map(([predicate, signatures]) => [
      predicate,
      signatures.map(({ subject, object }) => [
        subject.kind,
        subject.entityType,
        object.kind,
        object.entityType,
      ]),
    ]),
    orderedEntries(vocabulary.reviewedSenses)
  );
  const sections = new Map<string, PreparedSection>();
  for (const document of inventory.documents) {
    const chosen = document.sections.filter(({ id }) => selected.has(id));
    if (!chosen.length) continue;
    const supplied = originals.get(document.path);
    if (!supplied || supplied.digest !== document.digest)
      throw new Error("Missing pinned candidate original");
    const original = validateDocument(supplied);
    const { locate } = sourceCoordinates(original);
    if (!isDeepStrictEqual(document.locator, locate(0, original.text.length)))
      throw new Error("Candidate original coordinates changed");
    for (const { id, locator } of chosen) {
      const { path, digest, start, end, byteStart, byteEnd } = locator;
      const text = original.text.slice(start, end);
      if (!text.isWellFormed() || !isDeepStrictEqual(locator, locate(start, end)))
        throw new Error("Candidate section coordinates changed");
      const pin: SemanticSectionPin = { sectionId: id, path, digest, byteStart, byteEnd };
      const inputPin = identity(
        "candidate-input-v1",
        runId,
        inventory.buildId,
        vocabularyPin,
        namespace,
        pin,
        sha256(text)
      );
      const body = JSON.stringify({ version: 1, namespace, inputPin, section: pin, text });
      sections.set(id, {
        body,
        bytes: Buffer.byteLength(body, "utf8"),
        context: {
          namespace,
          inputPin,
          originals: [original],
          sections: [pin],
          vocabulary,
          limits: policy,
        },
      });
    }
  }
  if (sections.size !== selected.size) throw new Error("Unknown candidate section");
  const runPin = identity(
    "candidate-run-v1",
    runId,
    inventory.buildId,
    orderedEntries(Object.entries(selection)),
    orderedEntries(Object.entries(policy)),
    vocabularyPin,
    orderedEntries(sections).map(([id, section]) => [id, sha256(section.body)])
  );
  const scope: ProcessorScope = Object.freeze({ runId, runPin, selection, policy });
  return { work, sections, scope };
}
