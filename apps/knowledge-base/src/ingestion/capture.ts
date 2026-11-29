import { isDeepStrictEqual } from "node:util";
import { scanMarkdown } from "../provenance-markdown.js";
import { compareText, identity, sha256, sourceCoordinates } from "../provenance-source.js";
import type { Section } from "../provenance-types.js";
import {
  denseList,
  eligibleKey,
  isCaptureLocator,
  isCaptureOriginal,
  isCapturePin,
  readManifest,
  type CaptureManifest,
  type CaptureOriginal,
  type CapturePin,
  type CaptureSourceKey,
} from "./capture-contract.js";
import type { WorkInputs } from "./work-inventory.js";

export type {
  CaptureManifest,
  CaptureOriginal,
  CapturePin,
  CaptureSourceKey,
} from "./capture-contract.js";

export type CapturedDocument = WorkInputs["documents"][number] & {
  readonly pin: CapturePin;
  /** Lossless UTF-8 decoding, including original BOM, line endings and trailing bytes. */
  readonly text: string;
};

export interface CapturedSection extends Pick<
  Section,
  "id" | "documentId" | "heading" | "headingLocator" | "locator"
> {
  readonly level: number | null;
}

export interface InventoryCapture {
  readonly documents: readonly CapturedDocument[];
  readonly sections: readonly CapturedSection[];
  /** Check one arm's complete originals against this capture. Throws on any difference. */
  assertOriginalParity(originals: unknown): void;
  /** Read exact bytes only if the complete saved pin and coordinates match. No fallback to a newer source. */
  resolveLocator(pin: unknown, locator: unknown): Uint8Array | undefined;
}

// An opaque WorkInputs/locator path for package originals, never a filesystem path.
function qualifiedPath(key: CaptureSourceKey): string {
  return key.namespace === "package"
    ? `package:${key.packageName}@${key.packageVersion}/${key.path}`
    : key.path;
}

function samePin(expected: CapturePin, actual: CapturePin): boolean {
  return (
    expected.key.namespace === actual.key.namespace &&
    qualifiedPath(expected.key) === qualifiedPath(actual.key) &&
    expected.revision === actual.revision &&
    expected.role === actual.role &&
    expected.digest === actual.digest &&
    expected.byteLength === actual.byteLength
  );
}

/** Validate all memberships before decoding or parsing any original. */
function matchOriginals<T extends { pin: CapturePin }>(
  expected: ReadonlyMap<string, T>,
  supplied: unknown
) {
  if (!denseList(supplied, expected.size))
    throw new Error("Invalid capture original inventory size or shape");
  const matches = new Map<string, { member: T; original: CaptureOriginal }>();
  for (const original of supplied) {
    if (!isCaptureOriginal(original)) throw new Error("Invalid capture original");
    const path = qualifiedPath(original.key);
    if (matches.has(path)) throw new Error("Duplicate capture original path");
    const member = expected.get(path);
    if (!member || !samePin(member.pin, original))
      throw new Error("Capture original does not match a manifest pin");
    if (original.bytes.byteLength !== member.pin.byteLength)
      throw new Error("Capture original byte length mismatch");
    matches.set(path, { member, original });
  }
  return matches;
}

// Keep BOMs rather than treating them as transport markers. Reject malformed UTF-8, no replacement.
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decodeOriginal({ bytes, byteLength, digest }: CaptureOriginal): string {
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new Error("Capture original is not valid UTF-8");
  }
  if (Buffer.byteLength(text, "utf8") !== byteLength)
    throw new Error("Capture original byte length mismatch");
  if (sha256(text) !== digest) throw new Error("Capture original digest mismatch");
  return text;
}

function structure(path: string, pin: CapturePin, text: string) {
  const { digest } = pin;
  const id = identity(
    "ingestion-document-v1",
    pin.key.namespace,
    path,
    pin.role,
    pin.revision,
    digest
  );
  const { lines, locate } = sourceCoordinates({ path, digest, text });
  const { headings } = scanMarkdown(lines, text.length);
  const sections: CapturedSection[] = [];
  if (headings[0]?.start !== 0) {
    sections.push({
      id: identity("ingestion-section-v1", id, 0),
      documentId: id,
      heading: null,
      level: null,
      headingLocator: null,
      locator: locate(0, headings[0]?.start ?? text.length),
    });
  }
  for (const [index, { title, level, start, end }] of headings.entries()) {
    sections.push({
      id: identity("ingestion-section-v1", id, start),
      documentId: id,
      heading: title,
      level,
      headingLocator: locate(start, end),
      locator: locate(start, headings[index + 1]?.start ?? text.length),
    });
  }
  const document: CapturedDocument = {
    id,
    path,
    digest,
    text,
    pin,
    locator: locate(0, text.length),
    sectionIds: sections.map((section) => section.id),
  };
  return { document, sections, locate };
}

function splitsCodePoint(text: string, offset: number): boolean {
  const code = text.charCodeAt(offset);
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Close one inventory over a separately authorized manifest and untrusted in-memory originals.
 * The caller owns manifest authority (including exclusion of evaluator data), safe file selection,
 * installation/revision verification and the budget for the pinned inventory. Supply plain data
 * records and keep byte views stable during each synchronous call. Never opens a path, follows a
 * link, or activates instructions. Throws without returning a partial capture.
 */
export function captureInventory(
  trustedManifest: CaptureManifest,
  originals: unknown
): InventoryCapture {
  const { kind, members } = readManifest(trustedManifest);
  const expected = new Map<string, { pin: CapturePin }>();
  for (const member of members) {
    if (!isCapturePin(member) || !eligibleKey(kind, member.key))
      throw new Error("Invalid capture manifest member");
    const path = qualifiedPath(member.key);
    if (expected.has(path)) throw new Error("Duplicate capture manifest path");
    expected.set(path, {
      pin: Object.freeze({ ...member, key: Object.freeze({ ...member.key }) }),
    });
  }
  const matches = matchOriginals(expected, originals);
  const admitted = [...matches]
    .sort(([a], [b]) => compareText(a, b))
    .map(([path, match]) => ({
      path,
      pin: match.member.pin,
      text: decodeOriginal(match.original),
    }));
  const sources = new Map(
    admitted.map(({ path, pin, text }) => [path, { pin, text, ...structure(path, pin, text) }])
  );
  const entries = [...sources.values()];

  return {
    documents: entries.map(({ document }) => document),
    sections: entries.flatMap(({ sections }) => sections),
    assertOriginalParity(armOriginals) {
      for (const { member, original } of matchOriginals(sources, armOriginals).values()) {
        if (!Buffer.from(member.text, "utf8").equals(original.bytes))
          throw new Error("Capture original parity byte mismatch");
      }
    },
    resolveLocator(pin, locator) {
      if (!isCapturePin(pin) || !isCaptureLocator(locator)) return undefined;
      const source = sources.get(qualifiedPath(pin.key));
      const { start, end } = locator;
      if (
        !source ||
        !samePin(source.pin, pin) ||
        end < start ||
        end > source.text.length ||
        splitsCodePoint(source.text, start) ||
        splitsCodePoint(source.text, end) ||
        !isDeepStrictEqual(source.locate(start, end), { ...locator })
      )
        return undefined;
      return Buffer.from(source.text.slice(start, end), "utf8");
    },
  };
}
