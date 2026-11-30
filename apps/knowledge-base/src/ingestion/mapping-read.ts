import { isDeepStrictEqual } from "node:util";
import {
  Neo4jError,
  type Neo4jEdge,
  type Neo4jGenerationRef,
  type Neo4jItem,
  type Neo4jReader,
  type Neo4jSelection,
} from "../neo4j.js";
import { digest, generationId, generationRef } from "../neo4j-model.js";
import type { SourceLocator } from "../provenance-types.js";
import { readProjectionManifest } from "../refresh.js";
import { claimMatches, isClaimId } from "./mapping-review.js";
import { reviewedRows } from "./mapping-rows.js";
import { prepareMappingSources, type MappingCapture } from "./mapping-source.js";
import type { PublicationEntry } from "./publication.js";
import { isKey } from "./reviews-contract.js";

export interface ReviewedGraphReadRequest {
  readonly selection: Neo4jSelection;
  readonly generation: Neo4jGenerationRef;
  readonly claimId: string;
  readonly vocabularyPin: string;
  /** Use the bound of the authorized reader; this exact lookup reads at most one adjacency page. */
  readonly neighborLimit: number;
}

export interface ReviewedGraphReadTarget {
  readonly generation: Readonly<Neo4jGenerationRef>;
  readonly selection: Readonly<Neo4jSelection>;
  readonly target: string;
  readonly corpusPin: string;
  readonly vocabularyPin: string;
  readonly claimId: string;
}

export interface ReviewedGraphReadGrant {
  readonly generation: Neo4jGenerationRef;
  readonly entry: PublicationEntry;
}

export interface ReviewedGraphReadAuthority {
  /**
   * Trusted host port, never backed by graph rows or by the request alone. Observe the exact
   * generation's approved mapping AND current journal eligibility, vocabulary, pinned capture
   * and permission to read the assertion and all its evidence. Return null when not available
   * (including withheld/withdrawn/superseded). Historical mode does not waive those checks.
   */
  observeEligible(target: ReviewedGraphReadTarget): ReviewedGraphReadGrant | null;
}

export interface VerifiedReviewedRelationship {
  readonly generation: Neo4jGenerationRef;
  readonly mode: Neo4jSelection["mode"];
  /** Exact typed sense/instance endpoints and directed relationship from the checked readback. */
  readonly entry: PublicationEntry;
  readonly edge: Neo4jEdge;
  readonly locator: SourceLocator;
}

function checkedItem(actual: Neo4jItem | null, expected: Neo4jItem): boolean {
  if (actual?.kind !== "entity" || expected.kind !== "entity")
    return isDeepStrictEqual(actual, expected);
  if (actual.id !== expected.id) return false;
  // These are isolated typed companions, not arbitrary entity names. Check the received
  // JSON against independently admitted values and never deserialize it into a domain type.
  try {
    const observed: unknown = JSON.parse(actual.name);
    const pinned: unknown = JSON.parse(expected.name);
    return JSON.stringify(observed) === actual.name && isDeepStrictEqual(observed, pinned);
  } catch {
    return false;
  }
}

/**
 * Exact, checked typed lookup on the isolated path. No discovery, fallback, opening paths
 * from the index or production activation. `null` is withheld/unverified eligibility, not
 * proof of absence; stale selection, malformed readback and adapter failures throw.
 */
export async function readReviewedRelationship(
  reader: Pick<Neo4jReader, "getItem" | "neighbors">,
  capture: MappingCapture,
  requested: ReviewedGraphReadRequest,
  authority: ReviewedGraphReadAuthority,
  signal?: AbortSignal
): Promise<VerifiedReviewedRelationship | null> {
  const { selection, claimId, vocabularyPin, neighborLimit } = requested;
  function checkCancel() {
    if (signal?.aborted) throw new Neo4jError("cancelled");
  }
  checkCancel();
  if (
    !isClaimId(claimId) ||
    !isKey(vocabularyPin) ||
    !Number.isSafeInteger(neighborLimit) ||
    neighborLimit < 1
  )
    throw new Neo4jError("invalid-input");
  const generation = generationRef(requested.generation);
  const headId = generationId(selection.headId);
  let pinned: Readonly<Neo4jSelection>;
  if (selection.mode === "current") {
    const expectedIndexIdentity = digest(selection.expectedIndexIdentity);
    if (headId !== generation.generationId || expectedIndexIdentity !== generation.indexIdentity)
      throw new Neo4jError("stale");
    pinned = Object.freeze({ mode: "current", headId, expectedIndexIdentity });
  } else if (selection.mode === "previous") {
    const previousId = generationId(selection.previousId);
    if (previousId !== generation.generationId || headId === previousId)
      throw new Neo4jError("stale");
    pinned = Object.freeze({ mode: "previous", headId, previousId });
  } else {
    throw new Neo4jError("invalid-input");
  }

  const sources = prepareMappingSources(capture);
  if (!sources) return null;
  const { worktreeId: target, corpusRevision } = sources.manifest;
  const binding = Object.freeze({
    generation: Object.freeze({ ...generation }),
    selection: pinned,
    target,
    claimId,
    vocabularyPin,
    corpusPin: sources.corpusPin,
  });
  const grant = structuredClone(authority.observeEligible(binding));
  if (!grant || !isDeepStrictEqual(grant.generation, generation)) return null;
  const { entry } = grant;
  const { claim } = entry;
  if (
    claim.review.revision.claimId !== claimId ||
    !claimMatches(claim, binding.corpusPin, vocabularyPin)
  )
    return null;
  const evidence = sources.evidenceFor(entry.portionId, entry.source, claim.review.revision);
  if (!evidence) return null;

  checkCancel();
  const manifest = await readProjectionManifest(reader, pinned, generation, target, signal);
  if (manifest?.corpusRevision !== corpusRevision) throw new Neo4jError("stale");
  const { edge, entities } = reviewedRows(entry);
  for (const expected of [...entities, ...evidence.rows]) {
    const actual = await reader.getItem(pinned, expected.id, signal);
    if (!checkedItem(actual, expected)) throw new Neo4jError("invalid-response");
  }

  // Use the sorted cursor to skip all IDs before the desired edge's prefix. If a
  // prefix cohort fills the admitted page before the expected ID, refuse; do not scan.
  const page = await reader.neighbors(
    pinned,
    edge.from,
    { after: edge.id.slice(0, -1), limit: neighborLimit },
    signal
  );
  const matches = page.items.filter(({ id }) => id === edge.id);
  if (!matches.length && page.nextAfter !== null && page.nextAfter < edge.id)
    throw new Neo4jError("limit");
  if (matches.length !== 1 || !isDeepStrictEqual(matches[0], edge))
    throw new Neo4jError("invalid-response");

  // The adapter fences each read. Reobserve eligibility after graph I/O, with no
  // further I/O before delivery. There is no transaction across graph and review owner.
  checkCancel();
  if (!isDeepStrictEqual(authority.observeEligible(binding), grant)) return null;
  checkCancel();
  return { generation, mode: pinned.mode, entry, edge, locator: evidence.locator };
}
