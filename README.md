# Penny

Penny is a personal AI assistant built on [Pi](https://github.com/earendil-works/pi). She can handle a task directly, send focused work to a catalog agent, or run a reusable multi-step skill. [MemPalace](https://github.com/milla-jovovich/mempalace) supports durable recall across sessions, while workflow checkpoints and exact artifacts remain separate. Start with the [human documentation hub](docs/humans/index.md) or the [glossary](docs/humans/glossary.md).

<p align="center">
  <img src="img/penny.png" width="55%" style="border-radius: 12px" alt="Penny" />
</p>

## Table of Contents

- [Overview](#overview)
- [Agents and Skills](#agents-and-skills)
- [Architecture at a Glance](#architecture-at-a-glance)
- [Progress and Limits](#progress-and-limits)
- [Memory and Observability](#memory-and-observability)
- [Documentation](#documentation)

## Overview

Penny has three ways to do work:

- **Direct:** Penny handles the task in the current session.
- **Agent:** Penny gives one clearly defined job to an agent working in a separate session.
- **Skill:** Penny runs a tested sequence of steps that can save progress, retry a failed step, run work in parallel, and resume later.

Penny uses the simplest option that fits the task. Skill results pass directly between steps without relying on memory.

## Agents and Skills

### Agents

Agents are named for the kind of work they do, not for a subject area. The same agent can work on software, finance, travel, security, or another topic.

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

See the [Capability Registry](docs/humans/agents/capability-registry.md) for full descriptions and the process for adding an agent.

### Skills

Skills are reusable multi-step jobs that work across subject areas. Most use the agents above.

| Package    | Tool    | What it does                                                                        |
| ---------- | ------- | ----------------------------------------------------------------------------------- |
| `research` | `skill` | Runs Quick, Standard, or Deep research using external sources.                      |
| `assess`   | `skill` | Assesses submitted work against supplied criteria and evidence.                     |
| `decide`   | `skill` | Selects or ranks supplied options, or reports that no sound choice can yet be made. |
| `define`   | `skill` | Creates or fully revises a planning-ready cross-domain specification.               |
| `diagnose` | `skill` | Assesses likely causes from supplied symptoms and evidence.                         |
| `plan`     | `skill` | Produces a strategy, with exact specification traceability when supplied.           |
| `produce`  | `skill` | Produces one reviewed text or code artifact from a complete brief.                  |

## Architecture at a Glance

Penny chooses the least-complex path expected to succeed:

| Path                    | What happens                                                                                                                    | Best fit                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Direct**              | The primary Penny session uses its current context and tools.                                                                   | The task is clear and does not need separate context or durable workflow. |
| **Catalog agent**       | A named capability role runs in a fresh session. An ordinary catalog invocation receives exactly the role's YAML `tools:` list. | Focused analysis, generation, parallel exploration, or separate review.   |
| **Engine-backed skill** | A registered playbook coordinates stages, exact handoffs, checkpoints, retries, gates, and resume behavior.                     | An established workflow needs durable control state or recovery.          |

Tool profiles describe and lint a catalog role's declared tool surface; they are not a sandbox. Penny provides no filesystem, path, or process isolation. Primary and worker processes run within the invoking host's permissions, so an operator must supply an external container or VM when isolation is required. See [agent security](docs/humans/agents/system-prompt-security.md).

### Five conceptual prompt layers

| Layer                  | Practical purpose                                                             |
| ---------------------- | ----------------------------------------------------------------------------- |
| **Cognitive Frame**    | Stable operating policy, trust boundaries, and completion discipline.         |
| **Role Definition**    | A catalog agent's capability role and declared tool surface.                  |
| **Domain Guidance**    | Static task-family criteria and the expected output contract.                 |
| **Project Index**      | Typed `AGENTS.md` routes to the guidance relevant to the task.                |
| **Invocation Context** | The current goal, constraints, exact artifact IDs, and caller-supplied paths. |

`AGENTS.md` files route readers and runtimes to applicable guidance; they do not grant tools or permissions. Prompt markers are parsing aids, not enforcement: `<system_boundary>` ends system-role content before the separate user-role task. Enforcement comes from the actual tool surface, approval and receipt checks, artifact validation, and host OS or container boundaries. See the [prompt architecture overview](docs/humans/prompts/overview.md).

### Three continuity planes

| Plane                    | What it preserves                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| **Exact artifacts**      | Immutable output bytes addressed by exact ID for handoff, evidence, and later reads.                                     |
| **Workflow checkpoints** | Compact control state and selected artifact references so a playbook can resume without guessing.                        |
| **Durable memory**       | Optional, curated cross-session recall. It is advisory and never substitutes for required artifacts or checkpoint state. |

Agents work in separate sessions, but exact artifacts—not memory or a name-only pointer—carry required work between them. Skills recover from checkpoints that retain artifact references rather than payload copies. See [skills](docs/humans/skills/overview.md), [state management](docs/humans/state-management/state-management.md), and [memory](docs/humans/memory/integration.md).

Special operating protocols for artifact access, clarification, compaction recovery, routing, and tool use are indexed in [`docs/penny/AGENTS.md`](docs/penny/AGENTS.md).

## Progress and Limits

Skills report when a step starts and when a worker finishes or fails. Separate limits on time, model responses, tool use, and external requests prevent a run from continuing forever. Failures and incomplete work are reported rather than presented as successful completion.

## Memory and Observability

Memory gives Penny selective continuity across sessions. MemPalace holds curated reusable knowledge, preferences, diary continuity, and temporal relationships. The primary Penny session controls durable writes, while workers can use bounded read-only recall when it is relevant. Memory remains advisory: it cannot replace an exact workflow artifact, determine checkpoint state, or turn an old claim into a currently verified fact.

Observability explains how the system behaved. Structured health, component, progress, and failure records support diagnosis and operational review without becoming workflow authority. Penny's observability database does not copy conversation transcripts; conversation history remains in Pi's session files and is read through the dedicated history surface when needed.

Together, these capabilities keep long-term context and operational evidence available without mixing them with the exact artifacts and checkpoints that control active work. See [memory integration](docs/humans/memory/integration.md) and the [observability service](docs/humans/observability-server/observability-server.md).

## Documentation

- [Set up Penny with a Pi agent](SETUP.md) covers a new clone and the supervised MemPalace hub.
- The [human documentation hub](docs/humans/index.md) provides reading paths and routes to every human-facing domain.
- The [glossary](docs/humans/glossary.md) defines Penny's runtime, workflow, persistence, and evidence terms.
- The [documentation guide](docs/humans/documentation/overview.md) explains the human, agent, and protocol documentation areas.
- [`docs/agents/AGENTS.md`](docs/agents/AGENTS.md) routes maintainers to the technical instructions for changing Penny.
- [`docs/penny/AGENTS.md`](docs/penny/AGENTS.md) indexes Penny's on-demand operating protocols.
