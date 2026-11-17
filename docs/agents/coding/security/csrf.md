# CSRF and Browser State Transitions

## Applies when

Browser requests use ambient credentials or trigger state changes across origins. Include login and account-context changes, not just authenticated forms. Apply the [security baseline](security-invariants.md) and [web/PWA baseline](web-pwa-invariants.md).

## Security properties

- An untrusted origin cannot cause an authenticated state transition without the intended user interaction and server validation.
- Authentication and authorization do not substitute for request-origin integrity; a genuine click or token does not alone prove informed intent.
- Mutations have explicit replay and idempotency behavior where repeated execution matters.

## Requirements

### Ambient authority and request intent

Identify the operation, intended actor, protected object, required parameters, and authority the browser can supply automatically. Cookies, cached HTTP authentication, or client-certificate state may supply authority without disclosing that authority to the initiating page. Actual credential attachment depends on browser context and policy; cookie use alone is not evidence of a vulnerability.

Require authorization for every mutation at the authoritative component. Also establish that the request satisfies the application's intended origin/interaction policy. A malicious initiator may know the ordinary parameters of a privileged operation without knowing the user's session secret. An administrator-only endpoint is not isolated from induction through an administrator's browser merely because the attacker cannot authenticate directly.

Separate request construction, dispatch, attached authority, server acceptance, and resulting state. An unreadable response does not establish that no action occurred. A readable success page does not establish that durable state changed. Use [browser security](browser-security.md#cors-sending-preflight-and-reading) for the CORS send/read/preflight distinction.

### Methods and delivery paths

Never expose requested business mutations through GET or other safe retrieval semantics. Safe methods describe read-oriented semantics, not authorization; incidental logging does not make an ordinary retrieval a business mutation. Caches, link previews, prefetching, and ordinary navigation can repeat retrievals without a user's transaction intent. POST is not itself CSRF protection, confidentiality, or duplicate suppression.

Select a defense-in-depth combination appropriate to the architecture: safe method semantics, server-validated anti-CSRF tokens, Origin/Referer validation where applicable, explicit cookie policy, and deliberate CORS. Use maintained framework protection where available, and verify its coverage rather than assuming its presence protects every route.

Cross-origin forms and resource loads differ from script fetches in methods, content types, interaction requirements, and credential delivery. An API that relies on a required non-safelisted header must reject requests lacking it on every equivalent mutation path, restrict trusted CORS origins, and reject unintended form-compatible content types or method-override alternatives. Accepting the same operation as `text/plain` can defeat a JSON-only assumption. A failed required preflight can prevent that fetch, but CORS denial alone does not stop every form/navigation path or replace server authorization.

Examine request induction inside the application too. Escaped markup can still contain a semantically attacker-controlled resource URL; a privileged viewer's browser might request an unintended on-site action without any injected script. Same-origin application JavaScript can also become a confused deputy if URL fragments, stored values, messages, or other untrusted inputs choose its endpoint, method, or parameters while it attaches a valid token. Constrain those request choices, including the resolved destination, rather than assuming same-origin dispatch proves intent. [Input validation](input-validation.md) and [XSS](xss.md) own URL/rendering safety; neither HTML escaping nor a token automatically repairs request selection.

Validate resource destinations at use time. An earlier image/content check does not constrain a later changed redirect or prove that a later viewer sees the same resource. Compare the validated URL/representation with the eventual request chain; distinguish automatic loading from a link requiring interaction. Do not turn the historical example into a claim that current cookie or resource policies always permit delivery.

### Token and origin validation

A token must be secret from the initiating attacker, unpredictable, and bound to the intended session/context, with server verification before the action. Reject missing, malformed, invalid, and wrong-session tokens. Prefer maintained synchronizer-token or session-bound signed double-submit implementations appropriate to the architecture. A cookie arriving automatically is not an independently submitted request token.

For double-submit, distinguish matching values from verified integrity and authenticated-session binding. If an attacker can choose both the cookie the server actually consumes and the submitted field/header, their equality proves neither trusted origin nor intent. A signature alone is insufficient if a token issued for one session remains valid in another. Verify the submitted token's integrity and its relationship to the current authenticated session before the mutation; do not expose the underlying session identifier or signing secret in the token. In an authorized synthetic comparison, contrast an attacker-chosen matching pair, a genuine same-session token, a token from another session, and a modified token. Equality by itself is not a failure finding unless the request is admitted and the protected effect is independently established. Resolve accepted cookie scope/duplicates and actual planting authority under [session security](session-security.md#cookie-scope-delivery-and-write-authority); keep cookie attributes and fixation controls there rather than treating any cookie write as a bypass.

Keep tokens out of URLs, logs, and unrelated outgoing requests. Restrict automatic token attachment to explicitly trusted resolved application endpoints; a destination that permits a preflight can receive a token manually attached by application code. Define token reuse and expiry behavior in the session/workflow context; a reusable session token is not automatically defective, and a per-request token does not replace transaction replay controls.

For origin-based validation, compare parsed scheme, host, and effective port to trusted target-origin configuration, not a hostname substring or untrusted forwarded header. Use Origin and, where appropriate, the origin derived from Referer. Missing headers and `Origin: null` are not proof of same-origin intent. Define a fail-closed result or another configured validated defense for those cases; do not silently allow them for compatibility. [Configuration](configuration.md) owns trusted-proxy and target-origin derivation. Non-browser clients can forge such headers, so these checks do not replace authentication or authorization.

Same-site is not same-origin. SameSite cookies are defense in depth in most deployments: sibling hosts can remain same-site, and top-level safe navigation can retain authority under relevant policy. Set cookie policy explicitly and verify supported-client behavior; do not assume current defaults or that cookies accompany every request. `HttpOnly` restricts script access to cookies, not their use in requests. See [browser security](browser-security.md#boundary-model) for the boundary model.

Where Fetch Metadata is part of the selected defense, define treatment of same-origin, same-site, cross-site, and absent/unknown context. Trust same-site only when the sibling-publisher boundary warrants it. Provide an explicit fallback for legitimate clients without usable metadata, and document intentionally cross-origin flows. Extra browser context remains distinct from permission to perform the operation.

### Workflow and account context

Review the complete transition, including prerequisite steps and redirects. Multiple predictable stages or an extra confirmation click do not alone create an independent secret. A response-generated token automatically carried through a redirect may complete a workflow the attacker could not read. Check that validation binds the relevant actor and transaction and that the final action enforces the intended prerequisites; do not infer protection from a form field's existence.

Treat login, logout, and account switching as sensitive transitions. Login forgery can place a browser into an attacker's account before the user enters data or encounters stored content. Track the identity before login, after login, during content processing, and after subsequent authentication. Protect login initiation as appropriate to the flow and create fresh authenticated state rather than inheriting an untrusted pre-session. [Authentication](authentication.md) and [session security](session-security.md) own identity proof, rotation, and revocation.

Execution or data entry under the attacker's account is not evidence of access to the victim's account. A chain claiming persistence across account changes needs separate evidence of that execution/lifetime bridge; [XSS](xss.md) and [PWA service workers](pwa-service-worker.md) own their respective execution paths. Do not assume default router credentials, private-network reachability, or historical browser persistence.

For high-risk operations, consider transaction-bound confirmation or reauthentication appropriate to risk. Framing can deceive a user into interacting with the real form while it processes a valid token: this is UI redress, not token guessing. Cover [framing and interaction](browser-security.md#framing-and-interaction) separately; the presence of a token or human interaction is not a reliable presentation boundary.

### Replay and idempotency

Design replay/idempotency protection for costly, irreversible, or retry-prone operations. Specify what duplicate delivery means, how an idempotency key is scoped to actor and operation, what happens if its parameters differ, and what result retries receive. Enforce state-machine prerequisites at execution, including after concurrent or repeated submissions. An anti-CSRF token establishes a different property from exactly-once effects; browser resubmission warnings and button disabling are not duplicate suppression.

## Failure modes

- Treating a UI control, a cookie, POST, CORS alone, or SameSite alone as proof of request intent.
- Protecting the final form while leaving an equivalent endpoint, login flow, or earlier state-changing step unprotected.
- Making state changes through cacheable or link-prefetchable retrieval paths.
- Accepting absent/null origins, wrong-session tokens, or automatically propagated state without the selected validation.
- Assuming same-origin application code cannot be induced to submit a valid token to an unintended action.
- Equating successful token processing with trustworthy framing or one-time transaction effects.

## Verification

Use authorized controlled operations with synthetic accounts/data and a separately established state oracle; do not infer effects from a response label alone.

- Establish a valid baseline, then compare cross-origin form/resource/fetch delivery where applicable, including a same-site but cross-origin initiator. Record request context, actual credentials, redirects, token validation, and server state independently.
- Exercise missing/invalid/wrong-session tokens and invalid, missing, or opaque origins against every protected path. Cover pre-login context, alternate content types, required headers, equivalent methods, and multi-stage prerequisites appropriate to the actual interface.
- Distinguish unavailable secrets from values a redirect or legitimate application deputy supplies automatically. Verify that untrusted request-selection inputs cannot direct protected client calls.
- Test repeated and concurrent delivery, parameter changes under a reused idempotency key, and authorized versus unauthorized actors. Verify every protected mutation still requires server-side authorization.
- Preserve material comparison variables: live identity/privilege, prerequisite state, encoding, cache/worker state, request mode, cookie policy, browser version/profile, and proxy behavior. Expired sessions, unrelated validation, cached pages, or missing prerequisites can conceal susceptibility. A blocked attempt supports only the tested path and conditions.
- Inspect the deployed mutation and origin policy when deployment evidence is available; report unavailable evidence, untested supported clients, and interaction/replay limits explicitly.

## Related guidance

- [Session security](session-security.md) owns session lifecycle; [authentication](authentication.md) owns identity establishment.
- [API security](api-security.md) owns interface behavior; [authorization](authorization.md) owns permission decisions.
- [Browser security](browser-security.md) owns CORS, framing, messaging, navigation, and storage boundaries.
- [XSS](xss.md) owns script-execution flaws, which can undermine token secrecy and legitimate-client behavior.

## Sources

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011). Historical examples are not current browser compatibility or target evidence.

- [OWASP CSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) — mutable advisory guidance on tokens, origins, SameSite, Fetch Metadata, client-side induction, and login flows.
- [WHATWG Fetch](https://fetch.spec.whatwg.org/) and [HTML origins/sites](https://html.spec.whatwg.org/multipage/browsers.html#same-site) — Living Standards for dispatch, sharing, credentials, and browser boundaries.
- [RFC 9110, safe methods](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.1) — HTTP semantics, not an application authorization guarantee.
