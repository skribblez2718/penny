# Security finding and assessment report

## Applies when

Use this contract to record an authorized security assessment or a finding that may enter remediation. [Authorized testing](../governance/authorized-testing.md) owns engagement authorization and coordination; [the shared method](../testing/method/method.md) owns the experiment; [evidence capture](../testing/evidence/evidence-capture.md) owns retained observations. A scanner alert, advisory match, anomaly, or unverified hypothesis is not yet a finding.

## Report envelope

Record this material before the finding body. Keep unknown values explicit rather than omitting fields that affect interpretation.

- **Report identity:** report ID, **report title**, revision, author/reviewer, creation date, handling classification, intended audience, and superseded revision. The report title names the engagement or assessment and may contain several findings; it is not a finding title.
- **Engagement authority:** sponsor and authorization reference; in-scope targets, identities, data, actions, destinations, time window, effect classes, limits, exclusions, stop conditions, and recovery owner.
- **Environment and coverage:** application/service, environment, route, artifact/build/configuration versions, assessment dates, methods used, operations and variants exercised, blocked/not-run areas, and discovery limits. Link the [coverage ledger](../assurance/acceptance/coverage-and-freshness.md).
- **Finding identity:** stable ID, canonical **weakness-based finding title** from section 3, evidence state, status, first/last observed dates, affected assets/routes/versions, root-cause group, duplicates, dependencies, and related findings. The evidence state must be one exact canonical token owned by [Security verification](../assurance/security-verification.md#evidence-states-and-reporting); lifecycle values such as `confirmed` belong only in status. A multi-finding report repeats this identity per finding without changing the report title.
- **Disposition:** technical owner, remediation owner, target date or policy basis, prioritization decision, exception authority/rationale/expiry, and current residual risk.
- **Evidence custody:** evidence references, acquisition times, observer identities, hashes where useful, redactions, retention/access limits, and the separate production-safe PoC record.

CVSS communicates technical severity under stated conditions. Record business priority, deadline, exposure, asset importance, regulatory obligations, and exception decisions separately.

## Finding body — required order

Use the eight sections below in this order. Nested subheadings are allowed; moving material to the envelope or an attachment must not make a required section empty.

### 1. Related CWEs

List each current CWE identifier and name, its relationship (`primary`, `contributing`, or `related`), and the application evidence supporting that relationship. Name one primary CWE only when root-cause evidence supports it. If no mapping is supportable, say so and name the missing evidence. Follow [CWE selection](cwe-selection.md); do not infer CWE from a title, scanner label, CVSS metric, impact, or payload.

### 2. CVSS v4.0 score, vector, metric evidence, and calculator

Provide, together:

- one numeric score and its `CVSS-B`, `CVSS-BT`, `CVSS-BE`, or `CVSS-BTE` nomenclature;
- the complete `CVSS:4.0/...` vector;
- a metric-by-metric rationale tied to application evidence for every Base metric and every selected non-default Threat, Environmental, Modified, or Supplemental metric;
- the direct FIRST calculator link whose fragment decodes to that exact vector; and
- the scoring date, scorer/reviewer, evidence limits, and source access date.

Use [CVSS v4.0](cvss-v4.md). Vector, score, nomenclature, rationale, and calculator state must agree. Keep business risk and priority outside this section.

### 3. Weakness-based title

Use `<weakness> (<exploit manifestation>)`, for example `Missing object authorization (cross-account record update)`. Lead with the demonstrated root weakness, not a tool, payload, severity, CVE, generic impact, or attacker adjective. Do not claim a later capability stage than the evidence demonstrates.

### 4. Application-specific description

Write for a reader who knows the application but not the experiment. State:

- the expected protection and authoritative decision;
- actor, object, route, state, representation, environment, and affected versions;
- actual behavior versus expected behavior and the conditions required;
- the observed consequence and why it matters in this application;
- the maximum supported claim, untested variants, alternative explanations resolved or remaining, and relevant exclusions.

Explain technical names when first used. Do not make the reader assemble the conclusion from raw logs or attachments.

### 5. Ordered reproduction or safe logging script

Provide one copy/paste-ready ordered block, or a non-executing evidence procedure when active reproduction is unsafe. It must declare prerequisites, placeholders, synthetic identities/data, fixture ownership, exact target and observer, valid baseline, changed case, control, expected observations, evidence references, cleanup, stop conditions, and claim limit.

Default executable material to an inert local fixture, sandbox, or explicitly supplied isolated target. Fail closed when the target or fixture is not explicit. Never include live credentials, private endpoints, third-party identifiers, destructive mutation, persistence, broad scanning, uncontrolled callbacks, or secret collection.

Executable blocks must:

- enable strict error handling where supported; reject unset placeholders, unsafe targets, unexpected schemes/hosts/paths, pre-existing or symlinked evidence roots, and failed/ambiguous baselines **before** the changed action;
- parse and validate target identity instead of trusting a string prefix, quote every expansion, keep secrets out of arguments/output/evidence, and use bounded time, request, output, and filesystem limits;
- separate and label setup, baseline, changed action, independent observation, and cleanup; make cleanup idempotent and preserve only declared redacted evidence;
- emit exactly one terminal result from `PASS`, `FAIL`, `BLOCKED`, or `INCONCLUSIVE`, with an evidence locator and claim limit; and
- return success only for terminal `PASS`; an expected denial qualifies only when it is the explicitly documented oracle. Invalid prerequisites, unsafe targets, baseline failure, observer loss, `BLOCKED`, and `INCONCLUSIVE` return non-success.

A logging-only or non-executing procedure uses the same result vocabulary and must not claim execution. Distinguish expected denial from transport failure, observer loss, and inconclusive observation.

### 6. Source-to-sink analysis, when applicable

Identify the untrusted source; transformations and canonicalization; parser or framework binding; validation and authorization; branch/state prerequisites; storage, queue, callback, or asynchronous transitions; security decision or sink; effective principal/capability; and the failed control. Tie cited source/configuration to the exercised build and deployed route.

State uncertainties, generated code, wrappers, native/foreign-function boundaries, and alternate sinks that were not reviewed. If source analysis is unavailable or inapplicable, say why the behavioral or configuration evidence is sufficient for the narrower finding and what root cause remains unverified.

### 7. Application-specific remediation and secure configuration

Name the invariant to restore and the responsible component/layer. Give language-, framework-, library-, deployment-, and application-specific safe facilities or settings when supported; identify incomplete symptom fixes and compatibility effects. For each of the nine [defensive remediation](../remediation/defensive-remediation.md) concerns—root control, prevent, contain, detect, respond, compatibility, deploy, verify, and residual risk—record exactly one of: (1) application-specific decisions and evidence; (2) a link to the exact finding-specific remediation record naming its owner and evidence; (3) contract-compliant `Unknown`; or (4) authority-confirmed `N/A`. A generic link to the defensive-remediation guide does not satisfy a finding-specific concern.

Do not turn missing implementation evidence into generic implementation-ready advice. For each unknown, write `Unknown` plus the exact missing source/configuration/version/deployment evidence, its consequence for the proposal, the named remediation-design owner, and the decision/review trigger. Use `N/A` only when an identified authority confirms the concern is inapplicable and records why. Until the gap is resolved, bound the proposal to the invariant, responsible layer, acceptance tests, and explicitly provisional options; do not assert a framework setting, API, file, owner, rollout step, or compatibility effect as fact.

Specify proof that the correction is active on the exercised route, the original violating retest, a benign regression, alternate/delayed-effect checks, unsupported versions, and any temporary compensating control or approved exception. A code change, blocked payload, scanner pass, or deployment event alone is not closure.

### 8. References

Prefer current primary language, framework, platform, protocol, and vendor documentation. Include relevant Penny defensive owners, direct FIRST CVSS sources, direct CWE entries, and clearly labeled advisories or research used as supporting—not target-specific—evidence. Record access dates for version-sensitive sources. Do not copy offensive catalogs or let a reference authorize testing.

## Status and lifecycle around the body

Use a controlled status vocabulary such as `candidate`, `confirmed`, `assigned`, `remediation in progress`, `ready for retest`, `exception`, `closed`, or `reopened`. Record who changed status, when, why, and on what evidence.

After the body, maintain an append-only disposition history containing triage decisions, root-cause/duplicate changes, ownership and target-date changes, exception approvals/expiry, remediation revisions, deployment evidence, retest attempts, revocation or cleanup actions, residual-risk acceptance, closure authority/evidence, reassessment triggers, and reopen events. Follow the [secure lifecycle](../governance/secure-lifecycle.md).

A finding can be closed only when the authorized closer has the required deployed-route evidence, successful discriminating retest, benign-regression evidence, required retirement of exposed authority/state, and explicit residual-risk disposition. Preserve inconclusive or blocked retests as such.

## Verification

- The envelope establishes authority, scope, versions, coverage, custody, ownership, and lifecycle state.
- The body has all eight sections in the required order and remains understandable without opening raw evidence.
- Every technical claim maps to retained evidence and a bounded capability stage.
- CWE and CVSS have independent rationales; neither substitutes for root-cause or risk analysis.
- Remediation, deployed state, retest, residual risk, and closure authority are distinguishable.
