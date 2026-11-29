import { compareText, identity } from "../provenance-source.js";
import { isKey } from "./reviews-contract.js";

export interface RecheckPins {
  readonly corpusPin: string;
  readonly vocabularyPin: string;
}

export interface ManifestSource {
  readonly path: string;
  readonly digest: string;
}

/** Complete, bounded inventory from the admitted-source authority, not a processor's change list. */
export interface RecheckManifest extends RecheckPins {
  readonly sources: readonly ManifestSource[];
}

export interface ManifestDelta {
  readonly historical: RecheckManifest;
  readonly target: RecheckManifest;
  readonly added: readonly ManifestSource[];
  readonly edited: readonly { before: ManifestSource; after: ManifestSource }[];
  readonly deleted: readonly ManifestSource[];
  /** Byte-identical destinations are leads only; one or both sides may have multiple paths. */
  readonly possibleMoves: readonly {
    digest: string;
    from: readonly string[];
    to: readonly string[];
  }[];
  readonly vocabularyChanged: boolean;
  readonly corpusChanged: boolean;
  readonly pin: string;
}

export function samePins(a: RecheckPins, b: RecheckPins): boolean {
  return a.corpusPin === b.corpusPin && a.vocabularyPin === b.vocabularyPin;
}

function normalize(input: RecheckManifest): RecheckManifest | undefined {
  const { corpusPin, vocabularyPin, sources } = input;
  if (!isKey(corpusPin) || !isKey(vocabularyPin) || !Array.isArray(sources)) return;
  const seen = new Set<string>();
  const entries: ManifestSource[] = [];
  for (const { path, digest } of sources) {
    if (!isKey(path) || typeof digest !== "string" || !/^[a-f0-9]{64}$/u.test(digest)) return;
    if (seen.has(path)) return;
    seen.add(path);
    entries.push({ path, digest });
  }
  return { corpusPin, vocabularyPin, sources: entries.sort((a, b) => compareText(a.path, b.path)) };
}

function pathsByDigest(sources: readonly ManifestSource[]) {
  const paths = new Map<string, string[]>();
  for (const { path, digest } of sources) {
    const group = paths.get(digest);
    if (group) group.push(path);
    else paths.set(digest, [path]);
  }
  return paths;
}

/** Compare exact keys/bytes; an edited rename remains a deletion plus an addition. */
export function compareRecheckManifests(
  before: RecheckManifest,
  after: RecheckManifest
): ManifestDelta | undefined {
  try {
    const historical = normalize(before);
    const target = normalize(after);
    if (!historical || !target) return;
    const old = new Map(historical.sources.map((source) => [source.path, source]));
    const next = new Map(target.sources.map((source) => [source.path, source]));
    const added = target.sources.filter(({ path }) => !old.has(path));
    const deleted = historical.sources.filter(({ path }) => !next.has(path));
    const edited = target.sources.flatMap((source) => {
      const prior = old.get(source.path);
      return prior && prior.digest !== source.digest ? [{ before: prior, after: source }] : [];
    });
    const corpusChanged = historical.corpusPin !== target.corpusPin;
    if (!corpusChanged && (added.length || edited.length || deleted.length)) return;
    const destinations = pathsByDigest(added);
    const possibleMoves = [...pathsByDigest(deleted)].flatMap(([digest, from]) => {
      const to = destinations.get(digest);
      return to ? [{ digest, from, to }] : [];
    });
    return {
      historical,
      target,
      added,
      edited,
      deleted,
      possibleMoves,
      vocabularyChanged: historical.vocabularyPin !== target.vocabularyPin,
      corpusChanged,
      pin: identity("recheck-manifests-v1", historical, target),
    };
  } catch {
    return undefined;
  }
}
