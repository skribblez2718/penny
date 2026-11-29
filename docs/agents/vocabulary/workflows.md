# Workflow and review vocabulary

Part of the [canonical vocabulary](../glossary.md). Use this context to distinguish the **definition of work**, **an execution of it**, and **its result**. [State integration](../state-management/orchestration-integration.md#responsibilities) identifies the owners.

## Workflow definitions

### Pi skill

In general AI coding, a **skill** is a package of task-specific instructions and supporting resources that a compatible harness can load on demand. **Pi skill** names Pi's implementation of that resource, commonly a directory with `SKILL.md`. Discovery makes instructions available; it does not establish a Penny executable registration. See the installed `docs/skills.md` via [Pi Platform](../pi-platform.md#topic-map).

### Engine-backed skill

A reusable Penny workflow implemented on the shared engine. The **skill package** contains the discoverable manifest, Domain Guidance and resources; the **skill tool** invokes registrations with skill ingress. Use _skill_ unqualified only when the context is clear. Hiding a package from model discovery does not grant or revoke host execution authority. [Skill overview](../skills/overview.md) · [skill tool modes](../capabilities/skill-tool/skill-tool.md)

### Playbook

A TypeScript state machine implementing `PlaybookCore`. It defines domain states, proposes directives and terminal candidates, and handles domain bookkeeping. It is not its manifest, registration, execution or completion authority. [State machine interface](../state-management/state-machine-reference.md#core-interface)

### Playbook registration

The executable declaration in `PLAYBOOK_REGISTRY`: binds construction, ingress, phase contracts and completion policy. **Agent catalog** names roles; **playbook registry** admits workflows. A discovered package alone is not a registration. [Registry](../../../apps/orchestration/src/playbooks/registry.ts) · [engine rules](../orchestration/overview.md#rules)

### Orchestration engine

The shared runtime in `@penny/orchestration` that validates results, applies registered routes and controls, persists transitions, handles recovery and admits positive terminals. `OrchestrationService` composes components; the **runner** drives directives; a **worker** carries out a bounded assignment. These are related responsibilities, not aliases for the engine. [Component map](../orchestration/overview.md#components)

## Execution and control

### Run

One durable execution of a playbook, keyed by `run_id`. A [Pi session](runtime-and-guidance.md#session) is a conversation or worker context. A single run can span multiple worker sessions and survive a restart; a fresh chat does not purge its control state. [State data](../state-management/state-machine-reference.md#state-data) · [session reset](../capabilities/progress-heartbeats/index.md#session-reset-semantics)

### State

A named position in a playbook (`state_id` on the wire; `stateId` can be an internal TypeScript spelling, not an input alias). A **state visit** is an occurrence of that state in a run. A **phase** assigns work under a particular contract; not every state is a worker phase. Research sealing and rendering are host-only. [State machine](../state-management/state-machine-reference.md) · [wire names](../skills/skill-md-format.md#names-at-each-boundary)

### Directive

A closed instruction issued through the engine, such as a request for a worker, a child workflow or an `await_user` boundary. A directive selects permitted work; its existence is not evidence that the work was performed. [Integration](../state-management/orchestration-integration.md)

### Checkpoint

Durable control state for continuation: current state, pending work, compact values and selected artifact references. `RunContext` is the run-state representation; the **checkpointer** is the component that persists it. Neither is an artifact store, chat summary or memory drawer. A chain checkpoint is owned by the composition layer, not a replacement for a run checkpoint. [State data and recovery](../state-management/state-machine-reference.md#state-data) · [chain checkpoints](../capabilities/skill-tool/skill-tool.md#handoff-contract)

### Clarification gate

A pending request for information needed to continue. `await_user` is a directive, not a terminal failure or a grant of permission. A planned **approval gate** can use the same directive but has its own decision and authority contract. [Clarification escalation](../capabilities/unknown-state/unknown-state.md)

### Completion gate

The engine's final admission check for a **positive terminal**. It checks the registered conditions for the exact run and selected product, including required visits and receipts. A worker saying “done” is not an admitted result. A completed _workflow_ may honestly produce a blocked strategy or an inconclusive diagnosis. [Completion and terminal rules](../orchestration/overview.md#rules) · [skill contract distinctions](../../humans/skills/overview.md#reading-a-skill-contract)

### Repair

Work to correct a specific failure. **Routing repair** addresses malformed routing output; **semantic repair** addresses a defect in the work under the registered feedback route. **Recovery** resumes from retained state and exact operands after interruption. It does not reconstruct missing content or rewrite an adverse judgment. [State routing and recovery](../state-management/state-machine-reference.md#typical-routing) · [resilience](../skills/resilience.md)

### Child-workflow call

A parent run invoking another registered workflow under its child-call policy. A new **child-call reservation** records the exact linkage and creates an **unstarted** child run. Reservation is not dispatch; it is not the **writer reservation** taken to check a data version and delete eligible retained cohorts. A child terminal does not admit the parent. [Child-call storage boundary](../orchestration/overview.md#child-call-storage-boundary)

### Registered asynchronous host operation

Journaled work delegated by the runner to `HostOperationRuntimeOwner` under a registration-bound adapter and policy. Not every action performed by host code is such a **host operation**: a short deterministic host continuation and a child workflow use different paths. A lease coordinates ownership; it does not grant permission for the external effect. [Host-operation decision](../architecture/host-operations.md#authority-and-execution-boundary)

### Inactivity lease

A bounded interval renewed by eligible, trusted activity. It detects a stall, not elapsed productive work. A UI **progress event** reports what was observed; a displayed heartbeat is neither renewal nor proof of completion. A fenced backend lease addresses a different problem: which owner may use a shared backend. [Worker liveness](../capabilities/progress-heartbeats/index.md) · [backend authority](../architecture/host-operations.md#state-root-global-backend-authority)

### Workflow composition

**Parallel** runs independent branches; a **chain** forwards the prior terminal artifact ID to the next step; **fan-in** supplies multiple exact predecessors to a consumer. **Resume** continues a persisted chain from verified state. Forwarding bytes does not waive the consumer's type or assurance requirements. [`skill` modes](../architecture/skill-tool-modes.md) · [direct catalog invocation modes](../agents/invocation.md#modes)

### Loop

A repeated action or evaluation, not a synonym for an engine-backed skill. Pi can make several tool calls within one worker assignment (the **L1 loop**); the engine can send work back for review or repair across assignments. In architecture discussions an **atom** is a conceptual responsibility and an **arrangement** combines atoms. The `Decide` atom means model judgment; the Decide skill is a registered workflow with a `Decision` product. The conceptual loop is not a required sequence of engine states. [Loop classes](../skills/loops.md#the-seven-loop-classes) · [atomic components](../architecture/atomic-loop-components.md#what-qualifies-as-an-atom)

## Products and downstream use

### Workflow product

The semantic result selected by a workflow. Use the product's actual name, not the verb of the skill. A **draft**, reviewed product, reader-facing **render**, product **envelope**, and host **receipt** can all be separate artifacts. The [identity map](../../../apps/orchestration/src/skill-contracts/product-identities.ts) owns storage schema identities. The [registry](../../../apps/orchestration/src/playbooks/registry.ts) binds executable contracts; the package links below describe each caller interface:

| Skill                                             | Preferred product name | Distinguishing meaning                                                                                                         |
| ------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [Assess](../../../.pi/skills/assess/SKILL.md)     | `Assessment`           | Judgment of a supplied target against criteria; not approval to act.                                                           |
| [Decide](../../../.pi/skills/decide/SKILL.md)     | `Decision`             | Selection, ranking or other admitted outcome; a valid decision can be unresolved.                                              |
| [Define](../../../.pi/skills/define/SKILL.md)     | `Specification`        | Defines what is required, excluded and uncertain. Completion is distinct from readiness for planning.                          |
| [Diagnose](../../../.pi/skills/diagnose/SKILL.md) | `Diagnosis`            | A causal assessment; inconclusive findings differ from inability to verify the assessment.                                     |
| [Plan](../../../.pi/skills/plan/SKILL.md)         | `Strategy`             | Outcomes, dependencies and contingencies. Not a task graph, execution approval or proof that the goal was met.                 |
| [Produce](../../../.pi/skills/produce/SKILL.md)   | `ProducedArtifact`     | Reviewed content and its disposition. Not evidence that a file was written or the content executed.                            |
| [Research](../../../.pi/skills/research/SKILL.md) | `GroundedSynthesis`    | Host-sealed semantic core. `ResearchSemanticDraft` is the prior draft; the rendered report is not the native terminal product. |

### Work breakdown

Dependency-aware work packages and executable leaves derived from a strategy or specification. Tabitha's role, not a `taskify` skill or an alternative name for Plan's `Strategy`. A task being ready is not authorization to execute it. [Bounded work](../agents/bounded-work.md#atomicity-and-readiness)

### Specification assurance

The consumer's required basis for accepting a Specification. `reviewed_definition` verifies the required producer completion/review lineage; `semantic_only` checks canonical semantic bytes without that assurance. A Specification supplied only as nonbinding context does not satisfy a native input or acquire reviewed-definition assurance. [Active skill interfaces](../skills/active-domain-skills.md#plan)
