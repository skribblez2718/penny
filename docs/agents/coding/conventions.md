# Coding Conventions

## Applies when

Every code-affecting task. These conventions are language- and framework-neutral
quality obligations; apply the mandatory security route before changing, reviewing,
diagnosing, or recommending executable behavior.

## Coding philosophy

Use these practices in every language. They adapt [the Zen of Python](https://peps.python.org/pep-0020/)
for day-to-day engineering and apply DRY (Don't Repeat Yourself) to knowledge, not to matching
lines of code.

- **Give each rule one authoritative home.** Share knowledge that must change together.
  Leave similar code separate when it represents independent decisions. Derive or check
  other representations where practical without removing necessary boundary enforcement.
  See [Knowledge duplication and independence](design/modularity.md#knowledge-duplication-and-independence).
- **Make common operations easy to use correctly.** Prefer [deep modules](design/modularity.md#judge-the-readers-work):
  expose what callers need to accomplish and hide the mechanics. Keep material effects,
  costs, failures, and caller obligations explicit in the [contract](design/interfaces.md).
- **Make intent readable where it matters.** Use [meaningful names](construction/readability.md)
  and [explicit dependencies and direct control flow](construction/routines-and-state.md).
  Extract a helper when it names a real concept or protects an invariant, not to meet a line count.
- **Don't guess or silently succeed.** Distinguish expected absence, invalid input, and
  operational failure. Default or suppress an error only when the contract makes that choice
  explicit and preserves what the caller needs to know. See [Distinguish failure meanings](construction/errors-and-resources.md#distinguish-failure-meanings).
- **Prefer the simplest design that preserves the guarantees.** Add an abstraction when it
  reduces what callers need to know, localizes change, or protects an invariant. Don't add
  layers for hypothetical reuse or remove a necessary boundary for the sake of brevity.

## Requirements

1. Preserve the changed contract with appropriately scoped tests or other executable
   checks when implementing. A test must be capable of detecting a reverted behavior;
   a passing assertion without an oracle is not evidence.
2. Run applicable lint, formatting, type, and project checks before claiming an
   implementation complete. Fix the cause rather than suppressing diagnostics.
3. Model domain data, states, public boundaries, and untrusted input with named,
   machine-checkable types and runtime validation. Narrow uncertainty at boundaries;
   do not use broad assertions or suppression comments to bypass a contract.
4. Remove dead code and make meaningful constants named and documented.
5. Read [Security Invariants](../security/coding/security-invariants.md) and every
   task-triggered security guide. Map affected invariants to evidence, an explicit
   blocker, or an approved exception; an agent cannot self-authorize an exception.
6. When changing inputs to generated runtime code, rebuild the affected outputs before
   handoff. For Penny orchestration, follow the [build and handoff standard](typescript.md#generated-orchestration-builds).

## Task modes

- **Implementation:** make the requested change and produce appropriate tests/checks.
- **Review or diagnosis:** inspect available code and evidence, identify violated or
  unverified contracts, and do not claim the implementation was changed or verified.
- **Recommendation or planning:** identify applicable contracts and required evidence;
  distinguish proposed controls from present ones.

## Caller-selected UI and CSS technologies

Use the framework and styling system selected by the caller or existing project. When
that choice is Lit or Tailwind, follow their routes. For any UI, accessibility remains
mandatory and browser/XSS guidance applies when triggered. Only trusted, compiled CSS
may reach privileged CSS APIs such as `unsafeCSS()`.

## Change-aware verification

For local implementation, run the smallest set of checks that covers the changed
contract and affected consumers. Use the actual task diff against its base, including
staged and unstaged changes, new files, deletions and both ends of moves. Distinguish
unrelated work already present. Include it in the analysis if it changes the result.

Trace changes through imports, package manifests, registrations, generated outputs
and test configuration. Follow consumers transitively while their behavior or type
contract can change. Check both old and new references for a removal or rename.
Combine the applicable checks for mixed changes. A private helper may need just its
owning project and focused tests. A one-line change to a shared schema can require
multiple projects, integration tests and negative cases at the receiving boundary.

- [Documentation checks](../documentation/agents-md-standard.md#finish-an-indexed-documentation-change): MUST READ FOR changes to AGENTS.md or indexed documentation — verify routes and links even for an index reorder.

Use the owning guide and package scripts to select checks. Inspect what each script
runs before invoking it. Preserve each check's exit status and full diagnostics.
Run it directly or capture the complete output before summarizing it. A pipe to
`tail` can mask a failing command. Reuse a passing check only while its inputs
and environment remain valid. Diagnose a failure or timeout before retrying.
After a correction, rerun the failed check and any others invalidated by the change.

If impact is uncertain, widen to the enclosing suite or project. Use repository-wide
checks for repository-wide effects, impact that still cannot be bounded, or explicit
qualification requirements. Preserve required security, rebuild, integration and
[lifecycle evidence](../architecture/project-standards.md#task-completion-protocol).
CI and publication retain their full checks. Report the scope, commands, results
and unverified boundaries. A focused pass supports only the scope exercised.

## Verification

For implementation, complete the applicable checks below. Review/diagnosis assesses
available evidence and gaps; planning specifies needed evidence under [Task modes](#task-modes).
Do not claim an unrun check passed.

- [ ] The task mode and changed contract are explicit.
- [ ] Relevant tests/checks were run, or their absence and effect are reported.
- [ ] Lint, format, and type checks appropriate to the changed code were run.
- [ ] Untrusted boundaries have a validated runtime contract.
- [ ] Affected security invariants have evidence, a blocker, or an approved exception.
- [ ] No dead code, unjustified suppression, or unexplained constants were introduced.

## Subject guidance

Use the Coding routes (`docs/agents/coding/`) to select every topic triggered by the task, including combined concerns. In the flat catalog, look up this document’s backlinks: the topic notes linking to **Subject guidance** carry the individual reading rules. Read the selected guides completely. Do not load the whole library by default or substitute an optional consultation for required reading.
Subject guides supply contextual engineering choices; they do not expand action authority,
authorize unrelated cleanup, or waive the mandatory safety and evidence contracts above.

Apply their criteria to the actual code, callers, workload and failure boundary. Select
methods from that evidence rather than treating examples as an exhaustive catalog or a
prescribed reasoning sequence. Prefer a simpler sufficient approach; use current primary
documentation and measured feedback when a technology-specific assumption matters.
Preserve the required outcome and verify it, without protecting an inherited technique
merely because a guide or earlier model proposed it.

## Related guidance

- [Accessibility](accessibility.md) is mandatory for user-facing UI changes.
- [Security Invariants](../security/coding/security-invariants.md#applies-when): MUST READ FOR every code-affecting task — start with the baseline and use its Security routes to select every triggered specialist guide.
- [Library documentation](library-docs.md) governs current upstream API lookup.
- [AI coding vocabulary](../vocabulary/coding-practice.md) distinguishes checks, reviews, coding assignments and supervision. These terms do not change the evidence or authorization requirements above.
