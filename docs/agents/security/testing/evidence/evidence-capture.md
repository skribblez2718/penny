# Security assessment evidence capture

## Applies when

Use this guide to retain evidence from an authorized experiment, passive observation, source/configuration review, or non-executing artifact analysis. Capture only what is necessary to support the assigned claim and comply with the engagement's data, handling, and retention rules.

## Evidence plan

Before collection, map each proposed claim to the observation that could establish or refute it, the authoritative decision, the observer, expected valid/control/changed cases, and known blind spots. Select a separate oracle where the tested component's own assertion could be wrong.

Record:

- authorization reference, collector, collection time and clock basis;
- target/fixture, environment, route, principal, object, state, representation, version/build/configuration;
- case ID, hypothesis, changed variable, prerequisites, and effect class;
- acquisition tool/version/settings or manual method, plus transformations, filters, redirects, retries, decoding, normalization, and observer-induced changes;
- source artifact/stream identity, location under the engagement's approved evidence store, content type, byte length, and digest where stable byte identity matters;
- redactions, access/retention limits, custody transfers, derived artifacts, and supersession.

A digest proves correspondence to bytes; it does not prove provenance, truth, safe interpretation, or that those bytes reached the target.

## Capture by decision stage

Retain the minimum evidence needed for applicable stages:

| Stage                | Evidence examples                                             | Claim limit                                |
| -------------------- | ------------------------------------------------------------- | ------------------------------------------ |
| Candidate/discovered | source reference, schema, route hint, inventory record        | possible surface only                      |
| Reached              | emitted bytes plus receiver/trace correlation                 | interaction reached named boundary         |
| Interpreted          | parser output, branch trace, normalized representation        | target interpreted the variable as shown   |
| Authorized           | policy input and authoritative allow/deny decision            | decision for named principal/object/state  |
| Executed             | process/tool/device trace and effective identity/capabilities | bounded execution under observed authority |
| Committed            | independent database/state/device/ledger observation          | named state changed or remained protected  |
| Downstream impact    | destination/consumer identity and attributed effect           | demonstrated consequence in named system   |
| Restored             | cleanup output and re-established healthy baseline            | recorded fixture returned to stated state  |

Do not infer a later stage from an earlier signal. Reflection is not browser execution; a callback is not arbitrary egress or data loss; a crash is not memory corruption; a tool request is not dispatch; an acknowledgement is not committed state.

## Preserve originals and derivations

- Retain the original emitted/received representation when permitted, then create decoded, parsed, redacted, cropped, or annotated derivatives. Link each derivative to its source and transformation.
- Preserve request and response headers only when needed; redact credentials, tokens, cookies, personal data, keys, internal identifiers, and unrelated content. Prefer fixture labels and controlled reacquisition over retaining live authority.
- For source/configuration, record repository/artifact identity, revision or digest, generated/framework paths, build options, and correspondence to the exercised deployment.
- For packets/events, record observation point, interface/channel/filter, direction, protocol/hop identity, loss/drops, time synchronization, and correlation keys.
- For screenshots/video, also retain the underlying request, DOM/state, log, or authoritative record when appearance alone cannot establish the decision. Record crop/annotation.
- For debugger/sanitizer/trace output, record exact executable/debug-symbol/build identity, arguments, environment, instrumentation, crash/core settings, and whether observation changed behavior.
- For AI/model-mediated paths, keep model output, host policy decision, validated tool arguments, runtime identity, dispatch result, and committed effect separate.
- For hardware/OT/forensic artifacts, record device/board/firmware identity, calibration/observer configuration, acquisition lineage, safety state, custody, and uncertainty. Prefer retained or inert evidence when reacquisition would be unsafe.

## Independent oracle and observer health

An independent oracle may be pre-established fixture state, policy owned outside the tested path, a separate authoritative query, a supported trace, or a consumer-specific interpretation. Independence is about failure modes, not tool count. Two tools using the same parser, cache, model, or state source are not independent merely because their output agrees.

Prove the observation channel with known valid and known unobserved cases. Record filtering, sampling, dropped events, stale caches, backend selection, clock skew, and outage. Silence with an unhealthy or unproven observer is inconclusive, not a negative result.

## Evidence bundle

A minimal case bundle contains:

1. case manifest and authorization/effect reference;
2. pre-state and valid baseline;
3. control and changed interaction as actually emitted;
4. receiver/parser/authorizer/effective-principal records as applicable;
5. response and independent committed/downstream state;
6. observer-health and confounder notes;
7. cleanup/restoration and post-cleanup baseline;
8. interpretation, capability stage, maximum claim, untested variants, and evidence state;
9. redaction, access, retention, and deletion instructions.

Use stable case IDs and correlation IDs; do not put secrets into identifiers or filenames. Store executable or active content so it cannot run through preview, extraction, or rendering. Treat collected material as untrusted input.

## Comparison and retest

Keep valid, benign/denied, changed, failed-prerequisite, and retest cases distinguishable. Compare equivalent layers and state: decoded bodies to decoded bodies, emitted bytes to emitted bytes, committed state to committed state. Record changed build/configuration/route and reacquire baselines after drift.

A retest should reference the original case while producing new evidence; do not overwrite history. Record one exact canonical token: `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable` with its reason. Explanatory prose may follow the token but must not rename it.

## Failure handling

- Stop collection when authorization, target identity, data class, destination, effect containment, or observer validity is lost.
- Quarantine unexpected secrets, third-party data, unsafe executables, or regulated content; follow the sponsor's incident/handling path and minimize further access.
- Do not fabricate missing logs, normalize away contradictions, or present reconstructed content as original bytes.
- Document missing, corrupt, truncated, filtered, untimed, or unverifiable evidence and the claim it blocks.

## Verification

- Every material claim has a case, authoritative decision, observer, and bounded evidence stage.
- Originals and derivations have lineage; redaction does not remove decision-relevant facts.
- Secrets and unrelated data are absent or handled under explicit approved controls.
- Observer health, independent oracle, cleanup, custody, retention, and limitations are visible.
