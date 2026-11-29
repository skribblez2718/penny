# Coding Conventions

## Applies when

Every code-affecting task. These conventions are language- and framework-neutral
quality obligations; apply the mandatory security route before changing, reviewing,
diagnosing, or recommending executable behavior.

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
5. Read [Security Invariants](security/security-invariants.md) and every
   task-triggered security guide. Map affected invariants to evidence, an explicit
   blocker, or an approved exception; an agent cannot self-authorize an exception.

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
- [Security Invariants](security/security-invariants.md#applies-when): MUST READ FOR every code-affecting task — start with the baseline and use its Security routes to select every triggered specialist guide.
- [Library documentation](library-docs.md) governs current upstream API lookup.
- [AI coding vocabulary](../vocabulary/coding-practice.md) distinguishes checks, reviews, coding assignments and supervision. These terms do not change the evidence or authorization requirements above.
