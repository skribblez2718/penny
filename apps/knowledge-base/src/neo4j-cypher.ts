// These statements are repository-owned. Only their parameter maps carry caller data.
export const health = "RETURN 1 AS health";

export const status = `
  OPTIONAL MATCH (w:PennyKbWorktree {id: $worktree})
  WITH w.current AS currentId
  OPTIONAL MATCH (h:PennyKbGeneration {generationId: currentId, worktree: $worktree})
  WITH currentId, h, h.previousId AS previousId
  OPTIONAL MATCH (p:PennyKbGeneration {generationId: previousId, worktree: $worktree})
  RETURN {currentId: currentId, previousId: previousId,
    current: h{.generationId, .indexIdentity, .schemaVersion},
    previous: p{.generationId, .indexIdentity, .schemaVersion}} AS status`;

const itemProjection =
  "n{.kind, .id, .path, .revision, .documentId, .heading, .startLine, .endLine, .text, .name}";

export const getItem = `
  MATCH (n:PennyKbItem {generationId: $generationId, id: $id})
  RETURN ${itemProjection} AS item LIMIT 2`;

export const pageItems = `
  MATCH (n:PennyKbItem {generationId: $generationId}) WHERE n.id > $after
  RETURN ${itemProjection} AS item ORDER BY n.id LIMIT $take`;

export const chunks = `
  MATCH (:PennyKbItem:PennyKbDocument {generationId: $generationId, id: $id})
    -[:PENNY_KB_HAS_CHUNK]->(n:PennyKbItem:PennyKbChunk {generationId: $generationId})
  WHERE n.id > $after
  RETURN ${itemProjection} AS item ORDER BY n.id LIMIT $take`;

export const neighbors = `
  MATCH (:PennyKbItem {generationId: $generationId, id: $id})
    -[e:PENNY_KB_EDGE]-(other:PennyKbItem {generationId: $generationId})
  WHERE e.id > $after
  WITH DISTINCT e ORDER BY e.id LIMIT $take
  RETURN {id: e.id, kind: e.kind, from: startNode(e).id, to: endNode(e).id,
    evidenceChunkId: e.evidenceChunkId} AS edge ORDER BY e.id`;

// A single auto-commit transaction. The dependent SET takes Neo4j's write lock before
// comparing the pointer. Worktree uniqueness also serializes first publication.
// Unit subqueries preserve the outer row for zero records and first publication.
export const publish = `
  MERGE (w:PennyKbWorktree {id: $worktree})
  SET w.lock = coalesce(w.lock, 0) + 1
  WITH w, w.current AS headId
  WHERE (headId IS NULL AND $expected IS NULL) OR headId = $expected
  OPTIONAL MATCH (head:PennyKbGeneration {generationId: headId, worktree: $worktree})
  WITH w, head, headId WHERE headId IS NULL OR head IS NOT NULL
  CREATE (g:PennyKbGeneration {generationId: $generationId, worktree: $worktree,
    indexIdentity: $indexIdentity, schemaVersion: $schemaVersion})
  SET g.previousId = headId
  CALL (g) {
    UNWIND $documents AS row
    CREATE (n:PennyKbItem:PennyKbDocument {generationId: g.generationId})
    SET n += row
    CREATE (g)-[:PENNY_KB_OWNS]->(n)
  }
  CALL (g) {
    UNWIND $chunks AS row
    MATCH (d:PennyKbItem:PennyKbDocument {generationId: g.generationId, id: row.documentId})
    CREATE (n:PennyKbItem:PennyKbChunk {generationId: g.generationId})
    SET n += row
    CREATE (g)-[:PENNY_KB_OWNS]->(n)
    CREATE (d)-[:PENNY_KB_HAS_CHUNK]->(n)
  }
  CALL (g) {
    UNWIND $entities AS row
    CREATE (n:PennyKbItem:PennyKbEntity {generationId: g.generationId})
    SET n += row
    CREATE (g)-[:PENNY_KB_OWNS]->(n)
  }
  CALL (g) {
    UNWIND $edges AS row
    MATCH (a:PennyKbItem {generationId: g.generationId, id: row.from})
    MATCH (b:PennyKbItem {generationId: g.generationId, id: row.to})
    CREATE (a)-[:PENNY_KB_EDGE {id: row.id, kind: row.kind, evidenceChunkId: row.evidenceChunkId}]->(b)
  }
  CALL (head) {
    MATCH (retired:PennyKbGeneration {generationId: head.previousId, worktree: $worktree})
    CALL (retired) {
      MATCH (retired)-[:PENNY_KB_OWNS]->(item:PennyKbItem)
      WHERE item.generationId = retired.generationId
      DETACH DELETE item
    }
    DETACH DELETE retired
  }
  SET w.current = $generationId
  RETURN g{.generationId, .indexIdentity} AS published`;
