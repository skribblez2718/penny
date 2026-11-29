# Documentation graph

Use the active `knowledge_base_read` tool to navigate admitted working-copy Markdown under `docs/agents/` and `docs/penny/`. Search and backlinks are leads. Exact `source` reads and their continuations supply the originals. Determine applicable baselines and dependencies independently; neither a hit nor an empty result establishes read closure. Never infer a protocol trigger from graph content. If a source read is unavailable, use only independently authorized current-source routing, or stop before reliance.

## While the graph lags behind the files

When a verified graph manifest no longer matches the admitted working copy, `source` can still read an ordinary file. `lookup` by `path` can locate it, and `search` with `mode: "lexical"` can find it by path or text. These results say `working-copy`, identify the current file by path and digest, and supply no graph relationships. Follow source continuations; if the file or read mode changes, start again at the beginning. Deleted paths return no old prose. Protocol bodies, semantic search, backlinks and other graph evidence do not use this fallback. An unavailable or unverified graph is not the same as a verified mismatch.

Editors must [finish an indexed documentation change](../documentation/agents-md-standard.md#finish-an-indexed-documentation-change); readers do not refresh the graph as a side effect of reading it.

## Following reading rules

Use exact `backlinks` lookup on a document to see why other sources point to it. Use `path` lookup to see its outgoing dependencies. Page the relationships and follow applicable targets directly; a new keyword search is not needed for a resolved link. Read the current original, including its exceptions. If a required target is unresolved, do not claim you have read it.

In admitted substantive Markdown, a rule can point across directory boundaries. Put it on its own line, for example:

```markdown
- [Baseline](../baseline.md): MUST READ FOR permission reviews — shared requirements.
- [Delegation](delegation.md): READ WHEN the design delegates authority — additional checks.
- [Terms](terms.md): CONSULT WHEN terminology is unclear — optional definitions.
```

The structured relationship gives the authored modality, scope, and exact source locator. The scope is not automatically evaluated. Ordinary links and inferred relationships are leads, not reading obligations. Nested `AGENTS.md` indexes retain their direct-child rule; no graph relationship activates a protocol.

## Change impact

Call `knowledge_base_read` with `request.action: "impact"` and one to eight exact changed paths. Include both endpoints of a rename, optionally with `renames: [{from,to}]`. If known, pass the verified `expectedCurrentGenerationId` and `expectedPreviousGenerationId` from the relevant edit/publication pair. Impact checks the current admitted source and the one retained former generation. Separate `current` windows, `former` windows, and `former.present` checks of surviving current text. Historical text does not satisfy a current read. Review every applicable original before relying on a finding.

A broken-link diagnostic means an authored link did not resolve in the verified admitted projection. A surviving dependency or a vanished inference is a review lead, not proof of drift. `incomplete` can retain verified evidence but never proves absence; examples include missing history, absent enrichment, and withheld protocol evidence. On stale, refused, unavailable, or bound-exceeded reviews, report the limitation without a drift verdict. Do not use another path to bypass a denied audit.

## Choosing a retrieval route

If you know the path, section, entity or reference, look it up directly or read the known original. If you know the task but not the guide, search by meaning. You can combine search and graph lookup in either order; neither is a prerequisite for the other.

In the trusted interactive primary with the exact Qwen selector configured, omitting `mode` requests semantic search. With a reviewed vector pack for the current generation, local Nomic finds candidates independently of keyword matches; the route combines the two lists and local Qwen reorders up to eight eligible candidates. Without a pack, Qwen reorders lexical candidates only. It does not discard a passage for scoring poorly. `candidateProvenance.basis` distinguishes `hybrid-rrf-qwen` from `lexical-seeded-qwen`; neither proves you have read the source.

## Authority

Use `mode: "lexical"` to search without either model. Outside the eligible installed primary, omitted mode stays lexical unless a trusted SDK host explicitly enables a semantic default. Explicit semantic search needs an authorized binding. In the configured installed primary, only the protected `PENNY_KB_LOCAL_SEARCH=1` setting grants standing permission: fixed local Ollama `dengcao/Qwen3-Reranker-4B:Q8_0` receives ordinary task queries and bounded non-protocol excerpts of the authorized current worktree; `nomic-embed-text:latest` receives only the query when a current reviewed pack is used. No per-query dialog opens. Without exact `1`, configured semantic search fails visibly; it does not retry as lexical. Lexical search and exact reads remain available under their existing grants.

Do not assume consent from tool visibility or submit secrets or out-of-scope material. Local permission does not classify material as public or authorize external processing or export, including via the conversation model. It does not extend to untrusted, SDK or catalog sessions. Their existing authority rules are unchanged.

Catalog agents perform admitted reads only. Never call or delegate graph administration, run the operator CLI, request `/kb-enrich`, inspect credentials, or substitute raw graph access. In the trusted primary terminal only, an authorized update may use `knowledge_base_maintain` `refresh` with the host's separate per-action approval. Refresh revalidates retained annotations against the current source and context without a model call. Retention adds no authority for readers. If an edit invalidates evidence, publication requires approval of the exact removal diff. On `enrichment-removal-review-required`, report the blocked refresh and changed paths; do not substitute the CLI, rebuild or enrichment. After refresh, check the returned freshness and verify current originals before relying on the graph; a publication receipt alone does not establish freshness. `rebuild` rotates history; do not use it for an audit. The optional update and drift templates do not grant authority. See the [extension runbook](../../../.pi/extensions/knowledge-base/README.md) for exact calls and operator setup.
