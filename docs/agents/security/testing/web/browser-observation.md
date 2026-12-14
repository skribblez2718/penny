# Browser observation and shared-state experiments

Apply the [shared method](../method/method.md) per mechanism. These experiment designs are not findings or test authority. Record build/configuration, credentials, partition, labeled synthetic state, authorization and actual operator limits. Missing controls/observers mean inconclusive; stop on scope, baseline, observer or containment loss. Use owned origins only; verify cleanup and delayed effects. Version-specific behavior needs primary or controlled evidence.

## Cross-context observation channels

- **Property and decision:** Loaders, message/timing interfaces and window state must expose only intended information. Null: observable classes do not separate protected synthetic states beyond policy. Violation: a calibrated reachable observer distinguishes independently labeled states.
  Run one row at a time with two owned origins and independently labeled protected states. A negative covers only the row/build/credentials exercised.

| Mechanism and consumer            | Prerequisite and changed variable                                                                     | Independent comparison/oracle                                                                                                               | Benign alternative or failed observer                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Resource load/error/callback      | Valid inclusion, credentials, status/MIME/body; vary labeled state                                    | Calibrate hit/miss/public controls against server receipt and actual event                                                                  | Public status differences are allowed; script/CORB-like blocking or invalid MIME loses the observer |
| Media, dimensions and frame count | Valid media/frame context; change only seeded content/state                                           | Compare duration/error/dimensions or count with known fixture inventory                                                                     | Legitimate layout/media differences; decoding or frame admission failure                            |
| CSS/visited rendering             | Reachable rendered target; vary independently seeded state                                            | Compare present/absent labels, computed rendering and owned request trace                                                                   | Permitted presentation; cache or invisible targets                                                  |
| Module hooks                      | Reachable module consumer and valid hook timing; vary protected/public fixture                        | Correlate response hash, actual hook arguments and seeded canary; use [including-realm hooks](browser-comparisons.md#including-realm-hooks) | Public callbacks; unsupported or helper-triggered hooks                                             |
| Resource Timing                   | Working entry buffer and declared timing permission                                                   | Match entries/duplicates to independent reload, merge, empty-body and completed-request counts                                              | Explicit timing delegation; dropped entries, deduplication or aborts                                |
| Policy diagnostics                | Actual script-visible surface for CORS redirects, CSP/reports, integrity-size, CORP, manual redirects | Compare labeled allowed/denied responses and receiver/console traces separately                                                             | Public reports; console-only messages cannot establish script readability                           |
| Window/opener/history             | Known COOP, sandbox and retained-reference state                                                      | Change one committed/error/initial-document or history condition; independently trace commit and reference access                           | Intended shared window; blocked popup, severed opener or uncommitted navigation                     |
| Downloads and fragment focus      | Declared user action and valid focus/navigation observer                                              | Compare labeled fixtures using independent save/commit/focus traces                                                                         | Approved download/focus; gesture denial or stale document                                           |

Unsupported legacy filters or proposed iframe policies remain untested. Record each row's credential and process/partition conditions; do not infer recovered content from a state label.

- **Confounders:** Public broadcasts or explicit timing permissions are benign. Wrong sender, blocked cookies/popups, buffer loss or MIME failure can mimic state; callback absence is ambiguous.
- **Safe proof and limit:** two owned origins and labeled fixtures only. Prove credentialed reads, script canary access, scriptless capture and framed intent effects separately. Stop at calibrated distinction; clear contexts/state and verify baseline. No secret enumeration or claim of recovered content beyond labels.

## Context-name retention and later readability

**Decision/H0/H1.** The context-name store and each later document reader must preserve the declared confidentiality boundary across navigation. Null: a seeded synthetic value is reset or unreadable where policy forbids disclosure. Violation: the later unauthorized owned document independently reads that value. Retention, readability, load events and script execution are separate claims.

**Comparison/oracle.** Record browser build, initial/current origins, context identity, opener/isolation settings and the committed navigation sequence. Compare a fresh unnamed context, a previously named context seeded with a unique synthetic value, and an explicitly reset context; change only the navigation/origin transition. Use same-origin readability as a positive control and a known reset or denied read as a negative control. Independently correlate pre-transition store/value, commit trace, post-transition value and actual reader result. Preserve unsupported-behavior controls; do not infer a reset from a failed load or missing observer.

**Alternatives/limit.** Intended same-origin sharing is benign; a different window, pending commit, automatic reset, blocked popup or unsupported behavior can invalidate attribution. Inspect first; separately authorize isolated owned contexts only. Stop on real content, scope or observer loss. Reset names, close contexts and verify fresh-state recovery. Claim only the measured retention/readability transition, not content capture, XSS or universal browser behavior.

## Shared work and browser state

This compatibility section routes distinct mechanisms below; it is not a common timing oracle. Null for each design: protected fixture state cannot cause an unintended observable distinction. Violation needs the row-specific independent causal observation, not delay alone. Public work and explicitly delegated observations are benign.

### Pool sharing

**Baseline/change.** Compare a known idle owned route and matched finite fixture loads; vary only labeled state-dependent loading, holding credentials, protocol, reuse/coalescing, partition and destination fixed. Separate global connection, destination-specific and WebSocket pools. Use a nonsharing route/partition as negative control; prove the assumed pool identity before interpreting delay.

**Oracle/failure.** Correlate server request inventory, connection/queue admission and completion with the independent observer. For content-size variants preserve bytes and service time as well as queued loads. Multiplexing, different routes, socket reuse or timeout policy can eliminate sharing; no delay then says nothing about another pool. Normal bounded contention is not automatically forbidden disclosure.

**Limit.** Only owner-approved disposable measurements within actual limits; never saturate pools. Cancel owned loads, close connections and verify idle baseline. Claim only a calibrated labeled-state distinction in the proven pool.

### Scheduling and layout

**Baseline/change.** Compare labeled equal-work and state-dependent-work fixtures with matched activation/focus. Change process/thread placement, finite task work, selector/layout eligibility or lazy-image visibility one at a time. A nonshared scheduler and equal-size inert layout are negative controls. Synthetic payment-UI contention needs its own valid activation baseline and denied-activation control.

**Oracle/failure.** Correlate current interaction IDs, task/process/thread traces, layout/selector work, issued requests and independent completion times. Separate server processing/connection queues from client scheduling. Prior tasks, timeout handling, gesture denial, invisible images and process isolation invalidate attribution. A busy loop alone establishes no site-isolation bypass; permitted UI serialization is benign.

**Admission handoffs.** [Message guards](browser-origins.md#message-authentication-and-composed-sinks) owns sender/source/operation admission; [DOM bindings](browser-execution.md#inspect-dom-substitution-and-mutable-trees) owns named-content gate substitution. [Request intent](browser-origins.md#request-intent-and-ambient-authority) owns real-browser Fetch Metadata admission. Prove those prerequisites independently before measuring their downstream work.

**Limit.** No production busy loops or real payment action. Stop at lost baseline/budget, terminate tasks and restore nodes/activation state; verify later work is gone. A calibrated delay supports only its labeled state, not recovered content or arbitrary shared scheduling.

### Cache state

**Baseline/change.** Compare independently inventoried cold, warm and cleared HTTP/worker cache fixtures with identical valid resources. Change only cache state, controller or partition; an equally valid uncached resource is the negative control. For reflected-origin metadata distinguish stored CORS fields from current authorization; for abort/navigation probes retain completion chronology.

**Oracle/failure.** Match entries, cache keys, actual controlling worker, network receipts, response metadata and completion/abort traces to the observer. Invalid resources, revalidation, waiting workers, partition mismatch or observer warming can mimic a hit/miss. Approved caching is benign; registration alone proves neither control nor cache contents.

**Limit.** Owned isolated caches only; stop shared contamination, unregister fixture workers, clear entries and verify fresh navigation plus delayed fetch cleanup. Timing/error differences do not establish live cross-origin read authority.

### Subresource threshold events

**Property/H0/H1.** A state-dependent request branch must not expose protected synthetic labels through cross-origin subresource load/error. Null: matched labels remain indistinguishable; violation needs a calibrated event distinction tied to independently confirmed threshold rejection, not navigation retention.

**Comparison/oracle.** Inspect the active request limit and branch first. With separate approval, use bounded disposable fixtures and independently labeled states. Compare matched ordinary and near-threshold conditions; hold inclusion, resource bytes/type, credentials and route fixed or declare their interaction. Record actual cookie attachment on each received request, cookie/request size, every redirect and request in chronological order, selected server branch and server rejection reason. Correlate independent server receipts with actual subresource load/error events. Calibrate valid public load and known rejected-resource controls. Compare cold/warm/cleared cache and valid MIME/status/body; blocked cookies, MIME/CORB-like blocking, network faults or unsupported inclusion invalidate attribution. Navigation commit/reference observations cannot substitute for this event oracle.

**Limit/claim.** No historical thresholds, cookie-stuffing procedure, extraction loop or production oversized traffic. Stop on baseline, observer or budget loss; cancel loads, restore cookies, clear owned caches and verify recovery. Report only the measured synthetic distinction; intended public differences are benign.

### Navigation limit chains

**Baseline/change.** Compare successful owned navigation, an independently confirmed rejected fixture and a state-labeled URL/header/redirect variation under the actual build's inspected limits. Do not import historical thresholds. Hold origin/opener and user activation fixed; include initial-document and delayed-commit controls.

**Oracle/failure.** Trace every link: synthetic size, generated validator/header, received response/error, committed navigation/history and actual reference access. Independent server and browser commit traces distinguish a rejected navigation from a retained initial document. Popup failure, redirect policy, truncation or pending commit breaks the chain. Intended limit rejection is benign unless it exposes a forbidden calibrated distinction.

**Limit.** Disposable bounded fixtures only, no production oversized requests. Stop external navigation or baseline loss; close windows, clear history/cache and cancel pending navigations. A retained reference or error alone proves neither blocked commit nor protected-state recovery.

## Input dependent branch cost

**Property/H0/H1.** Input-selected work must not turn protected synthetic state into an unauthorized observable distinction. Null: matched labels remain indistinguishable within policy. Violation: a controlled input changes branch cost and a calibrated observer separates independently labeled states. An interpretable comparison must retain the hypothesized input-to-cost dependency while controlling unrelated work; if that dependency cannot be exercised within approved limits, report it deferred.

**Comparison/oracle.** Inspect input-to-branch and browser scheduling first. Only with separate owner approval use disposable fixtures with predeclared input dimensions, cost bounds, cancellation and recovery. Compare equal-work controls with finite input-dependent work under matched authenticated embedding, credentials, process/thread placement and valid observer. Independently correlate branch/task traces, work accounting and completion with both state labels and the observer. Intended variable work is benign; cache, queue, focus, isolation and observer overhead can mimic separation. Separate server work from browser scheduling; never infer a relevant shared scheduler from a delay alone.

**Limit/proof.** No shared-system stress, secret-recovery loops or uncontrolled amplification. Stop on budget/control loss; terminate owned tasks, restore fixtures and verify idle state. Without approved containment keep the component deferred. Claim only measured labeled distinction, not recovered content or universal architecture behavior.
