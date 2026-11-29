# Artifact and evidence vocabulary

Part of the [canonical vocabulary](../glossary.md). Use the **artifact** to read the bytes, its **reference** to check identity and lineage, a **slot** to interpret its role, and **evidence** to decide what the bytes support.

## Stored work and handoff

### Artifact

An immutable stored unit of bytes and metadata. Artifacts can carry intermediate work, products or evidence; they are not all approved products. A file called `report.md` is not an artifact ID. Text is read using bounded UTF-8 byte ranges; supported canonical PNG images are read whole. [Artifact reader](../../../.pi/extensions/artifacts/README.md) · [binary artifact contract](../architecture/binary-artifacts.md)

### Artifact ID

The opaque `art_…` identifier used for exact reads. It is a communication address, not a permission, filename, data digest to compute yourself, or proof that the content is true. If an exact predecessor is missing, do not substitute a search result. [Invocation task contract](../agents/invocation.md#task-contract)

### Artifact reference

`ArtifactRef` (often _ref_): a structured reference including `artifact_id`, producing coordinates, revision, media type, byte length, digest and `store_ref`. The **content digest** checks bytes; the **store reference** locates the content object; neither replaces the entire ref. **Artifact handle** is ambiguous prose: say _artifact ID_ if a tool expects the string, _artifact reference_ if it expects the record. [Ref and binding schemas](../../../apps/orchestration/src/contracts.ts)

### Artifact store

`ArtifactStore`: the owner of immutable content-addressed objects and manifest metadata. It verifies the expected bytes and identity. The project control database persists the run's references; a successful readback proves delivery, not acceptance against semantic criteria. [Persistence](../orchestration/overview.md#persistence) · [handoff completion](../agents/invocation.md#completion)

### Handoff

Transfer of work or context to a successor that must be able to use it without the prior conversation. Generic AI coding includes session-to-session transfer by a note or compaction; Penny's exact handoff of required work uses an exact ID or explicitly specified path under the active task contract. A summary, memory query, plausible filename or receipt is not an alternative channel for missing bytes. In a workflow the owner captures and re-reads the response before routing. [Exact handoff](../skills/mempalace-integration.md#active-workflow-transport)

### Handoff artifact

In generic AI coding, a document carrying decisions, constraints, progress and source pointers to a later session. A [spec](coding-practice.md#spec), ticket or handoff note can serve this role. A file on disk does not become a Penny [artifact](#artifact) unless stored by its artifact owner; a summary of a patch does not freeze the patch or replace a required exact input. [Bounded Work](../agents/bounded-work.md#execution-and-handoff)

## Interface names

### Port

A registered input/output contract: name, direction, transport, expected schema/version and cardinality. For example, Plan returns `strategy`. A port is neither a stored result nor a per-assignment name. [Wire vocabulary](../skills/skill-md-format.md#names-at-each-boundary)

### Slot

The host-assigned role of an exact operand in this assignment (`{slot, ref}`). For Plan reviews `latest-strategy` names the sealed Strategy in the permitted review-source map. The incoming compatibility spelling `product` is restricted to `blocker.source_slot`; new output uses the canonical spelling. A readable slot is not necessarily a citable review source. [Plan reference](../../../.pi/skills/plan/resources/reference.md)

### Native input

Caller `input_artifacts`: exact IDs offered to a skill's typed input ports. Directive-side bindings use the same field name at a different boundary. **Nonbinding context** (`context_artifacts`) supplies accepted terminal products as background, not evidence, permissions or substitutes for required native inputs. [Composition](../orchestration/overview.md#composition)

### Output contract

`output_artifact` describes the current stage's expected output. `output_artifact_ref` names the selected artifact at a terminal; on a non-positive outcome it can be partial or null. `SUMMARY` is phase routing data, not a product, receipt or arbitrary prose summary. [Skill wire terms](../skills/skill-md-format.md#canonical-wire-terms)

### Schema identity

`schema_id` and the applicable schema version identify a content contract. Ref `version` identifies an artifact revision. The worker's `result_schema_id` identifies its phase response contract, not the product content schema. Preserve literal casing and versions at the boundary that consumes them. [Naming rules](../skills/skill-md-format.md#names-at-each-boundary) · [product identities](../../../apps/orchestration/src/skill-contracts/product-identities.ts)

## What supports a claim?

### Evidence

Material that supports a particular claim under a stated scope. Admission means the workflow accepted material for a stated use, not that every interpretation is true. An instruction can support what _must_ happen; only an observation of the right operation supports that it _did_ happen. [Grounded verification](../architecture/bitter-lesson.md#capability-invariants-the-protected-set)

### Verification

Checking a target against a standard using evidence. **Mechanical validation** can establish properties such as well-formedness or matching bytes; **quality critique** asks how good the work is; **approval** authorizes or accepts something under a particular policy. None substitutes for the others. `UNVERIFIABLE` is inability to establish a verdict of validity, not evidence of a product defect. [Verification gates](../capabilities/verification-state/verification-state.md) · [pre-review checks](../orchestration/overview.md#pre-review-mechanical-evidence)

### Qualification

Evidence that a system meets stated criteria under specified conditions. **Provider-free conformance** can exercise real engine checks with model outputs supplied by fixtures; a passing fixture does not establish reliability with a live model. A listed test is not an executed test, and source-level results are not shipping-package results. [Skill testing and evidence tiers](../skills/testing.md)

### Receipt

A host record binding a particular check or operation to its subject; inspect the receipt kind, producer and exact revision before relying on it. A reviewer's **verdict** and the host's **receipt** are different records: Research report critique, when enabled, requires Carren's `APPROVE` and a same-core `quality_critique` receipt with `PASS`. Neither alone admits completion. [Research terminal contract](../../../.pi/skills/research/resources/reference.md)

### Source snapshot

Qualify _what was captured_. A **corpus snapshot** identifies original source bytes for a particular inventory. A **source checkpoint snapshot** can guard parent consumption against changed control state. A **migration source snapshot** describes files, a tree or a SQLite input for a migration. Do not resolve these senses by the word _snapshot_ alone. [Corpus provenance](../../../apps/knowledge-base/src/provenance-types.ts) · [child-call consumption](../orchestration/overview.md#child-call-storage-boundary) · [migration types](../../../apps/orchestration/src/state/migration-plan.ts)
