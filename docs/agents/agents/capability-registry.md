# Agent Capability Registry

The project-local catalog is `.pi/agents/*.md`. Route by the capability described in each
agent's `description`, not by domain labels or taxonomy in frontmatter. Keep the role
body domain-agnostic; put task data and acceptance criteria in the invocation or skill.

## Schema

Use the [agent definition format](definition-format.md#frontmatter-constraints). The only
supported keys are `name`, `description`, `tools`, `model`, `provider`, and `thinking`.
Document boundaries in the role body, not in extra YAML fields. The body cannot override
[exact tool authority](discovery-and-tools.md#binding-runtime-rule).

## Roster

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

## Adding or changing a role

1. Define a distinct capability, its positive routing triggers, and the neighboring roles
   that should handle its main anti-cases. State those boundaries in the description.
2. Choose the smallest workable explicit tool list and runtime-resolvable model settings.
3. Keep the role's evidence, consequences, and output rules in its Markdown body.
4. Run `make check-capability-registry check-tool-profiles`, regenerate the roster with
   `.venv/bin/python scripts/system/generate_agent_roster.py`, and run `make check-agent-roster`.
