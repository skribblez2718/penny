# Discriminating identity and workflow comparisons

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants.

## Registration policy at creation

**Decision/H0/H1.** The server creation/verification gate must enforce the independently specified credential and verification policy. Null: policy-violating input cannot create a usable account or bypass required proof. Violation: the same route accepts it and independently observed creation/authority contradicts policy. Identity normalization is not this decision.

**Comparison/oracle.** Compare a compliant synthetic registration, an independently invalid control and one credential-policy or verification change. Hold canonical identity semantics, route and prior account state fixed; use separate owned records to avoid uniqueness interference. Correlate validation branch, committed account row and fresh-session protected access. Intended policy exceptions are benign; frontend-only rejection, duplicate-account errors and stale verification can hide acceptance.

**Limit/proof.** Inspect first; only reversible owned creation under approved notification limits. Retire accounts, proofs and notifications. Report creation, verification and access separately; a displayed policy does not establish enforcement.

## Work per accepted credential input

**Decision/H0/H1.** Credential parsing/hashing and registration admission must keep per-input work within owner-defined limits, independently of attempt counts. Null: each accepted representation consumes permitted work; violation: a finite allowed input crosses the declared cost envelope.

**Comparison/oracle.** Inspect active length/algorithm/cost settings and cancellation first. In a separately owner-approved disposable worker compare small compliant, benign same-size and predeclared within-fixture boundary inputs, holding logical operation count constant. Independently account for CPU, memory, allocations, duration and downstream jobs; trace accepted bytes and actual hashing work. Legitimate cost settings are benign; cold initialization, retries or observer overhead may mimic growth. Do not infer work from a limiter response.

**Limit/proof.** No production stress or assumed safe length. Use owner-supplied input/cost limits, cancellation and recovery; stop on drift, terminate owned work, discard credentials and verify idle worker/queue state. Report measured range only.

## Passive proof consumers

**Decision/H0/H1.** A preview/scanner fetch must neither approve protected state nor consume a one-use capability so that its legitimate owner is denied, unless that is the specified policy. These are two independent violations.

**Comparison/oracle.** Seed matched fresh owned links: one untouched, one passively fetched, plus a valid intentional-redemption control. Record fetch identity, token fingerprint, consumption state and protected approval independently. Then compare legitimate redemption of fetched and matched unconsumed links, with independent principal/committed state. Intended previews are benign; link rewriting, expiration, mail delay or a previously consumed link can mimic denial.

**Limit/proof.** Separate approval for sink-mail and fetch simulation; never scan other users’ links. Retire all links/messages and cancel delayed previews. Consumption alone is not approval; approval absence does not exclude denied legitimate use.

## Concurrent secret generation

**Decision/H0/H1.** Secret issuance must preserve context and unpredictability when generation overlaps. Null: concurrency grants no prediction or cross-context substitution capability. Violation requires a predicted or substituted owned artifact to be accepted with forbidden authority, not merely equal outputs.

**Comparison/oracle.** Inspect generator/state wiring. Compare serial issuance, an inert timing control and separately approved bounded overlap in two synthetic contexts. Independently trace issuer/worker, generation order, artifact fingerprints and verifier-selected principal/action. Concurrency establishes overlap, issuer-state attribution and cross-context substitution separately. A prediction claim additionally requires [held-out prediction](#held-out-prediction-and-independent-acceptance), with precommitment before revelation. With test keys/state only, compare a predicted candidate against independently labeled valid/invalid candidates and then the harmless fixture authority decision. Legitimate idempotent reuse is benign; duplicate delivery, caching or client retries may manufacture matching values.

**Limit/proof.** No live guessing, key recovery or flooding. Use actual operator concurrency/effect limits; stop at the attributable decision, retire generated branches and verify delayed jobs. A correlation is a lead, not accepted prediction or account takeover.

## Recursive callback work

**Decision/H0/H1.** Callback rendering/scheduling must charge recursive work to the initiating operation. Null: bounded input cannot cause work outside the agreed envelope. Violation: a finite changed fixture causes independently counted excess events/tasks.

**Comparison/oracle.** Inspect callback consumer and scheduling graph first. In a separately owner-approved disposable renderer compare an ordinary callback, inert markup and one predeclared recursive-scheduling change with input/event/work bounds. Correlate initiating ID, queued descendants, task/event counts, CPU/time and independent completion/cancellation records. Intended finite retries are benign; duplicate instrumentation and unrelated queued tasks can mimic recursion.

**Limit/proof.** No shared-system work amplification. Owner-defined input/work limits, cancellation and recovery are prerequisites; absent approval this component stays deferred, not incorporated by a sink label. Cancel descendants, restore handlers and verify empty queues. Rendered markup alone establishes no scheduling cost.

## RelayState transaction binding

**Decision/H0/H1.** Federation continuation must bind returned state to the initiating transaction independently of safe URL/rendering handling. Null: wrong or stale transaction state cannot continue another workflow. Violation: it selects another owned continuation or principal.

**Comparison/oracle.** Use two synthetic pending transactions and a valid completed flow; compare correct, wrong and retired state while holding issuer, signed assertion and destination fixed. Observe pending-store lookup, verified object, chosen continuation and resulting resource identity independently. Approved unsolicited profiles are benign; simultaneous-flow bookkeeping and redirect following can misattribute continuation.

**Limit/proof.** Inspect first; separately authorize reversible lab federation. Retire transactions, replay caches and sessions. Sink safety does not prove binding; signature presence does not prove consumed-node identity. For flow/context and signed-node controls also use [SAML binding](identity-workflows.md#saml-verified-meaning-and-usable-identity).

## Held-out prediction and independent acceptance

**Decision/H0/H1.** Generators and verifiers must prevent public observations from predicting forbidden secret authority. Null: precommitted predictions obtain no forbidden fixture capability. Violation: a prediction recorded before revelation matches a held-out artifact and is independently accepted with unintended fixture authority.

**Comparison/oracle.** Inspect active generator/state wiring. In a separately approved fixture freeze public observations and record a prediction before revealing a held-out generated artifact. Compare a valid intended artifact, a wrong/inert prediction and the predicted artifact under matched identity/purpose/expiry. Preserve generator configuration, prediction chronology and issuance lineage. An independent verifier and protected-resource observer must settle acceptance and effective identity; matching bytes alone is insufficient. Repeatability needs separate fixture runs, not live guessing. Known deterministic public labels, leaked harness state or a verifier accepting every value are benign or invalid alternatives, not forbidden prediction.

**Limit/proof.** Test keys/state and owned synthetic identities only. Remembered-device prediction is distinct from caller-supplied network trust; retain both comparisons. No live guessing or production-key recovery. Stop on real secrets, observer/baseline or containment loss; erase prediction artifacts/test keys, retire grants and verify delayed cleanup. Claim only demonstrated prediction and separately observed authority in the recorded fixture, not production applicability.
