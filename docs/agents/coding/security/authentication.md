# Authentication

## Applies when

Code establishes, restores, or strengthens identity, including authenticators, credential verification, account recovery, MFA, passkeys, or federated identity.

## Security properties

- Identity proof resists guessing, replay, and recovery abuse appropriate to the risk.
- Every completed proof is bound to the intended account, authentication transaction, and assurance state; incomplete or failed proof cannot become authenticated authority.
- Credential verification and recovery do not disclose account state unnecessarily.

## Requirements

Use established, maintained authentication protocols and libraries; do not design cryptographic authentication primitives ad hoc. Apply rate/cost controls, generic failure responses, expiry, single-use behavior, and reauthentication for sensitive flows as appropriate. Treat recovery as a security-sensitive identity-restoration mechanism with protection and auditability appropriate to the account's assurance, not as a convenience exception.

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

### Proof stages, challenges, and partial state

Treat multistage authentication as one state transition, not a set of successful pages. Bind the subject, required factors, proof results, challenge, intended verifier, and transaction together. Only completed valid proof may produce the corresponding authenticated assurance. Failure cannot be overwritten by a later success, and an identity label collected during anonymous registration or incomplete recovery cannot acquire trust when the user switches areas.

Store authoritative progress or protect carried state with an established integrity and freshness mechanism. Literal server-session storage is not the only possible implementation, but a client-editable “stage complete” flag is not proof. Specify invalidation or restart when the subject or relevant transaction data changes. Multiple stages are not necessarily independent factors. Under NIST's definitions, manually entered OTPs and out-of-band codes are not phishing-resistant: AAL2 requires two factors and an available phishing-resistant option; AAL3 requires phishing resistance and a non-exportable authentication key. Do not assume every passkey meets AAL3 or that MFA defeats endpoint compromise.

For an authorized controlled comparison, distinguish the account whose first proof passed, the account whose second proof is presented, and the final account and assurance produced. Attempted stage skipping, reordering, repeated fields, stale challenges, or cancellation/restart are useful discriminants only when they correspond to the actual protocol. A resubmitted hidden username may be ignored or checked safely; reaching a later page is not authentication. Some failures require possession of one valid factor, so do not report them as credential-free bypasses.

Challenge selection must not be delegated to an untrusted question identifier or made cheaply selectable by restarting partial authentication. In a legacy partial-secret design, a previously captured answer can become reusable if the requester cycles until its question recurs. The relevant observations are who chooses the challenge, its association with proof state, whether restarts change it, and what successful validation grants. Changing questions alone does not establish compromise; prerequisite proofs, captured answers, retry controls, and cancellation semantics matter. Do not adopt partial-secret questions as a modern authenticator recommendation.

A persistence defense can itself disclose account state. Compare challenge histories for controlled valid and nonexistent accounts across requests: stable real-account state versus regenerated synthetic state can distinguish them even if single responses match. Cache behavior, random collisions, legitimate activity, and resource costs of synthetic state are competing explanations and engineering constraints. Do not prescribe unbounded synthetic records or executing every expensive proof after failure as universal fixes; design minimally disclosive failure behavior without weakening rejection or abuse controls.

Recognition images are also not proof that a login is bound to the authentic origin. In a design that displays a stable chosen image only after correct preliminary details, repeated image behavior could reveal those details; caching and collisions can confound that inference. A relay-capable phishing intermediary could obtain and forward the genuine image. These are conditional design hypotheses, not a claim that every such implementation leaks or that a particular relay succeeded. Prefer the established protocol's phishing-resistant verifier/origin binding over familiar visual content. Similarly, replacing typing with dropdowns addresses at most a narrow capture channel: an endpoint able to observe forms, screens, or mouse events remains outside that widget's protection, even with HTTPS.

### Recovery and authenticator rebinding

Distinguish recovery after loss of the authenticators needed for the desired assurance from binding a replacement while authenticating with another available authenticator. NIST treats the latter as authenticator binding, not account recovery. Under its binding rule, authentication is required at the lower of the account's maximum available AAL and the maximum AAL at which the new authenticator will be used; an arbitrary logged-in session is not automatically sufficient. New binding also requires notification independent of the binding transaction.

Recovery must not quietly become a weaker, unaudited way to replace a strong authenticator. NIST recognizes saved codes, issued codes, recovery contacts, and repeated proofing, with assurance-dependent combinations and a risk-analysis requirement for application-specific alternatives. For accounts with a maximum of AAL2, its specified recovery options are two codes obtained by different methods, one code plus a bound single-factor authenticator, or repeated identity proofing where the account was identity-proofed. Consult its lifecycle requirements for the actual IAL/AAL rather than generalizing this example to every account.

Hints and knowledge questions may expose discoverable answers or small answer spaces and may provide an account-existence oracle before proof. A complete controlled walkthrough should establish the selection of questions, exposed hints, repeated-answer controls, and the precise action unlocked by success. Do not treat a shared question or successful answer as adequate recovery assurance by itself. OWASP's discussion of questions as an additional mechanism does not establish NIST-conformant recovery.

Separate initiation, proof, credential replacement or new binding, authenticated-state effects, and notification. Check the provenance of the recipient, not just whether a message arrived. Request data, hidden fields, or cookies must not redirect recovery authority to an unverified recipient. Selecting among previously established recovery addresses is different from supplying a new one. For reset links or codes, establish unpredictable generation, account and purpose binding, expiry, single use, and protected delivery; opacity alone proves none of these. Compare a token against its intended account, another controlled account, expiry, and attempted reuse, including concurrent completion where applicable. Do not disclose the old password or grant an ordinary authenticated session merely because a reset link was requested or opened.

Under NIST, every recovery event triggers notification to the subscriber or designee; its stored-notification-address rules are distinct from the destination used to deliver a recovery code.

Initiation must not invalidate the existing credential or lock the account solely because a recovery request was made. Control request flooding and proof guesses separately, with safe notification and abuse visibility. A repeatable weak recovery route can restore unauthorized access even after a password change, so test the complete restored authority, not merely the reset form. Mailbox control can propagate only where that channel and the remaining prerequisites actually suffice. Do not rank email, telephone, or postal delivery as universally safer.

Treat changes to authentication and recovery destinations as security transitions, not ordinary profile edits. NIST treats changing a pre-registered PSTN authentication number as binding a new authenticator; this does not describe every telephone profile edit. Its prohibition on email for out-of-band authentication does not prohibit email confirmation or issued recovery codes. After a channel change, examine old and new destination authority, independent notification, remaining direct/federated entry paths, and recovery prerequisites. Coordinate resulting credential and session invalidation with their owners; a changed password or newly issued cookie does not by itself prove every older authority is revoked.

### Password change and step-up proof

Bind a credential change to the authenticated subject and authorized target; hidden usernames or extra fields must not select a different account. Choose reauthentication appropriate to the authenticator and risk rather than requiring an old password in every architecture. Browser mutation integrity remains a separate [CSRF](csrf.md) obligation.

A change endpoint can become an old-password oracle even without mutation. On a controlled account, compare correct and incorrect existing proof with deliberately mismatched new-value confirmation, and separately verify whether any change occurred. An informative confirmation error alone is not an identity leak; the question is whether its dependence on existing proof reveals correctness and permits repeated guesses outside login's controls. Use clear nonsecret validation while keeping proof errors minimally disclosive, enforcing abuse controls, and sending change notifications without passwords. No universal validation order replaces those properties.

Step-up establishes additional confidence in identity, not permission for a transaction. Bind its result to the intended action when required and hand off to authorization's final execution decision. A stale login event, a second factor, and an independent second approver are not interchangeable.

### Observable failures and guessing resistance

Set intentional account-disclosure policy across login, registration, recovery, and credential change. Public usernames and required availability checks are product constraints, not authenticators. Compare known-valid and nonexistent controlled identifiers under otherwise matched conditions using full responses: status, redirects, body structure, comments, layout, messages, timing, and relevant side effects. Email-mediated enrollment can reduce immediate account-state disclosure, but its public response, recipient handling, and side effects still need comparison; moving the decision into email does not establish indistinguishability. A client failure cookie can aid presentation but cannot enforce rejection or throttling.

Where the product permits system-assigned unique usernames, registration need not answer whether a caller-selected name is already taken. This removes that availability-response channel, not account disclosure through login, recovery, or other flows. Generated names need not be secret and never replace authorization; assess their predictability separately from this disclosure-reduction choice.

Timing can reveal differing account lookup, verifier, audit, or state-handling work despite identical text. Repeated matched comparisons, known positive and negative controls, and inspection of actual work can distinguish an identity-correlated distribution from isolated slow requests. Account state, hash versions/costs, cache warmth, proxies, connection reuse, scheduling, network noise, and throttling can produce alternatives. A timing classifier can enrich a candidate set while producing false positives; it does not prove that each identifier exists. Without a known positive, an anomaly is a lead, not a calibrated success signature.

Effective throttling belongs at each applicable proof endpoint, including enrollment or change oracles, recovery answers, codes, and partial-flow restarts, not just the login form. Use [anti-automation](anti-automation.md) for account, source, route, concurrency, and aggregate controls and user-denial tradeoffs. NIST's failed-attempt ceiling is not a recommended default allowance, and authenticator-specific limits can be stricter. A small unsuccessful sample followed by a successful login does not exclude delays, stateful thresholds, or distributed controls. Do not infer absent protection or escalate load beyond authorization merely to reach a threshold.

A response that stops matching a failure string can instead mean lockout, challenge, redirect, dependency failure, or overload. Calibrate against controlled success and failure, then establish authoritative identity and the relevant protected capability. Attempt counts, response classifications, and credential success are different facts.

### Isolation and fail-closed completion

Correct credential verification is insufficient if the subject is then read from shared mutable storage. With two distinguishable controlled accounts, correlate each initiated authentication with its resulting subject. Inspect request/transaction state lifetime and, where authorized, relevant controlled interleavings. Sequential success or a clean rerun does not exclude a race; cache/session reuse, persistent shared data, proxy misassociation, and overload can also explain wrong-user symptoms. Do not use uncontrolled traffic amplification as a diagnostic substitute.

Missing, duplicated, mistyped, excessive, or inconsistent input and interrupted provider callbacks must not select an allow/default branch. Test the actual architecture's dependency errors, cancellation, stale proof, and partial transitions. The discriminant is authoritative identity/assurance and protected access, not a success-looking page. A proposed exceptional condition is a test hypothesis until observed; it is not an established bypass or a reconstructed answer to an open exercise. [Error handling](error-handling.md) owns safe failure and cleanup.

## Failure modes

- Treating a username lookup, verified contact address, or partial proof as complete identity.
- Protecting the main login while leaving recovery, binding, change, provisioning, or alternate entry weaker.
- Inferring security from password form text, opaque tokens, multiple pages, HTTPS alone, or generic error text.
- Mistaking account discovery, a changed label, stage access, or a success response for authenticated authority or takeover.
- Moving session lifecycle, transaction authorization, or browser request integrity into authentication instead of their owners.

## Verification

Test successful and failed login, recovery expiry/single use, enumeration resistance, MFA/passkey fallback, and reauthentication paths. Review provider/library configuration against current authoritative guidance. Select further controlled comparisons from the mechanisms above, not a mandatory attack order.

Record each claim's entry path, prerequisite proof and account state, intended and resulting identity/assurance, authoritative effect, and competing explanations. Include alternate channels, activation reuse, identity collisions, partial-state handoff, and isolation where applicable. Distinguish design inspection from observed behavior, local evidence from deployment evidence, and negative samples from a proof of absence. Research and these comparisons do not establish that a particular application is secure.

## Related guidance

- [Session security](session-security.md) owns authenticated-state lifecycle, including persistent recognition.
- [Anti-automation](anti-automation.md), [secrets](secrets.md), and [cryptography](cryptography.md) supply related controls.
- [Authorization](authorization.md), [CSRF](csrf.md), [input validation](input-validation.md), and [security verification](security-verification.md) cover adjacent boundaries and evidence.

## Sources and scope

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011). Its platform prevalence, tooling, password prescriptions, and historical exploit outcomes are not current guarantees.

- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), final (2025), especially password verification, throttling, assurance levels, and phishing resistance. Requirements apply within its digital-identity framework; normative requirements and recommendations differ.
- [NIST authenticator lifecycle](https://pages.nist.gov/800-63-4/sp800-63b/events/), especially binding, recovery, and notification; [NIST SP 800-63C-4](https://pages.nist.gov/800-63-4/sp800-63c.html), final (2025), for federated identifiers and account resolution.
- [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), living application guidance, not a replacement for assurance-specific recovery requirements.
- [RFC 7617](https://www.rfc-editor.org/rfc/rfc7617.html), sections 1, 2.2, and 4: Basic uses Base64, not credential encryption, and has credential reuse and counterfeit-server considerations. Channel protection, scheme properties, and overall suitability require separate assessment; historical Basic/Digest/NTLM comparisons do not select a modern protocol.
