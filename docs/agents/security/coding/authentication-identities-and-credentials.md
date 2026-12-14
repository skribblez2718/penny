# Authentication Identities and Credentials

The [authentication overview](authentication.md) owns shared properties, core requirements, failure modes, completion context, and navigation. This companion owns the detailed identity, identifier, credential, enrollment, federation, and credential-lifecycle rules.

### Identity outcomes and alternate channels

Identify every route that can establish or restore an identity: enrollment, primary login, authenticator binding, password change, recovery, support-assisted reset, persistent recognition, federation, direct login, and any impersonation or administrative entry. Compare the proof required and the authority produced, rather than assuming that the strongest advertised login protects all routes. A strong federated entry does not secure an independent local password or recovery channel.

Keep account identity distinct from mutable contact data. Where a federated identifier is used, resolve the combination of issuer and subject, not the subject alone or an email label; some federation designs instead use account resolution without such an identifier. Document linking and unlinking rules. Verify new recovery addresses, but do not equate control of a newly supplied address with authority to move an existing account. A changed profile label or successful delivery establishes neither account takeover nor unrestricted authority. Compare the resulting account and capability using controlled identities with distinguishable data.

Review reachable alternate acceptance branches, including debug credentials, administrative overrides, callbacks, and configuration-gated paths. A suspicious literal is a lead, not proof of a backdoor: establish its caller, deployed gating, selected subject, and actual acceptance condition. Conversely, absence from navigation or ordinary call sites does not prove unreachability. Provider and framework configuration must be checked in its effective deployment context, not inferred from a source template.

Multiple accepted credentials for one controlled account, or a common accepted secret
across controlled accounts, do not by themselves establish a shared override/master
verifier. Ordinary password reuse, deliberately supported alternate credentials, residual
sessions, cached responses and response-classification mistakes are competing explanations.
In an isolated authorized fixture, establish the freshly authenticated subject and protected
capability, then inspect the actual acceptance predicate and deployed gating to distinguish
ordinary account verification from a common override branch. Do not infer a backdoor by
harvesting accounts or running cross-account login loops. An override credential is not a
substitute for explicit [delegation authority](authorization.md#delegation-administration-and-tier-boundaries)
and [original-actor attribution](logging-monitoring.md#delegated-identities-and-cross-tier-correlation).

A scheme name or protected channel does not establish the same authentication properties as another scheme. For an actual flow, identify the credential material submitted, verifier and recipient, challenge/replay binding, credential reuse scope, and resulting identity. Basic encodes a reusable user-id/password pair with Base64; HTTPS is a separate protection, not evidence of phishing resistance, constrained forwarding, or suitable logout. Do not select Basic, Digest, or NTLM from a historical eavesdropping-only comparison.

Authentication establishes identity, not entitlement to another account's data or a privileged operation. [Authorization](authorization.md) owns those decisions and transaction approval; [session security](session-security.md) owns persistence, rotation, expiry, and revocation after proof completes. Keep the handoff between them explicit without reproducing their control sets here.

### Password policy and verifier equality

Do not carry forward composition rules, compulsory periodic password changes, or password-manager restrictions merely because an older checklist recommends them. Within the final NIST SP 800-63B-4 framework, centrally verified single-factor passwords require at least 15 characters; passwords used only as part of MFA require at least eight. Acceptance of at least 64 characters is a recommendation, not the same normative requirement. These thresholds are not rules for local authenticator-activation PINs.

NIST requires screening prospective passwords against commonly used, expected, or compromised values, rejects additional character-composition rules and routine periodic changes, and requires a change on evidence of compromise. It requires allowing password managers and autofill and recommends permitting paste. Manager support is different from an application storing a reusable password in its own remember-me cookie. Choose the applicable assurance policy deliberately rather than judging strength by the severity of prompts.

Compare displayed policy with authoritative acceptance at enrollment, change, administrator provisioning, imports, and other interfaces. Older accounts may predate policy changes; one accepted weak password does not measure the population. A client-only restriction that lets a caller weaken only their own password does not itself demonstrate another account's compromise. It nevertheless does not establish enforcement of a required verifier policy: enforce that policy at the authoritative boundary, including non-browser paths. Consider recovery demand, accessibility, support burden, denial of service, and workarounds when evaluating a control's actual benefit; do not invent measured costs or benefits.

Distinguish creation rules from verification equality. Define supported encodings, Unicode normalization, character/byte limits, and hashing-library input behavior consistently across creation, change, and login. Do not silently discard characters or truncate accepted passwords. Deliberate, documented normalization is not equivalent to an accidental partial comparison. With an isolated controlled account, vary one feature of an established password at a time to compare intended and actual equality. First exclude an existing authenticated session, cached response, alternate authenticator, or stale credential. An unexpected match is evidence to investigate, not a universal estimate of strength loss. [Cryptography](cryptography.md) owns password-hashing choices; [input validation](input-validation.md) owns representation and ambiguity rules.

### Registration, provisioning, and activation

Define the identity namespace, including tenant or realm, canonicalization, uniqueness, and concurrent creation behavior. Registration and login must resolve the same account deterministically. Distinguish rejection of a duplicate name from rejection of an existing name/password pair. With authorized controlled accounts, compare duplicate names with different and identical passwords and establish the selected account using distinct markers. A password rejection can instead be a quality-policy result; duplicate names can be legitimate in separate namespaces. Neither a generic success response nor a name collision alone proves credential disclosure or wrong-account access.

Generated usernames may be public or sequential by design. Their predictability can produce discovery candidates, not proof that every candidate exists, and never an authorization boundary. Initial secrets are different: shared defaults, identifier-derived values, role-based patterns, or correlations with issuance order can undermine independent unpredictability. Compare authorized provisioning samples with their identifiers and state, then inspect the actual generator where available. Small samples cannot certify randomness or establish that an apparent pattern predicts another usable secret.

Prefer enrollment artifacts with narrowly defined activation authority over messages containing reusable passwords. Do not send existing or newly changed passwords in welcome or confirmation messages. Define expiry, account binding, consumption, and the permitted transition for activation or initial credentials. In controlled state comparisons, distinguish first use, repeat use, expiry, replacement, and use after lockout or disablement. A consumed enrollment link must not silently regain password-setting authority after a later state change. Intentional reactivation needs its own explicit authority model. Issuance ordering alone does not prove exploitable prediction; a changed, expired, or inactive initial credential changes the impact. [Secrets management](secrets.md) owns copies and delivery exposure.
