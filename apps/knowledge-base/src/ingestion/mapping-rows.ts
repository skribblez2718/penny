import type { Neo4jEdge, Neo4jEntity } from "../neo4j.js";
import { projectionMetadataId } from "../projection.js";
import { identity } from "../provenance-source.js";
import type { ReviewedEndpoint } from "./mapping-review.js";
import type { PublicationEntry } from "./publication.js";
import { termKey } from "./reviews-contract.js";

function item(id: string, data: object): Neo4jEntity {
  return { kind: "entity", id, name: JSON.stringify(data) };
}

function endpoint({ kind, namespace, id, term }: ReviewedEndpoint) {
  return item(identity(`kb-reviewed-${kind}`, namespace, id), {
    kind,
    namespace,
    id,
    term: { term: term.term, sense: term.sense, type: term.type },
  });
}

/** Claim identity owns the edge; many independent claims may cite one section. */
export function reviewedRows({ portionId, source, claim }: PublicationEntry) {
  const from = endpoint(claim.from);
  const to = endpoint(claim.to);
  const { namespace, term } = claim.relationship;
  const id = identity("kb-reviewed-edge", claim.review.revision.claimId);
  const edge: Neo4jEdge = {
    id,
    from: from.id,
    to: to.id,
    kind: identity("kb-reviewed-relation", namespace, ...termKey(term)),
    evidenceChunkId: portionId,
  };
  const namespaces = [...new Set([claim.from.namespace, claim.to.namespace, namespace])].map((id) =>
    item(identity("kb-reviewed-namespace", id), { kind: "namespace", id })
  );
  const companion = item(projectionMetadataId("edge", id), {
    metadata: { kind: "reviewed-relationship", id, portionId, source, claim },
  });
  return { edge, entities: [...namespaces, from, to, companion] };
}
