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

Identity-route, alternate-channel, verifier, and protocol-comparison requirements: [Authentication Identities and Credentials](authentication-identities-and-credentials.md#identity-outcomes-and-alternate-channels).

### Password policy and verifier equality

Password-policy and verifier-equality requirements: [Password policy and verifier equality](authentication-identities-and-credentials.md#password-policy-and-verifier-equality).

### Registration, provisioning, and activation

Namespace, provisioning, initial-secret, and activation requirements: [Registration, provisioning, and activation](authentication-identities-and-credentials.md#registration-provisioning-and-activation).

### Proof stages, challenges, and partial state

Multistage-proof, challenge, and partial-state requirements: [Authentication Proof and Recovery](authentication-proof-and-recovery.md#proof-stages-challenges-and-partial-state).

### Recovery and authenticator rebinding

Recovery, rebinding, notification, and destination-change requirements: [Recovery and authenticator rebinding](authentication-proof-and-recovery.md#recovery-and-authenticator-rebinding).

### Password change and step-up proof

Credential-change, oracle-resistance, and step-up requirements: [Password change and step-up proof](authentication-proof-and-recovery.md#password-change-and-step-up-proof).

### Observable failures and guessing resistance

Disclosure, timing, throttling, and response-classification requirements: [Observable failures and guessing resistance](authentication-proof-and-recovery.md#observable-failures-and-guessing-resistance).

### Isolation and fail-closed completion

Request-isolation and fail-closed completion requirements: [Isolation and fail-closed completion](authentication-proof-and-recovery.md#isolation-and-fail-closed-completion).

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

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011). Its platform prevalence, tooling, password prescriptions, and historical exploit outcomes are not current guarantees.

- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), final (2025), especially password verification, throttling, assurance levels, and phishing resistance. Requirements apply within its digital-identity framework; normative requirements and recommendations differ.
- [NIST authenticator lifecycle](https://pages.nist.gov/800-63-4/sp800-63b/events/), especially binding, recovery, and notification; [NIST SP 800-63C-4](https://pages.nist.gov/800-63-4/sp800-63c.html), final (2025), for federated identifiers and account resolution.
- [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), living application guidance, not a replacement for assurance-specific recovery requirements.
- [RFC 7617](https://www.rfc-editor.org/rfc/rfc7617.html), sections 1, 2.2, and 4: Basic uses Base64, not credential encryption, and has credential reuse and counterfeit-server considerations. Channel protection, scheme properties, and overall suitability require separate assessment; historical Basic/Digest/NTLM comparisons do not select a modern protocol.
