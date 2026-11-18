# Security Verification

## Applies when

A task changes a trust boundary or security-sensitive behavior and requires security-specific evidence.

## Security properties

- Verification demonstrates that affected invariants hold in the relevant implementation and deployment context.
- Evidence gaps are explicit rather than converted into ungrounded completion claims.

## Requirements

- Select adversarial tests, static/dynamic analysis, configuration inspection, dependency/supply-chain review, and operational checks from the changed threats and invariants.
- Test negative paths and boundary behavior; distinguish source review, test result, deployed inspection, and unverified assumption.
- Apply the [baseline completion and exception contract](security-invariants.md#requirements) to every affected invariant.
- Scope evidence to the [assigned stage and claim](../../agents/bounded-work.md#dependencies-and-composition):
  component tests do not qualify application integration, nor does integration alone qualify
  deployment. Missing later qualification blocks that claim, not independent earlier work;
  any control needed by earlier work still applies before the risk it governs begins.
- Challenge unsupported verification machinery and its cost under
  [proportionality](../../architecture/project-standards.md#proportionality-outcomes-before-mechanisms).
  Prior reviewer/model approval is neither independent evidence nor authority to waive a
  standard. Independent checks need not mean a new custom attestation mechanism.

## Coverage obligations

Start with the changed assets, authority boundaries and business risks in the
[threat model](threat-model.md), then choose the evidence that could establish or
refute the affected properties. This is an adaptive investigation contract, not a
universal attack checklist or a required order of tools. Topic guides own the
controls; this guide owns the relationship between a claim, an observation and
its limits.

Maintain a task-sized invariant-to-evidence map. For each material property, name
the operation and boundary, relevant principal/object/state/route variants, expected
outcome, chosen comparison or inspection, actual evidence and remaining gap. Select
variants because they could change enforcement or interpretation, not to maximize
request counts. Explain excluded or inapplicable surfaces and unavailable accounts,
fixtures, source or environments. A gap in discovery and a gap in exercising a known
operation are different obligations.

Reprioritize when a new path, contradictory observation or state dependency changes
the threat model. Use evidence to deepen, replace or stop an uninformative method;
more repetitions of the same invalid case add no assurance. Do not invent universal
task, token, call or repair quotas. Follow actual operator limits and the
[bounded-work contract](../../agents/bounded-work.md#context-fit); return supported
partial results and the next needed input when the assignment cannot fit responsibly.
Elapsed effort and a completed scan are not measures of security coverage.

## Map operations, principals, states and routes

An inventory should distinguish references found in source, scripts, comments,
configuration or passive response parsing from requests actually sent, and from
operations successfully exercised. Record discovery provenance and prerequisites.
User-directed browsing can supply valid navigation for dynamic clients and ordered
workflows, but neither navigation nor a discovered link grants permission to invoke
it. A URL tree omits parameter-selected operations, alternate methods, APIs and
state-dependent behavior unless the evidence includes them.

Where a supported client configuration could change navigation or server code paths,
compare relevant configurations within the authorized scope: for example, scripting
or cookie availability when the application supports those modes. Record the changed
configuration, resulting paths and each case's identity/state and valid workflow.
Losing a required session, token or script dependency is a broken prerequisite, not
evidence of an alternative path; a different response alone is not a vulnerability.
Do not disable features as a universal discovery step.

Where relevant to the known stack and authorized scope, generate additional candidates
from the roots of already enumerated directories (possible listings or default pages),
path hints in already available `robots.txt` metadata, file-extension variants of known
resource names (possible backup or source copies), and default-content dictionaries
suited to identified components. Tag each candidate with its directory/reference,
metadata source, transformation or dictionary/version; keep generation separate from
a request or a confirmed operation. A candidate is not proof of existence or exposure,
and a dictionary miss is not proof of absence. Robots rules and other discovery hints
grant no permission. Before any authorized request, apply the effect checks below;
interpret responses with calibrated valid/nonexistent/denied comparisons, not a status
code or listing-like body alone.

For each selected operation, connect:

- The method/remote operation and effective route, host and relevant intermediary
  path, including meaningful representation or normalization variants.
- The input locations and roles: path, query, header, cookie, body and any relevant
  stored or asynchronous input; the receiving parser, transformation and later use.
- The principal, role, tenant, object ownership and intended entitlement, using known
  fixtures and independently established policy rather than menu visibility.
- The valid workflow sequence, session/token prerequisites, relevant prior state and
  observable outcome, including committed mutations and delayed/external work.

Preserve anonymous, authorized and forbidden comparisons where the property requires
them. A single account that cannot guess another owner's object is not evidence of
isolation. A forbidden-case rejection is interpretable only with a valid object,
known entitlement and a successful authorized baseline; otherwise report the missing
prerequisite. Even multiple-account navigation does not enumerate every deployed route.

Group repeated URLs or reports by a justified logical operation/root cause, not just
string equality. Volatile identifiers, calendars and test-created records can mimic
new functionality. Conversely, merging all instances of a handler can erase tenant,
object, role, encoding or workflow distinctions. State the equivalence rule and keep
security-relevant variants visible. Stop unintended novelty or state creation rather
than treating an endless crawl as useful progress.

## Establish observation coverage

Before interpreting silence, verify that the intended interaction reaches the
observation point. A quiet proxy can mean no communication, an unseen transport,
proxy bypass, a display filter, cache reuse or a failed connection. For non-proxy-aware
clients, distinguish client routing, arrival at the observer, upstream destination
resolution and protocol destination identity; reaching a listener does not prove the
right application received the request. Check for observer-induced routing loops or
ambiguous destinations; one-host evidence does not qualify multi-host routing. Do not
change routing, certificate trust or host policy without authorization for that change.

Record what the tool omits or transforms: filters, automatic replacements, redirect
following, method conversion, encoding, compression and client/session updates. Check
the emitted request and original response, not only a rendered page or normalized
summary. Name the representation edited and the layer observed: structured fields or
unpacked serialization, text/hex views, decoded bodies, encoded messages, wire captures
or rendered previews. Track parsing/re-serialization, automatic length repair, decompression,
transfer framing and interim-response handling. Compare preserved raw and decoded
messages at corresponding layers; a tool's “raw” view may itself be reconstructed.
Automatic repair and rendering are not byte-exact evidence. Record the actual protocol
versions on relevant hops and any translation; do not assume HTTP/1.1 framing applies
unchanged to HTTP/2 or HTTP/3. Upstream proxies, authentication and client-certificate
handling can change compatibility, routing or identity; re-establish the valid baseline
for that arrangement rather than inheriting a historical suite's capability list.

Attribute the active resource to its actual bytes/version and loading/cache
state; a reference or a bodyless response is not the resource body. Under RFC 9110,
for an otherwise eligible conditional GET/HEAD with no earlier failed precondition,
a matching `If-None-Match` validator produces 304, not a new body; `If-Modified-Since`
is ignored when `If-None-Match` is present. A 304 refers to a stored representation.
This protocol rule does not establish which bytes the client actually used.

A client UI becoming enabled proves neither entitlement nor server acceptance.
No event-time request can also reflect previously supplied state, delayed validation
or a channel outside the capture. Correlate complete communication and authoritative
state evidence before drawing a conclusion about where a protected outcome is decided.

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
  [Cryptography](cryptography.md) and [error handling](error-handling.md) own the
  corresponding integrity and disclosure controls.
- **Reachability versus parser control versus browser execution.** Uniform login redirects
  after token changes may mean protected logic was never reached. Use independently known
  fixture state and supporting traces or effects to establish sink reachability. SQL-related
  exceptions are leads, not proof of parser control under [injection guidance](injection.md);
  validation or existing diagnostics can explain them. A reflected marker may be safely
  encoded inert text. For a browser-execution claim, establish the actual rendering context
  and browser behavior under [XSS guidance](xss.md), not merely a tool's reflection flag.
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

## Complementary evidence methods

For source reviews where the decision spans routines or a shared resource, use [implementation review](implementation-review.md) to check the caller's assumptions, the callee's guarantees and the state visible on each exit.

Select methods for the property and uncertainty, not a mandatory sequence:

- **Source and static analysis** connect caller-controlled entry points to transformations,
  state decisions and eventual uses, including later uses of stored values. Combine
  entry-to-use tracing, contextual signature triage and close reading of risky logic.
  Resolve wrappers, inheritance, generated/framework routes, callbacks, custom session
  code, shared validation, external interfaces and native boundaries where they matter.
  Comments about unexplained behavior are leads to compare with current code, not facts;
  keyword hits and their absence are not coverage. An apparent unsafe sink still needs
  caller control, branch conditions and intervening controls established.
- **Dynamic and manual checks** show exercised behavior with particular principals,
  state, inputs and observation channels. They can expose business-policy or integration
  errors and direct source reading toward a root cause. Generic fuzzing may miss a
  conditional path; static warnings may identify paths never reached in that deployment.
  Neither method's silence cancels the other's evidence.
- **Representation checks** distinguish source, reconstructed/decompiled output, bytecode
  or other executable artifacts and observed runtime behavior. Obfuscation and tool
  reconstruction can hide or invent apparent structure. Corroborate significant branches
  or missing methods with appropriate artifact/signature/path evidence. Readability is
  not ground truth, and difficult inspection is not an integrity control.
- **Configuration, deployment and operational inspection** establish effective settings,
  reachability and source/artifact correspondence at the claimed stage. Include dependency
  and supply-chain evidence when implicated. Local code or a framework's documented default
  does not establish a running configuration, route or backend variant.
- **Scanner and edge-control evidence** describes the flow, rule, representation and mode
  actually observed or enforced. Passive non-findings cover only captured flows; active
  non-findings require applicable probes, valid state and evidence of emitted requests.
  Detection and prevention are different outcomes. Check application interpretation and
  protected outcomes independently of edge signatures; do not presume every edge product
  has, or lacks, application-specific knowledge. A blocked probe does not qualify an
  application control, and a clean scan is not absence of defects.

Tools can amplify coverage and reduce transcription errors, but current capabilities
must be checked for the selected version/configuration. Do not inherit historical tool
rankings, plugins, protocol workarounds, blanket scanner-performance claims or legacy
attribute-based vulnerability labels. Reflection without execution, an error keyword,
a timing outlier or an observable client setting needs context-specific confirmation.

## Automation preserves the experiment

Use the simplest supported tooling that preserves the necessary state and observations;
a custom harness is not a prerequisite to independent evidence. Enumeration, extraction
and exploratory fuzzing answer different questions. Select variations from actual parser,
interpreter and workflow hypotheses; there is no universal payload set or request count.
Fuzzing discovers candidates whose success signatures may initially be unknown, not
findings by signature alone.

Define the candidate space from the hypothesized mechanism, not a generator menu.
Lists, syntax-driven iteration, mutations of known values, numeric/date distributions,
representation variants and structured byte/character changes exercise different
hypotheses. Declare expected fixture classes independently of generated output, then
inspect actual generated values and serialized requests after transformations for
omissions, duplicates and collapsed distinctions. Record the sampled population/range,
selection or distribution assumptions and untested combinations. A local range or random
sample does not establish population coverage; exhaustive combinations may be impractical
and are not automatically required. Derive request volume and cost from the selected
combinations and actual authorization/operator policy, not a universal test quota. Narrow
the experiment or choose safer inspection when that space cannot be exercised responsibly.

Before interpreting automated results, verify on known cases that:

- The actual serialized request preserves intended parameter location, names, duplicate
  values, insertion boundaries and untouched text/state. Whole values, subvalues, headers
  and bodies are different experiments. Inspect encoding/normalization and any implicit
  tool transformations. For an interpreter hypothesis, a generated request can miss the
  actual grammar/context; a tool failure then says nothing about absent influence.
- Session, token and multistep dependencies remain valid. Recovery rules/macros have
  appropriately narrow scope and verified ordering. A trace must show intermediate
  success, identity continuity and that recovery did not overwrite the intended variation.
  Isolate concurrent cases to prevent cross-principal or cross-case state contamination.
  A successful recovery sequence alone does not validate the final emitted request.
- Every case remains associated with its request, state, response and exceptions. Distinguish
  transport failure, invalid state, challenge, extraction failure and target rejection;
  do not collapse them into completed negative tests. Saved/resumed sessions and handoffs
  between history, replay, fuzzing and analysis preserve lineage, not independent confirmation.
- Extracted values retain field identity and provenance. Validate parsing against known
  optional, repeated, escaped and variably positioned fields; represent absent, ambiguous
  and unparsable values distinctly. Access success does not validate extraction. A missing
  marker or title can mean parser mismatch, login/denial or changed templates, not missing
  protected data. Reusing a result in a later operation does not expand permission.

Keep enough minimized original request/response and state evidence to revisit classification,
including headers and relevant redirect steps. Raw traffic, saved configuration and traces
can hold secrets or sensitive data and are themselves untrusted content: restrict access,
redact credentials/tokens and avoid unsafe rendering or unnecessary retention under
[logging and monitoring guidance](logging-monitoring.md). Preserve reproducibility with
fixture labels and controlled reacquisition rather than publishing live credentials.
Scheduled work, extensions or recovery actions remain subject to the same authorization
and effects boundaries as manually initiated actions.

## Evidence states and reporting

For each coverage obligation distinguish observed violation, exercised without an observed
violation, inconclusive observation, not run/blocked, unknown policy or reachability, and
not applicable with a reason. Keep approved exceptions distinct from results and preserve
the baseline exception requirements. An attempted request rejected before its prerequisite
was met is not a completed negative test. A negative finding covers only the exercised
identities, states, routes, representations, inputs and observation channels, with the
stated discovery limits. It is not a universal absence claim.

Report findings with the property/policy, environment and source/artifact/configuration
identity, relevant versions, reproduction state and actual case evidence. Separate observed
signals, causal interpretation, independently demonstrated impact and plausible but untested
chains. Include the expected and actual outcomes, controls/oracle, confounders, failed or
unrun checks, residual risk, remediation ownership and a regression observation capable of
detecting the failure. Where behavior varies by backend or cannot be reproduced, preserve
that uncertainty rather than selecting only the successful run.

Judge disclosure by sensitivity, audience and supported downstream leverage, not trace
length or keyword count. A detailed error may add little impact; a small disclosure may
matter in a separately demonstrated chain. Research describes mechanisms; it is not proof
of target behavior. Historical prevalence, absent sampling details and companion resources
cannot establish a current application's verdict. Current primary documentation can settle
a protocol question without proving historical transcription fidelity or deployment
conformance. Make the next discriminating check and any authorization needed explicit.

## Failure modes

- Using a scanner, checklist, or unit-test count as proof of all security properties.
- Claiming an unrun production/deployment check passed.
- Treating an unapproved exception as a verification result.

## Verification

- Maintain an invariant-to-evidence map for the change and run the selected checks.
- Review failures, limitations, environment-dependent gaps, and residual risk before declaring completion.
- Verify baseline validity, oracle independence, actual operation coverage and automation integrity before interpreting results.
- Retain stage-specific blockers and distinguish documentary, source, fixture, integration and deployment evidence.

## Related guidance

- [Security invariants](security-invariants.md) defines completion states.
- [Threat modeling](threat-model.md) identifies what to test; every topic guide provides subject-specific evidence.

## References and attribution

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second
  edition (2011), provides historical investigative framing, not current defaults,
  prevalence, tool capabilities or authorization.
- [OWASP WSTG v4.2 foreword](https://owasp.org/www-project-web-security-testing-guide/v42/)
  supports risk-directed tailoring and complementary methods. The foreword is dated
  2013; it is methodological guidance, not a contemporary scanner benchmark.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), a published
  Standards Track RFC, defines conditional requests (§§13.1.2–13.1.3, 13.2.2), 304
  (§15.4.5), and 401/403/404 (§§15.5.2, 15.5.4–15.5.5). Protocol semantics do not
  establish application entitlement or the behavior of a particular deployment.
- [RFC 9309: Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309.html),
  a published Standards Track RFC, states that robots rules are not access authorization
  (§1) and that listed paths are discoverable, not protected by those rules (§3).
- [OWASP WSTG v4.2: Enumerate Infrastructure and Application Admin Interfaces](https://owasp.org/www-project-web-security-testing-guide/v42/4-Web_Application_Security_Testing/02-Configuration_and_Deployment_Management_Testing/05-Enumerate_Infrastructure_and_Application_Admin_Interfaces)
  describes directory/file leads and component documentation as discovery sources, not
  permission or evidence that a particular deployment exposes them.
- PostgreSQL's [UPDATE](https://www.postgresql.org/docs/current/sql-update.html) and
  [DELETE](https://www.postgresql.org/docs/current/sql-delete.html) documentation
  (served as version 18) illustrate predicate-selected row scope and affected-row count
  qualifications. They do not establish another database/driver's semantics or any
  application's actual effects.
