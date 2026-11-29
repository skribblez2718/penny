import { sha256 } from "../provenance-source.js";
import type { SemanticSpan } from "./semantics-schema.js";

export interface SemanticOriginal {
  readonly path: string;
  readonly digest: string;
  readonly text: string;
}

/** Supplied by the coordinator, not discovered from the response. Half-open UTF-8 bytes. */
export interface SemanticSectionPin {
  readonly sectionId: string;
  readonly path: string;
  readonly digest: string;
  readonly byteStart: number;
  readonly byteEnd: number;
}

function isByteBoundary(bytes: Buffer, offset: number): boolean {
  const byte = bytes[offset];
  // At EOF there is no byte. Otherwise UTF-8 continuation bytes cannot start a range.
  return offset === bytes.length || (byte !== undefined && (byte & 0xc0) !== 0x80);
}

/** Index only originals and section bounds admitted by the caller; never interpret path as a file. */
export function indexEvidence(
  originals: readonly SemanticOriginal[],
  sections: readonly SemanticSectionPin[]
): ((span: SemanticSpan) => boolean) | undefined {
  const sources = new Map<string, { digest: string; bytes: Buffer }>();
  for (const { path, digest, text } of originals) {
    if (
      !path.trim() ||
      !path.isWellFormed() ||
      sources.has(path) ||
      !text.isWellFormed() ||
      sha256(text) !== digest
    )
      return undefined;
    sources.set(path, { digest, bytes: Buffer.from(text, "utf8") });
  }
  const pinned = new Map<string, { pin: SemanticSectionPin; bytes: Buffer }>();
  for (const pin of sections) {
    const { sectionId, path, digest, byteStart, byteEnd } = pin;
    const source = sources.get(path);
    if (
      !sectionId.trim() ||
      !sectionId.isWellFormed() ||
      pinned.has(sectionId) ||
      !source ||
      source.digest !== digest ||
      !Number.isSafeInteger(byteStart) ||
      !Number.isSafeInteger(byteEnd) ||
      byteStart < 0 ||
      byteEnd < byteStart ||
      byteEnd > source.bytes.length ||
      !isByteBoundary(source.bytes, byteStart) ||
      !isByteBoundary(source.bytes, byteEnd)
    )
      return undefined;
    pinned.set(sectionId, { pin, bytes: source.bytes });
  }
  return ({ sectionId, path, digest, section, absolute, quote }) => {
    const entry = pinned.get(sectionId);
    if (!entry || path !== entry.pin.path || digest !== entry.pin.digest) return false;
    const { start, end } = absolute;
    return (
      start < end &&
      start >= entry.pin.byteStart &&
      end <= entry.pin.byteEnd &&
      start - entry.pin.byteStart === section.start &&
      end - entry.pin.byteStart === section.end &&
      end - start === Buffer.byteLength(quote, "utf8") &&
      entry.bytes.subarray(start, end).equals(Buffer.from(quote, "utf8"))
    );
  };
}

export function sourceSpanKey(span: SemanticSpan): string {
  // Within this pinned batch, each path has one checked revision.
  return JSON.stringify([span.path, span.absolute.start, span.absolute.end]);
}

export function sectionSpanKey(span: SemanticSpan): string {
  return JSON.stringify([span.sectionId, span.absolute.start, span.absolute.end]);
}

export function covers(outer: SemanticSpan, inner: SemanticSpan): boolean {
  return (
    outer.sectionId === inner.sectionId &&
    outer.absolute.start <= inner.absolute.start &&
    outer.absolute.end >= inner.absolute.end
  );
}
