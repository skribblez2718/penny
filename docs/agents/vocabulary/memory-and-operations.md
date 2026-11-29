# Memory and operations vocabulary

Part of the [canonical vocabulary](../glossary.md). When a source says _saved_, ask what the owner saved: exact work, workflow control, past conversation, advisory knowledge or an operational observation.

## Recall and continuity

### Stateful

Carries information forward across a stated boundary. A [session](runtime-and-guidance.md#session) can retain information across turns; a [checkpointer](workflows.md#checkpoint) retains workflow control across worker sessions. Statefulness does not tell you where data is stored or how long it survives.

### Stateless

Does not itself carry information forward across a stated boundary. Model inference does not learn the previous exchange into its weights; an apparently continuous conversation can be supplied history or provider-managed state. A fresh Pi session does not automatically inherit an old conversation, but it can still consult separately retained inputs.

### Memory system

A mechanism for storing information and making it available to later sessions. In Penny, [MemPalace](#mempalace) is the system for advisory durable recall; history, workflow checkpoints and immutable artifacts have different owners. Availability for recall is not automatic inclusion in every request.

### Durable memory

Curated cross-session knowledge used for recall when it matters. A remembered preference can inform a decision; it cannot stand in for an exact predecessor or resume a run. Only the eligible primary runtime owns writes/lifecycle; a catalog worker can receive bounded read-only recall. [Memory integration](../memory/integration.md#architecture)

### MemPalace

The memory system reached through one authenticated HTTP hub. `memory_*` names are Pi-facing tools. `platform-memory` is the separate, optional HTTP policy/client contract for harnesses, not a storage engine or the observability service. Documentation sometimes spells the name _Mempalace_; preserve literal identifiers such as `metadata.penny.mempalace`. [Hub boundary](../memory/integration.md#architecture) · [platform-memory contract](../../../apps/platform-memory/README.md)

### Drawer

An individually addressable memory entry. **Wing** and **room** group entries for navigation; they do not isolate credentials or authorize access. A drawer ID is not an immutable workflow artifact ID. Historical skill rooms are not current workflow state. [Client trust boundary](../../../apps/platform-memory/README.md#contract-v1) · [retention classes](../memory/schema.md#classes)

### Primary diary

A bounded first-person continuity record for Penny. Distinguish a curated diary entry from a raw Pi conversation transcript. Automatic retention has its own default-off admission gate; a routine operation does not require a diary entry. [Diary policy](../memory/integration.md#write-policy)

### Temporal knowledge graph

MemPalace's **temporal KG** records durable subject–predicate–object facts, with provenance and validity as applicable. Invalidation ends a fact; supersession replaces it while retaining history. Its case-sensitive predicate allowlist is not the vocabulary of the Markdown documentation graph. [Temporal facts and predicate schema](../memory/kg-patterns.md)

### Advisory logstream

Optional primary-only, self-addressed notes/status/acknowledgments. Not a message bus between workers, operational telemetry, or a recovery ledger. [Logstream policy](../memory/integration.md#default-off-primary-advisory-logstream)

### Memory tier

An access/lifetime class: T0 stable frame, T1 active context/control, T2 recent recall, T3 curated durable knowledge, T4 cold archive. Exact workflow stage bytes have their own artifact store and are **not** a memory tier. T4 is not conversation compaction. [Tier map](../architecture/tiered-memory.md#tier-map)

### Compaction

Pi reduces the live conversational context. Eligible Penny summaries combine model-written orientation and code-owned exact recovery references. Summarizing a branch is not deleting artifacts, accepting their contents or reconstructing a checkpoint. A **compaction archive** keeps a summary, not a transcript mirror. [Compaction extension](../../../.pi/extensions/compaction/README.md) · [session boundaries](../capabilities/progress-heartbeats/index.md#session-reset-semantics)

### Autocompact

Automatic [compaction](#compaction) triggered by the harness's context policy without a user starting it. Penny-owned workers and direct agents use Pi's native automatic compaction; the threshold and overflow handling are Pi's. It is not a fresh chat or a guarantee that every detail survives. [Compaction policy](../../../.pi/extensions/compaction/README.md#always-enabled-native-compaction)

### Session reset

Also called **clearing** in generic AI coding. Starts a fresh conversation instead of carrying the old context forward through compaction. In Pi the command is `/new`, not `/clear`; standing guidance can still apply and separate artifacts, checkpoints and retained worker sessions are not deleted. [Session reset semantics](../capabilities/progress-heartbeats/index.md#session-reset-semantics)

## Operational records and storage

### Session history

Pi's recorded conversation and tool entries in JSONL. `observability_query_history` reads via Pi's session APIs, including catalog-bound worker sessions; it does **not** query the observability database. History remains readable when the log service is stopped. [History owner](../capabilities/observability-server/observability-server.md#history)

### Observability service

The TypeScript service (`@penny/observability`, also called the _observability server_) for bounded structured operational logs and compaction archive summaries. The extension provides the model-facing interfaces. **Structured log** means a coded/structured diagnostic event; `observability_query_logs` is not a transcript search or a workflow receipt. An **error code** identifies a diagnostic category, not proof of a root cause. [Service contract](../capabilities/observability-server/observability-server.md#contract) · [error taxonomy owner](../capabilities/error-logging/error-codes.md)

### Penny state root

The host's configured custody root for Penny runtime state. A **project partition** under it holds project-bound orchestration control and artifacts; shared services can have separate state. It is not the source checkout (`PROJECT_ROOT`), installed upstream Pi directory (`PI_PACKAGE_DIR`), task working directory or an output path. A fresh session is not a new storage root. [Orchestration persistence](../orchestration/overview.md#persistence) · [Pi platform](../pi-platform.md)

### Retention

An owner's rules for keeping, archiving or evicting records. Scope the noun: orchestration retains linked control/session cohorts; memory has a separate archive-first policy; the docs graph retains a former generation for comparison. None implies permission to delete artifact objects. In particular, Penny's `artifact-cleanup` service definition is an opt-in **read-only inventory**, not a garbage collector. [Run retention](../orchestration/overview.md#child-call-storage-boundary) · [memory retention](../memory/schema.md#retention-gates) · [service definitions](../../../services/README.md)
