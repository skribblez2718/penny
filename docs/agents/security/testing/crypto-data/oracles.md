# Interpret Cryptographic Differentials

## Differential evidence

Compare existing measurements or instrumented, synthetic verifier observations against independent expected validity labels. Hold build, representation, route and load constant; contrast valid input, ordinary rejection and an unrelated fault. Record the actual decision and its observation channel separately from response status, timing and logging. Check whether caching, queueing, normalization, input admission or a downstream consumer explains the difference. A repeatable class difference establishes only that differential under the measured conditions. It does not establish usable control, recovery, forgery, protected-state acceptance or impact.

Where a differential alone cannot settle the property, separately authorized work in an isolated, owned, disposable fixture may include known-vector oracle checks, test-key verification, or test-key cryptanalysis, including recovery-oriented checks. Use only synthetic test keys and data created for the fixture. This guidance grants no authority to test or escalate.

Before testing, use the [shared method](../method/method.md) to record the exact scope and permitted effects, including workload and duration limits, an independently established expected result, stop conditions, and who owns cleanup. Keep all effects inside the fixture. Stop at the earliest sufficient observation, or sooner if a limit is reached or isolation fails. Report what the evidence establishes for that fixture, build and configuration; it does not establish a production recovery path.

Do not use production systems, real or third-party material, or attempt uncontrolled recovery. Document the evidence and its limits without providing procedural exploit recipes or developing reusable exploits or recovery tooling.
