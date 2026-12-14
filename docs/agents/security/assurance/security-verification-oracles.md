# Security verification oracles and safe experiments

This companion to the [Security Verification](security-verification.md) baseline owns detailed discriminating comparisons and safety constraints. The baseline owns the verification contract and evidence states; [assessment method](../testing/method/method.md) owns pre-execution experiment design, and [manual procedure](../testing/method/manual-procedure.md) owns reusable ordered interactions.

## Competing hypotheses and independent oracles

For a material anomaly, state the suspected boundary failure, a plausible legitimate
explanation and a plausible measurement failure. Choose an authorized comparison that
separates them. An oracle is an independently established expected result or state,
not a scanner label, response-similarity score or the implementation's own assertion.
Use known fixtures, policy, independently observed committed state, supported traces
or another appropriately separate observation channel. Record their own limitations.
Passing the same request through several tools or asking another model to agree does
not make the evidence independent.

Useful discriminating comparisons include:

- **Entitlement versus presentation.** In a synthetic fixture where only the owner
  may edit an object, first establish the owner's valid operation. Compare a known
  non-owner under the same valid workflow and inspect protected fields and committed
  effects. Equal status codes may hide a violation or represent intentionally public
  data; different page lengths may be harmless personalization. A denial page can
  still accompany an unauthorized mutation. Policy and effects decide the result.
- **Resource versus generic response.** Compare known valid, nonexistent and, where
  applicable, denied cases under equivalent identity/state. Inspect bodies, headers,
  redirect destinations and resulting identity, not just the final page. A 200 can be
  a soft-not-found response; 401/403 do not mean every principal is barred, and 404
  can conceal a forbidden resource. Cookie issuance does not establish who is logged
  in. Identical titles, redirects or lengths do not establish resource equivalence.
- **Causal input effect versus existing failure.** Compare the unchanged request,
  benign variation and hypothesis-specific case. Familiar error text, reflection or
  a new response length is a lead, not proof of unsafe interpretation or execution.
  Inspect complete responses for pre-existing diagnostics. Reproduce an interesting
  case outside its original classifier when possible, using known state and an
  independent outcome oracle. Correlate accepted input, transformations, reached sink
  and attributed effect. Uniform rejection at an edge
  establishes that rejection, not safety of the unexercised downstream code.
- **Cross-route oracle versus coincidental similarity.** A reflecting route may reveal
  decoding or filtering hidden at a blind sink; a decoding/error interface may expose
  an opaque value's meaning or internal structure hidden elsewhere. Before transferring
  an inference, establish the shared implementation through known input/output
  relationships and supporting source or traces where available. Name the particular
  transformation and remaining uncertainty: similar outputs or errors do not prove
  shared code or identical causes. Independently confirm each affected sink and authority
  boundary. Decoding is not forgery or proof that a modified value will be accepted;
  timing or format differences alone are not proof of a cryptographic oracle.
  [Cryptography](../coding/cryptography.md) and [error handling](../coding/error-handling.md) own the
  corresponding integrity and disclosure controls.
- **Reachability versus parser control versus browser execution.** Uniform login redirects
  after token changes may mean protected logic was never reached. Use independently known
  fixture state and supporting traces or effects to establish sink reachability. SQL-related
  exceptions are leads, not proof of parser control under [injection guidance](../coding/injection.md);
  validation or existing diagnostics can explain them. A reflected marker may be safely
  encoded inert text. For a browser-execution claim, establish the actual rendering context
  and browser behavior under [XSS guidance](../coding/xss.md), not merely a tool's reflection flag.
  Give reachability, parser control and browser execution/context separate oracles; response
  length differences do not bridge these claims. Keep execution authority and impact
  separately supported as well.
- **Signal versus deployment noise.** For a timing or intermittent distinction, use
  independently labeled states and matched controls, checking order effects, response
  start/completion, load, rate controls, prior requests, caches, asynchronous work and
  backend selection. For example, a warm-cache response can indicate recent access
  rather than object validity; establish both labels separately. Reconstruct relevant
  state; a fresh client alone need not reset server state. Repeat only while it can
  resolve uncertainty within the approved
  workload. A controlled effect relationship supports a hypothesis but timing alone
  does not prove execution or its identity. Serial runs reduce some interference,
  not all confounding; repetition alone does not identify a responsible backend.
- **Alternate channel versus missing output.** Lost response output or absent callbacks
  can mean no effect, blocked egress, listener/routing failure, protocol mismatch or
  delayed processing. Use only expressly authorized destinations and channels. Correlate
  the initiating case, origin and effect with a separately checked channel baseline.
  A received connection does not establish the whole claimed exploit or data impact.

A crash, native diagnostic, truncated response or service interruption can also arise
from ordinary validation, resource failure or unrelated state. Establish reachability
and root cause before calling it memory corruption; corruption does not itself prove
code execution. Where native processing is implicated, distinguish narrow accepted-length
or representation windows and delayed state-dependent failures from uniform rejection.
Use request chronology and accepting-layer evidence, not larger live probes, to interpret
the effect. Keep evidence of execution, observable output, execution authority and
resulting impact as separate claims.

## Controlled, safe experiments

Check permission for the action, target, identity/data, destination and likely effects
before collection or probing. Passive analysis of already observed traffic and active
requests have different scopes: passive does not mean privacy-free; active does not
mean permitted merely because a scanner offers it. A review or source example supplies
no authority to test a running system, bypass challenges, install certificates, start
listeners or weaken runtime permissions.

Prefer isolated synthetic fixtures and the smallest discriminating effect. Establish
valid baseline behavior and relevant before/after state. Preserve necessary prerequisites
while varying the condition of interest; use interaction cases when the hypothesized
failure depends on combinations. A one-input comparison helps attribution but does not
cover all interactions. Recheck controls when sessions, data or routing drift.

Navigation, crawling and read-like interfaces can log out users, delete/reset content,
create records or trigger downstream writes. An input can reach several sinks: even a
login probe might later enter an update. Establish mutation scope rather than inferring
safety from a route's label or HTTP method. Use approved fixtures, containment and
recovery; a transaction rollback or backup does not undo every trigger, queue message
or external effect. Unknown mutation scope is a reason to choose safer inspection or
seek authorization, not to assume a probe is harmless.

If unsafe query construction lets an input broaden an `UPDATE` or `DELETE` selection
predicate, a mutation intended for one object can affect multiple rows or, if every
row qualifies, the entire table. That risk also applies to later mutation sinks behind
a read-like or login operation. Inspect query construction, bound values, constraints
and later uses through source or already available traces before considering an active
check. Compare intended affected-row scope with independently known fixture state;
interpret already available affected-row counts and before/after evidence using the
actual database, driver and trigger semantics. Do not issue a broadened mutation merely
to measure its reach; a reported count does not account for every downstream effect.

Crash-prone native diagnostics, resource stress and other availability risks require
explicit acceptance of those risks and suitable isolation before use. Honor actual
operator workload/cost/concurrency limits, cancellation and progress/inactivity controls;
do not substitute invented quotas for a safety model. Stop or pause effects when scope,
containment, identity or baseline validity is lost. Do not escalate workload to turn an
ambiguous negative into a signal.

Instrumentation can change scheduling, data and execution policy. Use least diagnostic
authority, record observer-induced changes and verify restoration and the normal baseline
when an authorized experiment changes the environment. Behavior under weakened permissions
is not evidence of normal deployed behavior. Historical debugger recipes that grant broad
permissions are not acceptable defaults.
