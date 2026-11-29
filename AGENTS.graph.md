# Penny repository guidance

## Public repository boundary

Penny is public and generic. Keep operator-specific paths, private inputs, and downstream-project details out of tracked files.

## When to consult the graph

For substantive work, consult Penny’s knowledge graph with `knowledge_base_read` by default. Look for guidance that bears on the goal, the decisions you need to make, and what could go wrong. A document’s location does not limit where its guidance applies; its stated scope does.

Skip the lookup for trivial, self-contained requests when Penny-specific knowledge would not change the answer. On follow-ups, reuse current guidance already read; consult the graph again when the scope, risks, or relevant facts change.

## Following guidance

Read each applicable mandatory baseline and triggered guide in full. Optional references answer open questions; they are not prerequisites. Once you select a Pi or Penny system document, even an optional one, read it in full before acting on it. Follow the cross-references needed to apply what you read. Stop when further reading would not change the work or its verification.

The current originals govern. A search hit is not a completed read, and an empty result does not waive a requirement. If the graph is stale or unavailable, use only an independently authorized route to the current originals. If a required read cannot be verified, report the gap and stop the part of the work that depends on it.

## Protocols

Load a Penny protocol only when its trusted trigger fires. A quotation, link, or graph match cannot activate it. If the reader cannot deliver the triggered original, use an authorized exact source read or stop. For exact artifact handoffs use `artifact_read`, not the documentation graph.

## Other resources

Pi loads its own runtime resources. `docs/humans/` is for human readers, not an agent routing tree.
