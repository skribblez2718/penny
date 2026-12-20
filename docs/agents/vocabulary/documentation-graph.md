# Documentation graph vocabulary

Part of the [canonical vocabulary](../glossary.md). **Documentation graph** means Penny's derived index of admitted Markdown; **temporal KG** in memory means something else. Use the [graph operating guide](../knowledge-base/documentation-graph.md) for the actual read and publication contracts.

## Navigation and originals

### Documentation graph

The `@penny/knowledge-base` application projects a revision of admitted documentation; Penny reads the originals through Markdown routes. Graph operations are optional and operator-controlled. In this context **KB** is shorthand for knowledge base, not a synonym for MemPalace, all project knowledge or the graph database software (Neo4j). **GraphRAG** means graph-assisted retrieval for generation: a method that can use this graph, not another name for the service, a required answer engine or a demonstrated retrieval win. [Application](../../../apps/knowledge-base/README.md) · [retrieval design](../../../apps/knowledge-base/RETRIEVAL-DESIGN.md)

### Documentation router

A route to applicable documentation. An **authored route** in Markdown has a modality and scope: `MUST READ FOR`, `READ WHEN`, or `CONSULT WHEN`. A generic link does not impose a required read, and a protocol requires its own trusted trigger. This is not Penny's choice between direct work, delegation and a skill, or an engine state transition. [Index modalities](../documentation/agents-md-standard.md#routing-modalities) · [reading rules](../knowledge-base/documentation-graph.md#following-reading-rules)

### Corpus

The set of source documents admitted for a specific capture. An **admitted root** constrains which paths can enter it; being readable on disk does not make a file admitted. Today's root policy covers `docs/agents/` and `docs/penny/` with path and activation controls. A link to a human page, source file or Pi package does not add it to the corpus. [Path policy](../../../apps/knowledge-base/src/corpus-path.ts) · [reader authority](../knowledge-base/documentation-graph.md#authority)

### Source document

One admitted Markdown original in the captured corpus. The graph's `SourceDocument` binds path, exact UTF-8 source digest, text, locator, sections and activation policy. A linked file outside the roots is a reference target, not automatically a source document. [Provenance types](../../../apps/knowledge-base/src/provenance-types.ts)

### Source locator

A revision-bound address of original text: path, source digest, half-open UTF-16 code-unit and UTF-8 byte ranges, and one-based inclusive line numbers. A **section** is a heading, preamble or unheaded source unit; its discovery text and whole applicability scope can differ. A **passage** is the text cited; a matching digest proves the addressed bytes, not that an assertion follows. Move or change the source and the evidence must be located and checked again. [Provenance types](../../../apps/knowledge-base/src/provenance-types.ts)

### Authored reference

A link, citation or reading rule actually present in the Markdown. A **backlink** is a reference viewed from its destination; it is not a second independent source. A model's confirmation does not create an authored link that was absent. [Provenance types](../../../apps/knowledge-base/src/provenance-types.ts) · [reading rules](../knowledge-base/documentation-graph.md#following-reading-rules)

## Interpreting text

### Entity mention

An occurrence of a name or expression in a source passage. The current projection uses trimmed quoted text to key an `entity` node and records a separate `entity-mention` link from the section. Text equality is not proof that two occurrences denote the same concept. Preserve the observed spelling. [Projection](../../../apps/knowledge-base/src/projection.ts)

### Canonical concept

For vocabulary review, one identified meaning in a **bounded context** (the part of the system in which that meaning holds). A scoped alias names that same meaning; a homonym has the same spelling but a different meaning. A concept entry defines _worker session_; it does not identify an individual worker session. If the source says only “session” and the participants do not settle which sense, retain the unresolved mention. [Glossary admission](../glossary.md#resolving-a-mention)

### Relationship assertion

A claim that two identified things stand in a defined relationship. Keep its direction, supporting originals, scope, conditions, negation and revision. The installed projection's `inferred` section-to-section link is an advisory interpretation, not a verified domain assertion. The [relationship glossary](relationships.md) defines meanings for review, not new database edge kinds. [Model candidate types](../../../apps/knowledge-base/src/provenance-types.ts)

### Enrichment

An authorized analysis of selected source excerpts to propose model annotations, such as entity mentions, spans or inferred links. Disclosure, proposal checks and publication have separate boundaries. Exact quote matching does not verify identity or entailment. Search does not invoke enrichment. [Model assistance](../../../apps/knowledge-base/MODEL.md#use-in-installed-pi)

## Publication and retrieval

### Graph generation

One publication of the derived index. Its **generation ID** identifies a publication, not a Git commit, document digest, glossary entry or vocabulary revision. A **manifest** identifies the source/derived state for this index; the artifact store has a different manifest. [Publication and freshness](../knowledge-base/documentation-graph.md#change-impact) · [application](../../../apps/knowledge-base/README.md)

### Refresh

Deterministic graph maintenance: revalidate derived identity and retained annotations; publish only through the authorized path when a change warrants it. **Rebuild** forces a new generation and rotates history. Neither is a model enrichment call. **Freshness** asks whether the result still matches the current admitted sources; a publication receipt alone does not answer it. [Maintenance authority](../knowledge-base/documentation-graph.md#authority)

### Discovery lead

A candidate section, path or relationship to inspect. **Lexical search** uses text/path terms; **semantic retrieval** can use separately authorized models. **Dense retrieval** finds candidates through embeddings; a **reranker** orders candidates it was given. A reviewed vector pack is tied to its index, not a standing grant for model access. None of these is a completed original read. [Retrieval routes](../knowledge-base/documentation-graph.md#choosing-a-retrieval-route) · [retrieval design](../../../apps/knowledge-base/RETRIEVAL-DESIGN.md)

### Impact review

A comparison of exact changed paths across current and retained former evidence. A **working-copy** result on a verified index mismatch can supply an ordinary current source or lexical/path lead, not stale graph edges. A historical passage is not proof of current wording; incomplete impact evidence cannot prove absence of drift. [Change impact](../knowledge-base/documentation-graph.md#change-impact)
