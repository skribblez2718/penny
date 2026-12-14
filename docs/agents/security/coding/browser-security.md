# Browser Security

## Applies when

Changing browser storage, messaging, DOM APIs, cross-origin behavior, CSP, Trusted Types, client trust, or security headers. Apply the [security baseline](security-invariants.md) and [web/PWA baseline](web-pwa-invariants.md) with this guide.

## Security properties

- The browser is an untrusted client; protected decisions remain authoritative at the server in client/server systems.
- Origins, credential delivery, response access, execution, framing, messaging, storage, and external connections have explicit, least-privilege boundaries.
- A browser-policy observation establishes only the property observed, not application authorization or informed user intent.

## Requirements

### Boundary model

Detailed guidance: [Boundary model](browser-origins-and-delegation.md#boundary-model).

### Client components and delegated authority

Detailed guidance: [Client components and delegated authority](browser-origins-and-delegation.md#client-components-and-delegated-authority).

### CORS sending preflight and reading

Detailed guidance: [CORS sending preflight and reading](browser-origins-and-delegation.md#cors-sending-preflight-and-reading).

### Executable imports and response interpretation

Detailed guidance: [Executable imports and response interpretation](browser-origins-and-delegation.md#executable-imports-and-response-interpretation).

### Framing and interaction

Detailed guidance: [Framing and interaction](browser-framing-messaging-and-navigation.md#framing-and-interaction).

### Messaging

Detailed guidance: [Messaging](browser-framing-messaging-and-navigation.md#messaging).

### Navigation destinations

Detailed guidance: [Navigation destinations](browser-framing-messaging-and-navigation.md#navigation-destinations).

### Storage and retained data

Detailed guidance: [Storage and retained data](browser-storage-network-and-policy.md#storage-and-retained-data).

### Network and protocol consumers

Detailed guidance: [Network and protocol consumers](browser-storage-network-and-policy.md#network-and-protocol-consumers).

### Policy and deployed responses

Detailed guidance: [Policy and deployed responses](browser-storage-network-and-policy.md#policy-and-deployed-responses).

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

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011). Historical examples do not establish current support or deployment behavior.

- [WHATWG HTML: origins and sites](https://html.spec.whatwg.org/multipage/browsers.html#same-site), [web messaging](https://html.spec.whatwg.org/multipage/web-messaging.html#authors), and [Fetch](https://fetch.spec.whatwg.org/) — Living Standards for browser boundaries.
- [WHATWG URL](https://url.spec.whatwg.org/#url-parsing) — Living Standard for parsing, base resolution, serialization, and origin; its validation errors are not necessarily parser failures or permission decisions.
- [CSP Level 3](https://www.w3.org/TR/CSP3/) and [Trusted Types](https://www.w3.org/TR/trusted-types/) — Working Drafts; verify relevant implementation support.
- [RFC 9111: HTTP Caching](https://httpwg.org/specs/rfc9111.html) and [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) — standards for reuse and conditional responses.
- [MDN: Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie), [Access-Control-Allow-Origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Origin), and [:visited privacy restrictions](https://developer.mozilla.org/en-US/docs/Web/CSS/:visited) — mutable implementation documentation, not a tested browser matrix.
- [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) — advisory messaging, storage, and input-hint guidance.
- [MDN: keydown events](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event) — focused event targets and bubbling; not evidence that historical focus stealing or forwarding works.
- [Chrome DevTools: Network panel](https://developer.chrome.com/docs/devtools/network/) and [Chrome extensions: content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#host-page-communication) — vendor documentation for in-client observation and page/extension communication, not universal tool availability, transport neutrality, bridge vulnerability, or component-flaw evidence.
