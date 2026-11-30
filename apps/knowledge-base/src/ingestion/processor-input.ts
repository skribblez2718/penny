import { Value } from "typebox/value";
import { buildProvenanceGraph } from "../provenance.js";
import { compareText, identity, sha256 } from "../provenance-source.js";
import { denseList, eligibleKey } from "./capture-contract.js";
import { captureInventory, type CaptureManifest } from "./capture.js";
import {
  policySchema,
  selectionSchema,
  type ProcessorPolicy,
  type ProcessorScope,
  type ProcessorSelection,
} from "./processor-contract.js";
import type { SemanticContext, SemanticOriginal, SemanticSectionPin } from "./semantics.js";
import type { BuildPins, WorkInputs } from "./work.js";
import { reference } from "./work-checkpoint.js";
import { buildInventory } from "./work-inventory.js";

interface ProcessorBinding {
  readonly runId: string;
  readonly selection: ProcessorSelection;
  readonly policy: ProcessorPolicy;
  readonly namespace: string;
  /** The composer's reviewed interpretation, not derived by treating Markdown as a schema. */
  readonly vocabulary: SemanticContext["vocabulary"];
}

/** Compatibility input for trusted, factual-only Penny provenance. Prefer capture for new work. */
export interface ProcessorInput extends ProcessorBinding {
  readonly work: WorkInputs;
  readonly sectionIds: readonly string[];
  readonly originals: readonly SemanticOriginal[];
}

/** The protected composer owns manifest authority and the reviewed vocabulary. Neither is caller input. */
export interface CapturedProcessorInput extends ProcessorBinding {
  readonly manifest: CaptureManifest;
  /** Exact CaptureOriginal records with in-memory bytes; validated against the entire manifest. */
  readonly originals: unknown;
  readonly pins: Pick<BuildPins, "baseline" | "config">;
  /** Capture section IDs, or explicit selection of all factual sections. Never vocabulary. */
  readonly sectionIds: readonly string[] | "all-source";
}

export interface PreparedSection {
  readonly context: SemanticContext;
  readonly body: string;
  readonly bytes: number;
}

function orderedEntries<T>(entries: Iterable<readonly [string, T]>) {
  return [...entries].sort(([a], [b]) => compareText(a, b));
}

function canonicalVocabularyPath(path: string): boolean {
  return path === "docs/agents/glossary.md" || path.startsWith("docs/agents/vocabulary/");
}

function pinVocabulary({
  entityTypes,
  relationships,
  reviewedSenses,
}: SemanticContext["vocabulary"]) {
  const label = (value: unknown): boolean =>
    typeof value === "string" && value.isWellFormed() && /\S/u.test(value);
  const hasCollections = (): boolean =>
    entityTypes instanceof Set && relationships instanceof Map && reviewedSenses instanceof Map;
  if (
    !hasCollections() ||
    ![...entityTypes].every(label) ||
    ![...reviewedSenses].every(([id, entityType]) => label(id) && label(entityType))
  )
    throw new Error("Invalid candidate vocabulary");
  const relationshipPins = orderedEntries(relationships).map(([predicate, signatures]) => {
    if (!label(predicate) || !denseList(signatures))
      throw new Error("Invalid candidate vocabulary");
    return [
      predicate,
      signatures.map(({ subject, object }) => {
        for (const role of [subject, object]) {
          if ((role.kind !== "sense" && role.kind !== "instance") || !label(role.entityType))
            throw new Error("Invalid candidate vocabulary signature");
        }
        return [subject.kind, subject.entityType, object.kind, object.entityType];
      }),
    ];
  });
  return identity(
    "candidate-vocabulary-v1",
    [...entityTypes].sort(compareText),
    relationshipPins,
    orderedEntries(reviewedSenses)
  );
}

function workFromCapture(
  input: CapturedProcessorInput,
  vocabulary: SemanticContext["vocabulary"],
  vocabularyPin: string
) {
  if ("work" in input) throw new Error("Ambiguous candidate processor input");
  const { documents, sections } = captureInventory(input.manifest, input.originals);
  const sourceDocuments = documents.filter(({ path, pin }) => {
    if (pin.role === "vocabulary") return false;
    if (pin.key.namespace === "penny" && canonicalVocabularyPath(path))
      throw new Error("Canonical vocabulary requires a vocabulary pin");
    return true;
  });
  const sourceIds = new Set(sourceDocuments.map(({ id }) => id));
  const sources = sections.filter(({ documentId }) => sourceIds.has(documentId));
  const vocabularyDocuments = documents.filter(({ pin }) => pin.role === "vocabulary");
  const { entityTypes, relationships, reviewedSenses } = vocabulary;
  if (
    !vocabularyDocuments.length &&
    (entityTypes.size || relationships.size || reviewedSenses.size)
  )
    throw new Error("Candidate vocabulary requires a captured vocabulary original");

  // Capture derives each document ID from its namespace, qualified path, role, revision and digest.
  const work: WorkInputs = {
    pins: {
      baseline: input.pins.baseline,
      config: input.pins.config,
      corpus: identity(
        "candidate-capture-v1",
        input.manifest.kind,
        documents.map(({ id }) => id)
      ),
      vocabulary: identity(
        "candidate-captured-vocabulary-v1",
        vocabularyDocuments.map(({ id }) => id),
        vocabularyPin
      ),
    },
    documents: sourceDocuments.map(({ id, path, digest, locator, sectionIds }) => ({
      id,
      path,
      digest,
      locator,
      sectionIds,
    })),
    sections: sources.map(({ id, documentId, locator }) => ({ id, documentId, locator })),
  };
  return {
    work,
    originals: sourceDocuments.map(({ path, digest, text }) => ({ path, digest, text })),
    sectionIds: input.sectionIds === "all-source" ? sources.map(({ id }) => id) : input.sectionIds,
  };
}

function workFromLegacy(input: ProcessorInput) {
  if (
    input.originals.some(
      (original) =>
        !eligibleKey("release", { namespace: "penny", path: original.path }) ||
        canonicalVocabularyPath(original.path) ||
        "pin" in original ||
        "role" in original
    ) ||
    input.work.documents.some((document) => "pin" in document || "role" in document)
  )
    throw new Error("Legacy candidate input requires factual Penny provenance");
  // Do not trust caller-built coordinates or section partitions. Re-derive the original
  // provenance identities (not capture identities) to retain existing safe callers and pins.
  const { documents, sections } = buildProvenanceGraph(input.originals);
  const work = { pins: structuredClone(input.work.pins), documents, sections };
  if (buildInventory(input.work).worksetId !== buildInventory(work).worksetId)
    throw new Error("Legacy candidate work does not match canonical provenance");
  return { work, originals: documents, sectionIds: input.sectionIds };
}

/** For trusted approval tooling only. An observed scope is not itself a grant. */
export function describeCandidateRun(
  input: ProcessorInput | CapturedProcessorInput
): ProcessorScope {
  return prepareRun(input).scope;
}

/** The exact eligible section IDs for this selection, alongside the scope to authorize. */
export function describeCapturedCandidateRun(input: CapturedProcessorInput) {
  const { scope, sections } = prepareRun(input);
  return { scope, sectionIds: [...sections.keys()] };
}

export function prepareRun(input: ProcessorInput | CapturedProcessorInput) {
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

  const vocabulary = structuredClone(input.vocabulary);
  const vocabularyPin = pinVocabulary(vocabulary);
  const { work, originals, sectionIds } =
    "manifest" in input ? workFromCapture(input, vocabulary, vocabularyPin) : workFromLegacy(input);
  const inventory = buildInventory(work);
  if (!denseList(sectionIds) || !sectionIds.length)
    throw new Error("Invalid candidate section selection");
  const selected = new Set(sectionIds);
  if (selected.size !== sectionIds.length) throw new Error("Invalid candidate section selection");

  const byPath = new Map(originals.map(({ path, digest, text }) => [path, { path, digest, text }]));
  const sections = new Map<string, PreparedSection>();
  for (const document of inventory.documents) {
    const chosen = document.sections.filter(({ id }) => selected.has(id));
    if (!chosen.length) continue;
    const original = byPath.get(document.path);
    if (!original || original.digest !== document.digest)
      throw new Error("Missing pinned candidate original");
    for (const { id, locator } of chosen) {
      const { path, digest, start, end, byteStart, byteEnd } = locator;
      const text = original.text.slice(start, end);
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
  if (sections.size !== selected.size) throw new Error("Unknown or non-factual candidate section");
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
  return { work, buildId: inventory.buildId, sections, scope };
}
