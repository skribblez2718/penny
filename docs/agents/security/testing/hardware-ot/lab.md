# Hardware observation and fixture evidence

## Evidence contract

Use [the shared method](../method/method.md) for authorization, hypotheses and reporting. Start with authorized inspection, retained records or non-executing synthetic evidence. This guidance grants no test authority. Connection, transmission, mutation and fault experiments are not categorically excluded on owned fixtures, but require separate, explicit written approval for the exact action and effects, isolation from live devices and processes, a known baseline, synthetic data, an independent observer, and agreed effect limits, stop conditions and recovery. Live, unauthorized or uncontrolled effects, exploit reproduction and secret recovery are outside this guidance. Log ownership and exact device, board/revision, installed build/slot, lifecycle state, observer configuration, data sensitivity and date. Identify shared power, radio, safety interlocks and any path into another process or site before treating a fixture as isolated. Keep unknown scope blocked. Do not collect third-party traffic, live keys, identities or payment data.

Write expected acceptance and rejection observations before interpreting evidence. Pair a known-good record with a matched benign control or a pre-labeled rejected record and change only the factor needed for the decision. Use an independent observer: configuration provenance for eligibility, a separate state/history record for effect, or a separately labeled fixture for measurement. No valid control or independent observation means inconclusive, not denied. Stop at the lowest supported claim. Report uncovered firmware, routes, lifecycle states and measurement limits explicitly. Retain only necessary metadata or redacted synthetic observations; confirm fixture state, queue state and retained data with the recovery owner. Do not treat irreversible effects as recoverable.

## Measurement

Bind an observation to the software that produced it and the software that decoded it. Compare stock and diagnostic inventory, loaded module mapping, scheduler context, initialization changes, exact tool/firmware pairing and clock metadata before attributing a result. A debugger, substitute verifier, simulated hardware, altered startup or stale overlay can create the very path under review. Compare recorded matched healthy runs across original and diagnostic contexts with a separate build/state record. Record which fixture changes affect the decision or its observation, including altered timing, enabled interfaces and simulated peripherals. A result supports only the observed fixture configuration unless independent evidence establishes that the relevant behavior and boundary also hold on unmodified hardware. A version match proves no runtime feature; an advisory without a primary exact-build match remains a lead.

## Trace

Separate availability, capture completeness and decoded execution. Compare board routing and selected trace source with a known-build symbol map and independent execution landmarks in retained data. Tie each acquisition to the relevant startup and instrument completion marker. When timestamps, rate or source identifiers disagree, report the missing interval rather than treating a decode gap as a reset. Changing pin ownership or debug configuration limits transfer even if a trace now looks plausible.

## Leakage

For recorded synthetic evidence, separate secret-label dependence from public input, alignment and observer noise. Compare matched known-label records with a held-out context and blank or public-operation controls. Inspect clock/scheduling, front-end gain, nearby components and environment alongside the statistic. Reject claims that rely on a training set alone or an observer that changes with the label. Report the evaluated channel, sensitivity, conditions and order; detection is not key recovery, and nondetection is not a general certification.

<a id="falsifiable-experiment"></a>

## Fault

Prefer existing benign or synthetic fault-result records. Any new fault experiment requires the written approval and containment above, including isolation of power and signal effects and a verified recovery plan. Set the null to correct decision or fail-closed handling; the violation requires independent evidence of a different **security decision**, not simply a reset, a malformed output or a changed status label. Compare a stable baseline with a known reset/noise control and a separately recorded decision outcome from the same approved fixture. Keep the full trial denominator, including capture loss and aborted trials, separate from validated observations. Misordered logs or fixture-specific behavior make generalization inconclusive. Report decision evidence and its limits without induction procedures, device settings or secret analysis.
