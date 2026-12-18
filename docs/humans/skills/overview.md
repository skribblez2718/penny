# Skills

Skills are established workflows that run on Penny's shared orchestration engine.
A skill earns its overhead when durable checkpoints, gates, retries, fan-out, or
resume behavior materially improve reliability.

Each skill has a registered TypeScript playbook for states and routing plus a small
`.pi/skills/<name>/` package for discovery, Domain Guidance, and resources. Skill
directories contain no executable delegate.

## Reading a skill contract

Start with **Invocation** in the skill’s `SKILL.md`: it shows the accepted caller fields and ports. A _port_ says which kind and version of product a skill accepts or returns. Within a run, a _slot_ says what one particular artifact is for. For example, Plan returns a `strategy` product; a reviewer refers to that exact sealed product by the slot `latest-strategy`. Neither name is the artifact ID used to read its bytes.

| Skill                                                           | Native request → active product         | Distinction that matters                                                                                                  |
| --------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Assess](../../../.pi/skills/assess/resources/reference.md)     | `AssessmentRequest` → `Assessment`      | Carren authors the assessment; she is not issuing a quality approval of the target.                                       |
| [Decide](../../../.pi/skills/decide/resources/reference.md)     | `DecisionRequest` → `Decision`          | A reviewed `unresolved` decision can be a complete answer without a selection.                                            |
| [Define](../../../.pi/skills/define/resources/reference.md)     | `DefinitionRequest` → `Specification`   | A clarification pause is not a terminal failure. A completed specification need not be planning-ready.                    |
| [Diagnose](../../../.pi/skills/diagnose/resources/reference.md) | `DiagnosisRequest` → `Diagnosis`        | A valid inconclusive diagnosis differs from a verifier who cannot check the diagnosis. Proposed checks were not executed. |
| [Plan](../../../.pi/skills/plan/resources/reference.md)         | `PlanRequest` → `Strategy`              | A blocked strategy can be the right product. A review failure cites a named, permitted source.                            |
| [Produce](../../../.pi/skills/produce/resources/reference.md)   | `ProduceRequest` → `ProducedArtifact`   | The returned content is not a written or executed file. The host derives review routing from the captured review.         |
| [Research](../../../.pi/skills/research/resources/reference.md) | `ResearchRequest` → `GroundedSynthesis` | Reviewer `APPROVE` and the host’s quality receipt `PASS` are distinct; the rendered report is not the typed output port.  |

Use `input_artifacts` for products that must satisfy a native input port. Use `context_artifacts` for accepted terminal products that provide background only. For Assess, Diagnose and Produce, supply all required material inline: an earlier result attached as context cannot fill a missing criterion, observation or source. On return, check the terminal status before treating `output_artifact_ref` as an admitted product; an incomplete run may return useful partial work.

For exact phase names and result keys, follow **Worker contract names** in each linked reference. For naming and version conventions, see the [wire vocabulary](../../agents/skills/skill-md-format.md#canonical-wire-terms).

## Readable Define and Plan output

Use the complete deterministic Markdown view for a readable handoff, not the embedded
Overview report alone. The [Define](../../../.pi/skills/define/README.md#markdown-handoff)
and [Plan](../../../.pi/skills/plan/README.md#markdown-handoff) package guides document
the local CLI and pure package entrypoint. Terminal results still select canonical JSON;
no companion artifact is emitted. Rendering a partial product does not make it accepted.

## Preparing a Define or Plan request

Put run-only rules in `request.run_constraints` and product obligations in
`request.hard_constraints`. Declare `request.handoff` with the intended `consumer`,
`fitness_target` (`implementation_ready`, `planning_input`, `decision_support`, or
`exploratory`), and `clarification_tolerance`. The product retains this declaration;
reviews judge that target rather than demanding implementation readiness from every
blocked or exploratory result. Plan must explicitly state any widening of the
Specification's target. Supply provisional facts with sources and qualifications, not
instructions to discard the starting point and defer everything to verification.

Define keeps run sources as conduct-only coverage with no product links. Hard constraints
and binding effects stay verbatim-protected even when they seem misclassified; authors
flag the issue rather than silently weakening them. Specifications can record proposed,
`caller_selected` or open design decisions and attributed references. Evidence status is
separate: `none` or `source_reported` does not mean verified. Every reference needs a
source; selected choices need a selecting request source. `admitted_evidence` decisions
currently receive a typed refusal before persistence; positive admitted decision support
is deferred, not silently accepted. Decisions never override requirements or constraints.
Required requirement categories may instead have a substantive `category_applicability`
not-applicable rationale, never both a requirement and an exemption for the same category.

Plan preserves these choices and qualifications through its exact source index, requiring
coverage of caller-selected decisions. Optional proposals and references need honest
dispositions if covered. Strategy outcomes can outnumber the caller's desired outcomes.
Ready strategies have phases covering every outcome, with acyclic dependencies,
observable exit gates and risks retired; contingencies pair triggers with responses.
Phases are strategy, not executor tasks, assignees or estimates. Run rules do not become
outcomes. Provider-free checks establish contract behavior, not measured fact retention,
live-model conduct compliance or comparative handoff quality.

## Artifact-first handoff

Every cognitive stage gets exact owner-selected input artifacts and an output
contract. Workers read needed exact IDs with `artifact_read`, including all
continuation pages, and return complete stage content. The execution owner
captures and verifies those bytes before the state machine consumes the phase’s routing data. Most phases carry it in a final `SUMMARY:` line; a registered host projection can derive it from the captured core instead.

Checkpoints keep compact routing state and selected refs, not payload bytes.
This makes retry, clarification, restart, and compaction recovery exact rather
than dependent on semantic search.

## Memory is optional

Workers may have YAML-declared read-only recall; memory writes remain primary-only. The primary runtime may still
recall or curate durable cross-session knowledge, but memory is not workflow
handoff, run state, or persistence proof. New skills do not require a memory room
or room-manifest entry.

## Child-workflow status

Penny's active registry records static runtime parent/provider authority for the seven ordinary
workflows—assess, decide, define, diagnose, plan, produce, and research—over the same bounded depth-one,
one-call target set. The declaration binds native request/output contracts and existing fixed phase
tool/network authority. Model visibility by
itself still grants nothing.

The active child owner implements dispatch, exact terminal consumption, parent-mediated child
gates and replies, waiting/captured-terminal recovery, and linked control/session retention. It uses
registered repair/liveness, a step backstop and a fenced inactivity lease rather than predicted
child allocations. Cancellation and changed-parent-selection fences prevent late continuation.
Immutable artifacts remain preserved. See [current child-workflow status](../state-management/state-management.md#current-child-workflow-status)
for the feature boundaries. Provider promotion/live qualification are separate: Gate 2 remains
`not_run`, not satisfied by storage tests or successful internal execution.

## Learn more

- [Design Methodology](design-methodology.md)
- [Skill Standard](skill-standard.md)
- [Orchestration](orchestration.md)
- [Testing](testing.md)
