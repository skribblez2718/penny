# Browser, platform and supply authority

Apply the full [testing method](../method/method.md) per property: authorization, owned fixtures, actual operator limits, build evidence, controls, independent oracles, stop conditions and verified cleanup. Designs are not findings or test authority. Experiment per mechanism; missing prerequisites mean blocked/inconclusive. Claim observed stages only.

## Select a decision

| Task                               | Experiment                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------- |
| Caller/action or native bridge     | [Privileged dispatch](#extension-callers-and-privileged-dispatch)                  |
| Current grant/package update       | [Effective grants](#effective-extension-grants-and-packages)                       |
| Execution policy/trusted loader    | [Policy and loaders](#browser-execution-policy-and-loaders)                        |
| Registry/build/startup selection   | [Supply stages](#supply-selection-and-executable-stages)                           |
| Managed data rules                 | [Backend rules](platform-state.md#backend-rule-evaluation)                         |
| Helper/selected-file capability    | [Helper/file grants](platform-state.md#helper-and-file-grants)                     |
| Setup completion or recovery       | [Setup/recovery](platform-state.md#setup-and-recovery)                             |
| Passkey/cross-device acceptance    | [Verifier binding](platform-state.md#verifier-transaction-binding)                 |
| Approval UI vs verifier acceptance | [Visible-intent owner](browser-origins.md#extension-autofill-and-passkey-approval) |
| Socket layers                      | [Layered sockets](#layered-socket-authority)                                       |
| Wallet consent/durable ledger      | [Wallet workflows](#wallet-and-ledger-workflows)                                   |
| Discovery/replay/classifier checks | [Automation](#assessment-automation-integrity)                                     |

## Extension callers and privileged dispatch

**Primary owner:** runtime caller/action admission. [Installation and activation](browser-execution.md#test-extension-admission-and-capability-boundaries) and [visible approval](browser-origins.md#extension-autofill-and-passkey-approval) are supporting, separately evidenced stages.

- **Property and decision:** Injection schedulers and page/content/background/external/native dispatchers must authorize actual caller/operation. Null: untrusted content stays data; replies stay caller-bound. Violation: a forbidden origin/frame/action produces a privileged fixture effect.
- **Comparison/oracle:** Record browser build, package ID/hash/version, manifest generation, grants, activation time, injection world/frame. Compare allowed/denied pages, changed DOM values, source-window/origin metadata, sibling/vendor/archived content, low/high-authority actions and labeled port requests across reconnects. Trace dispatch/exact reply recipient. Compare framed/unframed exposed extension pages, inert/expression input and installed/uninstalled resource admission. Native proof needs an instrumented host stub recording operation, arguments and identity.
- **Confounders:** Public onboarding, approved embedding or intentional broadcasts/all-frame injection are benign. Wrong frames, stale documents, worker suspension, blocked popups and reconstructed messages can mislead.
- **Safe proof and limit:** owned synthetic contexts only. Separate reflection, execution, privileged API and host effect. Stop at attributable dispatch; close ports/contexts, clear workers/storage/grants and verify baseline. No forced loading, persistence or native execution chains.

## Effective extension grants and packages

**Primary owner:** effective runtime grants and update capability changes. Package/loaded hashes support [installation admission](browser-execution.md#test-extension-admission-and-capability-boundaries), not its policy comparison.

- **Property and decision:** Grants and installed code must retain approved authority across lifecycle changes. Null: effective access matches current consent. Violation: a denied caller receives protected fixture data or runtime behavior exceeds policy.
- **Comparison/oracle:** Compare fresh/withheld/optional/active-tab, revoked/regranted, navigated and upgraded states using actual API results. Vary requested hosts; compare displayed purpose, pattern and resulting grant. Use synthetic cookies, tab URLs/titles, history/bookmarks, clipboard/location, media and storage canaries; inspect selected data, lifetime and recipients. Trace script code/arguments/frame/world, tab navigation, background fetch credentials/destinations, search redirects and packaged versus live dynamic/session rules. Match archive/installed/loaded hashes; review semantic updates without new manifest permissions too.
- **Confounders:** Disclosed features/documented retained consent are benign. Wrong grants, cached scripts and observer-altered UI can mislead.
- **Safe proof and limit:** synthetic APIs only. Stop at attributable effect, revoke fixture grants and clear profiles. Check package/memory/storage canary retention without harvesting secrets. Manifest diffs alone prove neither effective access nor package correspondence.

## Browser execution policy and loaders

- **Property and decision:** Document/worker policy and trusted loaders must not promote weaker input to unintended execution/disclosure. Null: the effective context enforces its restriction. Violation: changed fixture input causes a prohibited consumer effect.
- **Comparison/oracle:** Record build, all header/meta policies, report-only/enforced composition and actual allowed/denied outcomes. Compare inline/attribute/dynamic/scheme contexts, nonce/hash provenance/reuse, DOM-selected loaders, tenant-owned sources, upload MIME, exact library evaluators, callback syntax, redirects/path normalization and base URLs. Trace worker/import scope, policy-value syntax, restrictive-policy intersections disabling safety code, warning/buffering/error ordering and opener/bookmarklet gestures. For Trusted Types compare raw/safe typed inputs, named/default callbacks and reachable pre-sink policy creation.
- **Confounders:** Intended plugins, safe transformations or user-granted execution are benign. Unsupported sinks, stale resources or wrong/report-only policy contexts mislead.
- **Safe proof and limit:** inert owned resources, then separately authorized harmless execution. For forms/autofill, analytics tenants, reports and navigation/hint/RTC/credential APIs use synthetic values/owned receivers; separate DNS, connection and delivery. Stop at attributed effect, clear workers/resources and verify baseline. Settings alone prove no execution or universal bypass.

## Cross-context observation channels

Support: [browser observation](browser-observation.md#cross-context-observation-channels) owns load/media/timing/policy/window channels with per-mechanism prerequisites and independent labeled-state oracles. Neither shared experiments for all observers nor content recovery from state distinctions are established.

## Shared work and browser state

Supporting route: [shared work](browser-observation.md#shared-work-and-browser-state) owns pools, schedulers, caches and navigation-cost channels. Retain attribution and owner-approved disposable resource limits; do not saturate production pools.

## Supply selection and executable stages

- **Property and decision:** Resolvers/installers/startup/build loaders must bind executable artifacts to approved provenance. Null: source trust survives version/cache/lifecycle changes. Violation: an unapproved fixture source/artifact/hook is selected against known policy.
- **Comparison/oracle:** Record manager/build versions, registry/proxy/transitive maps, locks/hashes, caches, directory and platform. In local registries compare missing/misspelled names, competing versions and direct/transitive fallbacks; trace cold/warm digests. Compare wheel/archive/source/tag inventories and pre/post-install bytes. Test release grammar versus source-shaped inputs with parser stubs; trace executable lookup in correct/wrong directories and cached/remote fallback. Distinguish install hooks/imports/interpreter startup; documentation options/plugins are executable authority. Compare synthetic publisher/provenance/age decisions to actual artifacts.
- **Confounders:** Approved public fallback/generated hooks are benign. Lock drift, platform builds, caches and cleanup can hide selected/executed bytes.
- **Safe proof and limit:** Offline inspection first; authorized harmless branch traces only in disposable local runners. No public registration/publication or live installs. Stop at artifact/stub effect; discard runners/registries and verify no queued work. Clean final files do not erase execution provenance; selection is not execution or production compromise.

## Platform state and consent

Primary designs: [backend rules](platform-state.md#backend-rule-evaluation), [helper/file grants](platform-state.md#helper-and-file-grants), [setup/recovery](platform-state.md#setup-and-recovery) and [verifier binding](platform-state.md#verifier-transaction-binding). Compatibility anchor retains question mappings; use the selected owner, not a combined platform-state oracle.

## Wallet and ledger workflows

- **Property and decision:** Provider/signer/verifier/event consumers must bind consent to operation/authoritative state. Null: identity/chain changes and retries cannot substitute authorization or durable credit. Violation: fixture state exceeds consent/value/sponsorship policy.
- **Comparison/oracle:** On a local chain compare UI intent with signer destination/calldata/spender/type. With two providers trace object identity and actual origin, not declared metadata. Switch account/chain and inspect signer/RPC/submission. With test keys vary domain/chain/verifier/action/spender/nonce/lifetime. Separate signature receipt, submission, execution and finality. Simulate reversals, divergent RPC/indexer views, wrong-contract events, duplicate/rewind delivery, asset class/precision/transfer-result variants and pending reservations; inspect balances, deduplication and reconciliation.
- **Confounders:** Policy-permitted reuse or indexer lag is benign. Stale UI/state, incomplete receipts and ambiguous event identity can fabricate credit/replay.
- **Safe proof and limit:** local synthetic state/keys only, no real signatures/assets. Cap test relayer/paymaster balances; compare allowed/denied operations and failed-execution charges. Confirmation-wait resource measurements need owner limits. Stop at authoritative state, reset chain/backend queues and retire keys. Fixture behavior establishes no universal wallet/EIP/provider semantics.

## Interpreter and artifact transitions

Supporting handoff inventory, not another interpreter owner. Server latency belongs to [matched server timing](server-timing.md#matched-branch-observations); distinct header obligations use [independent policy effects](browser-comparisons.md#independent-policy-effects). Preserve storage/hydration/worker chronology and exact artifact identity per applicable row. Select one decision/observer per experiment under its linked design.

- Client URL/request: [egress identity](egress-destinations.md#url-identity-through-connection). Preserve method, credentials, decoding and redirects; receiver receipt proves endpoint, not changed identity.
- Client/server expressions: [template authority](template-and-expression.md). Literal/expression controls and compiler trace distinguish reflection from evaluation.
- Later shell/process: [command selection](command-execution.md). Capture arguments, executable and harmless stub effect; evaluation is not host authority.
- SSI/ESI/stylesheets: [file transformation](file-consumers.md#trace-generated-syntax-and-secondary-resource-authority) and [XSLT phases](representation-parsers.md#xslt-compilation-transformation-and-output). Attribute activation, evaluation and output with origin/edge/compiler/resolver traces; control caches and disabled engines.
- Reconstructed objects: [external resolution](object-reconstruction.md#attribute-external-resolution-and-secondary-consumers). Separate lookup, request, construction and invocation with owned receivers.
- Unicode/cookies: [conversion](representation-parsers.md#coercion-normalization-and-identity) and [delivery](browser-origins.md#cookie-scope-identity-and-parser-agreement). Preserve stored/emitted/parsed bytes and selected session; glyphs/diagnostics are insufficient.
- Dual-format uploads: [admission](file-consumers.md#separate-acceptance-from-file-provenance). Compare accepted bytes and later objects under both parsers; admission is not execution.
- Downloads: [publication](file-consumers.md#measure-serving-and-later-browser-interpretation), then the actual interpreter owner. Preserve saved bytes, filename/MIME, action and warnings; saving is not execution.

Error-only evaluation uses the linked owner's hypothesis-specific controls and independent oracle; control confounding caches. Use separately approved disposable canaries; no secrets or uncontrolled destinations. Restore state, cancel consumers and remove artifacts. Verify clean cache retrieval and fetch attribution.

## Assessment automation integrity

- **Property and decision:** Discovery/generation/session repair/classification must preserve an authorized interpretable experiment. Null: each case retains scope/identity/result lineage. Violation: transformation, omission or mixed credentials produces a false security result or unintended disclosure.
- **Comparison/oracle:** Record tool version/settings; calibrate valid/nonexistent/denied fixtures before filtering. Compare bundle/schema/source-map references with known hidden/dead operations. Declare paired/Cartesian dimensions, deduplication and omissions; inspect serialized insertion points/encoding after repair. Verify identity-only replay, auth/cookie/header/body coherence, narrow session updates, redirects/recursion/explicit destinations and exceptions. Bind out-of-band markers to initiating cases; inspect projects/exports/scripts for retained authentication and lineage.
- **Confounders:** Intended deduplication or soft-not-found pages are benign. Retries, credential injection, hybrid sessions, extraction failure and filtered errors can mimic coverage/violations.
- **Safe proof and limit:** authorized fixture comparisons within actual cost/rate limits only. Stop on scope/identity/baseline loss, cancel cases, clear sessions and redact/remove saved credentials. Distinguish rejected, canceled, blocked and never-emitted cases. References, a completed run or callback establish neither coverage nor execution.

## Layered socket authority

**Decision and hypotheses.** Application grants, host entitlements and network/destination authorization must all constrain the actual socket operation. Null: any required denied layer prevents the fixture operation. Violation: a denied layer still permits an independently observed connection or protected stub action. Approved pre-held socket capability is benign, not escalation.

**Comparison and oracle.** Record extension/app identity/hash, runtime grants, signed host entitlements, helper identity, protocol and destination rules. In owned isolated topology compare all-permitted baseline, one-denied-layer controls and single grant/entitlement/destination changes. Trace API dispatch, OS denial/acceptance, destination identity and owned receiver receipt; protected action needs its own host-stub state oracle. Distinguish name resolution, connection and action. Cached grants, existing connections, proxy/helper delegation and wrong process identity can mislead.

**Boundary and proof.** Inspection first; separately approved disposable socket fixtures only, no scans or external services. Stop on unexpected destination/traffic; close sockets, revoke grants and restore profiles/rules, checking delayed connections. Installation supports artifact provenance only. Report the exercised layer/operation, not universal network or native authority.
