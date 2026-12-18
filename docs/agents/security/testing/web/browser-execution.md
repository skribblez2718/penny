# Browser execution and client authority

Apply [the assessment method](../method/method.md) and its full experiment/PoC contract to every section. Designs, not authorization/findings; verify build-specific behavior.

For each property instantiate the method's authorization, fixture, baseline/control, independent oracle, pre/post-state, reproduction and redaction record. Inspect first; active fixtures require separate approval and actual operator effect limits. Stop scope, baseline, observer or containment loss; restore state and verify delayed effects. Missing prerequisites are blocked/inconclusive; negatives cover only exercised cases.

**Ownership:** this page owns final browser interpretation, DOM effects, lifecycle execution/persistence and extension installation/activation. Origin/message authority and labeled cross-origin observations below are supporting compatibility routes, not parallel primary experiments. [File consumers](file-consumers.md#measure-serving-and-later-browser-interpretation) owns serving provenance; [platform supply](platform-supply.md#extension-callers-and-privileged-dispatch) owns extension runtime dispatch and effective grants; [browser origins](browser-origins.md#extension-autofill-and-passkey-approval) owns visible fill/approval binding. Carry exact artifact and context identity between these stages.

<a id="rendering"></a>

## Prove interpretation at the final consumer

**Decision.** Test executable meaning at final HTML/attribute/script/URL/event consumers. Trace reflected/stored/async/report/SDK/mail inputs through extraction, JSON embedding, charset, normalization, sanitization and reassembly. Record scripting mode, MIME/status, redirects, load type, trigger and viewer identity.

**H0/H1.** H0: the final representation retains its intended data meaning. H1: the changed input produces an attributed harmless execution effect in the receiving realm. Intended rich formatting or public callbacks can explain markup; stale bytes, invalid grammar, an untriggered event or helper execution can mimic or hide the result.

**PoC comparison.** Compare inert text, permitted formatting and one context-specific change; preserve received bytes, intermediate representations, final live DOM and an independent effect trace. Test JSON inside its actual enclosing HTML grammar, not just a standalone decoder. Distinguish JS strings/templates, expressions/declarations, callback selection and classic/module scope. For dependencies/SDKs compare fetched and executed hashes.

**Limits.** Use only authorized harmless browser fixtures. Stop before collecting credentials or acting as another real user. Restore rendered fixtures and generated artifacts. Reflection establishes influence, not execution; execution in a self-only route does not establish delivery to another principal. Synthetic read/action evidence is required for impact; native/WASM or host execution is a separate boundary.

<a id="scriptless"></a>

## Assess presentation and non-script effects

**Decision.** Determine whether untrusted text, markup or metadata can impersonate a service decision, add apparently trusted controls, capture following content, alter form membership/parameters, set cookies or redirect navigation. Decisions: tokenizer/tree, accessible attribution, form entries, metadata and action gate—not just script detection.

**H0/H1.** H0: ownership and intended action/destination survive rendering. H1: a synthetic canary or committed fixture action crosses that policy without the intended authority. Attributed user content, approved refreshes and intentional form controls are benign alternatives. Parser recovery, duplicate fields, autofill, preview differences, pre-existing cookies and a direct tester click can invalidate attribution.

**PoC comparison.** Compare neutral synthetic content against service-owned UI; vary association, boundary or destination. Preserve original markup, live tree, resolved base/form/control properties, accessibility ownership, actual serialized submission, cookie pre/post state and owned recipient receipt. For UI effects record hit target/path, ancestry and interaction; no deceptive overlays or real users.

**Limits.** Inspect rendering; separately authorize visible fixture actions. Stop on unintended fields, recipients or protected actions. Remove injected nodes and restore cookies/forms. Non-script disclosure/workflow effects are not XSS, nor harmless by default. Context-name carryover uses [context-name retention](browser-observation.md#context-name-retention-and-later-readability); cross-origin load distinctions use the observation owner. Execution impact needs [effective context reads](browser-comparisons.md#effective-context-reads).

<a id="authority"></a>

## Measure origin, message and window authority

Supporting compatibility route: [browser origins](browser-origins.md) owns [cross-origin reads](browser-origins.md#cross-origin-response-authority), [message admission](browser-origins.md#message-authentication-and-composed-sinks), [recipient lifetime](browser-origins.md#message-recipients-and-document-lifetime) and [navigation/opener authority](browser-origins.md#navigation-destinations-opener-and-url-observers). Use those owners' allowed/denied context comparisons and independent recipient/state oracles. Carry current origin, source/frame, sandbox, activation, navigation and dispatch identity; a retained reference is not continuing authority. This page owns only the separately traced final rendering/DOM effect. Host, file and socket authority require their own consumer decisions.

<a id="state"></a>

## Separate lifecycle, persistence and state channels

### Registration and scope

**Property/control/outcome.** Unapproved worker sources/scopes must not gain control. Compare approved/unapproved inert owned sources in fresh profiles; independently record fetched hash, registration, activation and actual controlled URLs. Prior registrations or a waiting worker can misattribute control.

### Imported dependencies

**Property/control/outcome.** Registration does not authorize arbitrary dependency execution. Hold it fixed; compare allowed/denied inert imports and one input-selected dependency. Record resolved/fetched/executed hashes and an independently traced harmless worker effect. A fetch or import failure alone is not execution; caches can substitute old bytes.

### Stored input and later consumption

**Property/control/outcome.** A stored value must retain its authorized meaning at a later reader. Compare clean storage, benign write and one changed write; carry revision and bytes to an independent consumer effect. Stale records or observer writes can manufacture the signal.

### Seeded automation

**Property/control/outcome.** Seeded bots must not transfer forbidden authority. Compare fresh/seeded disposable bots across approved/denied navigation, using synthetic canaries and independently observed origin/principal and read/effect. Helper execution or mistaken bot identity confounds attribution; never use production bots.

### Post-repair persistence

**Persistence decision.** Test whether old storage, cached code, history restoration or workers/imports cause later unauthorized execution after a fixture policy repair. Record exact bytes/headers, controlling worker/scope, heap restoration versus new execution, offline state and dispatch identity.

**H0/H1 and comparison.** Null: repaired state no longer controls later execution. Violation: matched old/new-policy and clean/prior-profile fixtures produce a forbidden harmless final-consumer effect. Compare fresh/restored navigation and online/offline behavior; independently correlate worker control, responses and execution traces. Intended offline use or heap restoration is benign. Waiting workers, stale cache, revalidation and missing frame coverage can mislead.

**Supporting observation handoff.** Labeled cross-origin distinctions, XSSI and context-name/load observers belong to [cross-context observation](browser-observation.md#cross-context-observation-channels); cache hit/control attribution belongs to [cache state](browser-observation.md#cache-state). Use [cross-origin reads](browser-origins.md#cross-origin-response-authority) for actual canary readability. Inclusion differences are not disclosure and local cache reuse is not shared poisoning.

**Confounders.** Intended imports, storage and automation are benign; waiting workers, observer writes, stale records, helper execution and mistaken bot identity can misattribute effects. Each comparison needs its own valid baseline/change/oracle.

**Limits.** Registrations and seeded automation require separate approval and a disposable profile. Stop unexpected background requests; unregister workers, clear owned caches/storage, close contexts and verify later navigation/delayed work. Claim only observed lifecycle execution, not every restored heap or observation channel.

<a id="styles"></a>

## Test style-driven disclosure and interaction

**Decision.** Test selectors, relations, conditional values, imports, fonts/layout, fallbacks and text fragments for synthetic disclosure or outer-control effects. Decisions: computed style, fetch, hit testing and handler. Inspect paste/insertion through sanitization completion, including transient states.

**H0/H1.** H0: style authority cannot disclose protected state or obtain unintended UI/input authority. H1: known-label fixture values determine an owned request or protected action. Normal assets, permitted labels and layout are benign. CSP, cascade, cached fonts, hidden/visible eligibility, attribute/property differences and ambiguous substring matches can mislead.

**PoC comparison.** Use finite known values, present/absent controls and hidden/visible relatives; retain raw, serialized, reparsed and computed CSS, request initiators, resource logs and explicit activation. Compare fragments with every compatible source string; repeated or positionless fragments do not uniquely reconstruct a secret. Test bounded import/evaluation sequences only under actual operator limits. For pseudo-elements/labels capture hit target and handler state. Use synthetic keystrokes; distinguish agent rendering, accepted instructions and denied/dispatched tools.

**Limits.** Authorize isolated style/interaction fixtures separately. Stop on unexpected traffic, input capture or pressure. Remove styles, caches and any scheduled imports. CSS effects do not establish JavaScript execution. A CSSOM mismatch needs a forbidden effect, not serialization differences. Verify historical behavior in the recorded build.

<a id="bindings"></a>

## Inspect DOM substitution and mutable trees

**Decision.** Test names/IDs, collections/coercion, forms, parser repair and shadow/templates for trusted-binding substitution or inspection bypass. Record the exact node, property owner/type, lookup time, tree order and sanitizer/serializer/insertion APIs.

**H0/H1.** H0: untrusted nodes cannot supply trusted configuration, bypass inspection or change protected form ownership. H1: a controlled node graph selects a forbidden destination or synthetic decision/effect. Deliberate named access and encapsulation are benign. An own property, late hook, wrong readiness/order, omitted shadow subtree or unsupported option can mislead.

**PoC comparison.** Compare a trusted own binding with absent/duplicate/nested named fixtures; record resolved graph, coercion and native-property control. Observe both sanitized output and final live tree after root recovery, namespace repair, declarative shadow/template insertion, cloning and serialization. For closed roots record seeded canaries, pre-init hooks, copied bytes and options. Trace config to consumer/effect, including external-control submissions.

**Limits.** Mutate only authorized disposable trees; stop real-data/uncontrolled navigation. Restore nodes, references and hooks, including retained clones. Collisions/subtree exposure are not execution. Same-realm hooks do not establish an origin breach. SVG animation, stylesheet/header transforms and unchanged image/direct/reference reuse require separate context comparisons under the final-rendering property.

<a id="extensions"></a>

## Test extension admission and capability boundaries

**Decision.** Test resource exposure, startup validation/fallback, publisher identity/collisions, enterprise precedence and launch gates. This section owns installation and activation, not runtime dispatch. Record build/features, actual profile, policy origin/refresh, artifact hashes/paths and loaded identity.

**H0/H1.** H0: profile writes, public IDs and recovery do not substitute for installation authority, under installation policy. H1: a controlled artifact is activated contrary to policy or installation fallback activates an unapproved fixture. Approved developer loading, migration or public resources are benign. Prior installs, regenerated metadata, UI-only identity, debug sidecars and wrong profiles confound results.

**PoC comparison.** Inspect policy and manifest first. In an authorized disposable profile compare approved/unapproved artifacts and intact/missing integrity metadata; trace validation, fallback, conflict resolution and activation chronology. For process keys record OS access rights and synthetic use, not recovery recipes. Correlate loaded hash/identity with the installation decision. Runtime API, native-bridge and socket effects are supporting follow-up under [privileged dispatch](platform-supply.md#extension-callers-and-privileged-dispatch), not installation proof.

**Limits.** Same-user write/debug access is not a remote foothold. No persistent install, real keys or concealed launch. Stop unplanned activation/traffic, restore profile/registrations/metadata and verify clean startup. Execution is not all host/native/network authority; pre-held capability is not escalation. Reachability and execution still need separate oracles.

<a id="instrumentation"></a>

## Keep tools from manufacturing the finding

**Decision.** Attribute behavior to the actual artifact, not a debugger, generated PoC, hook, replay or changed policy. Record consume timing, bytes/hash, map, frame coverage and all overrides/mutations/weakened settings.

**H0/H1.** H0: the original input reaches the attributed consumer under the recorded normal configuration. Violation of the evidence claim: only altered fixtures expose the path, or the tool's classification disagrees with the observed effect. Intended diagnostics are benign; stale maps, canary collisions, request-start breakpoints and missed frames are measurement failures.

**PoC comparison.** Pair normal/modified traces, baseline and inert control. Preserve emitted cases, original response, transformations, scoped call stack and independent harmless effect. For message replay preserve feasible origin/source/identity/state, not a privileged console impersonation. Separate prototype write, inherited read, DOM binding substitution and final sink effect. Record dimensions, omissions, deduplication and stops; scanner completion is not coverage.

**Limits.** Inspect first; hooks/overrides require explicit owned-fixture authorization and restoration. Stop if instrumentation changes the claimed boundary or loses chronology. Remove hooks, restore policy and repeat the baseline. Screenshots/maps/generated exploits/helper alerts are not target execution. Modified-client evidence covers only altered paths until normal reproduction; otherwise report that transfer limit.

<a id="numeric-runtime"></a>

## Follow grammar, numeric and host transitions

Supporting route: [browser runtime experiments](browser-runtime.md#follow-grammar-numeric-and-host-transitions) owns the mechanism-specific numeric, binding, callback, source-correspondence and client-selection comparisons. Preserve build and artifact identity across the handoff; none implies host authority.
