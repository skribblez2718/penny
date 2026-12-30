# Deriving and reporting an authorized security test

## Applies when

Use this method before probing, fuzzing, instrumenting, relaying, faulting, or otherwise testing a system for a security property. Domain pages add the relevant decision points, confounders, and safe evidence classes. The [security verification baseline](../../assurance/security-verification.md) owns evidence states and controlled experiments; this method owns the pre-execution authorization record, experiment design, effect limits, capability claims and PoC record. [Manual procedure](manual-procedure.md) owns reusable ordered interactions and safe examples; [evidence capture](../evidence/evidence-capture.md) owns retained observations; [coverage and freshness](../../assurance/coverage/coverage-and-freshness.md) owns the closeout ledger. [Authorized testing](../../governance/authorized-testing.md) owns engagement sponsorship and finding-to-fix handling; neither page grants permission.

This page is assessment guidance, not remediation guidance and not a payload catalog. It preserves the adversarial question and enough experimental structure to prove or refute it safely.

Read [classification and proof](classification-and-proof.md) when interpreting leads, weakness patterns, specific vulnerabilities or gadgets. Its confirmation gate connects the falsifiable experiment below to true-positive findings and keeps incomplete chains and human-testing dispositions separate.

## Establish authority and effect limits

Before activity, record the authorized target, acting identity, data, destination, time window, rate or repetition limits, permitted state changes, excluded effects, stop trigger, and recovery owner. Reading a technique does not authorize running it. Discovery of an adjacent host, tenant, account, route, device, or downstream service does not expand scope.

Record every applicable observation/effect class; these classes overlap:

| Class                               | Typical evidence                                                                                                  | Additional condition                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Inspection                          | Source, configuration, artifact, policy, prior trace                                                              | Authorized read access and known artifact identity                          |
| Passive observation                 | Existing traffic, logs, state, timing, or hardware trace                                                          | Authorized observation point and privacy limits                             |
| Synthetic action                    | One request, login, file, message, tool call, transaction, or device input                                        | Owned fixture and known baseline                                            |
| Bounded experiment                  | Small representation sweep, ordered workflow, retry, concurrency, instrumentation, protocol relay, or fault sweep | Explicit dimensions, rate/duration bounds, isolation, and stop trigger      |
| Availability- or actuator-affecting | Load, crash-prone input, power/clock disturbance, radio transmission, or physical process interaction             | Written owner acceptance, suitable lab or maintenance window, recovery plan |
| Shared-state mutation               | Write, delete, privilege change, message, payment, update, or deployment                                          | Exact records and effects authorized; pre-state and restoration evidence    |

Use the least intrusive sufficient observation and satisfy the additional conditions for **all** applicable classes. A synthetic request that writes shared state and risks availability must meet all three conditions. Production, shared, third-party, or safety-critical environments may force inspection or passive evidence even when a disposable fixture permits a stronger experiment.

## Write the experiment before running it

For each material property, record:

1. **Goal and property.** What must hold, for which subject, action, object, state, route, or representation?
2. **Decision point and trust boundary.** Which component actually parses, authorizes, executes, stores, routes, or commits the result, and which lower-trust input crosses into which authority?
3. **Null hypothesis.** What observable outcome is expected if the property holds?
4. **Violation hypothesis.** What observable outcome would falsify it?
5. **Benign alternative.** What legitimate behavior could produce the same visible signal?
6. **Measurement failure.** How could routing, instrumentation, stale state, parsing, caching, timing, or observer failure create the signal or hide it?
7. **Prerequisites.** Identity, tenant, object, prior state, token, route, build, configuration, representation, and observation channel.
8. **Comparison.** Valid baseline, benign or negative control, changed variable, and interaction cases when the property depends on more than one variable.
9. **Oracle.** An independently established expected result or committed state, not a scanner label, model statement, response-length threshold, or the implementation's own assertion.
10. **Interpretation and limits.** Expected result per hypothesis, safe escalation point, stop/cleanup conditions, recovery plan and owner, important untested variants, and the strongest claim each outcome can support.

If two plausible explanations predict the same observation, redesign the experiment. If a required baseline or oracle is unavailable, report the check as blocked or inconclusive rather than interpreting noise.

## Separate capability claims

Do not jump from a lead to impact. Establish only the stages the evidence reaches:

1. **Reachability** — the selected input, identity, route, protocol, file, signal, or state reached the intended boundary.
2. **Influence** — an attacker-controlled variable changed the boundary's input or decision-relevant state.
3. **Control** — the variable altered parser structure, interpreter behavior, authorization, object selection, execution flow, or committed business state as hypothesized.
4. **Benign execution or mutation** — an owned/disposable fixture produced a harmless, uniquely attributable effect.
5. **Effective authority** — the effect ran as an independently identified principal or capability set.
6. **Bounded impact** — synthetic data and controlled destinations demonstrate the supported confidentiality, integrity, availability, value, or propagation consequence.

A marker commonly proves reachability. Reflection does not prove browser execution; file inclusion does not prove code execution; a crash does not prove memory corruption; corruption does not prove instruction control; a tool-call request does not prove dispatch; a dispatched action does not prove committed state; and committed fixture state does not establish another tenant or deployment.

Stop at the earliest stage that settles the assigned property. A later stage requires its own authorization, safety conditions, and oracle.

## Use controlled offensive methods safely

The method is selected by environment and effect, not rejected merely because it is offensive:

- **Instrumentation and modified clients.** On an owned test build/device, observe or alter one function, message, certificate decision, or local gate. Record root/jailbreak, repackaging, debug flags, injected libraries, changed signing identity, and any behavior those modifications make nonrepresentative. Instrumentation can establish code-path behavior; it does not establish that an unmodified production client exposes the same path.
- **Relay, coercion, and delegated identity.** In a closed lab, use synthetic principals and services to determine whether authentication can be redirected and what the receiving service authorizes. Record the initiating identity, accepting service, binding/integrity properties, resulting identity, permitted operation, and audit evidence. Do not capture, retain, or replay another person's credential or session.
- **Native exploitability.** Use a disposable instrumented build to distinguish a reproducible defect, controlled data influence, read/write primitive, control-flow influence, mitigation effect, and benign execution. Do not turn a production crash into a larger probe or build persistence.
- **Cryptographic oracles.** Use test keys and known plaintext/ciphertext fixtures. Measure independently labeled valid and invalid classes under matched conditions. Do not recover or forge another party's key, token, or message.
- **AI canaries and sandboxed effects.** Use synthetic instructions, documents, memories, tool outputs, and destinations. Compare model text, host policy, dispatched call, effective identity, and committed effect separately. Do not extract another tenant's prompt or data.
- **Hardware fault, trace, side-channel, and radio work.** Use owned development hardware, synthetic secrets, repeatable triggers, bounded parameter ranges, and isolated power/radio/process effects. Separate reset/noise from a security-decision fault. Live OT and shared spectrum require their owners' explicit conditions.
- **Protocol pivot, tunnel, and post-auth tests.** Use a closed topology and owned endpoints to test path and authority. Do not follow newly discovered routes or destinations outside the recorded graph.

Operational details that mainly enable uncontrolled exploitation, persistence, destructive effects, credential theft, evasion, or third-party access are omitted. Their transferable preconditions, decision points, safe observations, and claim boundaries still belong in the domain guidance.

## Preserve the actual experiment

Inspect the serialized request, file, message, frame, model context, tool arguments, hardware waveform, or executable artifact that the target received. Record automatic encoding, normalization, redirects, retries, recovery macros, parser/reserializer changes, session refreshes, concurrency, caches, backend selection, and observer-induced changes.

Keep every case associated with its identity, state, input, output, exceptions, and committed effects. Distinguish target rejection from invalid prerequisites, transport failure, challenge, extraction failure, observer loss, and cancellation. Re-establish baselines when routing, state, build, configuration, or instrumentation changes.

Automation may generate and execute candidate cases, but candidate spaces come from the hypothesized grammar, state transition, or authority boundary—not a tool menu. Record dimensions, sampled ranges, omitted combinations, actual serialized cases, deduplication, request cost, and stopped cases. A completed scan is not a coverage oracle.

## Production-safe PoC record

A reportable PoC contains:

- authorization reference and all applicable observation/effect classes;
- exact component or artifact, environment, version, configuration, route, and date;
- synthetic principal, tenant, object, record, key, device, service, or contract ownership;
- minimized original input or request, valid baseline, and benign counterexample;
- pre-state, emitted interaction, original response or artifact, independent effect, and post-state;
- separate reachability, influence, control, execution/mutation, authority, and impact evidence;
- confounders, alternative explanations, failed or blocked cases, and observation limits;
- rate, duration, concurrency, side-effect, destination, and stop limits;
- cleanup/restoration result, including delayed work that rollback would not undo;
- reproduction result and exact conditions under which it did or did not reproduce;
- redaction and retention statement confirming no reusable credential, third-party data, or unnecessary captured content is included;
- maximum supported claim and explicitly untested variants.

Prefer a deterministic harmless effect attributable only to the hypothesis: a synthetic record field, fixture-local file containing a random marker, test-account permission result, controlled callback, instrumented branch trace, sanitizer report, test-key verification result, or owned-device state. Do not use real secrets or unrelated user data merely to make impact look stronger.

## External techniques

External techniques are candidate questions, not evidence about the assessed system or permission to act. Derive the local experiment and verify material version-sensitive claims independently.

<a id="practice-evidence-quality"></a>

## Verify the evidence design before classifying a result

Bind each proposed claim to an authoritative decision and an independently labeled
case. For threat models, reconcile flows and trust boundaries with the deployed
inventory; an edge in a diagram is a hypothesis, not a reachable path. For a proof,
check the expanded statement and trusted assumptions against the requirement
before comparing independent checker results. Agreement among tools that inherit
one model or parser is not independent evidence.

When reading test reports, compare a known valid case, a benign denied case and a
case with a known unobserved decision. Record which identity, representation,
operation and state each result actually reached. Compare the report against an
independent decision or post-state record. Count unsupported, skipped, timed-out,
and observer-failed cases separately from completed cases. Coverage edges or
corpus size can grow without exercising the semantic decisions that matter;
duplicate failures can obscure different causes. Compare like-for-like denominators
and retain missing external state when interpreting restored fixtures.

## Evidence states and reporting

Use the baseline’s [evidence states and reporting](../../assurance/security-verification.md#evidence-states-and-reporting); a failed prerequisite is not a completed negative test.

Report observed signals, causal interpretation, independently demonstrated authority/impact, and plausible untested chains separately. Include the next discriminating check and any additional authorization it would require. Use the canonical [finding report](../../findings/finding-report.md) for a reportable result, then route remediation and regression ownership to the applicable defensive guide only after the assessment evidence is stated completely.

## Verification

- Authorization, all applicable effect classes, hypotheses, comparison, oracle, and stop conditions existed before activity.
- Evidence supports each claimed capability stage independently.
- The PoC record is minimized, reproducible, redacted, and includes cleanup and claim limits.
- Domain guidance retains safe adversarial utility without importing deployable exploitation procedures.

## Reconcile applicability before testing

An advisory, a catalog entry, evidence of exploitation elsewhere and exposure in the assessed build are different claims. Bind the installed artifact to a package or build identity, platform and enabled component. Compare the affected-range statement with vendor patch or backport records. Record the authority, date and filters for each catalog; resolve aliases before counting issues. A banner or catalog miss cannot settle applicability, and a public demonstration is not a reason to run it. Keep an unresolved match separate from a verified exclusion.
