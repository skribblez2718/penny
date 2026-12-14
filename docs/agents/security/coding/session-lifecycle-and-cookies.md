# Session Lifecycle and Cookies

The [session security overview](session-security.md) owns shared properties, core requirements, failure modes, completion context, and navigation. This companion owns the detailed session issue, rotation, expiry, revocation, storage, transport, cookie, and invalidation rules.

## Rotation, rebinding and fixation

Compare credentials on both sides of authentication, reauthentication, account switching and privilege changes. Also inspect anonymous-to-sensitive transitions, such as collecting personal details for later order review. Migrate only necessary non-authoritative state, such as cart contents, into the new context; do not inherit a principal or assurance from caller-controlled state. For opaque server-side handles, reject unissued identifiers rather than adopting a supplied value as the new session identifier. Authenticated client-carried formats instead need their specified authenticity and context validation.

A fixation finding requires an attainable path for an attacker-known or attacker-chosen credential to become the other party's accepted credential and remain useful after the transition. An unchanged identifier is a warning, not that complete proof. A new identifier is also insufficient: independently try the old credential against the protected operation, without a new cookie or silent reauthentication replacing it. Distinguish failed rotation, failure to revoke and mutable-principal confusion.

Define how rotation propagates across components and how in-flight requests behave. Any renewal overlap must be deliberate and must not preserve old privileges across a sensitive transition. Demonstrate old/new acceptance rather than relying only on Set-Cookie or client display. Minimize sensitive data in response bytes; hiding a field visually does not remove it from the response.

## Expiry, logout and persistent credentials

Enforce idle and absolute lifetime at the authoritative component. Define which activity refreshes idle time and what reauthentication resets; an ordinary request must not silently extend the absolute lifetime. Use risk and applicable assurance requirements to select limits, not a historical example timeout. Test inactivity without background requests or measurement probes refreshing it, and test the absolute limit separately under continued activity.

Logout includes authoritative invalidation, not just clearing a browser value or changing the UI. Compare fresh protected-operation results with the old credential after logout, expiry and revocation, excluding cached responses and credential substitution. Document distributed propagation and test every affected component. Deleting one browser's copy cannot invalidate a copy elsewhere.

Remembering a username is a convenience; automatically establishing authenticated state is authority. Treat persistent-login and device credentials as distinct, scoped, expiring and revocable lifecycles. Do not store an encrypted password as a remember-me substitute. Repeated token bytes alone prove neither unlimited validity nor lack of revocation. Determine whether possession suffices, whether proof of possession is required, and what happens after device loss, password reset, logout or a privilege change; password independence does not prove survival of reset. Ordinary session bearer secrets should not persist by default; where NIST assurance conformance matters, apply its specific persistence and reauthentication rules rather than treating a remembered browser as fresh authentication.

Persistence alone is not a defect. For persistent recognition, distinguish readable identity
claims from recoverable reusable password material, acceptance of a tampered value, and
replay of an intact credential. A readable account label need not be secret or forgeable;
reversible password storage exposes a different reusable proof to someone able to recover
it. Compare the resulting subject and protected effect before calling a changed value a
forgery. Use [whole-token and generator evidence](session-state-and-token-binding.md#token-construction-and-whole-token-acceptance),
not similar-looking samples as certification of unpredictability, and inspect persistent-token
storage, expiry, rotation and authoritative revocation independently of interactive login.
Intact replay acceptance establishes authority only within the observed scope and lifetime.

For local-access risks, separate stored-artifact presence, readability and replay acceptance. Begin with known application/browser state, and state the OS/profile access the observer actually has. Encrypted persistent credentials may still be replayable without decryption; their mere presence does not establish usable access. Session restore may retain session cookies after browser closure. Optional persistence needs an explicit user choice and lifecycle, not an assumption that closing a window logs out.

Concurrency is a policy question: legitimate multi-device sessions are not inherently a vulnerability. Define permitted concurrency, session visibility and selective or account-wide revocation. Identity-provider sessions, relying-party sessions, access/refresh tokens and persistent-device credentials may end independently. Logout or fresh authentication at one component does not establish the state of all others.

## Cookie scope, delivery and write authority

Inspect issued Set-Cookie attributes, stored cookies and the Cookie header actually sent on the relevant request. Browser acceptance, delivery, script access, cookie-setting influence and server trust are separate observations.

- **Secure and HttpOnly:** use Secure for session cookies and HttpOnly where browser script does not need the value. Secure constrains transport; it is not encryption at rest. HttpOnly restricts script-readable access, but scripts can still cause requests carrying the cookie. Neither supplies authorization or contains every effect of same-origin script compromise.
- **Domain and Path:** omitting Domain creates a host-only cookie. Explicit Domain, even naming the issuing host, also includes that domain's subdomains; browser domain/public-suffix rules constrain what can be set. Prefer host-only scope unless sharing is required. Inventory recipient hosts, sibling/test applications and user-authored content by actual control and trust, not organizational ownership. Path filters delivery but is not a security boundary; cookies are not port-isolated.
- **Prefixes and collisions:** in supporting browsers, \_\_Host- requires Secure, Path=/ and no Domain. It narrows cookie-setting scope but is not full origin isolation or server-side verification. Do not assume all clients enforce prefixes. Compare same-name cookies at different scopes and determine which value each intermediary and application parser consumes; a familiar name does not establish provenance. Verify cookie-planting or shadowing under the selected browser, scheme and scope rather than carrying forward historical claims that any related host or HTTP response can overwrite a Secure cookie.
- **SameSite and partitioning:** explicitly choose SameSite for the required flow. Strict and Lax restrict cross-site delivery differently; Lax allows qualifying top-level safe-method navigation. None permits cross-site delivery subject to other browser policies and requires Secure in contemporary supporting browsers. Same-site is not same-origin, defaults vary, and SameSite alone is not CSRF protection. If Partitioned is used, include the top-level-site partition and browser support in comparisons; it changes storage/delivery context, not token authenticity or authoritative revocation.
- **Lifetime:** a valid parsed Max-Age takes precedence over Expires; malformed attributes need not have that effect. Browser expiry, restoration and deletion are not enforcement of server session lifetime. A persistent cookie is not inherently a vulnerability.

Cookie-setting influence matters only when the consumer grants the value authority. Separate a planted preference from a credential accepted as another subject, a fixation precondition or an attacker-controlled CSRF comparison value. Use the CSRF and XSS owners for those mechanisms, rather than treating every cookie write as session takeover.

A distinct account-context route is direct placement of an attacker's already-authenticated session cookie in another user's browser. In an authorized synthetic fixture, establish a feasible cookie-setting path under the actual browser, scope, and policy; the cookie selected despite collisions or other credential carriers; and authoritative acceptance as the attacker's account. Then establish the other user's encounter with attacker-controlled content otherwise visible only to that account. Storage or delivery alone proves neither active rendering nor execution. This differs from [login CSRF](csrf.md#workflow-and-account-context), which induces the login transaction, and from [fixation](#rotation-rebinding-and-fixation), where attacker-known state remains useful across a later transition into the victim's authenticated authority. Protection of the login transaction alone does not rule out direct placement. Use [XSS guidance](xss.md#bound-authority-and-persistence-claims) for content encounter and execution analysis; neither attacker-account execution nor cookie acceptance proves victim-account access or persistence after a later login.

## Transport and exposure across the lifecycle

Protect every credential-bearing request with authenticated secure transport, not only login. Follow issuance, anonymous-to-authenticated upgrades, scheme changes, static routes and backend/proxy hops. A redirect to HTTPS cannot retroactively protect an already exposed credential; an exposed anonymous identifier must not become authenticated authority unchanged. Inspect the effective deployed path and client behavior rather than assuming historical mixed-content, unusual-port or downgrade behavior still applies.

Avoid bearer credentials in URLs and unintended carriers. They can enter history, logs, diagnostics or referrers depending on the route and policy; actual referrer behavior must be observed, not assumed. Restrict diagnostic access and redact credentials rather than displaying reusable session values. Where a value appears exposed, separately establish who can obtain it, whether it is still valid, its scope and the resulting capability. TLS transport integrity does not establish the authenticity of client-supplied session state, and a captured-looking string alone does not establish impersonation.

## Stateful replay and negative evidence

For authorized checks, keep identity, state and freshness observable throughout the case. A login script succeeding once or a scan completing does not establish continued authenticated coverage.

- Use independent known protected-state and subject markers, plus an unchanged valid control around relevant comparisons. Distinguish expiry, logout, stale CSRF values, missing prior workflow steps and cookie eligibility from rejection of the changed input. A redirect or generic error may mean the intended logic was never reached.
- Isolate cookie jars and response-derived parameters across accounts, browser scopes and concurrent cases. Record which response produced each subsequent value, without leaking reusable credentials. Automatic dependency inference is not proof of semantic binding.
- Detect silent relogin, token replacement, redirect handling and cleanup that change the tested case. In particular, a helper that repairs an intentionally revoked session invalidates a revocation test. Exclude browser/service-worker caches, shared caches and gateway-generated responses before attributing protected origin behavior.
- Prerequisite replay can have side effects or consume one-time state. Prepare only authorized prerequisites; a challenge or privilege boundary may remain a blocker, not something a harness is entitled or guaranteed to bypass.

A last-issued per-page credential can reject stale or competing requests, but it couples replay control to ordering. Compare tabs, back navigation, retries, asynchronous requests and independent devices against documented semantics. A mismatch may be legitimate concurrency, not hijacking; terminating the entire session on mismatch may create an availability problem. Someone possessing the currently required credentials may still win a race. Sequential tokens do not by themselves prove fixation prevention, user intent, object authorization or safe retry behavior; transaction replay and idempotency belong with CSRF and authorization controls.
