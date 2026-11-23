# Capability Registry

## What an agent actually is

> An agent is a **domain-invariant capability contract** whose objective, invariants,
> authority, tool posture, and input→output transformation remain stable when the subject
> matter changes.

For a long time the roster was described as a set of universal _mental faculties_. That
description was wrong about its own membership, and the wrongness had consequences.

Echo, Annie and Synthia do resemble epistemic functions. But Skribble is a _production
authority_ — it holds write access and turns specifications into files. Tabitha is
_operationalization_ — it converts an approved strategy into executable units. Neither is a
psychological faculty, and under a strict cognitive reading both look like category errors
and become deletion candidates. They are not mistakes; they are two of the better
abstractions in the system.

The same framing invited the opposite error. "Complete the cognitive taxonomy" is an
invitation to invent `learn`, `remember`, `attend` and `route` agents that earn nothing.

The capability-contract definition covers specification authorship and active experimentation
without admitting the domain-agent sprawl the architecture exists to prevent.

## Three families

The roster is not one flat set. Recognising three families removes the pressure to force
every role into a single ontology:

Family membership is descriptive metadata, **not** a workflow constraint. Nothing has to
pass through an intermediate family: `analyze → decide`, `generate → verify` and
`explore → synthesize` are all ordinary.

## Why routing metadata replaced prose

Every agent's description used to carry bilateral "do not use me for X" clauses about its
neighbours. At eight agents that was tolerable. At eleven it becomes 110 potential directed pairs,
maintained by hand, in prose, across eleven files — which recreates, _inside_ the reusable
architecture, a smaller copy of the maintenance problem the architecture was built to
escape.

The repository had already proved the point. A four-agent roster enumeration survived in
the prompt-layer docs long after the roster reached eight. Hand-maintained lists drift; the
only question is how long before anyone notices.

So each role now declares structured metadata — what it accepts, what it produces, whether
it gathers, evaluates, selects, sequences or writes, and which capabilities it is most
easily confused with. Every roster table in every document is generated from that metadata.
Hand-maintained roster tables are prohibited.

### Nearest neighbours, not exhaustive exclusion

A description names at most three **nearest confusable neighbours** rather than every other
role.

Confusability is asymmetric, so the lists are deliberately not symmetric: `ideate` is easily
mistaken for `decide`, while `decide` is more often confused with `plan`. Forcing symmetry
would spend scarce description budget on noise. The registry validates that every named
neighbour actually exists; it does not require reciprocity.

### The truncation trap

The runtime bounds how much of each description the model sees, and when a description
exceeds that bound it is **silently truncated** — no error, no warning.

Truncation removes the _tail_, which is exactly where the disambiguating anti-cases live.
The failure mode is therefore invisible and lands precisely on the content that makes
routing work. The ceiling was raised, and a build-failing assertion added, so it can never
again happen quietly. The hard limit is 1,024 characters and the preferred target is about
500; crossing the target warns but remains valid when the extra distinction improves routing.

## Admission: making the roster hard to grow

Adding an agent is easy and usually wrong. Every proposal must pass all six gates:

1. **Stable transformation** — expressible as `input → output` with no subject-matter noun.
2. **Cross-domain validity** — three genuinely unrelated domains where the invariants hold.
3. **Independent evaluability** — its correctness is judgeable on its own, without
   evaluating a whole workflow.
4. **Distinct reasoning or authority contract** — merging it into an existing agent would
   blur objectives, create conflicting incentives, change tools, or mix side effects.
5. **No workflow identity** — if it is really `explore → analyze → synthesize`, it is a
   skill.
6. **No domain identity** — security, finance, travel, software and research belong in
   Domain Guidance.

The governing question:

> **Would replacing the subject-matter nouns in this Role Definition change anything
> important?**

If yes, Domain Guidance is leaking into the Role Definition.

### What the test rejects

`security-review` and `data-analysis` fail gate 6 — they are `critique`, `verify` or
`analyze` plus Domain Guidance. `research` fails gate 5; it is already a composition of
generic roles, and it is the architecture's strongest proof rather than a gap in it.
`route` and `orchestrate` fail gate 4 — routing is owned by Penny and the state-machine
layer. `learn` fails gate 4; that is the memory architecture's job. A universal `execute`
agent fails gate 4 most severely of all: execution authority is domain- and
environment-specific, and one omnipotent executor would dissolve the separation between
capability and authority that the rest of this design depends on.

## Why Emma is a separate role

Emma (`experiment`) answers a bounded question by designing and carrying out authorized
interventions, inspecting observations, and explaining what remains uncertain. The nearest
alternatives have different contracts: Echo discovers existing evidence, Skribble creates
specified artifacts, and Vera checks a target against a standard. None should silently gain
experimental-effect authority just because it can call a powerful tool.

Software input comparisons, physical-material treatment comparisons and agricultural growing
condition comparisons illustrate the same contract. These are examples, not claims that any
experiment or model evaluation was run. Methods, targets, safeguards and output schemas come
from Domain Guidance and the task, not the generic role.

Authorized experiments may change
artifact production. It grants nothing by itself. Existing task authorization and approval
requirements govern actions, while actual runtime and environment controls enforce limits.
Emma reports evidence, failures, confounders, contradictions and known or unknown remaining
effects; it does not make the workflow's final acceptance decision.

## Where the details live

Schema, allowed values, semantic coordinates, and the generated roster tables are in the
agent-facing twin:
[`docs/agents/agents/capability-registry.md`](../../agents/agents/capability-registry.md).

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
