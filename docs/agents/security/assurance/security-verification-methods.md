# Security verification methods and automation

This companion to the [Security Verification](security-verification.md) baseline owns method selection and automation-integrity detail. The baseline owns completion claims and evidence states; [evidence capture](../testing/evidence/evidence-capture.md) owns retained observations, custody and redaction.

## Complementary evidence methods

For source reviews where the decision spans routines or a shared resource, use [implementation review](../coding/implementation-review.md) to check the caller's assumptions, the callee's guarantees and the state visible on each exit.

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
[logging and monitoring guidance](../coding/logging-monitoring.md). Preserve reproducibility with
fixture labels and controlled reacquisition rather than publishing live credentials.
Scheduled work, extensions or recovery actions remain subject to the same authorization
and effects boundaries as manually initiated actions.

## References and attribution

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second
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
