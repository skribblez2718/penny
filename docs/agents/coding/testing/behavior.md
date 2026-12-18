# Behavioral Tests and Change Evidence

## Applies when

Designing, changing or reviewing tests, choosing verification for a code change, or establishing a safety net for poorly understood behavior.

## Give the test an oracle

Identify the observable contract: result, state transition, output, failure, ordering or lifecycle property. Assertions must distinguish the intended behavior from a plausible defect or a reverted implementation. A test that only asserts successful construction, a mocked return value or the implementation's own answer may have no useful oracle.

Test through a supported public boundary where possible. Keep fixtures small and expressive, names specific, setup readable and assertions focused on a coherent behavior. Several assertions can describe one contract; one assertion per test is not a quota. Share helpers only when they expose rather than hide the test's vocabulary.

Keep tests self-checking, deterministic, isolated and order-independent. Control clocks, randomness and external responses where appropriate. A fake should preserve the boundary contract it stands in for; do not make the fake conveniently ignore a constraint that matters in production. Test code needs the same readable structure and maintenance as other code.

## Functional acceptance starts where the user starts

For functionality used through Pi, test it by opening the installed `pi` in an actual interactive terminal (an automated PTY counts) and performing the ordinary user task. Use the usual workspace, settings, prompts, extensions, tool access and approval flow. If users invoke a skill or delegate from Pi, invoke it from that session. Do not inject a worker role, force a provider message role, remove tools, or silently substitute print mode, a direct SDK call or a reconstructed provider request. Vary only what the comparison is meant to test. For a feature normally used outside Pi, exercise its real user entry point instead.

Verify the delivered answer or resulting system state, not merely that Pi opened or a tool was called. Record the case, native session ID, outcome and material departures from normal use. Keep failures in the denominator. Unit and adapter tests still belong in the fast suite; a network-isolated terminal run with a simulated model can verify the interaction path, not live model quality, latency or cost. If the real path cannot be exercised, report functional acceptance as unverified.

## Select evidence for the changed boundary

Use focused unit tests for policy and transformations. Adapter tests check translation and failure behavior. Integration tests exercise real collaborators or seams; lifecycle tests exercise affected startup, recovery, cancellation, custody and delivery paths. Fast isolated checks shorten feedback but do not replace integration or lifecycle evidence required by the owning contract.

Choose normal, boundary, invalid-input and negative cases from the affected risks. Include resource exhaustion, failure/recovery, concurrency, compatibility, usability or performance where those properties change. Coverage reports can reveal blind spots; high coverage does not establish meaningful assertions. Test the tests by checking a relevant defect, mutation or reverted behavior would fail, without damaging unrelated work.

Prefer a failing regression test before a bug fix when the failure can be reproduced. Test-driven development is one useful feedback method, not a required sequence for every task. Do not write speculative production behavior merely to anticipate future tests.

## Evaluate tools against independent cases

When comparing scanners, analyzers or test agents, establish expected facts independently
of the tools being evaluated. Use representative application-derived or synthetic cases with
known vulnerable and non-vulnerable variants, including counterexamples to plausible false
positives. Keep evaluation cases separate from tuning examples; record any prior exposure
or adaptation. Two tools agreeing is not an independent oracle when they share assumptions
or simply repeat the same reported finding. Manual, static and dynamic evidence answer
different questions and can corroborate one another without any one being exhaustive.

Separate reachability from detection. For example, if one evaluator reaches an authenticated
workflow but misses a known defect while another never reaches it, two clean reports represent
different failures. Record which routes, identities and states were exercised, detection on
reached cases, misses across the intended case set and false positives on safe variants.
Include denominators and case selection; a score on a small or tuned sample does not establish
broad capability. A valid benign control also helps distinguish a genuine finding from a
parser error, login response or generic warning applied to every input.

Comparative claims need tool/version, configuration, workload, date, environment and oracle
provenance. Old scores, prices and claimed unsupported vulnerability classes are not present
rankings or permanent capability limits. A negative result covers only the exercised inputs,
identities, states, routes and observation channels. Select security-specific evidence under
[Security Verification](../../security/coding/security-verification.md), within explicit authorization
and the applicable containment and resource controls; a benchmark is not permission for live
target testing or acquisition of infrastructure.

## Weak tests and structural change

When current behavior is unclear, characterize it before risky movement. Capture externally visible behavior, including meaningful failure and state effects. A characterization may reveal a bug; preserve it for structural comparison and isolate any intended fix rather than silently blessing the bug as the desired contract.

Separate changes to expected behavior from changes to test structure. Tests can legitimately be renamed, deduplicated, moved or lifted to a stable interface during behavior-preserving refactoring. Do not delete a failing oracle or weaken assertions to conceal a regression. If a test depended on an irrelevant private detail, replace it with equivalent behavioral coverage and explain the relationship.

Missing tests are a risk, not permission for a broad rewrite. Narrow the change, add an appropriate observation or create a test seam before larger surgery. Manual checks can provide bounded evidence when automation is unavailable, but must not be described as executable regression coverage.

## Run and report honestly

Run the checks applicable to the changed contracts. Investigate flaky, ignored or skipped tests instead of counting them as passes. Keep expensive environment-dependent checks distinguishable from fast feedback, without silently skipping an applicable delivery gate. A configured command, test source or reviewer agreement is not an observed execution.

Distinguish an [automated check](../../vocabulary/coding-practice.md#automated-check) from [automated review](../../vocabulary/coding-practice.md#automated-review), even inside the same CI job. Report the property the check exercised and the exact change the reviewer saw. Neither says a person examined the diff; report [human review](../../vocabulary/coding-practice.md#human-review) separately when it occurred or is required.

Report exact commands, results, failures and boundaries not exercised. Distinguish a fixture's engine conformance from live-provider behavior and deployment qualification. See [Coding Conventions](../conventions.md) for task modes and required evidence and [Project Standards](../../architecture/project-standards.md#task-completion-protocol) for completion gates.

## Sources and scope

Historical benchmark-design framing: Dafydd Stuttard and Marcus Pinto, _The Web Application
Hacker's Handbook_, second edition (2011). Historical study outcomes are not current comparisons.
The [OWASP WSTG v4.2 foreword](https://owasp.org/www-project-web-security-testing-guide/v42/)
provides methodological context on tool limits and application-specific testing, not measured
current scanner performance. Independent-case and held-out comparison design above is
engineering guidance, not a claim that a particular benchmark has been validated.
