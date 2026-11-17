# SSRF and Egress Control

## Applies when

Code resolves, fetches, redirects through, connects to, imports from, or proxies caller-influenced destinations. Include indirect resource loading, file-like network interfaces, background consumers, and same-host internal dispatch. Apply the [security invariants](security-invariants.md) with this guide.

## Security properties

- Caller-controlled input cannot grant arbitrary server-side network reachability or borrow unintended service authority.
- Network access is independently constrained even if application validation fails.
- URL validation, destination authorization, connection establishment, response consumption, and code execution are distinct claims requiring distinct evidence.

## Requirements

- Use a canonical URL parser suited to the consuming stack; permit only required schemes, ports, methods, and destinations, preferably explicit allowlists. Parsing success is not authorization. Prefer selecting a configured integration and building its request over accepting a complete caller URL.
- Resolve and authorize destinations before connecting and after every allowed redirect. Account for loopback, link-local, private, reserved, and internal networks according to the explicit product requirement. Bind actual connection choices to that policy, including retries, fallback addresses, and proxy-mediated destinations.
- Disable redirect following unless required. Where redirects are needed, bound them and reapply destination, method, credential, and response policies on each hop before connecting.
- Bound DNS behavior, bytes, time, concurrency, decompression, and response handling across the whole operation. Do not forward caller credentials or ambient authority by default.
- Apply independent network-level egress controls denying destinations a workload does not need, including metadata/control-plane access. Verify effective resolver, proxy, and network policy rather than assuming application checks suffice.

## Identify who makes the request

An apparent URL may be displayed, fetched immediately, queued for later work, or used only for internal dispatch. Conversely, a destination can come from a cookie, host/port field, database connection option, remote stream, document parser, child program, or stored configuration without a URL-shaped parameter. Search both input selection and actual connection/resource-loading operations; socket-only searches miss file-like interfaces and delegated consumers.

Follow the value to the component that resolves or dispatches it, the identity that acts, and the authority accompanying the action. A same-host transfer can reach a protected handler without opening an external connection; network policy cannot substitute for authorization at that internal dispatch boundary. Reachability into an internal trust zone is not proof that a service will accept the protocol, authenticate the requester, or grant useful access. Returned content adds a separate file/browser interpretation boundary.

## Authorize the connection, not only the URL

Treat the parsed destination as a policy input, not as a promise about the eventual peer. Record the scheme, normalized host, port, method, permitted network scope, resolution result, proxy route, and actual connection decision. Reject invalid, ambiguous, or disagreeing interpretations across components rather than accepting one parser's reading and sending the original unchecked string to another. A parser can report a validation problem without terminating; error wording or parse success is not a security policy.

Distinguish known integrations from arbitrary external retrieval. For known integrations, allowlist configured destinations and constrain the request's path/query and operation. For intentionally arbitrary external destinations, document why a fixed allowlist cannot serve the product and define permitted address scope and independent egress isolation. Neither the word external nor a hostname match establishes that every possible address is permitted. Avoid treating a short list of literal exclusions as complete coverage of destination representations or internal networks.

DNS checks and connections must be coupled. Validate resolved IPv4 and IPv6 addresses against permitted networks and ensure that the connector uses only authorized addresses. A second unchecked lookup can select a different address; multiple answers, changing DNS, retries, and fallback connections all matter. Use a supported client mechanism that preserves the original hostname for HTTP authority, TLS SNI, and certificate verification while constraining the connected address. Do not repair address enforcement by disabling TLS identity checks. Verify the chosen library's current contract instead of assuming an API name guarantees this behavior.

A configured proxy changes where enforcement occurs. The socket peer may be the proxy, not the ultimate destination, and name resolution may occur there rather than in the application. Inspect the actual route, including proxy selection/bypass configuration and who authorizes the final address. If a proxy can choose an unchecked ultimate destination, application-side DNS validation alone is not a destination boundary. Require the responsible connector/proxy and independent egress policy to enforce the intended scope; do not silently fall back to an uncontrolled direct route when a required policy is unavailable.

Redirects create new destination decisions, even when the initial URL was allowed. Prefer not following them; where required, authorize the resolved next target before any onward connection and reassess which credentials and method are permitted. Apply the same policy to automatic retries and fallbacks. A previously accepted hostname must not become authority for a new address or an unrelated redirect recipient.

## Destination policy does not secure request construction

A backend request can stay within an approved host yet acquire unintended path, query, header, or nested parameter structure. Conversely, safe parameter serialization can coexist with arbitrary destination selection. Review these independently under [injection prevention](injection.md): use structured request construction, constrain structural choices, and identify decoding and duplicate-parameter rules at every consumer.

In a non-networked fixture, compare the downstream request's parsed parameter map against its intended map while changing a harmless value. An unchanged public response does not establish that the downstream structure stayed fixed; an unexpected parameter is not evidence of a different connected host. Do not promote either observation into a broader authority finding without tracing the affected boundary.

## Indirect loaders have their own effective policy

For XML external entities, distinguish permission to process DTDs/entities, the resolver's capabilities, access to the selected resource, substitution into the parsed value, and exposure of that value in output. Schema-valid XML does not establish external-resource confinement, and disabling network access does not also deny local file reads. Check the actual provider, linked version, invocation/overload, wrapper, effective DTD/entity settings, initial resource load, resolver callbacks, and later processing stages rather than inferring safety from one parser default. Disable unneeded DTD/entity resolution and external loading; where required, authorize particular resources and constrain independent filesystem capabilities through [file handling](file-handling.md) and network capabilities through the connection/egress policy above.

XInclude, schema compilation/validation, and stylesheet dependencies can invoke independent loaders at different phases; an entity setting does not settle those boundaries or the initial resource passed to an API. Internal expansion and decompression are separate resource risks even without file/network access; apply [resource limits](resource-limits.md). An Expat default cannot establish the behavior of wrappers, custom handlers, or these other phases.

No reflected content does not mean no resolution. A resolver may attempt access or consume bytes without exposing substitution output. If an enabled resolver reads a blocking or unbounded resource, the read can stall or fail to terminate and occupy a worker or other processing capacity even when no content is reflected. Tie duration, byte, and concurrency limits and cancellation to the actual loader, including release of occupied capacity when work is canceled. With explicitly authorized disposable resources, compare a harmless literal value with an approved resource reference and correlate resolver decisions, file-access or egress observations, and any returned synthetic marker. A delay alone does not identify network resolution: parsing, queues, DNS, retries, or filtering can explain it. Use small bounded fixtures, not arbitrary destinations, protected files, blocking special files, recursive-expansion payloads, or long waits. Historical device-stream and runtime-default examples do not establish a current provider's behavior.

## Forwarding and tunneling are separate exposure paths

A reverse proxy does not inherently provide caller-selected forward-proxy access. An absolute destination in a request may be ignored while a server serves a local resource. Establish onward forwarding through destination-correlated content and independently attributed connection evidence, not an HTTP success code alone. One allowed host/port does not establish arbitrary reachability.

CONNECT requests a tunnel and, when successfully established, switches to blind bidirectional forwarding; it can expose non-HTTP protocol reachability. Restrict tunnel destinations and ports deliberately, alongside authentication/authorization and independent egress policy. Standards-defined successful CONNECT semantics are not proof that an unidentified implementation actually connected to the claimed peer. In a controlled environment, correlate the proxy's decision with the designated fixture endpoint rather than sending protocol commands to other services.

## Interpret controlled observations narrowly

Use only explicitly authorized synthetic destinations and disposable resources. Do not discover internal services, retrieve protected responses, or transmit real credentials to prove a hypothesis. Where no controlled endpoint is authorized or available, inspect source/configuration and report dynamic evidence as missing.

- A destination-specific marker in a response may show retrieval, but first exclude local fallback, previously cached data, or substituted content. Correlate it with the designated request and actual dispatch identity.
- A callback demonstrates some outbound activity only after attribution. Link scanning, preview generation, asynchronous work, and another client can explain it. A DNS query does not establish a transport connection; a completed connection does not establish content consumption, inclusion, or evaluation.
- Change one suspected destination selector while holding identity, state, and the controlled destination behavior fixed. Correlate safe diagnostics with parsed connection configuration. A historical database error naming an input is a hypothesis about selection, not a current API contract or proof that that parameter alone caused the connection.
- Timing and generic errors can reflect DNS, routing, filtering, retries, queues, caches, or service behavior. They do not uniquely identify host existence, an open port, or a particular enforcement layer. No callback can mean denied egress, unexercised processing, delay, or an observation failure; it does not establish absence of the sink.
- Separate the ability to initiate a request, read returned bytes, carry credentials, perform a meaningful downstream operation, and interpret returned content. Fetching, including, and executing need different evidence. An outbound callback is not execution confirmation.

## Failure modes

- Letting a URL, redirect, DNS name, proxy target, import source, or callback decide reachability without an explicit destination policy.
- Validating only the initial hostname, checking DNS independently of connection selection, overlooking a proxy resolver, or relying only on application checks.
- Forwarding ambient credentials or exposing internal responses and error details to the caller.
- Treating a timeout, success code, callback, or scanner label as proof of unrestricted reachability or execution.

## Verification

- In a controlled environment, exercise unsafe schemes and malformed representations, allowed/denied addresses, IPv4/IPv6 choices, redirects, DNS changes, retry/fallback decisions, proxy routes, and denied egress. Use fixture-selected destinations, not scans or live rebinding against unrelated services.
- Verify policy applies before each onward attempt and credentials do not cross unapproved boundaries. Cover response bytes, decompression, time, concurrency, cancellation, and output limits with bounded fixtures.
- Inspect effective deployment network policy and actual resolver/proxy behavior. An application's refusal is not proof that independent egress confinement works; identify which layer denied the attempt. Report unavailable deployment evidence rather than claiming the independent boundary passed.
- Preserve the exercised identities, states, routes, destination forms, processing stages, and observation channels with each result. A negative result covers only that scope. See [security verification](security-verification.md) for stage-specific evidence claims.

## Related guidance

- [Input validation](input-validation.md) owns input structure; [injection prevention](injection.md) owns downstream request grammar.
- [Resource limits](resource-limits.md), [API security](api-security.md), and [untrusted execution](untrusted-execution.md) cover related controls.
- [File handling](file-handling.md) covers stream/storage consumers; [authorization](authorization.md) covers service and internal-dispatch authority; [configuration](configuration.md) covers effective proxy/runtime policy.

## Current external references

- [OWASP Server-Side Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html): defensive advice, distinguishing known integrations from arbitrary external destinations; confirm network and resolver behavior against the selected platform.
- [WHATWG URL Standard](https://url.spec.whatwg.org/#url-parsing), Living Standard: parsing and validation-error behavior, not application destination authorization.
- [OWASP XML External Entity Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html): provider-specific resource-loading controls, not universal parser defaults.
- [RFC 9110 §9.3.6](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.6), Internet Standard: CONNECT tunnel semantics and restrictions.
- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker’s Handbook*, second edition (2011): historical investigative framing, not current APIs, error strings, or deployment behavior.
