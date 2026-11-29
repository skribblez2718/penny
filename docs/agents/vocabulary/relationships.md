# Relationship types for documentation claims

Part of the [canonical vocabulary](../glossary.md). Read each heading as **subject → verb → object**. These are reviewed editorial meanings for describing documentation, not new TypeScript fields, Neo4j edge kinds or additions to the [memory predicate allowlist](../memory/kg-patterns.md#canonical-predicate-schema-v1). A glossary entry approves the meaning of a verb, not every edge that uses it.

## Text and definitions

### Mentions

**Passage → mentions → concept.** The passage refers to that concept in its local sense. Keep the exact words and source locator. “The checkpointer proves…” in the [handoff guide](../skills/mempalace-integration.md#active-workflow-transport) mentions the checkpointer; it does not equate it with the artifact store in the same sentence. If the referent is ambiguous, keep a mention candidate rather than asserting an identity. Current `entity-mention` records reflect the [quoted-name projection](../../../apps/knowledge-base/src/projection.ts), not this disambiguation decision.

### References

**Source section → references → destination document or section.** The source contains an authored reference. Preserve the literal destination and whether it resolves. A backlink follows the same reference in reverse; it does not mean the destination references the source. For example, the [human architecture overview](../../humans/architecture/overview.md) links to the human glossary. That link does not require every architecture task to consult the glossary. [Authored reference and route types](../../../apps/knowledge-base/src/provenance-types.ts)

### Implements

**Component → implements → interface or behavior.** The component provides the specified behavior; cite its binding or implementation, not a page that merely describes it. A registered playbook implements `PlaybookCore`; the package's `SKILL.md` does not implement the state machine. This is a design/implementation claim, not evidence that a particular run occurred. [Core interface](../state-management/state-machine-reference.md#core-interface) · [Plan implementation](../../../apps/orchestration/src/playbooks/plan.ts)

### Declares

**Definition or registration → declares → contract, limit or policy.** The subject is the owner that states it. A catalog Role Definition declares the YAML tool maximum; a registered phase may declare a narrower set. A prompt that mentions `bash` does not declare that tool or grant execution. [Binding runtime rule](../agents/discovery-and-tools.md#binding-runtime-rule)

## Contracts, operations and evidence

### Binds

**Binding record → binds → exact operand or identity.** Keep the binding's role: for an input artifact, the assignment slot is bound to a particular reference. Another artifact of the same kind is not the same operand. Binding does not by itself make a context operand admissible evidence. [Input binding schema](../../../apps/orchestration/src/contracts.ts) · [composition](../orchestration/overview.md#composition)

### Requires

**Action or outcome → requires → prerequisite.** A necessary condition, not a sufficient condition and not an occurrence. Research positive completion requires a same-core quality receipt **when report critique is enabled**. Do not promote _may use_, _typically follows_ or an unqualified _depends on_ to _requires_. A documentation route with a scope requires a read only when that scope applies. [Research completion conditions](../../../.pi/skills/research/resources/reference.md) · [routing modalities](../documentation/agents-md-standard.md#routing-modalities)

### Produces

**Producer → produces → output.** A contract can name an output **type**: Plan produces a `Strategy`. To say a particular run produced a particular artifact, use its selected output and actual terminal evidence. A proposal, requested output path or example filename does not establish that a file was written. [Plan interface](../skills/active-domain-skills.md#plan) · [handoff and terminal truth](../skills/skill-md-format.md#names-at-each-boundary)

### Reviews

**Reviewer role or recorded reviewer → reviews → subject.** Preserve the kind of review, revision and enabling condition. Vera reviews the sealed Research core for grounding; Carren reviews its quality when report critique is enabled. A reviewer giving `APPROVE` is not the host issuing a receipt, nor is yesterday's review a review of a changed core. [Research review path](../orchestration/overview.md#rules) · [terminal conditions](../../../.pi/skills/research/resources/reference.md)

### Persists

**Storage component or execution owner → persists → stored item.** Specify the item actually retained. The checkpointer persists compact run state and selected references; the artifact store persists payload bytes. A worker returning text does not itself establish persistence or successful readback. [Storage responsibilities](../state-management/orchestration-integration.md#responsibilities) · [capture](../agents/invocation.md#completion)

### Precedes

**Operation → precedes → operation.** Ordered within the stated case, not necessarily causal, adjacent, or observed. On a _new_ child-call reservation the checkpointer re-verifies the request and inputs before recording linkage. On an exact duplicate it can adopt the existing row; the source does not promise another insert. Do not generalize this ordering to retention writer reservations. [Child-call storage](../orchestration/overview.md#child-call-storage-boundary)

### Supported by

**Claim → supported by → exact evidence.** Identify the passage, check result or record and explain what it establishes. A source's statement of policy supports a claim about the policy, not about enforcement on all paths. A content digest can support a byte match, not the truth of an interpretation. Retain contrary evidence and exceptions; an unsupported claim remains pending. [Grounded verification and its limits](../architecture/bitter-lesson.md#capability-invariants-the-protected-set)

## Worked resolution

Consider _the registration requires review_ next to _the reviewer approved the product_. The first is a rule; identify the registration, review kind, product type and conditions. The second describes an event; identify the reviewer, exact product revision and recorded judgment. They cannot be merged into “the run passed.” If the source gives only the rule, record only the rule. If a valid source uses a relationship that none of these definitions expresses, preserve its verb and passage for [entry review](../glossary.md#maintaining-an-entry) rather than picking a nearby label.
