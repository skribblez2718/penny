# Shared client assessment workflow

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** Platform examples are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Applies when

For an authorized Android, iOS, macOS, or desktop-shell assessment, read the [client overview](overview.md), [shared method](../method/method.md), [manual procedure](../method/manual-procedure.md), applicable platform workflow, and matrix-selected decision pages. They organize decisions; they grant no authority or certification.

- [Android](android-workflow.md) · [iOS](ios-workflow.md) · [macOS](macos-workflow.md) · [desktop shell](desktop-workflow.md)

The invariant is **acquire → baseline → inspect → modify → observe → verify → transfer → restore**. A phase may be inspection-only, blocked, or not applicable; record its decision, omission reason, and claim limit. Prefer current sources and exact-build observations; commands from other SDKs, releases, architectures, packages, or shell versions are candidates only. Each matrix names required objects, discriminating evidence, and transfer gaps; select its decision pages because a row is not a test case.

## Before the workflow

Record authorization; target, actor, data, destination/window; effect classes and limits; exclusions; stop trigger; and recovery owner. Use an owned disposable fixture with synthetic accounts, records, files, keys, origins, and peers. Stop if identity, containment, observer health, restoration, or authority is ambiguous.

Before intervention, write the property, authoritative decision, null/violation hypotheses, benign alternative, measurement failure, baseline, denied/benign control, changed variable, independent oracle and maximum claim. Labels, names, versions, entitlements and defaults cannot supply them.

## Exact identity record

Identity links objects, not a version. Preserve original bytes before extraction/change; give each derivative a new identity. Record applicable fields per case.

- **Source/build:** record available revision, build configuration, flavor/channel, SDK/toolchain, dependency lock and CI/release provenance. Source without artifact correspondence cannot identify the running implementation.
- **Distributed artifact:** record container/package type, source/time, length/digest, release/channel, signer/team and applicable notarization/store/update context. Labels, filenames and release notes do not identify acquired bytes.
- **Installed artifact:** record package/bundle/app identity, versions, architecture/ABI, components and split/nested artifacts, final signer and effective entitlements/capabilities. Upload content may differ from delivered, thinned, split, re-signed or installed content.
- **Running implementation:** record process tree, executable, loaded modules/frameworks/native libraries, architecture, launch domain, runtime/framework versions, configuration and backend. Disk inspection does not prove what executed.
- **Device/policy:** record device/model class, hardware or simulator/emulator, OS/security build, boot/unlock state, management/profile state, effective confinement and privacy grants. A declared permission, sandbox or profile does not prove effective state.
- **Modification:** record parent, changed bytes/configuration, signer, entitlements, trust anchors, injected runtime, privileges, attach/spawn timing and digest. Rebuilt, re-signed or instrumented behavior does not automatically transfer to stock.
- **Evidence/symbols:** record case ID, timestamps/clock, observer/tool version/settings, symbol/debug mapping, transformations and lineage. Mismatches, stale mappings, normalization or incomplete acquisition can misattribute results.

Acquisition is incomplete if a needed split, extension, helper, framework, native library, downloaded module, runtime resource, symbol set or live configuration is missing. Tool failure or an unavailable artifact does not prove absence.

## Invariant workflow

### 1. Acquire

Acquire the least transformed authorized representation that answers the question: original package/bundle, installed components, current configuration, running-image inventory or retained evidence. Preserve provenance, completeness controls and digests; quarantine active content against execution by preview, extraction or indexing.

Inventory the expected component graph first. Where practical, use a known synthetic component as a positive completeness control and an omitted one as counterexample. Distinguish original, store-processed, installed, extracted, normalized, rebuilt, re-signed and memory-derived forms.

**Exit evidence:** exact identity; component inventory; acquisition authority/method; completeness; original/derivative lineage; missing objects.

### 2. Baseline

On one fixture, prove the valid workflow, observation channel and a denied, benign, nonexistent or known-unobserved control. Capture authoritative pre-state; match account, backend, route, state, architecture and configuration.

For modified-client questions, prefer stock-owned, observation-only and smallest behavior-changing baselines. Report unavailable stock acquisition/execution; debug or re-signed builds are not equivalent.

**Exit evidence:** valid/control case IDs; pre-state; expected decisions; observer health; stock/modified availability; unresolved confounders.

### 3. Inspect

Trace `external input/content → platform/router → scene/window/frame → parser/normalizer → renderer/client code → bridge/preload/provider/helper → operation authorizer → native/platform API → backend/durable state → reply recipient`.

Inventory relevant processes, extensions, helpers, frames/content worlds, bridge exports, message/IPC channels, protocol/link handlers, updaters, delayed workers and storage namespaces. Identify caller authentication, object resolution, operation authorization, effect commit and reply. Static declarations remain candidates until runtime or retained decision evidence confirms them.

**Exit evidence:** object/trust-boundary map; authoritative decision; candidate versus confirmed surfaces; current primary-source assumptions/access dates; next discriminating observation.

### 4. Modify

Use the smallest authorized discriminator: prefer observation-only hooks, supported diagnostic builds, fixture configuration or one synthetic state change. Change one decision variable unless testing an interaction. System-wide policy, boot state and real user data need separate authorization.

Record changes first. Re-signing, entitlements, rooted/jailbroken or emulator/simulator state, proxy trust, debug privilege, disabled integrity checks, shell fuses/capabilities and backend changes are material. Never add stealth, persistence or uncontrolled trust weakening to attach.

**Exit evidence:** intervention; predicted effect; changed identity; safety/stop conditions; stock-transfer questions.

### 5. Observe

Capture what is received after encoding, redirects, routing and normalization. Correlate receiver, parser, authorizer, effective principal, native/platform operation, response, committed/delayed effect and observer health as applicable. Separate originals from transformations.

Hook returns, renderer messages, status, launch/UI events and client logs are not independent oracles for committed/privileged effects. Prove known-visible and known-unobserved events; silence from an unproven, late, filtered or unhealthy observer is inconclusive.

**Exit evidence:** emitted/consumed representations; process/frame/origin and caller identity; decision/effect records; clock/correlation data; observer limits.

### 6. Verify

At equivalent layers/state, compare the change with valid and benign/denied controls. Claim only reached stages: reachability, influence, control, harmless execution/mutation, effective authority and bounded impact. Verify through independent state, policy or consumer observation.

Safely reproduce from clean known state. Separate rejection, invalid prerequisite, transport failure, observer loss and cancellation. If two explanations fit, redesign or report inconclusive.

**Exit evidence:** evidence state; maximum claim; independent oracle; reproduction; failed/blocked cases; untested variants.

### 7. Transfer

For transfer across stock/modified artifacts, devices, architectures, stores, OS builds, shell/runtime versions and backends, require explicit equivalence of decision, inputs, effective policy, code/configuration and evidence meaning.

- **Matched observation-only hook:** supports fixture path/values, subject to observer validity; not complete coverage or unchanged timing/behavior.
- **Re-signed/debug build reaches parser/bridge:** supports that modified implementation's existence/behavior; not stock admission, grants, hardware state or remote installability.
- **Replaced local return/Boolean:** supports downstream path dependence on it; not consent bypass, protected key use or backend authorization.
- **Modified trust or disabled pinning exposes traffic:** supports structure on that route; not unmodified acceptance or absence of another trust check.
- **Rooted/jailbroken/elevated collector reads an object:** supports object existence and collector authority; not ordinary-app readability or universal confinement failure.
- **Simulator/emulator/alternate architecture reproduces defect:** supports behavior under that implementation/mitigations; not hardware reachability, mitigation or production impact.
- **Modified renderer/preload/capability permits IPC:** supports that composition's authority; not shipped-shell or every window/frame's authority.
- **Backend accepts a forbidden synthetic operation from a modified client:** supports an authorization failure for that account/route/operation; not stock delivery or other tenants, operations or deployments.

Without stock evidence, state the demonstrated root decision and missing delivery/admission comparison; never collapse “modified fixture can cause” into “stock client permits.”

**Exit evidence:** transfer matrix; supported equivalences; non-transferable changes; production applicability; next stock comparison and additional authorization.

### 8. Restore

Remove hooks, agents, proxy roots, test certificates, profiles, grants, associations, handlers, registrations and synthetic data. Restore artifacts, signing/trust, routing, environment, caches, sessions and observers. Drain/account for queues, callbacks, background jobs, sync/export copies and reboot-delayed effects; rollback may not recall them.

Rerun valid/denied baselines. Record residuals, evidence retention/deletion, revoked fixture authority and recovery-owner acceptance. Without proved restoration, do not claim clean closeout.

**Exit evidence:** cleanup; delayed/external effects; post-restore artifact/policy identity; healthy valid/denied baselines; residual state and owner.

## Embedded browser and native bridge composition

Treat each browser instance/native bridge as a composed authority. Inventory separately: (1) originating window/view/guest/worker/frame; (2) committed URL, origin, frame, content world and navigation/new-window history; (3) remote, bundled, generated and user-controlled subresources; (4) JavaScript, browser settings, process sandbox and storage/session partition; (5) injected/preload APIs, script handlers, message ports, commands/events and replies; (6) native schema, validation, object resolution and authorization; (7) host/helper hops, identity and grants; (8) native effect/backend decision/committed state; (9) reply page/frame/origin.

Compare owned allowed and denied origins/frames on the same harmless native operation. Add redirect, subframe, new-window/guest and lifecycle cases only when credible and authorized. At the host, validate sender and authorize operation/object; origin allowlisting proves neither user intent nor backend authority. Content-world/context isolation does not make broad methods safe.

The platform workflow pages link primary starting points for specific bridge topics. Their access check on **2026-12-11** covers link availability only, not every matrix statement, current semantics, defaults, or the assessed build. Treat each matrix cell as a question: recheck the exact primary section, version/status and access date, compare controlled exact-build evidence, preserve conflicts, and limit the claim.

## Safe instrumentation selection

The instrument-selection rules moved to [Client instrumentation and retest](instrumentation-and-retest.md#safe-instrumentation-selection).

## Derive remediation and retest from evidence

The client-specific nine-concern refinements and retest requirements moved to [Client instrumentation and retest](instrumentation-and-retest.md#derive-remediation-and-retest-from-evidence).

## Handoff

Link procedure/evidence to the coverage ledger and, for a reportable result, finding and remediation records. Include exact identities; coverage; stock/modified transfer; capability stage; remediation owner; corrected build/deployment; retest; residual gaps; restoration; primary sources/access dates; and reassessment triggers.

Documents, platform count, acquisition, scanning or one restored fixture do not prove complete coverage. Record discovery/reachability separately, then use exactly one canonical [experiment-result token](../../assurance/security-verification.md#evidence-states-and-reporting): `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable`.
