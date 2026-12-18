# Manual security procedure and safe example contract

## Applies when

Use this contract to write or run a reusable authorized security procedure. [Method](method.md) owns experiment design and capability claims; this page makes the interaction manually executable without making a tool, payload catalog, or product workflow normative. [Evidence capture](../evidence/evidence-capture.md) owns retained observations.

A procedure may combine or revisit steps, but its record must establish every applicable field below. A question, command fragment, payload, or claim ceiling alone is not a complete procedure.

## Procedure header

Record before execution:

1. **Property and maximum claim:** expected security decision/invariant, authoritative component, trust boundary, null and violation hypotheses, and strongest result this procedure can support.
2. **Applicability:** feature, component, operation, state, representation, version/build/configuration, environment, and explicit exclusions.
3. **Authority and effects:** sponsor/reference; target, acting identity, data, destination, time window; inspection/passive/synthetic/bounded/availability/shared-mutation/physical/radio/safety classes; rate/duration/concurrency limits; excluded effects; stop trigger; recovery owner.
4. **Inventory:** candidate versus confirmed routes/surfaces, principals, tenants, objects, prior states, configurations, artifacts/builds, downstream systems, and observers. Discovery does not expand authorization.
5. **Acquisition and identity:** how exact application/artifact/configuration/process/device/provider/protocol identity is established without trusting a banner or label alone.

## Fixture and preconditions

Define an owned, disposable fixture using synthetic identities, tenants, objects, records, files, keys, endpoints, devices, process states, or model contexts. Name the fixture owner, isolation boundary, initial state, permitted mutations, reset method, delayed/external work, and cleanup evidence.

Before the changed case:

- prove the valid workflow and observation channel work;
- establish a known entitlement/policy and authoritative pre-state;
- choose a denied, benign, nonexistent, invalid, noise, reset, or known-unobserved control that separates plausible explanations;
- preserve sessions/tokens/state required by the valid workflow without embedding reusable credentials in the procedure;
- stop if target, identity, baseline, oracle, observer, containment, or recovery becomes ambiguous.

## Ordered interaction

Write copy/paste-ready numbered steps with declared placeholders and expected output classes. Change one decision-relevant variable unless an interaction is the stated hypothesis; then define the combination and matched controls. Show the exact serialized request, file, message, frame, arguments, waveform, or artifact delivered after tool transformations.

For each case, record:

1. fixture state and identity;
2. emitted interaction and timestamp/correlation ID;
3. receiver/parser observation;
4. authorization/effective-principal observation;
5. response or output;
6. committed/downstream state from an independent observer;
7. audit/observer-health evidence;
8. cleanup and restored baseline.

Use the simplest supported tool. A GUI, client, proxy, script, API harness, packet capture, debugger, or retained artifact is replaceable; the required emitted bytes/state/observer are not.

## Permitted example forms

- **Inert executable fixture:** runs only against an owned local or explicitly supplied isolated target and fails closed otherwise.
- **Harmless synthetic interaction:** uses synthetic principals/data and an owned destination, producing a reversible, uniquely attributable effect.
- **Target-specific template:** becomes executable only after a qualified owner supplies and records the fixture implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites. A missing adapter is `blocked/not-run`.
- **Non-executing evidence procedure:** inspects retained logs, source, configuration, captures, traces, or artifacts when active reproduction is unsafe or unnecessary.
- **Blocked example:** names the missing authorization, fixture, observer, safety condition, or source without substituting a risky action.

Do not include live credentials, private or third-party endpoints, unrelated user data, destructive mutations, persistence, evasion, broad scans, uncontrolled callbacks/relays, secret recovery, or target-specific exploitation settings. A production-safe procedure defaults to inspection or passive evidence when the effect cannot be isolated.

## Safe copy/paste script shape

This stable anchor now routes to the complete fail-closed helper in two ordered companion pages:

1. Create the [fixture-safety core helper](manual-procedure-fixture-safety-core.md).
2. Create, self-check, and use the [fixture-safety launcher](manual-procedure-fixture-safety-launcher.md).

Both pages are required; do not skip the core, self-check, guard, cleanup, or interpretation requirements.

## Interpretation

Use exactly one canonical result token from [Security verification](../../assurance/security-verification.md#evidence-states-and-reporting): `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable`. Supply every reason and scope that the canonical definition requires. Separately state:

- observed signals;
- causal interpretation and competing explanations;
- capability reached: reachability, influence, control, harmless execution/mutation, effective authority, bounded impact;
- independently demonstrated consequence;
- untested variants and maximum claim.

Invalid prerequisite, expected denial, transport failure, observer loss, cancellation, and successful protected behavior are distinct outcomes. If two explanations still predict the evidence, redesign or report inconclusive.

## Restoration and handoff

Restore fixture data, sessions, credentials, grants, registrations, queues, delayed work, caches, device/process state, routing, certificates, instrumentation, and observer configuration as applicable. Verify the healthy baseline after restoration; record anything rollback did not undo.

A reportable result links the procedure record and evidence to the [finding contract](../../findings/finding-report.md), [defensive remediation](../../remediation/defensive-remediation.md), original discriminating retest, benign regression, residual gaps, and [coverage/freshness ledger](../../assurance/acceptance/coverage-and-freshness.md).

## Verification

- Header, fixture, baseline, control, ordered interaction, oracle, evidence, stop, cleanup, and claim limit are complete.
- Copy/paste material fails closed without an explicit safe fixture and exposes no reusable secret.
- The evidence distinguishes receiver, authorizer, effective principal, committed state, downstream effect, and observer health where applicable.
- Another qualified reader can reproduce or audit the bounded result without an external offensive playbook.
