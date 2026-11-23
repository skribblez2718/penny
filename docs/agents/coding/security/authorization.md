# Authorization

## Applies when

Designing, building, or reviewing an application's permission model: who may perform an action or access an object, field, relationship, tenant, or administrative capability. This applies before implementation as well as in code review.

- [Security invariants](security-invariants.md): MUST READ FOR permission model reviews — apply the shared authority and evidence requirements alongside this guide.
- [Authentication](authentication.md): CONSULT WHEN the boundary between identity proof and permission is unclear — distinguish establishing the subject from authorizing its action.

## Security properties

- Every protected decision uses subject, action, object, and contextual authorization at the authoritative execution boundary. In client/server systems this is server-side, never delegated to client claims.
- Object and property access is denied by default and cannot be granted by client-supplied identity or ownership claims.

## Requirements

- Authorize every route and secondary access path, including search, export, history, nested relationships, bulk operations, and background work.
- Use allowlisted writable fields and re-check authority at the system that executes the action.
- Choose error behavior that does not unnecessarily disclose protected object existence.
- Specify permitted subject–action–resource combinations, including intentionally public access, tenant scope, relationships, field visibility, transaction limits, and relevant workflow state. A role name alone is not a complete policy.
- Derive the effective subject and privileges from verified identity/state and authoritative policy. Apply the same entitlement meaning across handlers and tiers; a shared policy mechanism helps only when every protected execution path actually invokes it with sufficient context.

## Failure modes

- Equating authentication with authorization.
- Checking only a route while leaving object, relationship, or property access unchecked.
- Trusting client-provided roles, tenant IDs, ownership IDs, or UI visibility.

## Policy and target selection

Authentication establishes identity, not permission. An anonymous subject may legitimately
read public information; an administrator need not be allowed every user's private data.
Roles can group grants, but ownership, sharing, tenant membership, action, amount, and
state can impose additional conditions. Choose a model that expresses those requirements
rather than forcing them into one coarse role or requiring a separate role for each object.
Neither a single role per user nor RBAC itself is a universal requirement. Overly coarse roles can overgrant; proliferating fine-grained roles can make effective grants difficult to understand, audit, and manage accurately. Choose granularity from the policy and its maintainability, not a universal role count.

An identifier normally selects a resource; it does not establish entitlement. A well-formed
account ID can still select someone else's account. Unpredictable IDs can reduce discovery
but do not replace object authorization. With authorized fixtures, compare a known permitted
object and a known forbidden existing object while holding the subject and operation
constant. Verify which object was returned or changed: the parameter may be ignored or
bound to the current subject. Failure to guess an existing ID is not a denial test.

Treat delegation of resource grants, account disabling, grant revocation, and the default
for unmatched requests as separate policy decisions. Discretionary access control describes
an owner's or other authorized controller's discretion over access; account lock/expiry
does not establish an application's default-permit policy. Keep default-deny explicit
regardless of how roles or delegated grants are represented.

### Fields and derived disclosures

Permission to read an object is not permission to read every property or to change it.
Apply field-level read policy before delivery and writable-field allowlists before mutation,
including nested and bulk representations. A hidden control, masked display, or client-side
filter does not remove bytes already delivered. Compare the raw permitted response fields
and authoritative persisted effects, not just a page label or success status. A profile
change is not proof of account takeover without evidence of the resulting capability.

Even when a subject may see a sensitive field, the operation may need only part of its value. Omit unnecessary values or reduce them to the needed portion before serialization, rather than sending the complete value and masking it in the client. For example, a payment-method selector may need only a limited identifying suffix, not the full stored number; the appropriate portion depends on the operation, not a universal truncation format. Do not prefill a stored password beneath a masked control. Minimization complements authorization and [secret handling](secrets.md); it replaces neither.

Search is a separate disclosure path even when document retrieval is protected. Counts,
facets, snippets, and match/no-match results can reveal facts about inaccessible documents.
Apply visibility policy to the data participating in results and aggregates, not only to the
subsequent download. A controlled document containing a known synthetic fact can distinguish
retrieval-only protection from a search predicate that leaks that fact. Interpretation still
depends on corpus stability, document isolation, tokenization, and whole-word versus
substring matching; no match does not universally mean the fact is absent.

Intentionally public records can also create aggregate exposure without an object-authorization
defect. Establish the intended audience and permitted fields first; use
[anti-automation guidance](anti-automation.md) for abuse of otherwise permitted access.
Do not collect real users' records merely to demonstrate potential scale.

## Mediation across execution paths

A hidden menu or cryptic ordinary route is not enforcement; neither is its discovery proof
of a flaw. Compare the protected operation, not just whether the page can be opened.
A deliberately capability-bearing link needs its own documented grant scope, integrity,
disclosure, expiry, and revocation model; do not confuse it with an ordinary object ID or
assume a signature alone supplies all of those properties.

Authorization coverage follows actual dispatch:

- A route or operation selector can reach an RPC method, internal handler, or alternate
  server-side entry point without traversing the visible page. Authorize the selected
  operation and its arguments, not merely the outer dispatcher. Expose only the intended
  callable surface; method names or discovery metadata do not prove executable authority.
- Platform rules, proxies, and application handlers can disagree about the effective path
  or HTTP method. Inspect normalization, rewrites, method overrides, fallbacks, and actual
  handler selection for the selected stack. A rule covering one method/path does not
  establish coverage of every dispatch path. Do not assume HEAD or an unknown method
  always reaches a particular handler; distinguish returned metadata from an actual effect.
  Safe retrieval semantics must not mutate state; see [CSRF](csrf.md).
- Protected static documents, generated downloads, logs, and stored exports require
  authorization at their delivery boundary, including any storage/CDN or direct-origin
  path. A guarded purchase or preparation page does not protect the final file by itself.
  Static serving can enforce access policy; lack of application code in the file is not
  proof of public access.
- Where include, execute, or transfer APIs invoke another local resource, check whether
  authorization still mediates the included content or operation. Direct-route protection
  may not cover indirect invocation, but inclusion may enforce its own checks. Scope and
  execution semantics depend on the API; do not infer a bypass from its name.

A gateway or common authorization component is not proof of complete mediation. Map
protected operations to effective enforcement points, including secondary paths, and
verify both caller coverage and decision correctness. Shared checks must receive the
actual subject, target, action, and context; copying a check or forcing an interface does
not establish those properties. [API security](api-security.md) owns interface composition;
[configuration security](configuration.md) owns effective routing and proxy configuration.

## Workflow state and approved data

Two different failures can occur in a multistage operation:

- **Stage bypass:** a submission or confirmation handler assumes that reaching it proves
  the caller passed an earlier permission or prerequisite check. Enforce valid authoritative
  state and the current principal's permission at each consequential transition. Skipped,
  repeated, or reversed stages matter where they challenge the application's invariant;
  URLs and operation parameters are both possible stage selectors.
- **Data substitution:** the caller follows the normal sequence but replaces data checked
  earlier. For example, account A is approved, then a later request selects account B.
  Bind approval to the significant details actually executed and re-evaluate authority over
  the final target. When relevant details change, invalidate or renew the earlier approval.
  Displayed confirmation text is not evidence of the committed target.

Login, prior MFA, a visited page, and a valid state token do not by themselves authorize the
executed transaction. Bind prerequisites and any required transaction approval to the same
subject, object, and operation, with a final execution gate. Server-held state or correctly
integrity-protected client-carried state can preserve approved data, but still needs appropriate
context, freshness, replay handling, and current authority; encryption alone is not integrity.
Select additional transaction approval from risk and policy, not a universal second-factor rule.

For an authorized comparison, establish that the valid flow reaches the consequential
handler and produces the expected effect. Then vary the relevant principal, transition,
or final data while preserving the prerequisites needed to reach that decision. A failed
isolated replay may instead reflect missing state, an expired session, an anti-CSRF check,
or a stale one-time credential. It does not prove all later handlers enforce authorization.
Follow deferred consumption far enough to observe the authorized test effect, within scope;
errors and inconsistent intermediate state alone do not prove privileged action or unpaid
fulfillment. Repetition and concurrent transitions also need the applicable business-state
and [replay/idempotency controls](csrf.md), not merely a permission check.

### Approval roles and independence

Reauthentication strengthens confidence in the acting identity; a second approver supplies
an additional approval authority where policy requires one. Neither replaces entitlement
to the actual transaction. Bind each required approval to the significant details, allowed
transition and final execution decision above; earlier MFA or a confirmation page does
not establish that approval. A nominal second account is not evidence of independent control.

Where policy requires independently controlled approvers, ask whether one privileged actor
can provision or control a peer and then satisfy both approvals. Compare the permitted
provisioning grants, actual control of the peer, recorded approval decisions and committed
transaction. User-management permission or creation of a same-level account alone does not
prove a bypass. This is a conditional control-interaction hypothesis, not a demonstrated
incident or a claim that all peer provisioning is unsafe. Define the independence property
and enforce it across provisioning and approval, not just at the visible approval form.

Also identify whether that actor can alter, delete or disable the evidence needed to
reconstruct these actions. Coordinate with [audit integrity and retention](logging-monitoring.md#preserve-evidence-beyond-the-writers-authority);
legitimate retention expiry or approved deletion is not itself an exploit. The historical
caution supplies no worked causal scenario or implementation-ready dual-approval protocol.

## Untrusted assertions and identity continuity

Client-carried role, tenant, owner, editability, or account-selection values are assertions,
not grants. They may affect presentation, select a target that is independently checked,
or be validated claims; their names and transport alone do not establish a defect. Verify
where effective authority comes from and what protected effect a changed assertion enables.
A valid unpredictable session component must bind the selected identity: accepting any
valid component alongside an independently chosen subject is not adequate authentication
of that subject. [Session security](session-security.md) owns the lifecycle of that binding.

Request shape is also untrusted. Absence of an old-password field cannot establish
administrative reset authority. Where a handler branches on it, compare absent, null,
empty, and valid representations according to actual parser semantics while holding
identity and other relevant inputs constant. A different branch or response is a signal;
authoritative-state inspection must establish whether a credential or privilege actually changed.

Referer can be evidence for a scoped browser-origin defense, not proof that the subject
visited a privileged page or completed a workflow. An arbitrary HTTP client and a hostile
cross-origin browser page have different header-setting capabilities. Removal causing a
denial establishes dependence, not an authorization bypass; the discriminating question is
whether a forbidden subject can obtain the protected effect with claimed provenance.
Preserve appropriate [Origin/Referer and anti-CSRF checks](csrf.md) as separate controls.

Likewise, distinguish network membership, approximate location, identity, and physical
presence. A network restriction can add a useful independent boundary, but an egress IP
or client-reported coordinate does not uniquely establish a person or location. Identify the
signal's provenance and trusted intermediaries before assigning assurance. Do not turn a
location-dependent response into proof of identity change or assume every network boundary
is trivially bypassable.

## Delegation, administration, and tier boundaries

Impersonation is an explicit privileged transition: distinguish the original actor, effective
subject, permitted target, scope, and duration. Authorize both the actor's delegation power
and the target/action combination, including administrative targets. Keep attribution for
the transition and resulting actions through [security logging](logging-monitoring.md).
Shared override-credential mechanisms belong to [authentication](authentication.md);
several successful credentials alone do not distinguish a backdoor from reuse or legitimate
alternate authenticators.

### Keep delegated identity within one request

When the operation also accepts a reference to earlier service state, verify the [issuing context, state type and lifetime](resource-authority-lifecycle.md#validate-what-a-reference-means-at-use). A worker can have the right identity and still act on the wrong context.

At a service or interprocess boundary, authenticate the peer using the intended channel and authorize the operation under the effective subject. A caller-supplied identity or reference to an earlier conversation is not proof of that subject. If assuming the caller's identity fails, stop before the protected effect; proceeding as the service can turn an ordinary failure into a privileged action. On every exit restore a known identity before reusing a worker, or retire the worker if restoration cannot be established.

In a fixture with two subjects, compare normal delegation with an identity-transition failure followed by another request. The failed operation must have no protected effect, and the next operation must use only its own subject's rights. An error returned to the first caller does not establish either result.

### Cross-service administrative authority

A diagnostic service on another server needs its own trusted authorization decision, not
merely evidence that the caller has a main-application session. Establish which issuer and
verification mechanism it trusts, the intended recipient and purpose of the credential,
the resulting subject, and that subject's current administrative authority at execution.
For JWT-based designs, apply the selected profile's issuer, subject, audience and token-kind
validation rules; this is not a mandate to adopt JWTs or a substitute for local permission checks.

With authorized fixtures, compare an intended administrator with a recognized but
non-administrative subject, and a credential intended for another recipient or purpose.
Observe the protected diagnostic effect, not just session recognition. Cookie versus
hidden-field placement and Referer alone cannot choose a safe design. Without the actual
validation and session semantics, no verdict among those carriers follows. Keep credential
[transport and exposure](session-security.md#transport-and-exposure-across-the-lifecycle),
[replay/context binding](session-security.md#token-construction-and-whole-token-acceptance)
and [expiry/revocation](session-security.md#expiry-logout-and-persistent-credentials)
separate; a shared login does not establish a shared lifecycle or current privileges.

### Administrative consumers and downstream tiers

Administrative consumers may process ordinary users' content while holding stronger
capabilities. Inventory their actual functions, reachability, and input provenance rather
than assuming that a hidden or internal interface is safe. Rendering such content is an
[XSS boundary](xss.md); file operations and executable publication add their own
[file](file-handling.md) and [execution](untrusted-execution.md) controls. For management
or deployment APIs, establish who may publish executable artifacts and under which runtime
identity. A reachable console is not proof of deployment authority, and authorized but
excessive privilege is different from authentication bypass.

Downstream tiers may see a shared service principal rather than the application user.
Check effective application, database, storage, and OS identities and their grants separately.
Preserve subject/tenant context across delegation and pooled connections; do not assume a
connection's prior identity or state belongs to the current request. Correlate application
and downstream evidence without recording secrets: a database log naming the service
account does not identify the initiating user. Wrong-user output can reflect state association
or concurrency faults as well as injection.

Independent least-privilege restrictions can bound an application-layer failure, but only
when the application cannot select, bypass, or reconfigure its supposed restriction.
A denied write does not establish that sensitive reads are impossible; a low-privilege account
can still read substantial data. Database file access, OS path permissions, and executable
extension registration/loading are distinct capabilities. File privilege alone does not prove
arbitrary file access or code execution, and raw data-file readability does not universally
imply recoverable plaintext records. Check the selected engine, storage/encryption format,
file restrictions, loader placement, and registration grants rather than carrying over a
historical database example.

Application administration is not automatically database administration, host execution,
or network authority. Establish each additional capability independently. Narrow grants and
disabled unnecessary features reduce residual impact; they do not make unsafe queries safe,
and an identity that can restore a feature may defeat that restriction. See
[injection prevention](injection.md) and [configuration security](configuration.md).

## Verification

- Exercise owner, non-owner, anonymous, privileged, and malformed/nonexistent object cases for each protected operation.
- Test mass-assignment and alternate-route access paths.

Choose comparisons from the actual policy and failure hypothesis; these are coverage
requirements and conditional discriminants, not a universal test sequence. Use authorized
synthetic subjects and resources with independently known ownership, sharing, tenant,
allowed fields, and workflow prerequisites. Include same-role peers, cross-tenant cases,
and delegated/service subjects where applicable. Lack of a second account, privileged
fixture, valid forbidden object ID, or route inventory is a coverage gap, not a successful test.

Calibrate positive and forbidden cases against the same operation and known effects.
Separate dispatch, identity establishment, permission decision, disclosure, and persisted
or downstream mutation. A success response may be a shared shell or login redirect;
page length, menu options, and titles are leads, not role or authority proof. Identical
responses can be harmless public content or an unauthorized disclosure. Different responses
can still contain the same protected data or effect.

For negative results, record the exercised identity, credential channels/state (never credential
values), route/method, object, fields, workflow state, and observation channel. A parser rejection, nonexistent object,
wrong method, expired token, missing prerequisite, or blocked origin may prevent the
permission check from being reached. Confirm current effective identity after role changes;
policy, token, and downstream-grant freshness can differ. Removing cookies is not proof
of anonymity if another credential channel or cached response remains.

Account for proxy, encoding/normalization, cache, and state differences before attributing
an outcome to authorization. Timing can leak shared activity even without document disclosure,
but latency alone does not establish another user's recent access: object size, routing,
backend load, lazy loading, and cache placement compete. The observer's own request can
warm the cache. Use independently known recency/cache state in a controlled comparison;
do not treat a faster repeat as independent evidence of another subject's activity.

Unauthorized cross-account control of a credential or equivalent account-control capability can lead to higher authority if the affected account is more privileged, but only when the subsequent identity is actually established and those privileges take effect. Separate the forbidden disclosure or change from that later authority transition: a changed credential, account label, or menu is not proof of effective administrative capability. Assess such consequences only with explicitly authorized synthetic privileged fixtures, not credential harvesting or account-login loops.

Scope an impact finding to the permission rule, actor/effective subject, affected object or
field, observed forbidden disclosure or change, and resulting capability. A small sample
cannot establish access to every account; account numbering does not establish privilege,
and a horizontal flaw does not automatically imply full takeover. Record untested paths and
state/identity confounders explicitly. Automated replay or a clean scan cannot establish
unseen policy coverage; [security verification](security-verification.md) owns broader evidence
and completion limits.

## Related guidance

- [API security](api-security.md) owns interface composition; [session security](session-security.md) owns state lifecycle.
- [CSRF](csrf.md) owns browser-origin and replay controls; [input validation](input-validation.md) owns representation checks, not entitlement.

## References

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011): historical investigative framing, not current platform defaults or prevalence.
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): least privilege, default-deny, per-request checks, contextual models, and static resources.
- [OWASP API3:2023](https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/): property read/write boundaries.
- [OWASP Transaction Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html): significant-detail binding, state transitions, and final execution checks; apply within the transaction's actual risk and policy.
- [RFC 8725, sections 3.8–3.12](https://www.rfc-editor.org/rfc/rfc8725.html#section-3.8): JWT-specific issuer/subject, audience and cross-purpose validation; not a universal token format or complete authorization protocol.
- [NIST CSRC separation-of-duty glossary](https://csrc.nist.gov/glossary/term/separation_of_duty): source-scoped separation of privileges and the two-person rule; deployment-specific independence still needs evidence.
- [NIST CSRC DAC glossary](https://csrc.nist.gov/glossary/term/discretionary_access_control): source-scoped definitions, distinct from unmatched-request defaults.
- MySQL 8.4 reference manual: [privilege scopes and file authority](https://dev.mysql.com/doc/refman/8.4/en/privileges-provided.html) and [loadable-function registration](https://dev.mysql.com/doc/refman/8.4/en/create-function-loadable.html). These are product-specific examples of separate grants, not universal database behavior.
