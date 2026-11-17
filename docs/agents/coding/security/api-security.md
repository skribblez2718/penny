# API Security

## Applies when

Adding or changing endpoints, RPC handlers, webhooks, machine interfaces, object access, sockets, or public/private route classification.

## Security properties

- Each interface is intentionally classified public or protected, with operation-level controls.
- Inputs, object/property access, response data, idempotency, and consumption are bounded at the interface.
- Equivalent business operations preserve their intended authority and resource boundaries across access paths; deliberate differences in audience or capability are explicit.

## Requirements

- Document route purpose, audience, authentication mode, authorization boundary, accepted content types, schemas, pagination/query limits, errors, and observability.
- Apply object/property authorization and explicit writable-field allowlists through their owning guides.
- Use route-, source-, identity-, cost-, and global budgets rather than one universal request-rate value; classify sockets and webhooks with equivalent limits.
- Review CORS, debug/schema/admin exposure, idempotency, and third-party callbacks explicitly.

## Operation inventory

Inventory the operation the authoritative component executes, not just the URL or visible page. A single endpoint may select actions through a query or body field, an RPC method, or a batch item. Conversely, several paths may reach one operation. Separate operation selectors, object identifiers, data fields, and required workflow state. Resolve relative references against their actual base; a file-like path can be a dynamic parameter, and a resource-oriented URL or a query parameter says nothing by itself about authorization.

Normal client traffic is incomplete evidence. Background requests can change state without navigation; generated stubs, service descriptions, client code, disabled controls, and unlinked actions can reveal candidates omitted by ordinary interaction. Names and naming conventions generate hypotheses, not confirmed routes. Mark candidates separately from observed dispatch and authorized effects. An invalid selector compared with a known selector carrying invalid arguments can help locate dispatch versus validation, but either response may be generated before authorization or execution.

A dormant price field, for example, may be ignored, independently forbidden, or still accepted. Its appearance in client code does not establish which. In an authorized fixture, compare normal omission with its presence and inspect the effective writable fields and persisted result. Do not infer development history from the disabled UI. Likewise, an unpublished or future-dated document is not public merely because its name is predictable or it is reachable; [configuration](configuration.md) and [file handling](file-handling.md) own deployment/publication controls.

## Equivalent paths and exposed namespaces

For an operation that exists through a UI, direct API, mobile client, RPC bridge, webhook, subscription, export, or bulk interface, compare the intended subject/action/object/field/tenant policy and effects. Hold identity, object ownership, and workflow state constant before attributing a difference to the interface. A legitimately narrower machine credential or a deliberately different operation can explain different results; identical response bodies are not required.

A header such as `User-Agent` or `Referer` is an interface selector only if the actual route uses it that way. First distinguish a changed representation, responsive client layout, cache/intermediary substitution, and distinct server dispatch. Trace what the client sends, what intermediaries forward, and what the application consumes; referrer policy or client behavior may remove or change an assumed input. For a confirmed header-selected variant, compare equivalent operations under the same identity, object, state, method/representation, CSRF proof, and other controls, then correlate effective routing with independently observed data access or committed effects. Different output alone proves neither weaker authorization nor a separate handler, and a hand-edited header proves neither browser delivery nor a historical device tool's current capability. Header-derived logs and immediate/delayed viewer effects remain with [logging and monitoring](logging-monitoring.md); reuse that provenance analysis without duplicating its sink controls.

Descriptions and generated clients are inventory aids, not permission grants. A frontend may constrain inputs that a directly callable service accepts, while also introducing a separate backend message-construction boundary. Trace both. SOAP/XML is one possible implementation, not a model for every API. A serialized call is not, by format alone, evidence of unsafe deserialization or code execution. Use [input validation](input-validation.md) for parser/schema boundaries and [injection prevention](injection.md) for serialization into interpreter structure.

Where a bridge resolves caller-selected methods or database procedures, compare the intended positive exposure policy with resolved targets, execution grants, and permitted effects. Blocking a few namespace prefixes does not establish that the remaining callable namespace is safe. An installed procedure or a method-like name does not establish reachability or privilege. If an operation edits stored page content, distinguish permission to edit from the later browser rendering effect under [XSS prevention](xss.md); do not infer script execution from a stored change alone.

## Management planes

Include customer customization portals, file/database management channels, and infrastructure control APIs when present. Their authority can exceed the end-user application's: a skin editor should not silently gain core-code modification, another customer's files, database administration, or a shell. Moving an internal tool onto a web interface changes its caller boundary even if its methods are unchanged.

Compare actual enabled interfaces, accepted credentials, effective grants, session validation, and cross-tenant operations. A VPN, private connection, encrypted channel, or GUID-shaped token does not establish those permissions. Inspect negotiated transport protection for the selected protocol/driver rather than labeling all database connectivity encrypted or unencrypted. Do not assume a provider enables every feature, forbids opt-out, or isolates tenants in separate database instances. [Authentication](authentication.md), [session security](session-security.md), [authorization](authorization.md), and [configuration](configuration.md) own those detailed controls.

## Method policy and effective dispatch

Apply policy to the effective method/resource/operation combination through the proxy, platform rules, method overrides if configured, and final handler. Compare advertised methods with actual dispatch and permission decisions on each relevant resource; OPTIONS or Allow does not prove acceptance, authorization, or an effect. Unknown-method fallback and HEAD-to-GET handler reuse are implementation questions, not universal platform behavior. Diagnostic reflection such as TRACE is a separate exposure question, not business-operation permission; any authorized check must use synthetic non-sensitive metadata, never credentials.

HTTP safe methods must not select intended business mutations. HEAD has no response content, so an empty response cannot establish that a faulty handler did no work. In an authorized non-destructive fixture, independent state or job evidence can distinguish rejection, retrieval, and an unintended mutation. Ordinary logging side effects are not the same as a requested business mutation. Follow [CSRF and browser state transitions](csrf.md) for origin and mutation integrity; a CSRF or parser rejection does not establish authorization correctness, and investigating authorization does not require disabling those controls.

PUT acceptance or successful storage does not establish executable upload. Storage location, serving policy, interpretation, and execution privileges are separate conditions under [file handling](file-handling.md) and [untrusted execution](untrusted-execution.md).

## Representation and protocol boundaries

Keep transport/framing, representation decoding, parsing, and business validation distinct. Identify the HTTP version at each hop: a displayed HTTP/1-style transcript does not describe every HTTP/2 or HTTP/3 wire exchange, and a proxy can translate between them. Content-Type describes the representation's media type; Content-Encoding describes content codings; HTTP/1.1 Transfer-Encoding is not interchangeable with either. Content-Length is an octet count with message-specific semantics, not a decoded character count. In a HEAD response it can describe the content a corresponding GET would have sent despite no response content being transferred.

Compare captured bytes, metadata, decoded content, and the actual parser's result where the boundary matters. Negotiation, compression, proxy rewriting, and caching can explain a display or length difference without a business-state change. Retain limits at both encoded and expanded/parsed boundaries through [resource limits](resource-limits.md). Nested JSON inside a form value crosses successive parsers; an outer form's acceptance does not validate the inner value. Use data parsers, not dynamic evaluation, and apply the owning validation rules to each accepted representation.

Equivalent application inputs in paths, query fields, form bodies, or structured bodies need an explicit supported contract, not silent coercion. GET request content has no generally defined semantics under RFC 9110; it is not a portable synonym for query parameters, and intermediary support cannot be assumed from origin acceptance. Reject unsupported or ambiguous representations through [input validation](input-validation.md) rather than falling back into a more permissive handler.

## Observe action effects

Separate route recognition, valid arguments, authorization, admission, execution, and committed effects. A success status or UI update can precede queued work; an error or missing response can follow a committed effect. Evidence may require a separately authorized state read, a job result, or correlated service events, not just a response body. Do not retry an uncertain mutation merely to get a clearer response.

For example, failure of a guessed create operation with an already-used identifier could be a uniqueness conflict, not absence of the operation. A meaningful comparison needs a known valid fixture, understood identifier allocation, and permission to create it; guessing a different identifier is not that permission. Match session validity, CSRF/origin proof, ownership, state, representation, cache path, and control history. A negative result covers only the combinations and observation channels exercised.

Define idempotency scope, key/parameter binding where used, retention, concurrent admission, and reconciliation of uncertain downstream effects. An HTTP idempotent method describes repeated intended effects, not globally exactly-once execution or zero repeated cost. [Authorization](authorization.md) owns permission/state gates; [error handling](error-handling.md) owns partial failure and recovery. Use [anti-automation](anti-automation.md) to calibrate response distinctions and control-induced false negatives.

## Failure modes

- Authenticating every endpoint without declaring intentionally public endpoints.
- Using an IP-only or universal request count as the complete abuse control.
- Assuming a route-level check covers object properties, webhooks, subscriptions, or background side effects.
- Treating page coverage, method advertisement, schema publication, or client visibility as an inventory of effective capabilities.
- Equating an empty response, a parser error, or one failed candidate with absence of an action or correctness of its authorization.

## Verification

- Test public/private classification, authorization, invalid content types, payload/query bounds, pagination, idempotency, and abusive consumption paths.
- Inspect deployed CORS, route inventory, and debug/administrative exposure.
- In authorized fixtures, compare relevant equivalent interfaces, methods, representations, and selectors with independently known allowed and forbidden cases. Observe disclosure, persisted changes, jobs, and downstream effects as applicable; do not manufacture dangerous effects for confirmation.
- Record valid preconditions, effective routing/configuration, remaining unexercised paths, and whether evidence establishes dispatch, permission, or completion. [Security verification](security-verification.md) owns stage-specific acceptance; documentation and a clean scan do not establish deployment behavior.

## Related guidance

- [Authorization](authorization.md), [input validation](input-validation.md), [resource limits](resource-limits.md), and [anti-automation](anti-automation.md) own their detailed controls.
- [Logging and monitoring](logging-monitoring.md) and [error handling](error-handling.md) cover operational behavior.

## References

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011): historical framing for operation discovery and controlled comparisons, not current product defaults or executable request fixtures.
- [RFC 9110, HTTP Semantics](https://httpwg.org/specs/rfc9110.html): sections 6.1, 8.3–8.6, 9, and 10.2.1 distinguish framing, representations, method intent, and advertisement. Actual dispatch remains implementation-specific.
- [OWASP API3:2023](https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/) and [Business Logic Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html): property access, state invariants, and scoped retry/idempotency guidance, not proof of any deployment's effects.
