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

Distinguish initial identity proof, subsequent request continuity, application workflow state and authorization. Anonymous cart state is not proof of an authenticated subject; a valid session is not permission for every object or action. Strong login or MFA does not compensate for a stolen, misbound or incorrectly accepted session credential.

Find what actually carries authority. Several cookies, headers, hidden fields or parameters may serve different components or jointly identify a session; a platform-looking cookie may be unused. Repeated authentication, an opaque server-side session handle and authenticated client-carried state have different validation and revocation designs. Length, opacity, frequent replacement or rejection of one replay does not establish which architecture is present.

In an authorized fixture, establish a genuinely protected, identity-specific operation first. Compare issuance before and after login and controlled omission of suspected carriers, including relevant combinations. Loss of access may reflect routing, CSRF validation or workflow prerequisites rather than identity. Continued access may reflect another credential, automatic login or caching. Determine the accepted carriers as well as the ones the normal client sends; disable unintended URL, path-parameter or body fallbacks instead of assuming they are unavailable.

## Token construction and whole-token acceptance

Keep generation separate from handling. For opaque identifiers, use the maintained mechanism's cryptographically secure generator and sufficient unpredictable secret material. Character count, encoding length and the number of visibly changing positions are not entropy measurements. Samples across controlled identities, times and contexts can expose repetition, correlations or ignored material; statistical tests can reveal defects but cannot certify unpredictability. Inspect the actual generator, configuration and secret construction where available. Do not replace that evidence with a universal character-count rule or a home-made hash of timestamps, addresses and browser headers.

Readable claims are not necessarily forgeable: authenticated structured tokens can legitimately expose non-confidential fields. Conversely, an opaque or encrypted value is not necessarily authentic. Verify the chosen format's integrity protection and any needed confidentiality separately, using established cryptographic mechanisms. Bind the identity, purpose, recipient, workflow or other context required by that design; authenticate expiry and freshness-related fields rather than trusting client assertions. Integrity alone does not make intact old state fresh or prevent its use in another context that the verifier fails to distinguish. For client-carried state, compare an intact earlier value at the intended and another authorized workflow stage against the documented replay policy, keeping the subject and prerequisite state known. Acceptance may reveal missing context or freshness checks; rejection may instead reflect a stale CSRF value or unmet prerequisite.

Use controlled changes to profile data and isolated token components to compare hypotheses about meaning and acceptance. Verify the resulting subject and protected capability independently. An accepted change might affect ignored padding, equivalent encoding or an irrelevant field, or the request might have used a second credential. It is not automatically a forgery. Validate all security-relevant parts together, including relationships between multiple cookies; a public lookup identifier must not replace the secret proof. Whole-token validation does not mean every representation byte must be random or that a format cannot allow equivalent representations. Parsing, canonicalization, integrity checking and consumption must agree on the same authority-bearing value.

Assess guessing resistance using the actual secret distribution, simultaneously valid targets, lifetime, rate controls and detection. Account-specific password verification and acceptance of any live session identifier have different target multiplicity. Neither short sequences nor token/password length comparisons justify a numeric success estimate without those assumptions. Generation policies for recovery, one-time, CSRF and persistent-login tokens need their own purpose-specific evidence.

## Principal and context binding

Follow the authenticated principal through unrelated workflows, not only through login. For example, in a two-account fixture, entering enrollment for account B while logged in as A must not overwrite the subject used by A's account operations while leaving an authenticated flag set. A changed name on a page is not sufficient evidence: compare the authoritative subject and actual protected account access. Keep enrollment/profile objects separate from the identity established by authentication, and update subject and assurance coherently at authorized identity transitions.

Session and profile stores may contain earlier caller-supplied text. Trace the writer, lifetime, identity association and eventual consumer; server-side storage does not confer authorization or rendering safety. Persistent profile data and per-session state can also have different lifetimes.

IP address, browser and device characteristics are risk signals, not identity proof. Shared networks and proxies can make different actors look alike; legitimate mobility can change an address, and headers can be copied. Cryptographic proof of possession is a different mechanism: verify the actual key binding and proof validation if used. Neither stable context nor proof binding establishes immunity to a compromised endpoint. Minimize monitoring data and account for its privacy cost.

### Keep proposed state separate from approved state

A session can hold both tentative input and the result of a prior decision. Give them distinct meanings and storage: a proposed account selection must not overwrite the approved account while validation is pending. Bind any approved selection to the actor, operation and workflow that earned it. Keep request-local checked values out of shared handler fields; authorize the target actually used at commitment. If a new selection fails, return that failure rather than quietly applying the requested action to the previous target.

With one synthetic user and two concurrent workflows, hold a permitted selection in the first while the second proposes a different, forbidden target. Check both the immediate refusal and each workflow's next operation. The second must not read or act on the first workflow's approval, and its pending or rejected selection must not replace the first workflow's checked target. A pair of sequential successes would not distinguish those cases.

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
forgery. Use [whole-token and generator evidence](#token-construction-and-whole-token-acceptance),
not similar-looking samples as certification of unpredictability, and inspect persistent-token
storage, expiry, rotation and authoritative revocation independently of interactive login.
Intact replay acceptance establishes authority only within the observed scope and lifetime.

For local-access risks, separate stored-artifact presence, readability and replay acceptance. Begin with known application/browser state, and state the OS/profile access the observer actually has. Encrypted persistent credentials may still be replayable without decryption; their mere presence does not establish usable access. Session restore may retain session cookies after browser closure. Optional persistence needs an explicit user choice and lifecycle, not an assumption that closing a window logs out.

Concurrency is a policy question: legitimate multi-device sessions are not inherently a vulnerability. Define permitted concurrency, session visibility and selective or account-wide revocation. Identity-provider sessions, relying-party sessions, access/refresh tokens and persistent-device credentials may end independently. Logout or fresh authentication at one component does not establish the state of all others.

## Cookie scope, delivery and write authority

Inspect issued Set-Cookie attributes, stored cookies and the Cookie header actually sent on the relevant request. Browser acceptance, delivery, script access, cookie-setting influence and server trust are separate observations.

- **Secure and HttpOnly:** use Secure for session cookies and HttpOnly where browser script does not need the value. Secure constrains transport; it is not encryption at rest. HttpOnly restricts script-readable access, but scripts can still cause requests carrying the cookie. Neither supplies authorization or contains every effect of same-origin script compromise.
- **Domain and Path:** omitting Domain creates a host-only cookie. Explicit Domain, even naming the issuing host, also includes that domain's subdomains; browser domain/public-suffix rules constrain what can be set. Prefer host-only scope unless sharing is required. Inventory recipient hosts, sibling/test applications and user-authored content by actual control and trust, not organizational ownership. Path filters delivery but is not a security boundary; cookies are not port-isolated.
- **Prefixes and collisions:** in supporting browsers, __Host- requires Secure, Path=/ and no Domain. It narrows cookie-setting scope but is not full origin isolation or server-side verification. Do not assume all clients enforce prefixes. Compare same-name cookies at different scopes and determine which value each intermediary and application parser consumes; a familiar name does not establish provenance. Verify cookie-planting or shadowing under the selected browser, scheme and scope rather than carrying forward historical claims that any related host or HTTP response can overwrite a Secure cookie.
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

Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011), supplies historical investigative framing, not current browser defaults or cryptographic prescriptions.

- [NIST SP 800-63B-4, section 5](https://pages.nist.gov/800-63-4/sp800-63b/session/) gives assurance-scoped session requirements; do not generalize every SHALL or SHOULD to every architecture.
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) supplies living application-security guidance on generation, lifecycle and cookies.
- [RFC 6265](https://www.rfc-editor.org/rfc/rfc6265.html) specifies the published cookie model; [6265bis](https://datatracker.ietf.org/doc/draft-ietf-httpbis-rfc6265bis/) is cited here as work-in-progress draft material, not as an established final RFC.
- [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) and [partitioned cookies](https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Privacy_sandbox/Partitioned_cookies) explain contemporary browser-facing attributes. Confirm behavior in supported clients; these pages are not evidence of a deployment's enforcement.
