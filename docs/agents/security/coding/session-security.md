# Session Security

## Applies when

Code creates, stores, transports, rotates, expires, revokes, or validates authenticated state. Also apply the relevant lifecycle checks to anonymous sessions that accumulate sensitive data and to persistent credentials that can establish a new session.

## Security properties

- Authenticated state is verifiable by the authoritative component (server-side in client/server systems), scoped, protected in transit and storage, rotated when risk changes, and revocable.
- Session state cannot be fixed, replayed, or extended outside documented policy.
- The authenticated subject, assurance, permissions and mutable workflow state remain coherently bound; storing data in a session does not make its provenance trustworthy.

## Requirements

- Use established framework/session mechanisms; set cookie attributes and storage according to the selected architecture and current browser guidance. Inspect effective configuration rather than assuming framework defaults.
- Rotate identifiers after authentication and relevant privilege changes; define idle and absolute expiry, logout, and revocation at the authoritative component, server-side in client/server systems. Issuing a replacement is not evidence that the old credential was invalidated.
- Keep bearer material and server secrets out of client-visible storage unless the explicit architecture and threat model justify it. An intentionally client-held session credential still needs narrow scope, safe storage and a bounded lifetime; encryption alone does not prevent its replay.
- Validate the complete security-relevant credential and its required relationships before granting authority. Define accepted carriers, parsing and duplicate-value policy; do not let an alternate carrier or ignored component bypass verification.

## Establish the state and identity boundary

Authority-carrier and identity-boundary requirements: [Session State and Token Binding](session-state-and-token-binding.md#establish-the-state-and-identity-boundary).

## Token construction and whole-token acceptance

Generation, integrity, context, parsing, and guessing-resistance requirements: [Token construction and whole-token acceptance](session-state-and-token-binding.md#token-construction-and-whole-token-acceptance).

## Principal and context binding

Principal, context, provenance, and risk-signal requirements: [Principal and context binding](session-state-and-token-binding.md#principal-and-context-binding).

### Keep proposed state separate from approved state

Proposed-versus-approved state requirements: [Keep proposed state separate from approved state](session-state-and-token-binding.md#keep-proposed-state-separate-from-approved-state).

## Rotation, rebinding and fixation

Rotation, old-credential invalidation, and fixation requirements: [Session Lifecycle and Cookies](session-lifecycle-and-cookies.md#rotation-rebinding-and-fixation).

## Expiry, logout and persistent credentials

Expiry, logout, persistence, concurrency, and revocation requirements: [Expiry, logout and persistent credentials](session-lifecycle-and-cookies.md#expiry-logout-and-persistent-credentials).

## Cookie scope, delivery and write authority

Cookie attribute, scope, collision, partition, and write-authority requirements: [Cookie scope, delivery and write authority](session-lifecycle-and-cookies.md#cookie-scope-delivery-and-write-authority).

## Transport and exposure across the lifecycle

Credential transport, carrier, logging, and exposure requirements: [Transport and exposure across the lifecycle](session-lifecycle-and-cookies.md#transport-and-exposure-across-the-lifecycle).

## Stateful replay and negative evidence

State-lineage, replay, control, and negative-evidence requirements: [Stateful replay and negative evidence](session-lifecycle-and-cookies.md#stateful-replay-and-negative-evidence).

## Failure modes

- Treating client storage as a secure session vault, or session-stored input as a trusted principal.
- Failing to rotate or revoke after privilege changes, compromise, or logout.
- Using SameSite as the only state-transition protection.
- Inferring generator security from token appearance, statistical samples or total length.
- Reporting clean results from requests that lost authentication, used another identity or never reached the intended workflow.

## Verification

- Test fixation, rotation, expiry, revocation, logout, privilege/account changes, and transport/storage attributes; verify revoked or expired credentials cannot reach protected operations.
- Establish carrier semantics, whole-token acceptance and principal binding with controlled identities and independently known protected effects, not status codes or response length alone.
- Test idle and absolute expiry separately, old credentials after renewal and termination, and persistent credentials under their distinct recovery/revocation policy.
- Inspect actual cookie receipt, write influence and parser selection at relevant hosts, paths, schemes and partitions; report browser/version and deployed-path evidence separately from configuration intent.
- Preserve state/credential lineage and working controls in replay evidence. Report unreached paths, unverified generator internals, deployment gaps and inconclusive results explicitly. Documentation review and statistical analysis do not prove runtime behavior.

## Related guidance

- [Authentication](authentication.md) owns identity proof, recovery and authenticator binding; [authorization](authorization.md) owns permission decisions.
- [CSRF](csrf.md) protects browser state transitions and transaction replay; [configuration](configuration.md) owns trusted-proxy and runtime policy.
- [Cryptography](cryptography.md) owns generator and cryptographic construction choices; [input validation](input-validation.md) owns parsing and canonicalization.
- [Browser security](browser-security.md) and [XSS](xss.md) own client storage and script containment; [logging and monitoring](logging-monitoring.md) owns safe session observability.
- [Anti-automation](anti-automation.md) owns abuse controls; [security verification](security-verification.md) owns evidence quality and test reachability.

## References and interpretation

Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), supplies historical investigative framing, not current browser defaults or cryptographic prescriptions.

- [NIST SP 800-63B-4, section 5](https://pages.nist.gov/800-63-4/sp800-63b/session/) gives assurance-scoped session requirements; do not generalize every SHALL or SHOULD to every architecture.
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) supplies living application-security guidance on generation, lifecycle and cookies.
- [RFC 6265](https://www.rfc-editor.org/rfc/rfc6265.html) specifies the published cookie model; [6265bis](https://datatracker.ietf.org/doc/draft-ietf-httpbis-rfc6265bis/) is cited here as work-in-progress draft material, not as an established final RFC.
- [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) and [partitioned cookies](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Privacy_sandbox/Partitioned_cookies) explain contemporary browser-facing attributes. Confirm behavior in supported clients; these pages are not evidence of a deployment's enforcement.
