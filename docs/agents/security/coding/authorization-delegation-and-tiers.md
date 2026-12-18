# Authorization Delegation and Tiers

The [authorization overview](authorization.md) owns shared properties, core requirements, failure modes, completion context, and navigation. This companion owns the detailed delegation, impersonation, elevation, tier, and administration rules.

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
