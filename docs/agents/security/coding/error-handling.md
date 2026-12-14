# Secure Error Handling

## Applies when

Code handles malformed requests, parser failures, exceptions, partial state, retries, fallbacks, or user-visible errors.

## Security properties

- Failure paths preserve authorization, integrity, availability, and controlled disclosure.
- Partial work is atomic, compensated, or explicitly recoverable; retries do not multiply harmful effects.

## Requirements

- Fail closed on malformed, ambiguous, or unauthenticated/unauthorized input. Keep external errors stable and minimally disclosive while retaining safe internal diagnostic context.
- Define transaction/rollback, idempotency, retry, timeout, cancellation, and cleanup semantics for partial state.
- Do not substitute a permissive fallback, cached response, or debug mode after a security control fails.

## Investigating failures

Investigate only within explicit authorization and non-destructive limits. Keep three questions separate: what the caller learned, whether the operation preserved its security properties, and what the available evidence can establish. A redacted error can accompany an unsafe state change; a verbose trace can disclose information without demonstrating a second vulnerability.

### Establish response provenance

Interpret the status together with the body, content type, challenge or redirect headers, request method, identity/session state, cache state and route through intermediaries. A gateway, application handler and dependency can produce similar-looking failures. Compare equivalent requests while accounting for encoding, normalization, retries and deployment changes; correlate protected internal observations where available rather than identifying the failing layer from a page's appearance alone.

HTTP status semantics are not a root-cause oracle. For example, 201 describes creation, not only a successful PUT; 403 is a refusal, not proof that every identity is denied; 404 can conceal a forbidden resource. A 413 Content Too Large response may come from an ingress limit before application processing. A 503 denotes temporary inability to handle a request, such as overload or maintenance; its timing alone does not show that an earlier request caused it. When following redirects, preserve the original response and observe the subsequent method: 301/302 permit POST-to-GET rewriting, whereas 307/308 are method-preserving. Do not replay consequential requests just to classify an error.

### Treat diagnostics as constrained clues

Grammar, argument-count, type-conversion, length, missing-object and permission errors constrain possible explanations; they do not establish arbitrary interpreter control. A length or truncation rejection alone establishes neither injection nor safety of later uses. A missing-object message may mask lack of privilege rather than absence. Diagnose against the actual driver, dialect, version, construction path and execution identity instead of transplanting an old error-code recipe.

For example, if a numeric field produces the same conversion error for both an ordinary mistyped value and a suspicious input, an input conversion rule is one plausible explanation; matching messages alone do not establish a shared underlying cause. Different validation layers or dependency failures may produce similar diagnostics, and a shared handler or wrapper can map distinct failures to the same response. Correlate protected error codes, internal events and the actual construction/call path where available, keeping request context equivalent, to discriminate among these explanations. A stronger injection claim needs a discriminating, authorized semantic comparison and construction-path evidence, not just different punctuation in a response. [Injection prevention](injection.md) owns the unsafe sink and its repair. Hiding the message reduces disclosure but does not remove unsafe construction, later stored-data uses or other observable differences.

Safely obtained public discussions or more informative occurrences of a comparable diagnostic can suggest possible conditions behind a sparse message. Check their provenance, component/version and configuration context, then corroborate a candidate explanation against the local construction/call path using protected evidence or an authorized controlled comparison. Do not send private diagnostics or stack traces to external search or discussion services, or enable public debug output to obtain a comparison. A message match is a causal hypothesis, not proof of the local cause, component identity or a vulnerability.

Stack frames can suggest caller relationships, processing stages and component responsibilities. Wrappers, rethrows, stale symbols and customized messages limit that inference. Corroborate the implementation identity and reachable behavior before applying component documentation or advisories; matching text, a version string or a source-search hit does not prove the same vulnerable code is deployed. A crash or native-state dump is not proof of code execution.

### Assess disclosure and chains separately

Compare the returned information with the caller's entitlement and prior knowledge. Distinguish a useful user-correctable error from disclosure of another user's data, secrets, filesystem locations, internal topology or implementation details. State dumps may expose session state, privilege-related values, database credentials, keys or native memory; a displayed privilege flag does not establish that caller input controls authoritative privilege.

Record the demonstrated disclosure separately from a proposed chain: what new fact or authority became available, what later boundary it could affect, and which reachability, privilege, lifetime or acceptance preconditions remain unverified. A leaked token is a confidentiality failure without itself proving current replayability or administrative compromise. Handle suspected credential exposure through [secrets](secrets.md) and [incident response](../governance/incident-response.md), not by copying the credential into a report or trying it without authorization.

Disclosure, unsafe rendering and distinguishable failure behavior are different properties. Caller text echoed into an error needs the same context-aware output protection as ordinary content; reflection alone is not proof of executable script. Use [XSS guidance](xss.md) for rendering. Likewise, a response or timing difference needs a repeatable relationship to independently known state before it supports an information-oracle claim; one anomaly is not a demonstrated recovery of hidden data. Generic text alone does not rule out differences in status, length, timing or later effects.

### Check diagnostic isolation

Protect diagnostic storage and retrieval as well as its contents. A support reference must not become bearer authority to another user's error, and support access must not imply access to raw session tokens. Avoid a process-global “latest error” container; associate records with the correct operation and access scope, authorize retrieval, and prevent cross-user cache reuse across workers and intermediaries.

In an authorized controlled comparison, use two isolated user contexts and distinct non-secret markers. After one context generates an error, inspect which context can retrieve that record, then change the originating context and repeat. If one user can read the other's latest record without overlapping requests, the disclosure need not depend on a race. If crossover only appears under overlap, investigate storage and interleaving rather than declaring the system safe after a failed repetition. Redaction does not excuse incorrect ownership, and correct ownership does not excuse retaining secrets.

### Verify failed and uncertain operations

Compare successful, ordinary rejected and exceptional paths against the same security invariant. For login, omitted, empty, mistyped, duplicated or ambiguous fields and dependency failures must not leave success reachable without completed identity proof. Check the authoritative identity binding and a controlled protected operation, not just success text or a redirect. Partial access from an unbound context is not automatically full account compromise. Use framework-appropriate cleanup of partial authentication state; a catch-all that swallows failures is not a defense. [Authentication](authentication.md) and [session security](session-security.md) own proof and state lifecycle.

For a state-changing operation, distinguish rejection before execution, local rollback, committed work with a lost reply, and unfinished external work. A timeout or cancellation can leave the caller uncertain even when an external effect occurred; a local transaction does not roll that effect back. Reconcile through authoritative operation state and the integration's actual idempotency contract before retrying. Check key scope, parameter matching, concurrent admission, retention and recovery behavior where keys are used; do not assume globally exactly-once execution. Preserve an explicit unknown outcome when evidence cannot settle it.

## Failure modes

- Returning stack traces, secrets, internal topology, or authorization distinctions to callers.
- Retrying non-idempotent work blindly or committing partial state without a recovery plan.
- Catching exceptions and continuing with default-allow behavior.
- Calling an error “handled” because its message is generic, without checking authority, state, cleanup and diagnostic access.

## Verification

- Test malformed input, dependency failure, timeout, cancellation, duplicate delivery, partial-state recovery, and error redaction.
- Inspect logs/metrics to ensure diagnosis remains possible without exposing sensitive data.
- Exercise application, framework, server and proxy-generated failures, including failures before the application handler runs. Inspect effective production configuration, not only a custom-error template; do not enable public debug output to diagnose coverage.
- Compare external responses, safely scoped internal events and authoritative resulting state. Test diagnostic retrieval under separate identities and cache contexts using non-secret fixtures.
- Record which identities, states, routes, encodings, failure layers and observation channels were exercised. No visible exception, a clean scan or a failed repetition does not establish absence of the underlying flaw.

## Related guidance

- [Logging and monitoring](logging-monitoring.md) owns operational visibility.
- [Configuration](configuration.md), [API security](api-security.md), and [incident response](../governance/incident-response.md) own related controls.

## References

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), provides historical investigative framing, not current platform defaults or proof of deployment behavior.
- [OWASP Error Handling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html) supports separating external failure responses from internal diagnosis; use the logging guidance for safe diagnostic content and current platform documentation for concrete handler settings.
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html), sections 9.2.2 and 15, defines idempotent-method and status semantics, not an application's business outcome or root cause.
