# Assessing browser-origin and interaction boundaries

Mandatory [method](../method.md): per-property experiment/PoC records. Separately approve active fixtures/operator limits; stop on scope, identity, baseline, observer, containment or recovery loss. Verify delayed cleanup.

<a id="intent-and-ambient-authority"></a>

## Request intent and ambient authority

**Property/decision.** Mutation/login gates and client/transport request builders must bind the actual operation to informed identity/intent; unreadable output does not prevent mutation.

**Hypotheses.** Null: untrusted origins cannot cause forbidden authenticated action. Violation: proof/source/representation/routing variation commits it. Benign: another verified intent mechanism. Measurement failure: absent cookies or recovery-added valid state.

**Evidence.** Compare intended and denied owned-origin actions. Vary token omission/empty/shape/binding, unbound double-submit cookie, method/type or origin/referrer (missing/opaque/misleading). Include sibling/redirect/recent-cookie, frontend/import, local-service, forced-login/stored-content and socket/recovery paths. Observe actual credentials, identity, charged attempts and independent committed state.

Supporting comparisons: [deferred authority](browser-comparisons.md#deferred-authority), [serialized requests](browser-comparisons.md#request-construction), and [current-document DOM/method access](browser-comparisons.md#current-document-access-and-retained-references). This owner decides request intent.

**Boundary/claim.** Reversible fixture action only; stop before real commands/settings. Restore state/tokens. Claim observed identity/operation, not intent from same-site or token presence.

<a id="cross-origin-reads"></a>

## Cross-origin response authority

**Property/decision.** CORS/Fetch and inclusion serializers must authorize actual browser readability; emission, reading and mutation are different outcomes.

**Hypotheses.** Null: unauthorized origins cannot read private output. Violation: origin matching, delegation or inclusion exposes it. Benign: public output/approved delegate. Measurement failure: proxy lacks browser authority or preflight/cache blocks the request.

**Evidence.** Compare private/public synthetic responses under allowed, distinct and opaque origins; vary hostname/parser matching, compromised sibling/partner trust, method/header and credential mode. Trace actual preflight, emission and readability. Separately evaluate local/internal reachability/authentication, script/JSONP inclusion and proxy/popup initiator context; a proxy result is not victim-browser access.

**Frame comparison.** Compare owned URL/inline/data frames and one sandbox/credentialless grant change against a restricted baseline. Preserve origin/base, ancestry, DOM-access, credential/storage partition and child policy; independently observe canary access. Credentialless fetch is not DOM isolation. Cooperating frames are benign; stale documents, assumed inheritance and unsupported options mislead.

**Boundary/claim.** Owned reads only; stop on unexpected data. Clear profiles/caches/tokens. Claim actual readability/mutation, not authority from headers/proxy results.

<a id="response-cache-boundaries"></a>

## Response grammar and representation reuse

**Property/decision.** Header serializers, cache keys and child-document policy must preserve grammar/representation/execution boundaries, including static and error responders.

**Hypotheses.** Null: stored/child representations retain intended restrictions. Violation: metadata changes grammar/cache context or child policy adds execution capability. Benign: independent less-restricted content. Measurement failure: stale cache/MIME or assumed inheritance.

**Evidence.** Compare normal/error, fresh/cached and parent/child responses with one serving-path/metadata change. Inspect actual bytes/MIME, origin, policy and cache keys. Trace CORS-fetch representation reuse during navigation and harmless child execution separately. Do not induce oversized production errors or assume parent policy inheritance.

**Boundary/claim.** Isolated browser fixtures; stop on shared contamination. Purge owned entries. Claim additional child/cache capability, not the initial execution flaw.

<a id="cookie-delivery"></a>

## Cookie scope, identity and parser agreement

**Property/decision.** Browser storage/delivery and edge/backend parsing must agree on name/scope/identity. Lower-trust cookies cannot choose protected authority; HttpOnly cannot constrain server reflection.

**Hypotheses.** Null: low-trust cookies cannot change authority/confidentiality. Violation: scope, duplicate/name/delimiter interpretation selects identity or discloses values. Benign: intended sharing. Measurement failure: reconstructed headers hide order/partition.

**Evidence.** Compare valid and low-trust fixture cookies; vary host/path/scheme/lifetime/transport, parent-scoped duplicates, name/prefix/encoding, nameless/quoted/escaped/split/legacy delimiters. Preserve Set-Cookie, wire Cookie and backend parse/identity; browser order and server duplicate selection are separate facts. Observe partition/site attachment, shared-host services/ports and diagnostic reflection/value absorption.

**Boundary/claim.** Owned cookie influence only; stop on real credentials/siblings. Clear jars/sessions. Claim delivery/disclosure/identity separately; ordering/prefixes require build evidence.

<a id="cookie-session-transitions"></a>

## Cookie fixation, donation and renewal

**Property/decision.** Session renewal and CSRF binding must prevent caller-known pre-login state from choosing authenticated authority and make the acting account explicit.

**Hypotheses.** Null: renewal binds/retires pre-login capability and makes identity explicit. Violation: caller-known state survives or actions use a donated account. Benign: explicit switching. Measurement failure: hidden replacement/auto-login.

**Evidence.** Compare fresh pre-auth, authenticated and wrong-account fixtures. Vary supplied/donated cookie or renewal ordering; trace actual replacements, principal and protected state independently of UI. Check both old/new capabilities and CSRF binding.

**Boundary/claim.** Owned login/action only; stop on ambiguous identity. Retire all sessions. Claim proven fixation/donation effects, not a stable cookie alone.

<a id="cookie-resource-effects"></a>

## Cookie resource effects and observable state

**Property/decision.** Jar eviction, replacement and request-size rejection must not enable forbidden authority, availability loss or state oracles. Jar/context selection is a prerequisite.

**Hypotheses.** Null: low-trust growth cannot create forbidden authority, loss or disclosure. Violation: eviction/replacement, profile rejection or labeled secret-dependent events do. Benign: intended quota rejection. Measurement failure: MIME/cache/routing/partition artifacts.

**Evidence.** Inspect actual limits; assume no safe constant. In an approved disposable profile, compare labeled secret-positive/negative and benign cases under bounded growth. Observe jar eviction, replacement eligibility, backend acceptance, scope/priority/access history/partition, attachment, arrival and load/error events. Control MIME/cache/routing/blocking; eviction is not in-place HttpOnly modification.

**Boundary/claim.** Pressure needs explicit risk acceptance/disposable recovery. Stop before sibling effects; clear profile and verify access. Claim local loss/replacement/bit separately, not extraction.

<a id="navigation-and-disclosure"></a>

## Navigation destinations, opener and URL observers

**Property/decision.** URL validation/decode/reuse, navigation, loaders and opener relationships must constrain actual destinations; URL history/referrer/log observers have separate confidentiality limits.

**Hypotheses.** Null: consumed navigation/window relationships preserve authority/confidentiality. Violation: destination/representation/opener confusion or URL observers cross policy. Benign: approved destination/disclosure. Measurement failure: redirect following/dynamic policy/retained window.

**Evidence.** Compare permitted/denied owned destinations; vary encoding, decoded-versus-raw reuse, path/fragment, active scheme/upload, redirect/loader chain or creation context. Trace final origin and separately observe script execution/opener navigation across named/script-opened/redirected windows and effective opener/isolation settings. Use synthetic URL canaries and owned history/log/referrer/analytics observers, including dynamic policy changes.

**Boundary/claim.** Owned harmless navigation; no phishing. Stop on external handlers. Clear windows/history/logs. Claim navigation/disclosure/execution separately; opener is not DOM read.

<a id="message-recipient-lifetime"></a>

## Message recipients and document lifetime

**Property/decision.** Send/release and listener lifecycle must bind recipient document/origin/transaction, not a retained window. Popup/opener/WebView and nested frames require their actual navigation graph.

**Hypotheses.** Null: only intended documents receive canaries. Violation: navigation or release ordering delivers to a replacement. Benign: intended transition. Measurement failure: absent listener, removed/null source or observer timing.

**Evidence.** Compare stable intended and wrong-origin recipients with one replacement/release-order interaction. Trace nested hierarchy/navigation permissions, retained references, child scheduling, reload/ack/cleanup, source removal/nullification, sandbox and listeners across frame/popup/opener/WebView paths. Independently observe canary delivery and any sink effect; authorization responses also need transaction binding.

**Boundary/claim.** Bounded canaries only; no interception/scheduler blocking. Stop on recipient uncertainty; close windows/listeners. Claim observed lifecycle-specific delivery, not SOP defeat.

<a id="message-guards-and-sinks"></a>

## Message authentication and composed sinks

**Property/decision.** Receiver/relay guards and typed/generated sinks must authorize sender capability and content. Origin text, source references, bypass tokens and relay trust are not interchangeable.

**Hypotheses.** Null: unauthorized/missing/opaque contexts cannot invoke protected sinks. Violation: guard/reference/type failure accepts a forbidden message. Benign: explicit delegation. Measurement failure: wrong listener/object or unobserved sink.

**Evidence.** Compare valid delegate/denied sender; vary substring/regex/missing/isTrusted-only guards, opaque serialization, clobbered frame reference, initialization/null/undefined or clone/immutable-property assumptions. Trace DOM/prototype/navigation, owned telemetry-log routing, origin-as-script-host persistence and generated-script sinks. Separately check lower-trust reusable bypass-token exposure and public-output prediction.

**Boundary/claim.** Canaries only; effects need approval. Stop on unexpected fetch/code. Remove rules/logs/tokens. Claim guard/flow/execution separately, not opaque-principal equivalence.

<a id="visible-intent"></a>

## Framing, gesture and displayed meaning

**Property/decision.** Ancestor policy, hit testing/compositing and confirmation/consent must align visible action/values with committed authority. Frameability alone is not interaction.

**Hypotheses.** Null: displayed action/values match authority and no state leaks. Violation: obscured/transformed gestures commit or disclose forbidden state. Benign: informed approval. Measurement failure: focus/zoom/alignment/cookie/recording artifacts.

**Evidence.** Compare visible harmless confirmation and denied framing/interaction. Vary ancestor/response policy, prefill/drag/multiple clicks, popup/double-click focus, visual filter or sandbox browser-auth UI. Trace effective invalid/meta/report-only/conflicting policies/frame-busters, events and committed state. Label visual-secret states independently; prove self-only-to-other-session execution separately. Include consent and privileged injected UI effects.

**Boundary/claim.** Synthetic interaction only; no deception/real credentials. Stop on unknown privileged effects; restore state. Claim observed stages separately, not a universal bypass.

<a id="extension-and-approval-ui"></a>

## Extension, autofill and passkey approval

**Primary decision.** Visible fill/approval must bind to the intended data destination, relying party and transaction. Installation belongs to [extension admission](browser-execution.md#test-extension-admission-and-capability-boundaries); runtime caller/handler grants belong to [privileged dispatch](platform-supply.md#extension-callers-and-privileged-dispatch). Resource exposure alone proves neither.

**Hypotheses.** Null: unavailable or obscured controls cannot approve a forbidden fixture operation. Violation: an actual handler fills synthetic data into the wrong destination or approves another fixture session. Intended informed approval is benign; locked state, layering or an unavailable handler can invalidate the comparison.

**Evidence.** Record browser/extension builds and a valid synthetic vault/device. Compare visible fill/approval and denied controls; vary only obscuring/rendering or transaction binding. Trace shadow/top-layer/hit-target state, actual handler dispatch, synthetic fill destination and independently committed relying-party transaction. Compare challenge, account, relying party and initiating session for passkey approval; do not presume build-specific behavior.

**Boundary/claim.** Synthetic vault/approval only; no deceptive interaction with real users. Stop on real credentials, unexpected recipients or unknown privileged effects; clear vault/profile/approvals and restore fixture transactions. Claim visible intent, handler, fill and transaction stages separately, not advisory applicability or installation/runtime authority.

<a id="compromised-parent"></a>

## Pre-existing parent control and observation coverage

**Property/decision.** Parent/child lifecycle and frame-input boundaries constrain already-compromised same-origin authority. Login isolation does not establish protection or amplification without measurement.

**Hypotheses.** Null: control stays within established origin/lifetime/input bounds. Violation: substitution/entry reaches another synthetic session. Benign: shared same-origin authority. Measurement failure: navigation or lost instrumentation breaks observation.

**Evidence.** Declare prior parent execution. Compare stable same-origin observation with cross-origin/lifetime controls; vary navigation or inert payment/autofill frame substitution. Trace instrumented documents through SPA/reload/escape and POST-only/isolated-login entry; observe synthetic input destination and principal independently. No continuous visibility inference from a stale instrument.

**Boundary/claim.** Disposable observation/substitution only; no implants/skimmers. Stop on uncontrolled data/navigation; remove instrumentation. Claim transient visibility, not initial execution/persistence.

<a id="namespace-trust"></a>

## Namespace ownership and inherited trust

**Property/decision.** Parent/authoritative DNS, provider admission and allowlists must bind current ownership. Expiration, dangling services, wildcard/lame delegation and retained browser origin are separate decisions.

**Hypotheses.** Null: another account cannot inherit namespace/trust. Violation: ownership evidence/lab rebinding establishes forbidden inheritance. Benign: reserved/validated service. Measurement failure: caches, wildcards, resolver fallback or error fingerprints.

**Evidence.** Compare owner inventory, parent/authoritative records and current provider admission for bound/unbound fixtures. Vary delegation/alias/resolution only in owned labs. Establish wildcard scope, inherited CORS/same-site/OAuth-callback/CSP and distinct DNS/mail/TLS prerequisites. Record browser retained origin, destination, cache/resolver/fallback/network permission and independent service effect; fingerprints alone cannot prove claimability.

**Boundary/claim.** No domain/zone claim, certificate or mail interception. Lab rebind needs scope; stop on foreign effects. Restore records/TTL effects. Claim each ownership/capability stage separately.
