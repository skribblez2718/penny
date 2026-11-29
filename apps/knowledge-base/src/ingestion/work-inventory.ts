import { Value } from "typebox/value";
import { compareText, identity } from "../provenance-source.js";
import type { Section, SourceDocument, SourceLocator } from "../provenance-types.js";
import { pinsSchema, reference, type BuildPins } from "./work-checkpoint.js";

export interface WorkInputs {
  /** Versions of the supplied inputs; config includes extraction policy and usage unit. */
  readonly pins: BuildPins;
  readonly documents: readonly Pick<
    SourceDocument,
    "id" | "path" | "digest" | "locator" | "sectionIds"
  >[];
  /** Use the provenance locator, not the overlapping heading subtree (`scope`). */
  readonly sections: readonly Pick<Section, "id" | "documentId" | "locator">[];
}

function validLocator(locator: SourceLocator, source: { path: string; digest: string }) {
  const { path, digest, start, end, byteStart, byteEnd, startLine, endLine } = locator;
  return (
    path === source.path &&
    digest === source.digest &&
    [start, end, byteStart, byteEnd, startLine, endLine].every(Number.isSafeInteger) &&
    start >= 0 &&
    end >= start &&
    byteStart >= 0 &&
    byteEnd - byteStart >= end - start &&
    (byteEnd === byteStart) === (end === start) &&
    startLine >= 1 &&
    endLine >= startLine
  );
}

function locationKey({ start, end, byteStart, byteEnd, startLine, endLine }: SourceLocator) {
  return [start, end, byteStart, byteEnd, startLine, endLine];
}

/** Enumerate only supplied provenance. No source I/O, reference resolution or activation. */
export function buildInventory(input: WorkInputs) {
  if (!Value.Check(pinsSchema, input.pins)) throw new Error("Invalid work build pins");
  const { baseline, config, corpus, vocabulary } = input.pins;
  const pins = { baseline, config, corpus, vocabulary };
  const suppliedSections = new Map(input.sections.map((section) => [section.id, section]));
  if (suppliedSections.size !== input.sections.length) throw new Error("Duplicate work section");

  const documentIds = new Set<string>();
  const paths = new Set<string>();
  const sectionIds = new Set<string>();
  const documents = [...input.documents]
    .sort((a, b) => compareText(a.path, b.path))
    .map((source) => {
      const { id, path, digest, locator } = source;
      if (
        !Value.Check(reference, id) ||
        !path ||
        !digest ||
        documentIds.has(id) ||
        paths.has(path) ||
        !validLocator(locator, source) ||
        locator.start !== 0 ||
        locator.byteStart !== 0 ||
        locator.startLine !== 1 ||
        !source.sectionIds.length
      )
        throw new Error("Invalid work document");
      documentIds.add(id);
      paths.add(path);

      let offset = 0;
      let byteOffset = 0;
      const sections = source.sectionIds.map((sectionId) => {
        const section = suppliedSections.get(sectionId);
        if (
          !section ||
          !Value.Check(reference, sectionId) ||
          sectionIds.has(sectionId) ||
          section.documentId !== id
        )
          throw new Error("Invalid work section membership");
        const range = section.locator;
        if (
          !validLocator(range, source) ||
          range.start !== offset ||
          range.byteStart !== byteOffset ||
          (range.start === range.end && (locator.end !== 0 || source.sectionIds.length !== 1))
        )
          throw new Error("Work sections must partition the document");
        offset = range.end;
        byteOffset = range.byteEnd;
        sectionIds.add(sectionId);
        return { id: sectionId, locator: { ...range } };
      });
      if (offset !== locator.end || byteOffset !== locator.byteEnd)
        throw new Error("Work sections must partition the document");
      return { id, path, digest, locator: { ...locator }, sections };
    });
  if (sectionIds.size !== suppliedSections.size) throw new Error("Unlisted work section");

  const worksetId = identity(
    "ingestion-workset-v1",
    documents.map(({ id, path, digest, locator, sections }) => [
      id,
      path,
      digest,
      locationKey(locator),
      sections.map((section) => [section.id, locationKey(section.locator)]),
    ])
  );
  const buildId = identity("ingestion-build-v1", baseline, config, corpus, vocabulary, worksetId);
  return { pins, worksetId, buildId, sectionIds, documents };
}
