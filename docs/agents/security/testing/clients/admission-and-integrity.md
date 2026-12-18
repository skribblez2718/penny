# Artifact admission and integrity

## Decision

Determine which artifact, signer and capability set the consuming component actually admits, and whether the checked identity remains bound to consumed bytes. Server identity, application identity, user identity and package-signing identity answer different questions. Read the [overview](overview.md) and [shared method](../method/method.md).

## Admission comparison

Start with a known-valid owned artifact and independently established signer and expected permissions. Compare it with a benign denied artifact that differs in one decision-relevant property: signer, application identity, entitlement, freshness or content integrity. Keep delivery, consumer and prior state matched. Observe the consumer's decision and effective resulting identity, not only a verification utility's success message.

The intended outcome is rejection or reduced authority when the required property is absent. A protected fixture operation accepted under the denied identity would contradict that expectation. A legitimately different policy or already-authorized cached artifact can explain acceptance. Inspecting a different bundle, architecture slice or assessment stage is a separate measurement failure. Missing valid controls block interpretation.

## Identity and granted capability

Distinguish certificate-chain trust, developer organization, application identifier, accepted version, operation entitlement and address-space integrity. Declared entitlements, provisioning permissions, carved metadata and code-signature labels are not evidence of effective grants. Test the smallest authorized fixture operation that depends on the grant, with independent policy/state observation. Re-signing may change precisely the identity being assessed.

Keep launch constraints on self, parent, responsible process and libraries distinct. A running service's connection policy is a separate [caller-authority](caller-authority.md) decision. Possession of one installation, extension or snapshot-management right does not settle the rest of a loading or boot chain.

## Delivery and verification-to-use

Trace downloader/creator, quarantine attachment, archive extraction, copying, mounting, assessment, caching and final open as separate stages. In a disposable store, preserve bytes and relevant metadata before and after each exercised transition. Compare an ordinary delivery with one controlled metadata or layout change. A failed local attribute write does not establish that downstream assessment is bypassed; loss of an attribute is not evidence of execution.

For bundles, updates and dynamically loaded stages, enumerate the executable inputs actually consumed, including nested resources and alternative module forms. Compare verified and consumed object identity/digests. A valid signature over one component says nothing about an unbound companion. Pair this with [launch selection](launch-and-load.md) rather than treating admission as proof of execution.

## Boot and attestation limits

Use inspection or an expressly authorized recoverable owned-device fixture for boot snapshots, trust caches, rollback, secure-element and attestation questions. Keep accepted certificate chain, possession of a key, contextual freshness, device identity and user authentication separate. Local checks changed by instrumentation cannot prove a backend accepts the original identity or verdict. Missing exact-build support, conflicting patch ranges and unspecified CVE mechanisms remain blockers; do not supply a historical recipe.

## Claim and recovery

The maximum claim names the admitted artifact, consumer, exercised grant and state. Do not infer unrestricted code admission, offline credential recovery or remote compromise. Stop before boot-policy changes, real credential use or an irreversible installation without separate scope. Restore the artifact, metadata, trust state and caches that were authorized to change, and establish the original baseline again.

## Bind release selection and installation authority

Where a desktop updater selects and installs a release, identify which authenticated metadata binds the distribution channel, version and artifact, and which persistent policy governs freshness and authorized recovery. Compare approved and denied release records from the same policy baseline; a shared signer does not settle channel eligibility.

Correlate selection, downloaded job, verified bytes and the object opened by the installer or privileged helper. A repeated path or completed transfer does not establish identity at installation. At startup, reconcile selected executable inputs, companion runtime data and bootstrap identity with effective integrity policy for each consuming process. Finding a companion file on disk does not prove it loaded; a startup failure does not prove execution.
