# Browser Security

## Applies when

Changing browser storage, messaging, DOM APIs, cross-origin behavior, CSP, Trusted Types, client trust, or security headers. Apply the [security baseline](security-invariants.md) and [web/PWA baseline](web-pwa-invariants.md) with this guide.

## Security properties

- The browser is an untrusted client; protected decisions remain authoritative at the server in client/server systems.
- Origins, credential delivery, response access, execution, framing, messaging, storage, and external connections have explicit, least-privilege boundaries.
- A browser-policy observation establishes only the property observed, not application authorization or informed user intent.

## Requirements

### Boundary model

For ordinary HTTP(S) URLs, an origin consists of scheme, host, and effective port. A path is not an origin boundary. A site is a different grouping, ordinarily based on scheme and registrable domain: two HTTPS sibling hosts can be same-site but cross-origin, and different ports can remain same-site. Account for opaque origins in sandboxed and other special contexts rather than applying hostname shorthand to every URL.

Cookie delivery is not execution isolation ([RFC 6265, §8.5](https://httpwg.org/specs/rfc6265.html#section-8.5)). Domain/host and Path affect delivery; cookies do not isolate by port. Path restrictions do not prevent same-origin document access across paths. `Secure` constrains transport and `HttpOnly` prevents ordinary script access to the cookie, but neither proves request intent. `SameSite` concerns site context, not origin equality. Choose cookie attributes and lifecycle through [session security](session-security.md), and mutation defenses through [CSRF](csrf.md).

### Client components and delegated authority

Trace what the server actually uses, not merely what the UI permits. Hidden fields, roles in storage, feature flags, compiled code, serialized requests, public client methods, and locally checked counters remain client input. Validate all client-provided data again at the server; independently derive protected prices, permissions, and transitions where appropriate.

In an authorized controlled comparison, distinguish a submitted price being rejected, ignored, or accepted from a price independently recalculated for the current customer. A visible UI change proves none of those outcomes. Likewise distinguish client-maintained game state, unauthorized operations, and receipt of other users' concealed information: rejecting a forged result does not repair excessive disclosure.

A wrapper or encryption routine being callable independently of its local validator does not establish a valid server claim. Trace transformations to authoritative verification. Native integration, obfuscation, sandboxing, or WebAssembly changes available capabilities and inspection methods, not automatically trustworthiness to a service. A device-backed proof can have independently verifiable provenance; identify its verifier, binding, freshness, and resulting authority rather than asserting that every client proof is forgeable. Use [authentication](authentication.md) and [authorization](authorization.md) for those decisions.

Inventory actual extensions, managed-client settings, native bridges, and exported methods when present. An origin check at a bridge cannot distinguish legitimate page code from injected code executing in that same origin. A host-compromise capability, an altered client assertion, and an application authorization defect are different findings. Do not infer current capabilities from historical applet, Flash, Silverlight, ActiveX, trust-zone, or browser-filter examples; nor treat those products as present-day fallbacks.

Where an exposed bridge or client component exists, trace who can invoke each sensitive method, which untrusted arguments reach it, and what authority or client-side effect can result in the receiving user's client. Distinguish unsafe delegated operations from implementation flaws reached through invocation data. A callable method or suspicious method name alone establishes neither a vulnerability nor compromise; server verification of client assertions addresses a different boundary.

A demonstrated browser or extension flaw can expand the capability boundary beyond ordinary page script. Treat this as a separate conditional hypothesis: require evidence of the actual component and version, applicable flaw, reachable invocation path, and resulting capability. A script hook or command channel alone does not establish that expansion, and a historical plugin example does not establish current binary or non-HTTP access.

Delegating to an origin trusts the parties that can publish active content there. This applies to CORS grants, messaging peers, imported scripts, and native bridges. A compromised trusted publisher is not made harmless by an exact origin match. Rehosting unrelated active documents under one proxy origin can collapse their original separation; identify the actual serving/execution origin and isolate untrusted publishers by an appropriate separate origin or deliberately restricted sandbox. Proxying public content does not automatically forward the user's authenticated session at its original site.

For a widget, ad slot or other executable import that can change after release, identify who can publish into each placement, including downstream publishers. Provide a way to disable that placement without falling back to a more privileged source. Recheck actual bridge and device access when the supported client, embedded viewer or managed policy changes, even if the application did not. Use [client data and permissions](client-data-and-permissions.md) for user-mediated transfers, capture, opt-out and queued work across account changes.

Use [privileged client integrations](privileged-client-integrations.md) when page-facing code talks to a component with greater rights. It covers direct grants that bypass the bridge, permission increases across updates, and the difference between hiding an integration and withdrawing its authority.

### CORS sending preflight and reading

Use CORS as an explicit browser-response-sharing policy, never as server authorization. Keep these observations separate:

| Question | Discriminating evidence and limit |
| --- | --- |
| Could the browser dispatch this request? | API, mode, method, headers, destination, and browser policy matter. Form-compatible requests may be sent without CORS permission to read the response. |
| Was a preflight required and permitted? | Inspect the OPTIONS exchange or applicable preflight-cache state. A failed required preflight can stop the subsequent request; a successful one does not authorize the user or prove a mutation. |
| Which credentials were eligible and attached? | Record credential mode and actual cookie/authentication delivery separately. `include` does not override cookie eligibility, SameSite, partitioning, or browser privacy policy. |
| Was the response shared with the initiating script? | Confirm actual script-visible data in the relevant browser. A returned header or a raw HTTP client result is not proof of browser readability. |
| Did an application action occur? | Check controlled server state independently of the read result; follow [CSRF](csrf.md) for action integrity. |

Return an allowlisted, exact serialized origin for origin-specific sharing, not a comma-separated origin list, hostname substring, or blindly reflected input. Include-mode sharing cannot use `Access-Control-Allow-Origin: *`, even when no particular cookie is sent; credentialed sharing also requires the corresponding credentials grant. Do not broadly trust the literal `null` origin: unrelated opaque contexts can serialize that way. If the response varies by requesting origin, configure the appropriate `Vary: Origin` and cache behavior.

A `no-cors` fetch is restricted. A successful cross-origin `no-cors` response is opaque to script; a same-origin response can be `basic`. This mode does not bypass response-read restrictions. A CORS console error can follow an already dispatched request. Conversely, no OPTIONS observed does not prove a preflight bypass: the request may be safelisted or a permission cached. Check method/header grants and the actual response, not OPTIONS alone. [Fetch](https://fetch.spec.whatwg.org/) defines these boundaries; endpoint authorization remains necessary for browser and non-browser callers alike.

### Executable imports and response interpretation

Response reading, resource embedding, and script execution are distinct. A permitted external classic script executes with the importing page's authority, not a separate sandbox merely because its URL has another origin. Script categories, MIME checks, credentials, and cross-origin blocking can change whether an import is accepted; identify the actual loading mode before drawing a conclusion.

Keep sensitive data on an authorized, non-executable data path, parsed as data rather than evaluated. If a response intentionally invokes a callback or assigns useful values in its importing context, examine who controls that callback/context and whether authenticated data can actually be delivered there. A JSON-looking endpoint, POST-only rule, or response prefix is not by itself a general confidentiality or CSRF proof. Check raw response interpretation, delivery methods, authorization, and credentials independently.

For any reachable alternate consumer, compare the response's intended context with that consumer's actual acceptance, interpretation, and observability. These are separate checks: delivery does not prove resource acceptance; acceptance does not prove a useful parsed result; a parsed rule or value does not prove that the requesting principal can observe it. Account for authentication, MIME checks, origin restrictions, and supported-browser behavior at each step. Text harmless in its intended display context is not by itself evidence of safety in another consumer, nor proof of disclosure.

Serve deliberate MIME types and appropriate `X-Content-Type-Options: nosniff`. Its Fetch blocking algorithm for script-like and style destinations is not a promise to block every harmful response in every context. Download disposition and an isolated serving origin protect different properties; an attachment can still be unsafe when opened, and a different path is not a different origin. See [file handling](file-handling.md) and [XSS](xss.md) for serving and rendering controls. Do not reuse obsolete stylesheet-capture, array-constructor, or E4X recipes as current browser behavior.

### Framing and interaction

Use browser-enforced framing policy on the protected response. CSP `frame-ancestors` restricts embedding ancestors; it is ignored in a meta policy and must be delivered through the response header. A report-only policy does not enforce exclusion. `frame-src` controls children loaded by the page, not who may frame that page. Where supported-client compatibility requires `X-Frame-Options`, verify its effective interaction with CSP rather than relying on a copied template or script-based framebusting.

Cover all equivalent sensitive interfaces, including alternate/mobile routes and confirmation pages, and test nested ancestors. Framing permission does not grant unrestricted cross-origin DOM access. Nevertheless, deceptive framing can direct a user's interaction to the real application, which supplies its valid token normally. Correct token processing does not establish informed intent.

A frameable page alone is not a demonstrated sensitive action. Establish authenticated state, reachability of the relevant UI state, actual click/input target, and resulting action in an authorized controlled setting. Focus, activation, typing, selection, and drag behavior are separate, browser-dependent conditions. If focus is within a child frame and key events are delivered there, script in that frame may observe those events within its actual event scope. Identify the focused context, delivered event target, and visible text destination under the supported browser and interaction conditions. This is not automatic access to top-level keystrokes, and does not establish that a frame can obtain focus or forward events as in historical demonstrations. High-risk transaction design may need a trustworthy presentation and confirmation boundary in addition to request validation.

### Messaging

For `postMessage`, match the expected `event.origin` exactly and, when the channel identifies a particular peer window, verify `event.source` too. Validate message structure, command type, and permitted operation; treat messages as data, not executable code or raw markup. An accepted sender origin is not permission for every command. Server-side authorization still applies.

Send confidential messages only to an explicit intended `targetOrigin`, never `*`. A window reference can survive navigation while its document changes origin; test peer navigation and replacement as well as the initial handshake. Do not accept opaque `null` origins as a general identity. Use [XSS](xss.md) for sink safety rather than duplicating rendering rules here.

### Navigation destinations

Authorize the parsed destination after the transformations and URL resolution the consumer will actually perform. Prefer application-owned destination identifiers mapped to fixed permitted URLs when arbitrary URLs are unnecessary. Otherwise use the actual canonical URL parser with a deliberate base for relative references, then allow only the required schemes, exact parsed origins, and any explicitly permitted routes. Parsing establishes an interpretation, not permission. Serialize the checked URL for use; do not validate a string and then decode, replace, or concatenate it into a different destination. [Input validation](input-validation.md) owns representation policy.

Keep a comparison trace from raw input through server decoding/normalization/substitution, constructed URL and base, to the browser-resolved scheme, authority, origin, and route. Scheme/host case handling, percent-encoding layers, whitespace/control handling, scheme-relative references, and slash/backslash interpretation are separate parser questions, not a portable bypass list. Under the WHATWG URL algorithm, a validation error need not terminate parsing; inspect the returned URL or actual failure rather than equating a warning with rejection. Establish agreement between server and browser interpretation instead of assuming identically named parsing APIs agree.

Text replacement can expose new syntax inside a nested input; repeatedly stripping a forbidden substring is not destination authorization. A trusted hostname appearing in userinfo, a path, a query, or a longer hostname does not identify the parsed authority. Concatenating user text to a prefix whose hostname has no closing delimiter can extend that hostname. Conversely, adding a slash or subdirectory is not by itself proof of confinement: validate the fully constructed/resolved destination and the later navigation workflow. Reject disallowed destinations rather than trying to sanitize them into permission. URL value-boundary reconstruction belongs to [injection prevention](injection.md#generated-links-and-action-meaning); server/proxy fetches require the distinct connection-address, redirect, and egress controls in [SSRF](ssrf-egress.md).

Trace HTTP redirects, Refresh/meta refresh, and script-driven navigation separately from internal server dispatch, subresource loading, and unrelated follow-up requests. Record the completed destination and each relevant hop, including child-frame navigation that leaves the outer address bar unchanged. Text reflected in a redirect parameter does not prove navigation or script execution. Consequences depend on the consuming login, return, or data-sharing workflow and any sensitive state carried through it; do not assign impact from the label “open redirect” alone. Validation of a resource at one time does not constrain a later changed redirect chain.

When navigation hands control to another application, check both sides: the initiating client may select a permitted destination, but the receiving handler must parse its own arguments and authorize the resulting action. Opening the handler is not approval for a protected effect. Check normal handoff with synthetic data and inspect the receiving state when approval is missing or cancelled.

### Storage and retained data

Choose storage based on sensitivity and threat model; never make local state authoritative. Inventory the stores actually used: cookies, local/session storage, IndexedDB, HTTP cache, navigation restoration/history, form assistance, and, when present, worker-managed Cache storage. Record profile/origin/partition scope, lifetime, readers/writers, sensitive contents, and cleanup across logout and account changes. Clearing one store is not proof that every retained copy disappeared.

Where sensitive local-data persistence is an optional feature, make the choice informed: explain what data is retained and the risk from someone with local device/profile access, and let the user decline that feature. This applies beyond persistent login state. Not all persistence is optional; notice and choice do not replace data minimization, access protection, or cleanup.

Treat persisted values as untrusted when read. Local storage and IndexedDB are not secret vaults protected from same-origin script or local profile access. Encryption needs a key-access threat model and does not alone prevent replay of retained authority or hostile script use of an available key. Let [session security](session-security.md) own bearer-state protection and [PWA service workers](pwa-service-worker.md) own worker scope, replacement, and Cache cleanup.

Control cache state when comparing responses. An ETag/Last-Modified validator and a 304 can direct reuse of a stored representation rather than delivery of a fresh body; inspect the representation actually consumed. No body or no visible change does not establish that an input was ineffective, and a 304 is not an access grant.

For HTTP caches, unqualified `no-cache` requires validation before reuse; it does not mean “do not store.” Use `no-store` where HTTP storage must be prohibited, while recognizing that it is not a universal privacy/erasure mechanism. `private` limits shared-cache storage, not access by a local user. HTTPS does not itself prohibit caching, and cookie-authenticated responses need deliberate cache policy. Legacy response `Pragma` or expired dates are not substitutes for the intended modern policy.

Separate HTTP reuse from other retention. Browser history, back/forward restoration, form/password managers, application storage, and Cache API behavior require their own observations. `autocomplete="off"` is a hint, not proof that credentials cannot be saved. Keep secrets out of URLs; moving a value to a POST body avoids URL-derived exposure, not every log, cache, or local artifact. In an authorized clean test profile, use synthetic markers and inspect the specific store and lifecycle, not historical disk locations or other people's profiles.

### Network and protocol consumers

A browser's network vantage may differ from a remote publisher's. Do not make a local/private service trust a request solely because it arrived from an internal address or because CORS prevents response reads. Authenticate and authorize operations, validate intended host/origin policy as applicable, and distinguish legitimate protocol recovery from attack-conditioned refusal. Protocol framing, negotiation, recovery, and command/data separation belong at the actual protocol consumer; see [interprotocol consumers](injection.md#interprotocol-consumers).

Name-based origin boundaries do not prove address confinement. For a suspected rebinding path, distinguish origin hostname, DNS answers, actual connected address, target Host acceptance, response access, and attached credentials. Reaching an address through another hostname does not automatically attach cookies belonging to the target's normal hostname. [Configuration](configuration.md) owns trusted-host/reachability policy; [SSRF and egress](ssrf-egress.md) owns the different case where a server or proxy makes the connection.

Browser dispatch, network connection, service parsing, response acceptance, and execution are independently required steps. Reflected service text does not establish accepted HTML or script execution. Even where cookies are not isolated by port, execution origin, cookie eligibility, and script access remain separate conditions; port scope alone cannot establish a credential-reading XSS chain. Apply current port, mixed-content, and local-network policies for the supported browser; never assume arbitrary binary dispatch, non-HTTP response rendering, a stable service fingerprint, or a universal firewall bypass. A timeout/load callback is not unique evidence of a port state or logged-in identity. Any state-oracle claim needs separately known states and repeatable observations that survive cache, network, and diagnostic-suppression alternatives. Modern visited-style privacy restrictions preclude treating computed link colors as the historical general history oracle.

Where membership, login or resource existence is sensitive, restrict unintended embedding and remove avoidable state-dependent differences visible to other contexts. A body can be unreadable while loading behavior still varies. Compare known synthetic states against the disclosure policy; matching status codes alone do not establish that redirects, caching and observable resource behavior reveal nothing.

### Policy and deployed responses

Set and verify CSP, framing, MIME, referrer, and transport-related headers appropriate to the actual application. Allow each origin and capability deliberately, including outbound resource/connection types. Review HTTPS coverage of dependencies, navigation, and state-setting paths with [configuration](configuration.md) and [session security](session-security.md); do not transplant historical mixed-script or Secure-cookie overwrite chains as current facts.

Use CSP and, where justified, Trusted Types as defense in depth. A policy template, a Trusted Types value, or a clean report does not prove safety. The cited W3C specifications are Working Drafts; Trusted Types' specified enforcement scope is the DOM XSS sink group, not all possible unsafe operations. [XSS](xss.md) owns safe rendering and rollout details. Test actual enforcement, reporting, supported-client behavior, and fallbacks.

## Failure modes

- Equating same-site with same-origin, cookie Path with isolation, or a read failure with a blocked action.
- Trusting browser roles, flags, hidden state, transformed values, or a component's implementation difficulty as server permission.
- Using wildcard origins with credentials, implicit messaging trust, or a CORS response header as authorization.
- Checking only the preferred interface, initial redirect URL, or one retained-data store.
- Treating an old browser quirk, security filter, or exploitation framework's advertised feature as present observed capability.

## Verification

- Test allowed and disallowed origins, messaging peers and malformed commands, CORS dispatch/read/preflight distinctions, framing, storage tampering, and allowed external connections in the supported browser context.
- Inspect effective headers and origin behavior on the deployed path, including alternate routes and proxy/cache handling, not just source configuration. Report unavailable deployment evidence.
- Keep identity, state, input encoding, cache/worker state, browser version/profile, and instrumentation comparable. A proxy can alter authentication or transport, and a stale component can hide a change. If interception changes the relevant connection, consider an authorized in-client HTTP/DOM observation facility that does not require that interception. Check its availability, capture timing, coverage, and effects on the relevant behavior; not every in-client tool is transport-neutral. Compare direct and instrumented observations only within the authorized environment.
- When inspection or transformation could affect interpretation, compare the original response with what the browser consumed. Consider parameter names, individual values, combined/duplicate values, and server recombination rather than assuming one-value inspection covers the aggregate. Attribute a response mutation to evidence, not input/output similarity or a presumed historical filter. Only where an intermediary and its rewrite are actually observed, assess whether the rewrite neutralizes existing application script, changes the parsing context of later reflected input so that the original validation is no longer suitable, or suppresses security-relevant client code. Record each consequence separately; mutation alone does not establish an exploit or a supported historical browser filter.
- Record server state, response accessibility, and execution separately. As a conditional composition model, initial script execution can support a two-way command channel only when an allowed outbound path carries data and instructions return through an accepted executable response or another actual command-delivery channel. The [executable-import boundary](#executable-imports-and-response-interpretation) explains the former case; it is not a claim that a historical hook or framework works. Distinguish data transmission, command delivery, and each resulting capability and lifetime. Neither initial execution nor a channel proves persistence, native access, or every advertised capability. Recheck after navigation, revocation, and account changes where relevant.
- Distinguish documentary rules, controlled observations, and unverified behavior. No response or visible change can mean rejection, ignored input, a cache hit, expired identity, or failed prerequisites; it is not a universal negative result.

## Related guidance

- [CSRF](csrf.md) owns ambient-authority state transitions; [authorization](authorization.md) owns protected decisions.
- [XSS](xss.md) owns unsafe rendering sinks; [input validation](input-validation.md) owns input/canonicalization boundaries.
- [PWA service workers](pwa-service-worker.md) owns persistent worker/cache behavior; [configuration](configuration.md) owns server runtime policy.
- [Session security](session-security.md) owns authenticated-state lifecycle; [security verification](security-verification.md) owns evidence claims.

## Sources

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011). Historical examples do not establish current support or deployment behavior.

- [WHATWG HTML: origins and sites](https://html.spec.whatwg.org/multipage/browsers.html#same-site), [web messaging](https://html.spec.whatwg.org/multipage/web-messaging.html#authors), and [Fetch](https://fetch.spec.whatwg.org/) — Living Standards for browser boundaries.
- [WHATWG URL](https://url.spec.whatwg.org/#url-parsing) — Living Standard for parsing, base resolution, serialization, and origin; its validation errors are not necessarily parser failures or permission decisions.
- [CSP Level 3](https://www.w3.org/TR/CSP3/) and [Trusted Types](https://www.w3.org/TR/trusted-types/) — Working Drafts; verify relevant implementation support.
- [RFC 9111: HTTP Caching](https://httpwg.org/specs/rfc9111.html) and [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — standards for reuse and conditional responses.
- [MDN: Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie), [Access-Control-Allow-Origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Origin), and [:visited privacy restrictions](https://developer.mozilla.org/en-US/docs/Web/CSS/:visited) — mutable implementation documentation, not a tested browser matrix.
- [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) — advisory messaging, storage, and input-hint guidance.
- [MDN: keydown events](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event) — focused event targets and bubbling; not evidence that historical focus stealing or forwarding works.
- [Chrome DevTools: Network panel](https://developer.chrome.com/docs/devtools/network/) and [Chrome extensions: content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#host-page-communication) — vendor documentation for in-client observation and page/extension communication, not universal tool availability, transport neutrality, bridge vulnerability, or component-flaw evidence.
