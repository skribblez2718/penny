# Assessing identity and credential workflows

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants.

<a id="assurance-transitions"></a>

## Authentication completion and step-up

**Property/decision.** Resource guards, SSO finalizers and session/token/device-trust issuers must require current action-appropriate assurance, not client presentation, staged identity or public-client material.

**Hypotheses.** Null: incomplete/weaker/stale authentication cannot obtain protected authority. Violation: alternate entry, fallback, client edits or post-redirect processing grants it. Benign: limited pre-auth access. Measurement failure: prior elevated session/refresh.

**Evidence.** Compare fresh incomplete/complete/denied sessions under known resource assurance. Vary direct/API/legacy entry, fallback, device/network assertion or step-up age/action. Trace pending-MFA OAuth/durable issuance, SSO staging and protected processing after redirect. Observe resolved principal/resource independently of response/storage edits.

**Boundary/claim.** Inspect before one owned transition. Stop on unknown assurance or real accounts; retire sessions/device grants and restore settings. Claim only demonstrated resource authority, not identity from issuance or current fallback behavior.

<a id="proof-lifecycle"></a>

## One-time proof binding and redemption

**Property/decision.** OTP/recovery/magic-link/code/refresh/device verifiers must bind account/session/purpose/transaction, expiry and consumption. Sender-constrained access also requires resource-side key/context proof.

**Hypotheses.** Null: proofs remain context-bound and retired as policy requires. Violation: replay/substitution/default state/mismatched sender proof grants authority. Benign: documented reuse/grace. Measurement failure: clock skew or unnoticed replacement.

**Evidence.** Compare valid, retired/expired and wrong-context owned proofs with issuance/consumption lineage and clocks. Vary binding, default/unissued state, device request/handle/expiry or sender key/context. Observe approval/polling display and protected principal independently. Trace refresh descendants/revocation; atomicity needs the separate concurrency comparison.

**Boundary/claim.** Inspect before owned redemption; no foreign token use. Stop on unidentified transactions; retire descendants/device requests. Claim the demonstrated binding/lifetime failure, not signing compromise or takeover from issuance.

<a id="identity-resolution"></a>

## Canonical identity, registration and claiming

**Property/decision.** Lookup/delivery/uniqueness/verification/linking/upsert must agree on principal and identifier revision. Claiming must retire unverified access; attribute/scope writes require verified grants.

**Hypotheses.** Null: identity, recipient and pending revision agree; claiming grants only verified rights. Violation: collision, merge/upsert or mutable claim preserves/adds unauthorized access. Benign: verified alias policy. Measurement failure: stale pending/provider state.

Use [creation policy](workflow-comparisons.md#registration-policy-at-creation) and [per-input cost](workflow-comparisons.md#work-per-accepted-credential-input) independently.

**Evidence.** Compare two owned mailboxes/local-federated identities and valid/forbidden registration/link/confirmation. Vary normalization, pending revision, provider claim, attribute/scope or upsert target. Observe database identity, actual recipient, retained credentials and post-claim access; resource scope enforcement is separate from issuance.

**Boundary/claim.** Inspect before reversible signup/linking. Stop on foreign delivery/mutation; remove pending links and retire pre-claim credentials. Claim observed resolution/access only, not universal mailbox equivalence.

<a id="credential-input"></a>

## Credential comparison and storage meaning

**Property/decision.** Credential parsers, queries, hash/cache keys and storage/output must preserve typed, complete secret meaning without promoting data to grammar or retaining recoverable secrets.

**Hypotheses.** Null: complete typed credentials remain data. Violation: type, truncation or grammar changes acceptance, or stored secrets are recoverable. Benign: supported type/temporary secret. Measurement failure: reflection/query error without acceptance.

**Evidence.** Inspect construction/downstream writes first. Compare valid/wrong synthetic credentials and benign type/length variations; trace query grammar, complete hash/cache inputs and resolved principal. Check recoverability only with a chosen fixture secret and known storage/output path, never extraction.

**Boundary/claim.** Inspect/vectors before isolated fixture login. Stop before broad mutation or real secrets; retire credentials/caches. No interpreter payloads. Claim influence, acceptance and disclosure separately; other sinks/builds remain untested.

<a id="recovery-delivery"></a>

## Recovery construction, delivery and passive consumers

**Decision/H0/H1.** Resolution/construction/dispatch/recovery must preserve recipient authority. Null: intended consumption only. Violation: misdelivery/passive approval. Preview is benign; scanners/client-only success mislead. [Passive consumers](workflow-comparisons.md#passive-proof-consumers) separates approval from premature consumption.

**Evidence.** Compare valid/invalid sink-mailbox flows varying metadata, duplicate/array/nested/mail-delimiter form, passive actor or handoff. Retain initial/resend recipients, redirect/deep-link/verification chain, credential state and URL/response/debug/API artifacts.

**Account comparison.** Compare permitted/denied disposable-account updates and unchanged-field controls. Independently track protected field pre/post-state, actual recovery destination, recovery acceptance, subsequent authentication gate and fresh-session resource authority. Correlate stages to requests; routing/mutation/recovery/authority differ. Stale sessions/delivery interception mislead.

**Boundary/claim.** Inspect first. Stop foreign delivery/cost or irreversible approval; restore fields, cancel changes, retire links/messages/sessions. Routing is not takeover.

<a id="observable-identity"></a>

## Identity output and capability escalation limits

**Property/decision.** Serializers, presence/contact/key APIs, browser assistance and bootstrap identifiers must limit identity disclosure. Browser execution and account capability need separate proof.

**Hypotheses.** Null: observers learn no forbidden identity detail. Violation: labeled state reveals a value/link or proven script reaches a forbidden account action. Benign: public metadata. Measurement failure: cache/analyzer/existing-session effects.

**Evidence.** Compare labeled present/absent/public/private fixture identities under matched observer state. Inspect original output and independent account effects. Contact/key correlation uses prelinked owned fixtures, not a population. Script execution, API authorization and effect require separate evidence; inspect time/node/device/tenant metadata and autofill context.

**Boundary/claim.** Inspect before one minimized observation. No enumeration/harvesting. Stop on personal data; erase outputs and retire credentials. Claim only a proven value/bit/link/action, not takeover from script presence.

<a id="secret-capabilities"></a>

## Predictability and cryptographic capability

**Property/decision.** Generators/verifiers must supply secret context-bound sender authority. UUID uniqueness, encoding, public-key encryptability and reconstructed tokens do not themselves establish authentication strength or signing control.

**Hypotheses.** Null: public outputs/feature oracles cannot mint forbidden authority. Violation: test vectors establish prediction, oracle or accepted cryptographic substitution. Benign: deterministic public labels. Measurement failure: wrong encoding/key, noisy class or random-stream assumption.

**Select by claim.** Key provenance needs wiring; prediction needs precommitted held-out issuance; error oracles need labeled classes; substitution needs independent verifier/resource acceptance. Keep claims separate.

**Evidence.** Inspect active generation/key wiring and use test keys with independently labeled valid/invalid offline vectors. Preserve exact owned artifacts; vary a single cryptographic/context class, correlate verifier acceptance and independently resolved fixture identity. Compare labeled ciphertext/error outcomes before calling them an oracle. A partial owned-token reconstruction must independently verify but cannot imply recovered signing keys. Use [held-out prediction](workflow-comparisons.md#held-out-prediction-and-independent-acceptance), not nominal identifier versions. Include public/example/static/derived keys, shared PRNG outputs, nonce/scalar/encoding defects, padding/error classes, block rearrangement/variable-length MACs, cross-feature encryption oracles and public-key-only cookie minting.

**Boundary/claim.** Offline inspection/test keys first; no live-key recovery, forging or guessing campaign. Stop on real secrets; erase keys/oracle fixtures and retire tokens. Claim measured prediction/distinction/acceptance only, not production applicability.

<a id="token-verifier"></a>

## Token integrity, key selection and context

**Property/decision.** Active credential selectors, JOSE/cookie verifiers, key resolvers and account mappers must bind integrity to configured algorithm/trust, issuer/client/audience/purpose, time and replay policy.

**Hypotheses.** Null: only configured integrity/context is accepted. Violation: token-controlled algorithms/keys/claims override trust or key lookup controls a sink. Benign: configured alternate class. Measurement failure: another credential, stale cache or inactive configuration.

**Evidence.** Isolate the gating credential with valid/invalid test-key controls. Vary claim/signature/algorithm/key source, time, purpose or replay-ID wrap/collision. Trace active configuration, accepting backend, lookup/fetch destination and resolved user independently. Key-identifier sink influence is not execution. Include missing/invalid signatures, encrypted unsigned inner objects, embedded self-asserted keys/certificates, remote key URLs and filesystem/query/command key-ID sinks.

**Boundary/claim.** Inspect active wiring before test-key acceptance. Only approved owned fetch destinations; no sink-injection procedures. Stop on real key/unapproved fetch; clear caches/retire tokens. Claim that verifier’s integrity/context behavior only.

<a id="oauth-transactions"></a>

## OAuth transaction, issuer and client-instance binding

**Property/decision.** Redirect validators, pending stores, callbacks and exchanges must bind browser/provider/issuer/client instance/destination/grant. Client registration is not user authority.

**Hypotheses.** Null: acceptance/redemption binds initiating transaction and instance. Violation: redirect, state/challenge, issuer or handoff confusion misbinds authority. Benign: approved alternative binding. Measurement failure: cached authorization or lost simultaneous-flow state.

**Evidence.** Compare complete and wrong-transaction/issuer/instance flows using owned services and two clients/providers. Vary callback/path ownership, state/challenge, concurrent nonce/verifier storage, stale return cookies/silent prompts or native handoff. Trace exchange/resource identity; compare dynamic registration against independent consent/capability.

**Boundary/claim.** Inspect before reversible fixture flows. Stop on external invocation/recipient; revoke grants and retire codes/state. Claim measured binding failure only; a missing parameter is not a flaw when another verified profile binding suffices.

<a id="federation-data-sinks"></a>

## Federation data, discovery and launch boundaries

**Property/decision.** Callback/RelayState renderers, XML resolvers/transforms, metadata fetchers and launch dispatchers must not promote protocol data into navigation/code/fetch/launch authority.

**Hypotheses.** Null: protocol data remains inert or within approved sinks. Violation: callback/relay/discovery/XML data controls rendering, fetch, transform or launch. Benign: approved metadata. Measurement failure: reflection/attempted dispatch without effect.

Separate [recursive work](workflow-comparisons.md#recursive-callback-work) and [relay binding](workflow-comparisons.md#relaystate-transaction-binding) from sink safety.

**Evidence.** Inspect paths first; compare benign and inert-marker callback/relay/metadata fixtures. Preserve representation and separately observe rendering, owned fetch/telemetry sinks and sandbox launch stubs. Include URL/history/storage observers and pre-verification entity/reference/transform timing; never invoke a real OS handler.

**Boundary/claim.** Inspect first; fetch/launch/transform needs separate containment approval. Stop on unapproved effects; retire state/artifacts/queues. Omit operational chains; claim reachability, control and execution separately, not token use from leakage.

<a id="saml-semantic-binding"></a>

## SAML verified meaning and usable identity

**Property/decision.** Binding handlers, reference selectors, canonicalizers/accessors, trust/condition stores and user resolvers must consume exactly the intended authenticated object and context.

**Hypotheses.** Null: the intended verified object supplies accepted identity/context. Violation: node/text/status/trust or context mismatch grants authority. Benign: permitted unsolicited profile. Measurement failure: decoding, clock skew or observer reserialization.

**Evidence.** Compare valid/invalid lab-key assertions across login/request/logout/attribute-query handlers. Vary round trips, comments/PI/CDATA/mixed text, duplicate IDs/nesting/reference selection, error status, signature omission/invalidity, unreadable/empty trust, certificate anchors, issuer/destination/audience/recipient, time/correlation/replay. Trace received/canonical bytes, verified node and consumed identity; independently resolve usable and anonymous resource authority.

**Boundary/claim.** Inspect before lab assertion acceptance. Stop on foreign federation/privilege; retire sessions/replay fixtures/keys. Claim exact semantic/context failure and usable authority, not identity from signature presence or cookies.

<a id="preverification-parser"></a>

## Pre-verification parsing and incident evidence

**Decision/H0/H1.** Pre-auth parsers/canonicalizers/scanners must bound resources/buffers, never admit by error length. Null: bounded rejection. Violation: proven over-read/write, excess work or error-derived admission. Diagnostics are benign; unreached checks/unrelated crashes mislead.

**Evidence.** Inspect source/build, listener route and artifacts. In disposable instrumented processes compare valid/invalid absent/empty/valueless, length/termination classes with sanitizer/canary and branch controls. Detector errors certify no safety/patch state. Correlate artifact time/process and original input.

**Resource comparison.** Inspect limits. Vary declared depth/reference/transform dimensions independently within owner-approved bounds; fix others or declare interactions. Compare ordinary rejection and near-limit cases with independent parser-stage work/allocation and cancellation before cryptographic rejection, not request counts. Trace stages/recovery; observer overhead can mislead.

**Boundary/claim.** Memory/load risk needs accepted recovery. No live detector, extraction or amplification payloads. Stop unexpected bytes, budget/cancellation loss; erase dumps, dispose of processes, restore snapshots, verify delayed cleanup. Claim stage/range/root cause, not execution/persistence from crashes.
