# Agents

## What they are

Agents are project-local worker roles that run in fresh Pi subprocesses. Each
role has a definition, a scoped tool set, and a capability contract — a stable
input→output transformation that stays the same when the subject matter changes.
Penny uses a worker when separate context, specialization, parallel work, or
independent judgment earns the handoff; otherwise she works directly.

## The roster

Capabilities belong to three families. Family is descriptive, not a pipeline — nothing has to
pass through an intermediate family.

<!-- BEGIN GENERATED: families -->

- **Epistemic** — transform information into knowledge or judgment: `analyze`, `critique`, `experiment`, `explore`, `synthesize`, `verify`
- **Deliberative** — determine what should be defined or happen: `decide`, `ideate`, `plan`, `specify`
- **Operational** — convert intent into externalizable work: `generate`, `taskify`

<!-- END GENERATED -->

<!-- BEGIN GENERATED: roster -->

| Capability   | Agent      | Family       | Authority | Transformation                                                                                                                |
| ------------ | ---------- | ------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `analyze`    | `annie`    | epistemic    | `read`    | evidence/material → structured understanding                                                                                  |
| `critique`   | `carren`   | epistemic    | `read`    | work product + quality criteria → improvement judgment                                                                        |
| `experiment` | `emma`     | epistemic    | `write`   | bounded question + evidence + authorized interventions → experimental observations, interpretations and remaining uncertainty |
| `explore`    | `echo`     | epistemic    | `read`    | unknown area → relevant evidence/context                                                                                      |
| `synthesize` | `synthia`  | epistemic    | `read`    | multiple evidence sets → integrated understanding                                                                             |
| `verify`     | `vera`     | epistemic    | `inspect` | target + standard → evidence-backed validity verdict                                                                          |
| `decide`     | `demetri`  | deliberative | `read`    | alternatives + objectives + uncertainty → justified choice + sensitivity                                                      |
| `ideate`     | `ida`      | deliberative | `read`    | problem + constraints → diverse candidate possibilities                                                                       |
| `plan`       | `piper`    | deliberative | `read`    | goal + state + constraints → strategy                                                                                         |
| `specify`    | `rhea`     | deliberative | `read`    | bounded brief + evidence + constraints → specification                                                                        |
| `generate`   | `skribble` | operational  | `write`   | specification → materialized artifact                                                                                         |
| `taskify`    | `tabitha`  | operational  | `read`    | strategy/specification → executable task graph                                                                                |

<!-- END GENERATED -->

Why these roles and not others, and why adding another is deliberately hard:
[Capability Registry](capability-registry.md).

## Catalog and remote presence

`.pi/agents/*.md` frontmatter is the local project catalog. Direct invocation captures it
fresh for each tool call, so additions such as Emma are available on the next invocation.
Reload refreshes the provider-visible routing description; already dispatched workers keep
their captured configuration. Registered skill phases retain their independent binding and
drift checks. The catalog does not query memory or prove that a remote service exists.

Remote harness and service availability belongs to a separate harness/service
registry. Local roles and remote service presence are different concepts.

## How handoff works

Workers do not share Penny's conversation. The owner supplies the goal, constraints,
and exact immutable artifact IDs/paths. The worker reads needed IDs with `artifact_read`
and `next_range`, then returns complete work. YAML-declared read-only memory tools may
support advisory recall but never workflow transport.

The owner persists and re-reads exact response bytes before parsing the small routing
SUMMARY or returning success. Every result prints the exact ID; memory search and
model-authored pointers are never persistence proof.

## Bounded work

For substantial work, Penny aims for assignments with one coherent outcome, sufficient declared inputs, and room for implementation, verification, correction, and handoff within the effective context limits. Small requests stay direct; not every multi-step request needs a task graph or a worker.

Tabitha turns an accepted specification or strategy into dependency-aware work. Execution-ready tasks describe required inputs, change boundaries, expected outputs and evidence, and why their context needs are manageable. Dependencies identify what a task consumes; parallel work must also avoid shared-resource conflicts. Integration remains explicit work rather than an assumed consequence of passing component checks. Later acceptance or deployment prerequisites should not block independent earlier work: narrow or split assignments while retaining each control at its actual point of need and keeping later gates explicit.

After implementation is authorized, Penny can give one bounded task to a fresh worker, inspect its actual outputs and evidence, and accept, repair, clarify, or re-decompose before releasing dependent work. A worker finishing and its response being saved do not establish that the task succeeded. Handoffs preserve revisions, material decisions, check results, and incomplete work without requiring the next worker to reconstruct an ancestor conversation.

These are prompting-led responsibilities using the existing delegation and artifact mechanisms—not hard context enforcement, filesystem isolation, or a new unattended scheduler. Applicable runtime gates and permissions still apply. The agent-facing [Bounded Work standard](../../agents/agents/bounded-work.md) owns the detailed task and handoff criteria.

## Durable memory boundary

The unmarked primary Penny runtime still has value-triggered durable recall,
curated writes, a primary diary, and governed temporal knowledge-graph tools.
Those capabilities support cross-session continuity. Write-capable memory remains
primary-only, and no memory operation is active workflow transport.

## Isolation

Workers have separate model context and tool allowlists, not a filesystem
sandbox. They run with the invoking user's OS permissions, while approval and
receipt secrets are stripped. Use an external container or VM for untrusted or
unattended work.

## Learn more

- [Definition Format](definition-format.md)
- [Discovery and Tools](discovery-and-tools.md)
- [Tool Authority Profiles](tool-profiles.md)
- [Invocation](invocation.md)
- [System Prompt Security](system-prompt-security.md)
