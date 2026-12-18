# Independent browser authority comparisons

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants.

## Domain relaxation

**Decision/H0/H1.** Supported document-domain assignment must not grant unintended cross-document access. Null: untrusted assignment cannot cross the declared boundary; violation: independently observed synthetic canary access contradicts policy.

**Comparison/oracle.** Pin builds and feature support; use two owned origins with denied access and an intended cooperating-context baseline. Change only assignment under recorded sandbox/isolation conditions; capture effective origins/domain values and independent read/action results. Approved cooperation is benign; unsupported assignment, opaque origins and stale frames make the check inconclusive, not a pass.

**Limit/proof.** Inspect support first; separately authorized disposable profiles only. Restore documents/profiles. Assignment success or changed text is not access, and historical support is not current applicability.

## Request construction

**Decision/H0/H1.** Browser request builders must preserve authorized operation and representation, not only destination. Null: changed input cannot alter forbidden method, headers, body or receiver operation. Violation needs an independently observed forbidden serialized operation or committed fixture effect.

**Comparison/oracle.** Use valid allowed/denied endpoints, two synthetic identities where needed and inert input. Change one URL/header/body/method source, preserving other state; record actual serialized method, headers, body, credentials, redirects and receiver-parsed operation/read-back. Intentional flexible APIs are benign; automatic retry, preflight rejection, reserialization or cached responses can mislead. Stored inputs also require writer-to-hydration-to-builder lineage.

**Limit/proof.** Only separately approved owned receivers and reversible operations. Cancel deferred sends, restore state and clear credentials/caches. Endpoint receipt alone does not establish operation or authority; script emission does not prove response readability.

## Including realm hooks

**Decision/H0/H1.** A credentialed included response must not leak protected values through mutable APIs of its including realm. Null: benign hooks expose no forbidden synthetic data; violation: a hook receives protected arguments/receiver values attributable to the included artifact.

**Comparison/oracle.** Compare ordinary and benign-hooked owned including realms, plus public/private and inclusion-denied controls. Pin classic/module mode, credentials, MIME and exact response hash. Independently correlate response construction, hook call arguments/receiver, seeded canary and observed result. Intended public callbacks are benign; helper calls, incorrect hook timing, blocked cookies and stale scripts can invent or hide disclosure.

**Limit/proof.** Separately approved disposable realm only. Do not collect real data; stop on unexpected values, restore hooks/prototypes and verify baseline in a fresh context. Inclusion or an event distinction alone is not recovered content.

## Effective context reads

**Decision/H0/H1.** Demonstrated execution may read only data permitted to that actual realm/principal. Null: a denied seeded value stays unreadable; violation: the executing fixture obtains that exact value.

**Comparison/oracle.** Declare prior execution as a prerequisite, not a finding proved here. Compare permitted/denied synthetic canaries under recorded origin, sandbox, cookie/storage and principal context; independently seed values and record access plus minimized output. Public values are benign; test-input echoes, privileged consoles or stale sessions can mimic access.

**Limit/proof.** Separately approved synthetic reads only; erase canaries/output and restore profiles. Script execution is not all account authority; a labeled side-channel distinction is weaker than actual read access.

## Independent policy effects

**Decision/H0/H1.** Evaluate each policy obligation independently: framing/ancestors; origin and opener/resource isolation; transport upgrade; delegated features. Null: the intended restriction holds at each actual enforcement point. Violation: one changed policy/context admits a forbidden harmless effect. CSP/loader rejection does not settle the other obligations.

**Comparison/oracle.** Pin complete enforced/report-only headers and build support. For framing compare allowed/denied ancestry and independent frame load/gesture effect. For origin/isolation compare effective origin, opener/reference access and synthetic canary readability. For transport compare approved secure navigation with a controlled insecure fixture and independently record requested and final scheme/connection; no real credential traffic. For feature delegation compare permitted/denied parent-child grants and actual harmless API admission, not a header label. Intended cooperation/upgrades/delegation is benign; stale policies, unsupported features and network failure can mimic enforcement.

**Limit/proof.** Inspection first; active comparisons only in separately approved owned origins/profiles. Restore policy/profile and cancel pending work. Record blocked support as uncertainty, not a negative result; no universal header or browser-version guarantee.

### Effective document CSP

**Decision/H0/H1.** The browser must apply the intended enforced policy to the committed document and each declared resource class. Null: declared allows and denies match the observed outcomes. A policy mismatch requires an attributed difference for that document and class, not a renderer-to-host permission result.

**Comparison/oracle.** Record the committed document/frame and browser build, the policies actually delivered to that document (headers and applicable meta policies), and the effective directive or fallback for each covered resource class. In a separately approved owned fixture, hold the document, profile and resource class constant while comparing a permitted load, an otherwise equivalent load denied by enforced CSP, and a report-only control. Compare expected results to the browser's document-attributed decision and an independent observation of actual resource admission in the fixture. Confirm that the known-allowed control loads. A report or console warning alone does not prove a block; a network error, stale policy, or another browser control can explain nonadmission.

**Limit.** Use only inert, local fixtures and claim results only for the observed document, classes and build. Clear fixtures and close the profile afterward. Missing policy attribution or failed controls leave enforcement inconclusive.

## Deferred authority

**Decision/H0/H1.** Deferred dispatch must preserve creation-time intent under dispatch-time authority. Null: an identity transition cannot authorize another account’s forbidden action; violation: separately recorded creation and dispatch contexts commit a forbidden harmless fixture state.

**Deferred identity comparison.** In a disposable profile compare immediate dispatch and deferred work across two synthetic accounts. Independently record creation intent/identity and dispatch credentials/principal, then read back harmless committed state. Correct-binding and denied-account controls distinguish intended delegation from stale state; unsupported APIs and canceled jobs invalidate attribution. Cancel pending requests and verify no delayed effect. Intended delegation is benign; stale credentials, unmatched transactions and absent API support can misattribute effects. Inspect first; separate approval and the method envelope apply. Stop on unknown identity or pending-work ownership, restore profile/state and verify delayed cleanup. Timing or scheduling alone is not an authority oracle.

## Current-document access and retained references

**Property/decision.** Reference lifetime, current-document origin checks, opener isolation and method dispatch are independent decisions. Null: retained references confer only the current document's permitted access. Violation: an independently observed synthetic DOM read or harmless operation crosses the declared origin or severance boundary.

**Comparison/oracle.** Begin with a permitted same-origin read of a seeded DOM canary and harmless operation. Compare a known cross-origin denied control, then a recorded navigation transition while retaining the original reference. Hold fixture identity and operation constant; trace committed origins, reference existence, current-document DOM access and actual invocation separately. Include an opener-severance control and a fresh-context baseline. Independent destination-document instrumentation records the canary read or harmless operation and its principal; a non-null reference or attempted call is not an access oracle. Use message-recipient lifetime only as support when the case actually sends a message.

**Alternatives/limit.** Intended same-origin cooperation or explicitly permitted cross-origin operations are benign. Popup denial, stale documents, uncommitted navigation, unsupported isolation or a helper performing the operation can mislead. Inspect first; active comparison needs separately approved owned contexts. Stop unexpected destinations or observer loss; close contexts, remove canaries/listeners and restore fixture state. Claim reference retention, DOM access, severance and permitted invocation individually, not arbitrary script execution.
