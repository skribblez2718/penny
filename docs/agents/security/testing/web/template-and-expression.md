# Assessing template and expression authority

Read [the method](../method/method.md). Designs below are not findings, payloads, authorization or product guarantees. Verify version-sensitive behavior through primary documentation or controlled observation.

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants. Local N/V means null/violation; hypotheses must be fixed before execution.

## Client compilation and transformation order

- **Goal/decision:** Test whether browser-controlled text becomes template source at mount/compile, or gains authority through sanitization, DOM repair, directives, events or inherited compiler options.
- **N/V:** N: untrusted values stay inert and compiler policy is unchanged. V: one fixture value becomes an evaluated instruction or an inherited option changes generated behavior.
- **Benign/error:** Trusted template authoring and intended event bindings may explain evaluation; server rendering, reconstructed inspector views, runtime-only builds and pollution left by a previous case can mislead.
- **Setup/control/oracle:** Pin framework/build, compiler availability, mount roots, delimiter/event rules and transformation order. Compare literal baseline, inert lookalike and harmless deterministic expression; record response bytes, pre-mount DOM, each rewrite, generated code and post-mount DOM with an independent compiler trace. Compare clean/modified/recovered inherited state separately.
- **Outcomes/limits:** Only a client-attributed evaluation establishes client template control. A DOM rewrite alone does not establish execution or authority. Alternate syntax and compiler pollution are distinct preconditions, not universal framework behavior.
- **Class/stop/cleanup:** Inspect first, then a fresh owned profile/build. Escalate only to a local fixture effect; no escape strings or gadget enumeration. Stop on shared-state reach; restore prototype/options, caches and profile.
- **PoC:** Preserve all representations, exact compiler options, instruction attribution and isolated local effect. Record unsupported frameworks, alternate delimiters and modified-build transfer limits.

## Server template source and deferred compilation

- **Goal/decision:** Test the data/source decision at compile/from-string, stored preview/export/mail jobs, loader/handler selection and developer event channels that generate server components.
- **N/V:** N: untrusted model values never become source and loaders stay within authorized templates. V: an owned record, path, event attribute, include or layout selects/compiles unauthorized fixture source.
- **Benign/error:** Authorized template repositories or development playgrounds may intentionally permit this; stale previews, unsaved records, unavailable handlers and HTTP-only observation of a live event channel can hide the real path.
- **Setup/control/oracle:** Identify renderer/build, route, event state, loader base/handler and worker. Compare fixed-template data, literal lookalike and harmless source evaluation; correlate saved/reloaded artifact IDs, selected canonical paths, generated source, compiler trace and final job output independently.
- **Outcomes/limits:** Rendering template-shaped data through a fixed template is not source injection. Persistent storage is not a universal prerequisite. A handler may compile before a later containment check; trace order rather than infer it from final rejection.
- **Class/stop/cleanup:** Inspect first; synthetic render jobs only with accepted outputs. No upload/log poisoning chains. Stop before unknown includes, writes or destinations; remove records, jobs, loader artifacts and generated output.
- **PoC:** Keep exact input and selected source, full store-to-consumer chronology, event/job IDs and independent expected result; enumerate untested asynchronous and alternate artifact routes.

## Compilation options macros and caches

- **Goal/decision:** Test request-data/options merging, recompilation/cache selection and macro/compiler transformations independently of render-time restrictions.
- **N/V:** N: only trusted settings affect compilation and rejected source has no forbidden compile-time effects. V: an input option or compile transformation causes a declared forbidden grammar change or operation. Intended compilation/code generation is not itself a violation.
- **Benign/error:** Trusted macros and explicit render configuration may be intended; warm caches or instrumentation-injected options can make current input appear irrelevant or powerful.
- **Setup/control/oracle:** Pin compiler/runtime configuration, cache keys and initial cache state. Compare inert data, trusted-option baseline and one synthetic untrusted option/macro change; independently trace option binding, compile phase, generated-code identity and render phase.
- **Outcomes/limits:** A render sandbox does not by itself prove compilation confinement. Cached output cannot identify the current source; distinguish cache hit, fresh compilation and execution.
- **Class/stop/cleanup:** Inspect first; bounded disposable-build comparison if needed. No executable macro or cache-poisoning recipes. Stop at the harmless discriminating effect; restore options, compiled artifacts and cache baseline.
- **PoC:** Retain effective options, code/cache identities, phase-specific effect timestamps and clean reproduction; record effects left even when rendering fails.

## Context confidentiality and account transitions

- **Goal/decision:** Test preview object selection and exposed model/configuration/authentication fields even when a template sandbox blocks execution.
- **N/V:** N: only entitled fixture objects and approved fields enter context. V: a forbidden synthetic owner’s value or protected individual canary is rendered.
- **Benign/error:** Public placeholders or delegated shared previews may be intended; stale selectors, broad serialization errors and a preauthorized session can obscure attribution.
- **Setup/control/oracle:** Use two owned principals/tenants, labeled objects and individual synthetic field canaries. Compare owner/non-owner selection with independently observed renderer-bound IDs and output. If separately approved, compare a newly issued synthetic token’s visibility, expiry/use state and verifier acceptance in a clean lifecycle.
- **Outcomes/limits:** Confidentiality failure does not require host execution. Token visibility alone is not account authority; a harmless account-state transition requires independent verifier and audit evidence. Do not infer inaccessible individual fields from whole-object serialization failure.
- **Class/stop/cleanup:** Inspect context first; use synthetic preview reads, then only separately authorized fixture transitions. No live tokens or broad object dumps. Restore sessions/account state and revoke test artifacts; audit delayed notifications.
- **PoC:** Keep field-level lineage, selected identity/object, minimized output and optional token lifecycle/effective-principal proof without retaining reusable token material.

## Expression resolvers and indirect capabilities

- **Goal/decision:** Test EL, SpEL, OGNL and template member resolution as distinct evaluators: scope objects, constructors, methods, wrappers, setters and indirect APIs may expose different authority.
- **N/V:** N: forbidden capabilities remain inaccessible through every exercised access form. V: a harmless indirect call, scope mutation or property-based routing expression exceeds policy.
- **Benign/error:** Trusted administrative expression fields or registered safe helpers may be intended; wrong context implementation, module/version assumptions, parser errors and unstable method/class indices can mislead.
- **Setup/control/oracle:** Pin engine, context, actual request-header or writable-property source and effective principal. Compare valid restricted expression, inert input and paired permitted/forbidden direct/indirect calls. Observe resolver/dispatch trace, before/after scope and an independently checked harmless protected action.
- **Outcomes/limits:** An EL result does not establish SpEL/OGNL behavior. A fixed header route says nothing about writable configuration. State mutation becomes an authority claim only when a later decision consumes it; blocked class creation does not settle methods on existing objects.
- **Class/stop/cleanup:** Inspect exposure first; use disposable instrumented contexts for capability tests. No reflective escape chains or session-admin recipes. Restore scope, setters and configuration, then recheck baseline.
- **PoC:** Keep exact context/member policy, chosen source, resolved call path, effective identity and consumed state; record modified-context and untested indirect paths.

## Server JavaScript and host bridges

- **Goal/decision:** Test evaluator/function-constructor source separation, local/global bindings and cross-context supplied objects at the real server JavaScript sink.
- **N/V:** N: input stays literal or policy-confined; host capabilities remain unavailable. V: a deterministic benign expression or instrumented host callback exceeds the assigned policy.
- **Benign/error:** A legitimate calculator or intentionally exported bridge may permit behavior; application arithmetic, module-mode differences, blocked egress and a harness-added privileged object can misattribute it.
- **Setup/control/oracle:** Identify runtime/build, module mode, sandbox implementation and minimal supplied-object inventory. Compare literal baseline, inert/type-sensitive control and one source/context change; independently trace evaluator entry, resolved bindings, host dispatch and a fixture-local state effect.
- **Outcomes/limits:** Evaluation is not host execution; name exact exposed capability and principal. Blind silence is inconclusive without a checked observer. A callback must be correlated with the evaluator rather than application prefetch.
- **Class/stop/cleanup:** Inspect first; isolated synthetic evaluation only. No busy loops, module-loading chains or process commands; stop before availability effects. Remove callbacks/state and restore normal context inventory.
- **PoC:** Preserve actual evaluator input, context configuration, independent expected value and host-side trace/effect; record untested modes and production-transfer limits.

## Template output and resource effects

- **Goal/decision:** Test model methods, setters, configuration helpers, includes/resource loaders and output encoders as separate state, I/O, host and browser boundaries.
- **N/V:** N: forbidden fixture mutations, reads/fetches and active output remain unavailable. V: an independently observed benign effect crosses one of those boundaries.
- **Benign/error:** Trusted rich markup or sanctioned resource helpers may be intentional; text reflection, stale generated files or a different preview/viewer can look like execution.
- **Setup/control/oracle:** Pin engine/environment (ordinary versus sandboxed), supplied objects, selected loader and final output type. Compare approved helper/output baseline, inert control and one alternate access/statement/output form; observe state audit, filesystem/network trace or a fresh browser independently as appropriate.
- **Outcomes/limits:** A surface-filter miss is not necessarily a capability violation; prove the same prohibited semantic operation. File writes, rendered markup, resource requests and host execution require different oracles. Debug/global exposure is field-specific, not a license for object walking.
- **Class/stop/cleanup:** Inspect first; owned resources and disposable browser/process fixtures only for escalation. No executable configuration writes or escape chains. Stop at the smallest effect; remove files, jobs, cache entries and profile state.
- **PoC:** Keep exact environment, transformation/access lineage, final artifact and separate effect records; state which of confidentiality, integrity, host or browser claims remains untested.

## Import wrapper source generation

**Decision and hypotheses.** A server wrapper must preserve the import specifier as data or an authorized module selection, not splice it into executable server source. Null: a specifier cannot cause a declared forbidden grammar change. Violation: independently parsed generated instructions contain that forbidden change. Optional execution is a later, separately authorized deterministic fixture comparison, not required for structural control. Deliberate trusted module authoring is a benign alternative.

**Comparison and oracle.** Pin server runtime, wrapper/compiler build, module mode, module allowlist and generation/cache path. Compare an approved fixed specifier, an inert invalid-name control and one representation change. Preserve received specifier, escaped/intermediate form, exact generated source/hash, parsed structure and compiler/evaluator entry. If execution is separately approved, independently correlate a fixture-local state result with that instruction, not module prefetch or import failure. Warm caches, stale generated files, resolver redirects and instrumentation-added globals can manufacture the signal.

**Boundary and proof.** Inspect generation first; harmless evaluation requires an authorized disposable server fixture with no external imports. Stop on unknown modules, destinations, pressure or lost attribution; remove generated modules/cache and verify deferred jobs. Source changes establish structural influence; they do not alone establish execution, host capability or a browser finding. Retain untested resolver/mode/cache branches and modified-build transfer limits under the shared PoC record.
