# SKILL.md Format — Manifest for artifact-first workflows

## Frontmatter

```yaml
---
name: skill-name
description: "One sentence. Use when [triggers]. Do not use when [anti-cases]."
metadata:
  penny:
    engine: orchestration
    mempalace: false
    subagents: [echo, vera]
---
```

## Rules

1. `name` matches the directory and uses lowercase kebab-case.
2. The optional upstream `license` field is forbidden in Penny skill manifests. Penny's repository-level license governs tracked skill packages.
3. `description` contains a role sentence, `Use when`, and an anti-use clause. It has a 1,024-character hard limit and an approximately 500-character preferred target; justified longer text remains valid.
4. `metadata.penny.engine` is `orchestration`; the removed `state_machine` key is forbidden.
5. Every package remains under `.pi/skills/<name>/`. `metadata.penny.release_status` is retired and
   forbidden. A package is model-visible when the optional top-level
   `disable-model-invocation` flag is absent. Declare that flag only as `true`, and only to hide the
   package; never declare redundant `false`. Pi loads both classes from the same root. Visible
   packages are advertised to the model and may be invoked by the user or Penny; hidden packages
   are omitted from automatic model advertising but remain manually invocable through
   `/skill:<name> <description>`. Visibility does not grant executable registration or approval.
6. `metadata.penny.mempalace` is optional. It describes optional **primary
   durable-memory** integration only. It does not authorize worker memory tools
   or workflow rooms.
7. `metadata.penny.subagents` lists project-local catalog roles with matching
   Domain Guidance files.
8. Body sections include When to Use, When Not to Use, Invocation, Exact Artifact
   Handoff, Output, recovery/escalation as applicable, and terminal truth.

## Content boundaries

| SKILL.md                           | Domain Guidance                                | README/reference                                |
| ---------------------------------- | ---------------------------------------------- | ----------------------------------------------- |
| Routing triggers and parameters    | Mission and domain criteria                    | Detailed FSM, contracts, failure modes          |
| Artifact-first invocation contract | Exact input read + complete output + SUMMARY   | Selected refs and recovery behavior             |
| Terminal result shape              | Role-specific output fields                    | Diagnostics and tests                           |
| Optional primary memory flag       | No memory-write, room, or handoff instructions | Durable-memory boundary explanation if relevant |

SKILL.md is Project Index content, not the worker prompt. It must not instruct
workers to use session rooms, duplicate checks, diaries, or KG links.

## Exact handoff statement

State that cognitive stages receive owner-selected exact `input_artifacts` IDs/refs,
read needed IDs with `artifact_read` through `next_range`, and return complete
stage content for owner capture before routing. State that memory availability
cannot affect workflow correctness.

## Canonical wire terms

| Term                   | Meaning                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `input_artifacts`      | Caller: exact IDs for native input ports. Directive: host-selected bindings.         |
| `context_artifacts`    | Caller: exact accepted terminal IDs for background, not native inputs or evidence.   |
| `output_artifact`      | Owner contract for the current stage's exact response bytes.                         |
| `output_artifact_ref`  | Terminal selection: admitted product on success; can be a partial or null otherwise. |
| `SUMMARY`              | Closed phase routing data, not a product schema, receipt, or persistence proof.      |
| `needs_clarification`  | Where the phase schema permits it, requests owner-mediated user input.               |
| `clarifying_questions` | Where permitted, questions preserved by the run checkpoint.                          |
| `confidence`           | CERTAIN / PROBABLE / POSSIBLE / UNCERTAIN where the schema uses it.                  |

A phase with the explicit versioned registration-owned host-projection exception in
[Role and Domain Standards](../prompts/role-and-domain-standards.md#domain-guidance) derives routing
from its captured core instead of requiring a model-authored duplicate SUMMARY. Its manifest and
Domain Guidance must state that narrow exception; other phases keep their existing transport.

The active closed phase schema owns SUMMARY framing and required/optional/forbidden fields;
this vocabulary does not authorize adding keys. Generic transport/capture belongs to
[Invocation](../agents/invocation.md); keep the manifest handoff statement usable on its own.

### Names at each boundary

Use the spelling from the component that consumes the field. A caller selects `skill_name`; the engine identifies the playbook and the current `state_id`. Internal TypeScript may use `stateId` for that value; it is not an accepted wire alias. A `skill` call takes `goal` and the registered caller `constraints`, **not** a serialized canonical request. Define and Plan require `constraints.schema_version: 2`, native constraints under `request`, and `specification_assurance` even without an imported Specification. Other skills do not inherit this wrapper.

- **Port, slot, ref, ID:** a port is a registered I/O contract (`name`, `direction`, `transport`, `schema_id`, `schema_version_required`, cardinality and kind). A slot is the host's role for one exact operand in this assignment. In the ordinary opening, `input_artifacts.artifacts[]` entries are displayed as `{slot, ref}` with `designation` when supplied. Read `ref.artifact_id`; do not infer a slot from the artifact's kind, producing phase, or position. A readable input is not necessarily citable. In Plan reviews, copy `blocker.source_slot` from the host's `PLAN_REVIEW_SOURCES:` list, not from every displayed binding. The list emits `latest-strategy`, never the compatibility spelling `product`.
- **Schema names and versions:** a product `schema_id` identifies a content contract; `schema_version` belongs to the object being validated. An artifact ref's `version` identifies a revision, not its content schema. A worker phase has its own `result_schema_id` and `result_schema_version`; never derive either from a product or its name suffix. For example, Research has unsuffixed phase IDs, and Produce's V2 semantic review wire uses a V1 host projection. Preserve registered IDs verbatim.
- **Review, receipt, terminal:** a reviewer supplies a phase-specific `verdict`; the host mints a receipt against the exact subject. `review_kind` (e.g. `validity`) is not an artifact `kind`. `PASS`, `APPROVE`, `UNVERIFIABLE`, a product's `disposition` or `outcome`, and terminal `met` answer different questions. A verified inconclusive diagnosis may complete; a verifier unable to check it cannot supply a positive validity receipt. `gap_kind` and `repair_owner` classify a defect; the host, not the worker, selects the next state.

### Keeping names current

Use the [registry](../../../apps/orchestration/src/playbooks/registry.ts) for active skills, worker phase names and result schemas, the [product identity map](../../../apps/orchestration/src/skill-contracts/product-identities.ts) for ordinary product identities, and the bound per-skill schema and semantic validator for fields and allowed combinations. Do not introduce synonym keys to make unrelated skills look uniform. Preserve existing wire spellings; an incompatible rename needs an explicit version, producer/consumer and replay decision, and negative tests for obsolete input. An intentionally accepted alias must name its exact scope and canonical output.

From `$PROJECT_ROOT`, build the current sources with `bun run --cwd apps/orchestration build`. After a contract change run `bun run --cwd apps/orchestration generate:skill-invocations`, inspect the diff, then run `bun run --cwd apps/orchestration check:skill-invocations`. The same generator maintains the caller's **Invocation** block in each `SKILL.md` and **Worker contract names** in each `resources/reference.md`. The latter lists the union of top-level result-detail keys for lookup, not a shape to emit. Update the affected prompt examples, runtime task text and semantic tests together; structural agreement does not check meaning.

## Verification

- [ ] YAML parses, the engine marker is present, and the routing description meets its shape and budget.
- [ ] No `license` or redundant `disable-model-invocation: false`; only hidden packages declare the
      disable flag as `true`.
- [ ] No legacy state-machine key.
- [ ] Artifact handoff and terminal product ref are documented.
- [ ] Memory is optional and not workflow transport; worker access is bounded read-only and all writes/lifecycle operations remain primary-owned.
- [ ] All listed worker roles have prompts.

## Files

| File                                      | Purpose       |
| ----------------------------------------- | ------------- |
| `docs/agents/skills/skill-standard.md`    | Full standard |
| `docs/agents/skills/skill-md-template.md` | Template      |
