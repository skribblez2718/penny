# Secrets Management

## Applies when

Creating, loading, transmitting, logging, scoping, storing, rotating, or revoking credentials and key material.

## Security properties

- Secret material is confined to approved identities, storage, transport, and lifetime.
- A compromise can be detected, revoked, contained, and recovered without relying on secrecy of source code.

## Requirements

- Use an appropriate managed secret mechanism for the deployment; environment variables are one option, not the only architecture.
- Apply least privilege, audience, scope, duration, rotation, revocation, and separation by workload/environment.
- Prevent exposure through source control, client bundles, browser storage, logs, analytics, errors, traces, caches, backups, and untrusted workers.
- Treat suspected exposure as an incident requiring revocation/rotation, not only a source edit.

### Follow the credential, not just the submission

A protected login endpoint does not establish a confidential credential lifecycle. Use current TLS and authenticated server identity for credential-page delivery, its dependencies, submission, redirects, and subsequent sensitive traffic. An HTTP-delivered form can be altered before a nominal HTTPS submission. POST avoids placing a password in a query string but does not make a body secret from endpoints, instrumentation, or a compromised client. Encoding and obfuscation do not confer confidentiality.

Separate passwords, activation/recovery codes, workload credentials, and session bearers from nonsecret account identifiers. For a controlled flow, trace which category appears in requests, responses, redirect destinations, messages, client persistence, intermediaries, and observability systems. Avoid placing passwords or equivalent reusable credentials in URLs, redirect parameters, or application remember-me cookies. Purpose-limited recovery links still carry authority: minimize exposure and apply the lifecycle and delivery controls in [authentication](authentication.md). Encryption of a client-held credential does not prevent replay if the encrypted value itself grants access; [session security](session-security.md) owns persistent recognition and bearer lifecycle.

Distinguish a possible sink from an observed copy. A credential-bearing URL can be retained in history or telemetry and may propagate through referrer behavior, but its presence does not prove that every proxy, analytics service, or destination received it. Inspect the relevant browser policy, redirect path, logging/redaction configuration, TLS termination points, caches, and retention under authorization. Properly configured, authenticated TLS protects a channel, not data after termination or storage. Do not assume browser defaults or a local no-leak sample establish the complete deployed path.

Use synthetic markers rather than real credentials to check exposure. Compare before and after redaction, including error and retry paths. Keep any diagnostic record access-controlled; do not create new secret copies in a report. A negative search covers only the inspected sinks and retention interval. If material reached an unintended boundary, identify its authority and remaining lifetime before selecting containment: deleting a log field does not revoke a copied credential.

### Password verifiers and recoverable secrets

Passwords used only for verification need a maintained password-hashing mechanism with appropriate salt and cost, not reversible storage or a fast general-purpose hash such as bare SHA-256. Historical advice naming a once-current hash is not an adequate password-storage design. [Cryptography](cryptography.md) owns algorithm, library, parameters, and migration; this guide owns custody, access, copies, and exposure response. If a system genuinely must retrieve a credential for another service, make that distinct need and its restricted retrieval authority explicit rather than calling encryption equivalent to password hashing.

Interpret stored values with their format and parameters. Repeated hash-looking strings alone do not prove equal passwords, missing salts, or recoverable plaintext: account salts, cost/version fields, encoding, and whether the whole verifier or only one component was compared matter. Unique salts prevent direct equal-password comparison and precomputed-table reuse across accounts; they do not make weak passwords immune to offline guessing. Verifier disclosure can require containment even when no plaintext password was observed. Do not copy legacy offline-recovery recipes or infer actual recovery from a hash observation.

Credential rotation is category-specific. Risk-based lifetimes and replacement for service secrets are not a reason to impose routine periodic human-password changes; [authentication](authentication.md) covers compromise-driven password policy. For every replaced credential, identify old copies and dependent systems and verify rejection where it was accepted. New material being issued is not evidence that old authority stopped working.

## Failure modes

- Hardcoding credentials or embedding them in public configuration.
- Logging, serializing, caching, or sharing secrets with an untrusted execution boundary.
- Treating HTTPS submission, POST, encoding, encryption, or a secret scan as proof of lifecycle confidentiality.
- Confusing an identifier with a secret, a password verifier with a reusable bearer, or removal of one copy with revocation.

## Verification

- Run secret scans and inspect client artifacts, logs, errors, cache, role bindings, and runtime scope.
- Trace controlled markers through relevant delivery, redirect, intermediary, storage, and telemetry paths; report uninspected sinks and retention limits.
- Exercise rotation/revocation and verify a replaced credential no longer works. Coordinate dependent session and authenticator consequences with their owners rather than assuming a single rotation covers all authority.

## Related guidance

- [Cryptography](cryptography.md) owns cryptographic key use and password hashing.
- [Supply chain](supply-chain.md), [logging and monitoring](logging-monitoring.md), and [incident response](../governance/incident-response.md) own related controls.
- [Authentication](authentication.md) owns issuance, activation, recovery, and identity proof; [session security](session-security.md) owns authenticated-state lifecycle; [browser security](browser-security.md) owns client policy.

## Sources and scope

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011). Preserve the distinction between submission and secondary exposure without carrying forward obsolete transport or password-storage recipes.

- [OWASP Transport Layer Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html), living guidance, especially TLS for all pages, mixed content, and post-termination caching limits. Specific deployment and browser behavior still require inspection.
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), living guidance on password hashing, salts, cost, and migration; select parameters against current guidance and the actual system rather than treating an algorithm name as a complete design.
