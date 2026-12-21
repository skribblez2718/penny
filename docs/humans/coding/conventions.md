# Penny Coding Conventions

Coding conventions are shared quality and evidence rules for code-affecting work. They
make implementation claims testable and make review, diagnosis, and planning honest about
what was and was not verified.

## Core expectations

Implementation work should preserve the changed contract with appropriate tests or checks,
then run applicable lint, formatting, type, and project verification. Types and runtime
validation make data and boundary assumptions explicit; dead code and unexplained constants
make those assumptions harder to review.

## Choosing local checks

Start with the task diff, including new files, deleted paths and both sides of a
rename. Follow changed interfaces through imports, registrations, configuration
and generated outputs to consumers whose behavior could change. Check formatting
and lint on changed files, typecheck affected projects and run the tests that
exercise those contracts. A private fix may stay within one package. A shared
interface change can require integration tests across several packages.

Widen checks when you cannot establish the impact. Keep required lifecycle,
security and rebuild checks. Diagnose failures before retrying and rerun checks
whose inputs changed. Report the scope tested and any remaining gaps. Full CI
and publication checks still run at their respective boundaries.

## Task modes

- **Implementation** changes behavior and supplies appropriate evidence.
- **Review/diagnosis** evaluates existing code and evidence, identifying violations or gaps.
- **Recommendation/planning** identifies requirements and needed evidence without claiming
  proposed controls already exist.

## Test functionality the way people use it

For a feature used in Pi, start the installed `pi` in an interactive terminal and do the task as a user would. Automation can drive a pseudoterminal. Keep the normal prompts, tools, settings and approvals; check the final answer or effect. A direct model call or a passing unit test does not demonstrate that the feature works from Pi. A simulated provider can verify the terminal path offline, but live model and reasoning-level decisions need representative live sessions. For a feature outside Pi, apply the same rule to its actual entry point.

## Security is invariant-first

Every code-affecting task begins with the security baseline and then reads the guides
triggered by its trust boundaries. The key outcomes are authority enforced at the authoritative execution boundary (server-side in client/server systems),
code/data separation, bounded input and resources, secure identity/session handling,
egress and client confinement, secret and supply-chain protection, fail-closed behavior,
and evidence-backed completion.

An affected security invariant must be satisfied with evidence, block completion, or have
an explicitly approved exception with a rationale, residual risk, compensating control,
verification gap, owner, and removal condition. An agent cannot approve its own exception.

## Interfaces and selected technologies

User-facing interfaces must meet the accessibility standard. Framework and styling choices
come from the caller or the existing project; when a selected stack includes Lit or
Tailwind, use the matching agent guidance. Browser, XSS, API, session, and service-worker
security are loaded when their features are present, not because one UI framework is
universally required.

## Task-focused engineering guidance

The agent reference organizes practical advice by engineering concern: design,
construction, testing and diagnosis, refactoring, data systems, and reliability. A compact
baseline remains mandatory; concrete task facets select the relevant complete guides,
including more than one concern when needed. Agents do not need to load the entire
library for a small change.

The guides give agents decision criteria, behavior to preserve and evidence to seek.
Methods follow the actual code, workload and failure risk rather than a fixed treatment
catalog or reasoning script. They do not authorize unrelated cleanup, prescribe a
framework for every problem, or replace security and delivery evidence. Cross-cutting engineering practice
covers requirements, reversible choices, learning experiments, tools and communication.

Navigation: [agent coding index](../../agents/coding/AGENTS.md). For terms used when working with Penny on code, see the [AI coding glossary](../glossary.md#how-do-we-work-on-code-together), including the difference between running a check, getting an agent review, and having a person inspect the diff.

## Related documents

- [Accessibility](accessibility.md) — user-interface requirements.
- [Security overview](security-overview.md) — why the invariant model matters.
- Agent reference: `docs/agents/coding/conventions.md`.
