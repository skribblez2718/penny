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

<!-- BEGIN GENERATED: roster -->

| Agent      | When to use                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `annie`    | Analyze material already in hand — decompose it, map relationships, and explain causes. Use for deep analysis, comparison, gap-finding, or root-cause work. Do not use for acquiring unknown information (echo), judging a work product's quality (carren), or integrating many sources into one output (synthia).                                                                   |
| `carren`   | Judge the quality of a work product and say how it should improve. Use for review, critique, feedback, or weighing strengths against weaknesses. Do not use for establishing correctness or compliance against a standard (vera), nor for explaining a subject's structure and causes (annie).                                                                                       |
| `demetri`  | Choose among alternatives under stated objectives, constraints, and uncertainty, returning a justified selection and what would change it. Use to select, rank, or recommend when the candidate options are already known. Do not use for explaining how options differ (annie), sequencing work once a direction is chosen (piper), or judging one work product's quality (carren). |
| `echo`     | Explore an unknown area and return relevant evidence and context. Use when the task requires discovering unfamiliar code, systems, documents, or external sources before acting. Do not use for analyzing material already in hand (annie) or integrating several evidence sets into one understanding (synthia).                                                                    |
| `emma`     | Produce experimental evidence for a bounded question through authorized interventions. Use when discriminating trials must be designed, run and interpreted, with necessary test code and actual observations. Do not use for passive discovery (echo), artifact production alone (skribble), or final validity verdicts against a standard (vera).                                  |
| `ida`      | Generate a diverse set of candidate options, hypotheses, or approaches from a problem and its constraints. Use to brainstorm, propose alternatives, or open a solution space before anything is chosen. Do not use for choosing among candidates (demetri), materializing a specified artifact (skribble), or analyzing material already in hand (annie).                            |
| `piper`    | Form a strategy for moving from a current state toward a desired state under constraints. Use for strategy, sequencing, dependencies, contingencies, and risk. Do not use for breaking an approved strategy into executable units (tabitha) or explaining material already in hand (annie).                                                                                          |
| `rhea`     | Create a complete, internally coherent specification from a bounded brief, admitted evidence, and explicit constraints. Use for cross-domain scope, requirements, acceptance criteria, risks, and readiness before planning. Do not use for strategy (piper), materializing implementation artifacts (skribble), or task decomposition (tabitha).                                    |
| `skribble` | Materialize an artifact from a specification — source code and tests, documents, templates, configuration, or scaffolding. Use when a clear spec must become files. Do not use for integrating evidence into understanding (synthia) or decomposing work into tasks (tabitha).                                                                                                       |
| `synthia`  | Integrate multiple evidence sets into one coherent understanding. Use when several sources or findings must become a single unified output. Do not use for analyzing one subject's internal structure (annie) or materializing a specified artifact (skribble).                                                                                                                      |
| `tabitha`  | Convert an approved strategy or specification into executable, dependency-aware work units. Use for work breakdowns, tickets, or task graphs. Do not use for forming the strategy itself (piper) or materializing the artifact from a spec (skribble).                                                                                                                               |
| `vera`     | Establish whether a target satisfies a standard, with evidence supporting the verdict. Use for correctness, validity, compliance, or pass/fail determinations. Do not use for subjective quality judgment and improvement advice (carren).                                                                                                                                           |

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
