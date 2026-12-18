# Manual Assessment for Cryptography, Data, Privacy and Ledgers

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The oracle rows are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Purpose and limits

Use this procedure to assess a named security decision with an owned, isolated fixture or already authorized retained evidence. It specializes the [shared method](../method/method.md), [manual procedure contract](../method/manual-procedure.md), and [evidence-capture contract](../evidence/evidence-capture.md); it does not replace their authorization, effect, custody, or reporting requirements.

Apply the [protocol and key companion](manual-protocol-and-key-assessment.md) when representation, negotiation, certificates, signatures, or key lifecycle affects the decision. Apply the [data, privacy, ledger, and forensic companion](manual-data-privacy-ledger-and-forensic-assessment.md) when the decision depends on embedded data, observer inference, value lifecycle, evidence custody, or consumer interpretation.

This procedure does not select algorithms, protocol parameters, libraries, network settings, ledger confirmation rules, legal interpretations, or product defaults. Before making a concrete selection, verify the exact deployed version and intended use against current primary sources: the governing specification, maintainer or vendor documentation, applicable platform documentation, and authoritative operational policy. Record the source, version or section, access date, and any unresolved conflict. A remembered recommendation, tool default, example below, or historical test result is not a selection authority.

Use only synthetic identities, data, value, and independently generated test keys. Do not recover, forge, or export another party's key or message; move real value; profile real people; submit sensitive artifacts to external services; render active content; or execute recovered material. Stop when authorization, isolation, target identity, observer health, value containment, or recovery becomes uncertain.

## Assessment record and invariant workflow

Create one record per decision. Complete these steps in order unless the record explains why a different order preserves the same invariants.

1. **State the decision.** Name the protected property, authoritative component, subject, action, object or value, lifecycle state, exact representation, intended consumer, null hypothesis, violation hypothesis, and maximum supported claim.
2. **Confirm applicability.** Bind source, artifact, executable, service, wallet, contract, ledger, protocol, provider, configuration, feature state, and version/build to the assessed instance. Record discovery/reachability separately from the experiment result; a banner or format label is not identity evidence.
3. **Record authority and effects.** Identify sponsor, target, acting synthetic identity, owned destinations, time window, permitted data and state changes, workload limits, excluded effects, stop trigger, restoration owner, and every applicable effect class from the shared method.
4. **Map the decision chain.** Trace producer → serialization → protection or proof → transport/storage → parser/verifier → authorization → consumer → committed/downstream state. Mark trust, key-custody, observer, and finality boundaries. Do not infer a later stage from an earlier acknowledgement.
5. **Prepare fixtures and labels.** Establish a valid synthetic baseline, a benign denied or unrelated control, and one changed case. Generate test keys independently of the component under test, label their purpose and lifecycle, and keep them outside production trust stores and accounts.
6. **Predeclare oracles.** For each case, record the independently established expected bytes, validity, policy decision, accounting result, consumer interpretation, or committed state. Prove each observation channel with known-observed and known-unobserved controls.
7. **Preserve actual representations.** Record exact emitted and received bytes where authorized, plus decoding, canonicalization, framing, byte order, widths, normalization, parser repairs, redirects, retries, caches, and tool transformations. Keep originals immutable and derivatives linked.
8. **Exercise the smallest sufficient comparison.** Vary one decision-relevant property unless an interaction is the hypothesis. Stop at the earliest capability stage that settles the question. Keep invalid prerequisites, transport failures, ordinary denials, and observer loss separate.
9. **Observe authority and effects independently.** Record verifier or parser result, effective principal/key role, consumer decision, authoritative pre/post state, delayed work, settlement state, and audit evidence as separate observations.
10. **Interpret and restore.** Compare observations to the predeclared oracle; document competing explanations and untested variants. Revoke fixture authority, retire test keys where required, reverse only reversible fixture state, reconcile delayed/external effects, and re-establish the healthy baseline.
11. **Handoff.** Assign all four orthogonal coverage fields, evidence references, maximum claim, finding/control owner, remediation companion, original discriminating retest, benign regression, unresolved risk, and reassessment trigger.

A response code, timing cluster, signature-verification result, wallet display, transaction identifier, parser label, scanner verdict, or matching digest can be one observation; none is the whole decision chain.

## Independent test-key and reference oracles

Test-key evidence is independent only when its expected result does not depend on the same disputed implementation, parser, configuration, cache, or generated output as the tested path. Record the oracle's owner, source, generation method, key role, format, version, and failure modes.

Use the following oracle pattern:

| Case                  | Independent label                                                                                      | Tested path                                      | Separate observation                                | Supported conclusion                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------- |
| Valid baseline        | Known test-key pair and reference vector or independently approved fixture record                      | Exact deployed parse/verify/decrypt path         | Consumer decision and authoritative state           | Behavior for this key, representation, build, and state                   |
| Benign rejection      | Wrong purpose, peer, context, lifecycle state, or ordinary invalid test record chosen before execution | Same path and configuration                      | Rejection stage plus unchanged state                | Bounded context or validity rejection                                     |
| Changed case          | One framing, field, lifecycle, observer, or ledger-state variable                                      | Same path unless route variation is the question | Independent expected bytes/policy/accounting result | Difference attributable to the exercised variable, subject to confounders |
| Oracle-health control | Known observed and known unobserved fixture events                                                     | Observation channel, not the security decision   | Expected presence and absence                       | Whether silence is interpretable                                          |

A second front end over the same library is not independent. Nor are a round trip generated and consumed by one implementation, two tools sharing a parser, a ledger explorer backed by the same node, or an application log that merely repeats the verifier's answer. Prefer published vectors from the selected specification, a separately maintained conforming implementation when appropriate, independently computed fixture accounting, authoritative policy outside the tested path, or direct committed-state inspection. Verify the reference's exact version and applicability before use. If no independent oracle exists, classify the result as inconclusive or blocked; do not invent one.

## Applicability, remediation, and retest companions

Record applicability and freshness using the [coverage ledger](../../assurance/acceptance/coverage-and-freshness.md). Include exact component/artifact/configuration/protocol/provider identity, versions, feature state, source authority and access date, supported and untested variants, evidence state, and event-driven reassessment triggers. Recheck after specification corrections, library/provider/platform releases, configuration or route changes, key migration, observer changes, ledger upgrades, finality-policy changes, contradictory evidence, or an expired exception.

A reportable correction must use the nine concerns in [Defensive remediation](../../remediation/defensive-remediation.md): root control, prevent, contain, detect, respond, compatibility, deploy, verify, and residual risk. Do not prescribe a concrete algorithm, API, parameter, library setting, protocol version, confirmation rule, or provider behavior until current primary sources and actual deployment identity support it. Link the proposal to the appropriate defensive owner and to the canonical [finding report](../../findings/finding-report.md).

The retest companion must contain:

- original case and evidence IDs, violated invariant, exact representation, fixture, key roles, observers, and maximum claim;
- corrected source/artifact/configuration identity and proof that it is active on every claimed route, worker, consumer, wallet, node, or settlement path;
- the original discriminating case, independently labeled valid baseline, benign denial, alternate relevant representation, and lifecycle boundary cases;
- independent verifier/consumer/committed-state evidence, plus delayed, rollback, finality, revocation, reconciliation, and cleanup observations where applicable;
- compatibility evidence for supported producers, consumers, versions, migrations, key overlap, and failure behavior;
- exactly one canonical [experiment-result token](../../assurance/security-verification.md#evidence-states-and-reporting): `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable`, with its required reason and scope;
- remaining variants, unsupported versions, temporary controls, exception owner/expiry, residual risk, reassessment trigger, and closure authority.

Never overwrite original evidence with a retest. A changed error, missing timing difference, blocked record, scanner pass, wallet display, or source patch is not closure without independent protected-state evidence and a successful benign regression.

## Completion check

- The record has authorization, applicability, exact identities, hypotheses, effects, fixtures, stop and restoration ownership.
- Representation, protocol state, key lifecycle, observer vantage, consumer, ledger lifecycle, and finality are explicit where applicable.
- Every conclusion has a valid baseline, discriminating control, independent oracle, healthy observer, evidence stage, confounders, and maximum claim.
- Originals and derivatives have custody; no reusable secret, real value authority, personal data, active content, or unnecessary identifier remains in the bundle.
- Concrete selections and version-sensitive meanings cite current primary sources; unresolved source or deployment identity is a blocker, not a guessed default.
- Findings name defensive and deployment owners, all nine remediation concerns, a discriminating retest, benign regression, residual risk, and reassessment trigger.
