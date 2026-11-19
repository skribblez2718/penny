# Knowledge-base Pi extension

`knowledge_base_read` finds applicable working-copy Markdown and reads the original. The graph is not policy, proof that every required document was found, or a protocol trigger.

## Tool API

```text
knowledge_base_read({request: {action: "search", query, mode?: "lexical" | "semantic", limit?}})
knowledge_base_read({request: {action: "lookup", by: "path" | "section" | "entity" | "reference" | "backlinks", value, limit?, continuation?}})
knowledge_base_read({request: {action: "source", path, continuation?}})
knowledge_base_read({request: {action: "impact", paths, renames?, expectedCurrentGenerationId?, expectedPreviousGenerationId?}})
knowledge_base_maintain({action: "refresh" | "rebuild"})  // trusted primary terminal opt-in only
```

- **Lookup:** Use exact admitted paths, returned section or reference IDs, or a case-sensitive entity name. `backlinks` takes a destination path. Follow `next` for additional relationship pages. Authored routes and inferred links do not themselves prove applicability or activate protocols.
- **Search:** Lexical is the default. Use `semantic` for a separately approved rerank of up to eight eligible candidates, not corpus-wide semantic recall, embeddings, or coverage. A denial or unavailable model does not run a lexical fallback. Request lexical or exact lookup separately if appropriate. Discovery defaults to four results, permits up to eight, and expands only one hop.
- **Source:** Read every applicable original, including independently required baselines. `source` returns a metadata block and a separate exact Markdown block of at most 8 KiB, ending at a UTF-8 boundary. Follow `next` unchanged; `complete: true` means the end of that original, not closure. Continue under the same identity; restart on changed bytes, graph head or reload. The conventional entry cannot read protocol prose; an explicit trusted SDK host must verify the actual trigger on every gated source call.
- **Impact:** Supply one to eight exact edited/added/removed Markdown paths. For a rename include both endpoints in `paths` and optionally a `{from,to}` pair in `renames`. Prefer fences from observed receipts, not Git revisions. `current` windows match admitted working bytes; `former` windows are from the retained prior generation. `former[].present` checks surviving originals independently, not whether the old link or inference still exists. A `context-only` window is not proof the quote survived. Confirmed broken links are distinct from suspected drift. Protocol evidence is withheld, and direct selection of gated paths is refused. Missing/mismatched history, omitted protocol evidence or absent inference indexing can yield `incomplete` with verified leads. Staleness, head movement and read/result bounds stop evidence delivery. The report (under 48 KiB) is neither a full original read, a drift verdict, nor a write.
- **Maintenance:** `refresh` publishes if the deterministic projection changes; `rebuild` forces replacement. Both build without a model batch and can replace prior model-derived rows even if source bytes did not change. Publication rotates the single retained former generation; neither action edits Markdown. For `unknown`, compare the proposed ID against CLI `status` before any retry. Publication and verified current freshness are distinct.

## Installed primary terminal

1. Use a trusted Linux worktree accepted by Pi project trust. Follow [local operations](../../../apps/knowledge-base/OPERATIONS.md) for the dedicated Neo4j instance. Launch from the exact absolute `PROJECT_ROOT` worktree root. The launcher or existing Penny environment extension must inject `PROJECT_ROOT`, `PENNY_KB_HTTP_PORT` (default `17474`) and `PENNY_KB_NEO4J_PASSWORD` from a protected binding. The extension does not load a dotenv file, take a path from tool input, or infer a project from a worker's cwd.
2. Pi discovers this `index.ts` in the trusted project; use `--extension "$PROJECT_ROOT/.pi/extensions/knowledge-base/index.ts"` only when not already discovered. In the primary terminal, use an opt-in launch such as:

   ```sh
   cd "$PROJECT_ROOT"
   PENNY_KB_PRIMARY=1 pi --tools +knowledge_base_read,+knowledge_base_maintain
   ```

   `PENNY_RUNTIME_ROLE` must be absent or `primary` for these controls. Do not override worker roles. If using an exact tool allowlist instead of additive tools, explicitly include the approved names. An inactive tool is not supplied by the templates. Settings, including the local connection binding, are best changed by restarting Pi with the new protected environment. Only an opted-in, trusted `tui` session at the configured root registers maintenance and `/kb-enrich`. Every maintenance call has a local, exact-action terminal approval; cancel is the default. Print/JSON, RPC and catalog sessions have neither installed admin entrypoint.

3. For model-assisted features only, set `PENNY_KB_MODEL_ID` to the exact approved physical `openai-codex` catalog ID in that same launch. Pi uses its configured credentials; no token, endpoint, login, or alias comes from tool arguments. Setting the model is enablement, not disclosure approval. Search in `semantic` mode to request one rerank. The primary terminal displays every exact excerpt and the query across approval pages. Cancel if anything is private, not fully visible, or not approved for that recipient. Verify the active model/account and allowed egress separately before enabling this option.
4. To explicitly enrich, use lexical search or exact `section` lookup to identify eligible IDs, then type `/kb-enrich section:<64-hex-id> [section:<64-hex-id> ...]` directly in the primary terminal. Select one to four sections from the current working copy; no glob, arbitrary path or whole-corpus operation. The command first asks to send exactly the reviewed excerpts (one bounded completion), then separately asks to publish the checked advisory batch if it contains admitted proposals. Publication is fenced to the captured corpus and observed head and replaces rather than merges any earlier model rows. A refusal, missing model, no admitted proposals, a moved head or edited source does not silently publish a deterministic fallback. See [model assistance](../../../apps/knowledge-base/MODEL.md).

The optional project prompts `/kb-update-with-impact` and `/kb-drift-audit` use the admitted tool surface. The update prompt is primary-only and requires explicit edit authority as well as an approved refresh. The audit prompt is read-only; neither one grants tools or substitutes other access after a denial.

## Catalog and SDK composition

Do not add administrative calls or commands to a catalog profile. The launcher's exact YAML or phase-specific active list still applies; installation does not grant `knowledge_base_read` to a catalog worker. Preserve restricted and zero-tool phases. The Community `neo4j` credential is **not** read-only. The fixed queries are an application-level guard, not a database grant or process sandbox. Keep the credential in the trusted process; do not hand it to a worker that cannot be entrusted with the environment or its bindings, even if your tool list is read-only.

For a separately trusted SDK composition, install `createKnowledgeBaseExtension(binding)` with `DefaultResourceLoader.extensionFactories`; do not also discover the file entry. Provide the authorized `projectRoot`, fixed `ports.reader` and optional read-only `ports.impactReader`; factories use the captured worktree ID. An absent impact reader reports unavailable. Use `audience: "catalog"` for worker SDK composition and supply the exact admitted tools. Optional `allowRead` rechecks host policy. `allowProtocolSource` is a separate per-call trigger verifier for the path, digest and generation of an original; it never enables impact windows or model excerpts from gated sources. Explicit SDK semantic bindings must verify actual consent for the serialized selection, query and recipient, never replay a request's own digest as authority. SDK maintenance requires `audience: "primary"`, fixed ports and a separate action-specific approval callback.

## Offline verification and next live trial

Run `(cd .pi/extensions/knowledge-base && bun run test:all)`. Fixtures exercise native SDK dispatch, templates, maintenance decisions, retained evidence and one bounded batch with fake graph and model transports. They do not demonstrate live service behavior or model compliance with the templates.

For an approved live trial, first verify a dedicated local service and a **synthetic** worktree. Use only synthetic content in the trial conversation too: a graph read is local, but Pi may send its result to the ordinary conversation model. The exact-excerpt review governs the separate model-assist call, not Pi’s normal conversation traffic. Verify source, refresh one exact edit, then review it with both generation fences. Try one semantic request and one explicitly selected enrichment only after separate egress, cost and publication approval. Validate current vs. former bytes, fail a denied request, and check the receipt after publish. Do not run bulk enrichment against a working corpus to qualify this path.
