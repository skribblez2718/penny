# File consumers and generated artifacts

Apply the mandatory [method](../method.md) per property: authorization, experiment/PoC records, limits, stop conditions and delayed cleanup. These are unrun designs, not authorization or findings; local fields add file-specific evidence.

**Ownership:** artifact bytes, metadata, transformation lineage, placement and serving provenance. Carry artifact identity to [XML/XSLT](representation-parsers.md#xslt-compilation-transformation-and-output), [template compilation](template-and-expression.md) or [final browser rendering](browser-execution.md#prove-interpretation-at-the-final-consumer) for their decisions. For remediation use [file handling](../../file-handling.md), [injection](../../injection.md), [egress](../../ssrf-egress.md) or [resource limits](../../resource-limits.md) for the demonstrated control; identity/browser findings follow their assessment owner.

<a id="path-resolution"></a>

## Authorize the object actually opened or mutated

**Decision.** Test decode/normalize/join/open, native paths, wrappers, links/junctions, collisions and late transforms against object policy. Distinguish read, write and second-order deletion; include directories, descriptors, repository/config artifacts and crawler-derived filenames. Record actual filesystem/namespace, suffix rules and final object identity.

**H0/H1.** H0: the final consumed object and operation remain authorized after every transformation. H1: a changed path or stored metadata reads/modifies a forbidden disposable sentinel. Public files and authorized restores are benign; client normalization, wrong platform, stale handles, reused process IDs and generic diagnostics can mislead.

**PoC compare.** Compare valid inside-root, nonexistent and forbidden outside-root synthetic objects. Preserve intermediate forms, resolved object/handle identity, actual bytes/hash and independent filesystem pre/post state. For deletion trace metadata write to eventual use. For exposed repository/config artifacts prove synthetic source match and incremental disclosure. Trace logs/sessions/uploads/mail/temp/utility output through read versus include. For wrappers/filters distinguish file selection, network access, transformed bytes and interpretation; labeled blind/error cases require an independent content oracle.

**Limits.** Inspect first; synthetic opens or mutations need exact object/action approval. Never sweep descriptors, protected files or guessed secrets. Stop unexpected target breadth, redirects or shared writes; restore sentinels, links and delayed cleanup state. Syntax is not escape; read is not execution; tokens are not accepted replay; deletion is not reinstall authority. Native transform faults require separately contained evidence.

<a id="temporary-lifetimes"></a>

## Correlate transient storage, validation and use

**Decision.** Test whether uploads, seekable backing files, proxy buffers, progress/session stores or open descriptors become available to another reader/interpreter within or beyond their intended lifetime. Inspect writer/reader serialization, process/runtime cleanup, unlink/handle lifetimes, timeouts and abnormal exits.

**H0/H1.** H0: temporary bytes retain storage/interpretation boundaries; consumed bytes equal validated bytes. H1: a changed or retained owned artifact crosses the forbidden reader/include boundary, or survives contrary to cleanup policy. Legitimate buffering, progress tracking and delayed cleanup are benign. Decompressed versus backing bytes, wrong namespaces, client-supplied paths, array fields, buffering and missed transient windows can mislead.

**PoC compare.** Inspect settings/valid flow. With separate disposable-worker approval compare sequential/overlapping fixtures, unchanged/changed bytes and normal/owner-approved abnormal exit. Synchronize; do not amplify races. Correlate raw diagnostics with live filesystem identity, descriptor/hash, creation/check/use/removal timeline and independent harmless include effect. Compare session writer/reader modes and strict ID behavior; progress-created sessions must be observed in the actual backend. Naming/wildcard claims need platform-matched controlled resolution, not exhaustive searching.

**Limits.** No hanging production streams, floods, stagers or crash campaign. Stop resource pressure or worker drift. Inventory and remove temporary files, session records, open handles and orphan residues; prove normal cleanup after restoration. Paths may be stale; readable unlinked buffers may not be includable; serializer warnings are not callbacks. Account for disk/worker retention separately from interpretation evidence.

<a id="upload-admission"></a>

## Separate acceptance from file provenance

**Decision.** Test whether name normalization, signature/type checks, multipart/structured body parsing or archive/media parser differences admit an object other than the one validated. Decisions: actual parser, metadata source, validator and final storage/extraction operation, not browser-selected filename.

**H0/H1.** H0: accepted bytes, metadata and extracted entries match the authorized consumer contract. H1: one representation yields fabricated server-path metadata, an unintended secondary format or a forbidden extraction object. Intentionally supported formats are benign. Signature-only assumptions, auto-rewrites, wrong parser, stale outputs and historical runtime behavior can mislead.

**PoC compare.** Compare one artifact across validator/consumer parsers; record hashes, names, inventories, resolved links and bytes. Include ordinary/wrapper or image/archive views where reachable; a prefix is not full validity. For archives trace metadata accessor, options and benign constructor separately. For extraction compare validator/extractor entry sets in a disposable tree. Compare valid multipart/structured baselines with changed metadata; verify file-copy/source provenance.

**Limits.** Authorize bounded synthetic ingestion/extraction separately. Stop unexpected paths, expansion or delegate activity. Remove archives, extracted trees, copied objects and jobs. Acceptance is not placement, publication or execution; opening an archive is not reconstruction, and reconstruction requires usable types before any callback claim. No exploit archives, bombs or real overwrites.

<a id="storage-authority"></a>

## Test write placement and delegated object authority

**Decision.** Test whether upload keys, renames/overwrites, storage policies, signing APIs or processing tokens grant excess object/action authority. Inspect tenant/owner, namespace/prefix, size, metadata, ACL, reuse/lifetime and operation/options binding. Include uploads that may become deployment/config material and page metadata that supplies helper write names.

**H0/H1.** H0: storage and signing authority matches independently established caller entitlement for the intended object, action, options and lifetime. Credential narrowing is one enforcement option, not the null itself. H1: a synthetic non-owner can write, sign or process a forbidden fixture, or select an outside-root target. Intended public objects, authorized deploys and approved transforms are benign. Wrong owner, stale URL, cached responses and token mismatch can mimic rejection or success.

**PoC compare.** Use two owned principals and labeled objects. Establish allowed operation; compare forbidden prefixes/owners/actions and cross-object token/options combinations. Preserve submitted policy, signer decision, emitted signed interaction and independent object pre/post state; never retain reusable credentials. For name collisions/links record final resolver target. For config/interpreter/startup consumers inspect mapping, trace harmless disposable loads and verify bytes, not extensions.

**Limits.** Inspect first; minimal writes need exact mutation scope. No real overwrites, secrets or production reload. Stop broad placement, ACL propagation or unowned processing; retire test grants/tokens and restore objects, links and delayed jobs. Signing is not receiver acceptance. Write is not delayed execution; evidence placement, interpreter, loaded identity and capability separately.

<a id="transformation"></a>

## Trace generated syntax and secondary resource authority

**Decision.** Ask whether rewriting, filters, image/media delegates, document metadata, stylesheet compilers, imports, plugins, inline languages, SSI/ESI or XML transforms convert data into instructions or gain file/network/process authority. Identify actual engine/options, activation, file manager, nested protocol, resolver, headers and every later interpreter.

**H0/H1.** H0: each transform retains its data/resource boundary and validates the representation actually consumed. H1: a changed field yields forbidden benign syntax/evaluation, an owned out-of-policy resource access or a seeded diagnostic disclosure. Intended composition, themes and transcoding are benign. Absent feature activation, stripped syntax, changed bytes, wrong engine and callback attribution errors can mislead.

**Select by mechanism.** All branches compare literal/allowed input with one harmless change, retaining original/transformed/final forms.

- Rewriters/filters: vary a field/encoding; independently parse secondary-format bytes. Interpretation requires a later owner, not byte change alone.
- LESS/imports: vary one allowed/denied local or owned-remote reference; independently capture resolution, redirect and raw diagnostic canary lineage. Plugins/evaluators need separate dispatch/effect evidence.
- SSI/ESI: compare disabled/literal, enabled and harmless changed fixtures; trace activation/evaluation and origin/edge output on the same artifact. Control cold/warm/reset caches and synthetic cookies; callbacks/headers alone are not evaluation.
- XML/stylesheets/delegates: preserve artifact, resolver and owned-receiver traces; hand phase/grammar decisions to [XSLT](representation-parsers.md#xslt-compilation-transformation-and-output). Native defects need isolated matched-build evidence.

**Limits.** Start with inspection; separately authorize isolated harmless transforms. No cloud metadata, internal scans, extraction algorithms or uncontrolled fetching. Native faults need disposable matched instrumented builds and independent sanitizer/root-cause evidence, not larger live inputs. Stop unexpected destinations/pressure and remove outputs, caches and jobs. Import, request, evaluation, host execution and disclosure differ; rejected imports do not qualify plugins.

<a id="publication"></a>

## Measure serving and later browser interpretation

**Decision/H0/H1.** Null: only validated bytes with intended metadata/context are served. Violation: premature publication or serving bytes/metadata contrary to the admission policy. Final browser effects need the separate browser owner. Inspect verdict timing, bytes, ACL/origin, status/MIME/disposition, redirects and mode. Executable meaning belongs to [browser rendering](browser-execution.md#prove-interpretation-at-the-final-consumer).

**Comparison/oracle.** Compare allowed/rejected fixtures pre/post-verdict: independent publication, hashes, verdict chronology, headers and final DOM/effect, not upload responses. For SVG/image, Markdown and document/direct/reference branches, preserve artifact hash, transformation lineage and serving metadata, then hand final DOM/interpretation decisions to [browser execution](browser-execution.md#prove-interpretation-at-the-final-consumer). Select only reachable consumer branches; stale CDN copies, rewritten bytes and delayed scans can misattribute publication.

### Download decisions and opening gates

**Comparison/oracle.** Hold inert bytes constant; independently vary route naming and response filename/disposition, then MIME under declared browser/platform settings. Compare render-versus-save, saved name/type/bytes/hash and route/header/default provenance. Include unchanged-name and render/save controls. Record gestures/confirmation/platform warnings separately. Saving is not opening: harmless interpreter tests need separate approval under the [actual interpreter](command-execution.md#falsifiable-experiment), with separate action/gate/effect evidence. No leak premise needed.

**Limits/claim.** Authorized owned fixtures only. Stop unexpected exposure/recipient/launch; remove originals, derivatives and saved files, revoke links, clear caches/queued scans. Name/type/acceptance is not execution. Defaults/preferences/warning suppression can mislead; claim measured stages only. Server fetching is separate.

<a id="generated-messages"></a>

## Keep message identity, structure and effects separate

**Decision/H0/H1.** Composer/transport/delivery normalizer must preserve recipient/field/counter meaning. Null: synthetic content stays data for the intended recipient/logical counter. Violation: one changed field selects a forbidden recipient/argument or splits a policy-equivalent counter. Approved aliases/forwarding/extensions are benign. Federation/link authority belongs to [identity resolution](identity-workflows.md#canonical-identity-registration-and-claiming); final interpretation belongs to [browser rendering](browser-execution.md#prove-interpretation-at-the-final-consumer), with the same message identity.

**Select by decision.** For composer/transport compare allowed and changed synthetic address fields in a mail/telephony simulator; independently capture envelope, message, benign argument vector and actual recipient. For normalization/counters compare independently established equivalent/distinct delivery identities and actual counter keys, not failed delivery. For replies/unsubscribe use an owned receiver; attribute sender/fetcher separately. Carry message IDs and verified/unverified fixture claims to [identity resolution](identity-workflows.md#canonical-identity-registration-and-claiming), and exact output/attribution to [browser rendering](browser-execution.md#prove-interpretation-at-the-final-consumer); HTML is not linking. Inspect reputation/quota effects or use a provider simulator, never a bounce campaign. Gateway rewrites, stale claims and suppressed delivery can mislead.

**Limits.** Inspect parsers; separately approve synthetic sending/linking, without paid delivery. Stop unplanned recipients, cost or real identity effects. Remove links, messages, accounts, counters and delayed retries. No lures, credential collection, OTP spray or suspension campaigns. Nondelivery/formatting is not authority; each interpreter/identity transition needs an effect oracle.

<a id="document-viewers"></a>

## Distinguish document, renderer and host execution

**Decision/H0/H1.** PDF writers/viewers, server renderers and host bridges have separate authority. Null: data cannot choose forbidden object structure/behavior or amplify writer entitlement. Violation: one changed fixture produces an independently observed forbidden benign action, seeded export, owned request or protected host-stub operation. Supported forms/assets/attachments are benign; disabled actions, inaccessible output, stale builds and viewer-local alerts can mislead.

**Comparison/oracle.** Pin writer/viewer/renderer build, policy, trigger, sandbox, principal, output ACL and completion semantics. Compare literal, inert and one structural change; independently parse writer output and correlate actual trigger/effect. For API/helper/bridge admission compare permitted/denied stub operations with actual dispatch. For server resources seed an owned local canary, trace file/receiver activity and inspect final attachments/output; record base/navigation and renderer identity. Trace writer/renderer/reader and job IDs through async, not just response, completion. Codegen/font defects need a matched isolated host trace, not larger inputs.

**Limits/claim.** Explicit disposable containment is required for script/file/host work. No secrets, credential-login chains or uncontrolled requests. Stop unexpected process/file/network effects; remove documents, attachments, caches, profiles and delayed jobs. Document actions, origin JavaScript, privileged scripting and native escape are distinct claims; name the observed realm, principal, capability and output access.

[Scanner/cost comparisons](upload-verdicts-and-cost.md) require independent admission/cost oracles.
