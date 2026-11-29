# Inspect the existing Penny graph with Neo4j Browser

On the same trusted Linux host, open [the local viewer](http://127.0.0.1:17475/browser/?connectURL=bolt%3A%2F%2F127.0.0.1%3A17687). The connection dialog should show `bolt://127.0.0.1:17687` and user `neo4j`. Use your protected `PENNY_KB_NEO4J_PASSWORD` in that dialog only. Do not put it in the URL, a shell command or a support message. Use a trusted browser profile; disconnect when finished. The database account is **not** read-only: use read queries for inspection. This UI provides no isolation from other trusted local users.

The optional `penny-kb-browser` container serves static assets shipped in Penny’s pinned Neo4j image. It does not start a database, read `.env`, receive a password, mount host files, attach the graph volume, or proxy database traffic. Your browser connects directly to the existing local Bolt listener. The UI listener binds to `127.0.0.1:17475`; do not publish or forward either port. External guides, SSO and telemetry are not needed for this local viewer. No new image, signup or Neo4j Desktop installation is required.

From the checkout root on the trusted local Docker host:

```sh
# Install once, provided the pinned image and the admitted database are already present.
bash apps/knowledge-base/browser-viewer/start.sh
# Stop and restart only the UI. It is not set to auto-restart at boot.
docker -H unix:///var/run/docker.sock stop penny-kb-browser
docker -H unix:///var/run/docker.sock start penny-kb-browser
```

The launcher refuses to replace an existing container of that name. On failure check the viewer’s state and port; do not recreate or reconfigure the database. The launcher packages its trusted server source into the container command so no project mount is required. Reassess the bundled UI and script when updating the pinned database image. Existing [operator verification, freshness and authority rules](../OPERATIONS.md) still apply: a successful viewer connection is not evidence that the index is up to date.

To visualize a small sample, use the verified current generation ID for **this worktree** in the read-only query below. Choose the Graph results view. Counts of entity mentions do not establish document coverage or correctness.

```cypher
MATCH p = (d:PennyKbDocument {generationId: 'PASTE-VERIFIED-GENERATION-ID'})
          -[:PENNY_KB_HAS_CHUNK]->(:PennyKbChunk)
          -[r:PENNY_KB_EDGE]->(:PennyKbEntity)
WHERE d.path STARTS WITH 'docs/agents/' AND r.kind = 'entity-mention'
RETURN p LIMIT 25
```
