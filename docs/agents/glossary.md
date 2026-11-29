# Penny canonical vocabulary

Use this reference when naming a Penny component, discussing AI-assisted coding, or resolving a mention or relationship in documentation. The preferred name is scoped: **Pi skill** and **engine-backed skill** are not interchangeable. This is the vocabulary owner; the linked contracts still own behavior and exact wire spellings. The [human glossary](../humans/glossary.md) explains the same meanings.

## Find the right sense

| If the source says…                                          | Start here                                                     | Distinction to check                                                                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| agent, worker, provider, profile, tool, extension, prompt    | [Runtime and guidance](vocabulary/runtime-and-guidance.md)     | A role, a session, its model, and its tools have different identities. A model profile does not grant tools.                         |
| workflow, skill, state, plan, gate, approval                 | [Workflow and review](vocabulary/workflows.md)                 | The package is discovered; the registration declares; the playbook proposes; the engine admits.                                      |
| artifact, handle, ref, version, output, snapshot             | [Artifacts and evidence](vocabulary/artifacts-and-evidence.md) | An exact ID addresses bytes; a reference describes them; a slot describes their use. Which snapshot and which version?               |
| memory, KG, log, archive, service, history                   | [Memory and operations](vocabulary/memory-and-operations.md)   | Recall is advisory. Pi owns conversation history. Neither is the workflow checkpointer.                                              |
| router, corpus, entity, reference, generation, source, index | [Documentation graph](vocabulary/documentation-graph.md)       | A navigation result is not an original read. A quoted name is not a verified identity.                                               |
| requires, mentions, implements, reviews, produces            | [Relationship types](vocabulary/relationships.md)              | Check the verb's direction, the kinds of participants and any conditions. A type definition is not evidence for an individual claim. |
| model, token, effort, context window, source, hallucination  | [Models and context](vocabulary/model-and-context.md)          | Distinguish learned information, the active request, retained history and evidence for the claim.                                    |
| spec, ticket, AFK, AX, human review, vibe coding, factory    | [AI coding practice](vocabulary/coding-practice.md)            | A way of designing, organizing or reviewing work is not a Penny workflow or a grant of authority.                                    |

Use the **page and entry heading** together as the term key (for example, `vocabulary/workflows.md#playbook`). This is a documentation address, not a database ID. For named instances and exact arguments, follow the linked role catalog, skill registration, package or tool definition; do not derive identifiers by converting the English label to snake case.

### Common collisions

- **Plan:** [Plan's `Strategy` product](vocabulary/workflows.md#workflow-product) or [a breakdown into executable assignments](vocabulary/workflows.md#work-breakdown)? Only the former is the Plan skill's output. Another harness's [plan mode](vocabulary/runtime-and-guidance.md#agent-mode) is neither.
- **Spec:** [a coding document](vocabulary/coding-practice.md#spec) or [Define's typed `Specification` product](vocabulary/workflows.md#workflow-product)? A spec file does not become a typed input by being renamed.
- **Handoff artifact:** [a note for another session](vocabulary/artifacts-and-evidence.md#handoff-artifact) or [an immutable stored artifact](vocabulary/artifacts-and-evidence.md#artifact) carried by an exact handoff? The note's purpose alone does not establish storage, identity or completeness.
- **Review:** [automated review, automated check, or human review](vocabulary/coding-practice.md#feedback-and-review)? A model's judgment, a test pass and a person inspecting the diff are different evidence.
- **Profile:** [model selection](vocabulary/runtime-and-guidance.md#skill-model-profile) or [a role's declared tools](vocabulary/runtime-and-guidance.md#tool-profile)? Neither proves what happened in a session.
- **Source:** [exact original passage](vocabulary/documentation-graph.md#source-locator), [reviewer's citable slot](vocabulary/artifacts-and-evidence.md#slot), or [a snapshot bound to a particular operation](vocabulary/artifacts-and-evidence.md#source-snapshot)?
- **KG:** [temporal facts in memory](vocabulary/memory-and-operations.md#temporal-knowledge-graph) or the [graph of documentation](vocabulary/documentation-graph.md#documentation-graph)? Ask which if the passage doesn't say.
- **Gate:** [missing input](vocabulary/workflows.md#clarification-gate), permission for a [consequence](vocabulary/runtime-and-guidance.md#consequence-boundary), or [admission of a completed result](vocabulary/workflows.md#completion-gate)? A response to one does not answer the others.

## Resolving a mention

1. Keep the original wording, document revision, passage and applicable scope. Look up the meaning, not just the closest string. Compare the source's actor, object and role with the definition.
2. Distinguish a **scoped alias** (two names for the same sense), **compatibility spelling** (accepted only at a particular interface), and **related concept** (a different thing). For example, `$@` and `$ARGUMENTS` denote the same joined arguments in a Pi prompt template; Plan accepts `product` for `latest-strategy` only in an incoming review's `blocker.source_slot`. Neither rule licenses a global substitution. See [templates](prompts/prompt-templates.md#penny-convention) and [Plan review sources](../../.pi/skills/plan/resources/reference.md).
3. For an extracted concept or relationship type with no reviewed entry, retain the candidate and its source as **unresolved**. Do the same when two listed senses fit. Do not force an upstream term into a Penny namespace. A candidate is not a canonical graph assertion.
4. For a specific relationship, verify both endpoints, direction, modality (must, may, must not), conditions and exceptions against the original passages. For example, “Carren reviews the Research core **when report critique is enabled**” describes a conditional workflow rule, not a record that a review ran. A repeated label, backlink or matching quote does not settle that question.

These are rules for terminology and semantic review. The [current projection](../../apps/knowledge-base/src/projection.ts) derives an entity ID from trimmed quoted text; it does **not** implement these glossary admission rules. Deterministic document/section IDs and authored links remain separate. Vocabulary approval does not publish a graph, authorize disclosure, activate a protocol or approve a run.

## Maintaining an entry

A Penny agent **or** a human can approve a new concept or relationship definition; a human co-signature is not required. Use the ordinary documentation change to record the reviewed definition and its source. The proposer supplies the scope and evidence. If the evidence does not distinguish two meanings, keep the proposal unresolved instead of calling it approved.

- **Concept:** use one preferred heading per sense. Give the bounded context, a short distinguishing definition, known alternate spellings with their limits, an owning source, and a counterexample where confusion is likely.
- **Relationship type:** give the preferred directed verb, allowed subject and object, what would support it, an example, and what must _not_ be inferred. Keep live edge-kind and wire names verbatim and label them as such.
- **Change the vocabulary with the thing it names.** Review the linked entry and human explanation in the change that introduces, renames, splits or retires a shared concept. Keep a still-used old label findable, without making it an accepted input. Preserve the documentation address for the same meaning where possible; for a split give each sense its own heading and update inbound links. Do not reinterpret an old assertion under a new definition without checking its sources.
- **Check the result:** resolve local links and headings, try a real alternate label and a plausible false match, and check generated names against their existing registry. A machine-parsed rename needs its own version/compatibility decision. Do not duplicate enums here. Follow [indexed documentation maintenance](documentation/agents-md-standard.md#finish-an-indexed-documentation-change) for an authorized docs refresh; editorial approval is not publication approval.

## AI coding source

The general AI coding senses here are adapted from Matt Pocock's [Dictionary of AI Coding](https://github.com/mattpocock/dictionary-of-ai-coding/tree/8a56b8ae80dd184f83a958e898516bff52653633/dictionary). See [AI coding practice](vocabulary/coding-practice.md), [models and context](vocabulary/model-and-context.md), [runtime and guidance](vocabulary/runtime-and-guidance.md), [memory and operations](vocabulary/memory-and-operations.md), and [handoff](vocabulary/artifacts-and-evidence.md#handoff). Where terms overlap, use the sense that matches the task and owning contract. The source's advice, model estimates and examples from other harnesses are not Penny defaults or new policy.
