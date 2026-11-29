# AI coding practice vocabulary

Part of the [canonical vocabulary](../glossary.md). These terms describe ways of working, not Penny commands, registered workflows, or permission to change code. Source: the [Dictionary of AI Coding](../glossary.md#ai-coding-source); the linked Penny guidance owns local requirements.

## Collaboration and design

### Human-in-the-loop

**HITL.** A person actively shapes the work while it is in progress: answers a design question, reacts to a prototype, or redirects the agent. A final diff review or passive availability is not continuous supervision; a required approval still has its own scope and authority.

### AFK

**Away from keyboard.** A person starts or assigns work and is not actively supervising it. This says who is present, not whether the process runs in the background, which actions are authorized, or whether a human reviews the result later. If work reaches a required decision, absence is not consent. See [Bounded Work](../agents/bounded-work.md#task-contract).

### Design concept

The shared understanding of what is being built and how it should behave. A conversation, [spec](#spec), prototype or implementation can express that understanding but is not the understanding itself. If people interpret the same example differently, a written decision alone has not resolved the difference.

### Grilling

A focused design interview: ask one consequential question at a time and offer a recommendation and rationale where useful, so the human and agent can settle the design together. Use it to surface decisions that would otherwise be guessed, not as a mandatory interview before every change. See [Engineering Practice](../coding/engineering-practice.md#work-toward-a-real-outcome).

### Prototyping

Building a concrete, provisional version to answer a question discussion alone cannot settle, such as whether an API feels usable in its actual call sites. Say what the prototype tests and what it omits. A useful demonstration is not a production-qualified implementation. See [Engineering Practice](../coding/engineering-practice.md#work-toward-a-real-outcome).

## Carrying the work forward

### Spec

In coding practice, a durable description of what is being built, the constraints and settled decisions, and how to tell whether it meets the need. For work spanning sessions it may link to [tickets](#ticket); their status is not part of a required spec format. A PRD, RFC or project note may serve this purpose. The filename or shorthand does not make it Penny's typed [Define `Specification` product](workflows.md#workflow-product), confer [specification assurance](workflows.md#specification-assurance), or turn it into Plan's `Strategy`.

### Ticket

A bounded coding assignment recorded for a fresh executor: one coherent outcome, acceptance conditions, relevant sources and necessary dependencies. Aim to fit the work and verification in one session, not one file or one model call. An issue can hold a ticket; its existence or ready label does not admit dependencies or authorize dispatch. See [Bounded Work](../agents/bounded-work.md#atomicity-and-readiness).

### Home Repo

An optional repository pattern: keep shared agent guidance and skills in one place and point to separate working repositories as needed. This is not a synonym for a monorepo, Penny's state root or an implied downstream checkout. Penny's [public repository boundary](../public-repository-boundary.md) keeps operator-specific repo locations and access details out of public Penny files.

## Feedback and review

### Automated check

A program applies an explicit rule or assertion, such as a type check, test or lint rule. It should give reproducible, actionable results under controlled conditions; a flaky test is still a check, but its evidence is weaker. A pass supports only the exercised property at the tested revision. A model judgment does not become an automated check because CI calls it. See [Behavioral Tests](../coding/testing/behavior.md).

### Automated review

A model evaluates work against criteria and makes judgments, for example about whether a diff misses an edge case. Distinguish a separate reviewer with the actual diff from the author session rereading its own summary. A fresh context can reduce anchoring, but neither a second model nor a CI status proves independence or correctness. In Penny, name [verification or quality critique](artifacts-and-evidence.md#verification) when the contract distinguishes them.

### Human review

A person examines the actual diff or changed code and forms a judgment about it. Reading a summary alone, clicking an approval, and watching tests pass do not establish that the code was reviewed. The terms name different evidence and decisions, even when the same person does several of them.

### AX

**Agent experience.** How well the project lets an agent find the right instructions and code, work within its boundaries, and obtain usable feedback. Clear interfaces, targeted context pointers and check failures that identify a file and an unmet assertion improve AX. It is not a property of the model alone.

### DX

**Developer experience.** How readily a human can work in the codebase and toolchain. Clear setup, quick checks and useful errors often help both DX and AX, but a helpful IDE widget is not automatically useful to an agent that cannot read it.

## Unattended work and acceptance

### Vibe coding

Accepting an agent-produced change without inspecting the code. Tests or automated review may still run. The term names the acceptance practice, not code quality or every use of an agent.

### Software factory

A coding setup in which events such as issues, schedules or CI outcomes start agent work without a person starting each session. **Factory** is shorthand in this context. Automatic intake says nothing about human review or merge authority. Penny's [supervised delegation](../agents/bounded-work.md#execution-and-handoff) is not an unattended scheduler.

### Dark factory

A software factory whose output in a defined area receives no human code review. Unattended sessions whose diffs are then reviewed by a person are not a dark factory. Neither factory label establishes safety, permission to merge or an exception to [delivery requirements](../coding/conventions.md#verification).
