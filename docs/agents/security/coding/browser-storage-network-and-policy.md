# Browser Storage, Network Consumers, and Policy

Companion detail for [Browser Security](browser-security.md). The canonical overview retains stable anchors for these sections.

## Storage and retained data

Choose storage based on sensitivity and threat model; never make local state authoritative. Inventory the stores actually used: cookies, local/session storage, IndexedDB, HTTP cache, navigation restoration/history, form assistance, and, when present, worker-managed Cache storage. Record profile/origin/partition scope, lifetime, readers/writers, sensitive contents, and cleanup across logout and account changes. Clearing one store is not proof that every retained copy disappeared.

Where sensitive local-data persistence is an optional feature, make the choice informed: explain what data is retained and the risk from someone with local device/profile access, and let the user decline that feature. This applies beyond persistent login state. Not all persistence is optional; notice and choice do not replace data minimization, access protection, or cleanup.

Treat persisted values as untrusted when read. Local storage and IndexedDB are not secret vaults protected from same-origin script or local profile access. Encryption needs a key-access threat model and does not alone prevent replay of retained authority or hostile script use of an available key. Let [session security](session-security.md) own bearer-state protection and [PWA service workers](pwa-service-worker.md) own worker scope, replacement, and Cache cleanup.

Control cache state when comparing responses. An ETag/Last-Modified validator and a 304 can direct reuse of a stored representation rather than delivery of a fresh body; inspect the representation actually consumed. No body or no visible change does not establish that an input was ineffective, and a 304 is not an access grant.

For HTTP caches, unqualified `no-cache` requires validation before reuse; it does not mean “do not store.” Use `no-store` where HTTP storage must be prohibited, while recognizing that it is not a universal privacy/erasure mechanism. `private` limits shared-cache storage, not access by a local user. HTTPS does not itself prohibit caching, and cookie-authenticated responses need deliberate cache policy. Legacy response `Pragma` or expired dates are not substitutes for the intended modern policy.

Separate HTTP reuse from other retention. Browser history, back/forward restoration, form/password managers, application storage, and Cache API behavior require their own observations. `autocomplete="off"` is a hint, not proof that credentials cannot be saved. Keep secrets out of URLs; moving a value to a POST body avoids URL-derived exposure, not every log, cache, or local artifact. In an authorized clean test profile, use synthetic markers and inspect the specific store and lifecycle, not historical disk locations or other people's profiles.

## Network and protocol consumers

A browser's network vantage may differ from a remote publisher's. Do not make a local/private service trust a request solely because it arrived from an internal address or because CORS prevents response reads. Authenticate and authorize operations, validate intended host/origin policy as applicable, and distinguish legitimate protocol recovery from attack-conditioned refusal. Protocol framing, negotiation, recovery, and command/data separation belong at the actual protocol consumer; see [interprotocol consumers](injection.md#interprotocol-consumers).

Name-based origin boundaries do not prove address confinement. For a suspected rebinding path, distinguish origin hostname, DNS answers, actual connected address, target Host acceptance, response access, and attached credentials. Reaching an address through another hostname does not automatically attach cookies belonging to the target's normal hostname. [Configuration](configuration.md) owns trusted-host/reachability policy; [SSRF and egress](ssrf-egress.md) owns the different case where a server or proxy makes the connection.

Browser dispatch, network connection, service parsing, response acceptance, and execution are independently required steps. Reflected service text does not establish accepted HTML or script execution. Even where cookies are not isolated by port, execution origin, cookie eligibility, and script access remain separate conditions; port scope alone cannot establish a credential-reading XSS chain. Apply current port, mixed-content, and local-network policies for the supported browser; never assume arbitrary binary dispatch, non-HTTP response rendering, a stable service fingerprint, or a universal firewall bypass. A timeout/load callback is not unique evidence of a port state or logged-in identity. Any state-oracle claim needs separately known states and repeatable observations that survive cache, network, and diagnostic-suppression alternatives. Modern visited-style privacy restrictions preclude treating computed link colors as the historical general history oracle.

Where membership, login or resource existence is sensitive, restrict unintended embedding and remove avoidable state-dependent differences visible to other contexts. A body can be unreadable while loading behavior still varies. Compare known synthetic states against the disclosure policy; matching status codes alone do not establish that redirects, caching and observable resource behavior reveal nothing.

## Policy and deployed responses

Set and verify CSP, framing, MIME, referrer, and transport-related headers appropriate to the actual application. Allow each origin and capability deliberately, including outbound resource/connection types. Review HTTPS coverage of dependencies, navigation, and state-setting paths with [configuration](configuration.md) and [session security](session-security.md); do not transplant historical mixed-script or Secure-cookie overwrite chains as current facts.

Use CSP and, where justified, Trusted Types as defense in depth. A policy template, a Trusted Types value, or a clean report does not prove safety. The cited W3C specifications are Working Drafts; Trusted Types' specified enforcement scope is the DOM XSS sink group, not all possible unsafe operations. [XSS](xss.md) owns safe rendering and rollout details. Test actual enforcement, reporting, supported-client behavior, and fallbacks.
