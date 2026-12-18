# Input Validation

## Applies when

User, network, file, environment, browser, integration, or persisted data crosses a trust boundary.

## Security properties

- External data has explicit syntax, structure, canonical representation, complexity, semantic, and business-rule constraints.
- Invalid or ambiguous data is rejected before it can alter authority, interpreter structure, or persistent state.
- Validation and execution agree on the value and business action being accepted. Parsing, authorization, safe sink construction, and resource confinement remain separate obligations.

## Requirements

Define accepted type, encoding/charset, size, character/byte count, collection count, nesting, numeric range/precision, format, unknown-field, and duplicate-parameter policy as applicable. Choose maintained parsers and validation mechanisms appropriate to the stack; no particular library is universal. Check accepted content types and enforce input and parser-complexity limits before expensive processing. A schema applied after parsing cannot protect a parser that has already exhausted its resources.

### Establish the source and the accepted domain

Detailed guidance: [Establish the source and the accepted domain](input-validation-message-and-representation.md#establish-the-source-and-the-accepted-domain).

### Parse one logical request

Detailed guidance: [Parse one logical request](input-validation-message-and-representation.md#parse-one-logical-request).

### Assemble the message before trusting its meaning

Detailed guidance: [Assemble the message before trusting its meaning](input-validation-message-and-representation.md#assemble-the-message-before-trusting-its-meaning).

### Compare the representation that will be consumed

Detailed guidance: [Compare the representation that will be consumed](input-validation-message-and-representation.md#compare-the-representation-that-will-be-consumed).

### Keep transformation guarantees valid

Detailed guidance: [Keep transformation guarantees valid](input-validation-transformation-and-business-rules.md#keep-transformation-guarantees-valid).

### Separate length, type and value

Detailed guidance: [Separate length, type and value](input-validation-transformation-and-business-rules.md#separate-length-type-and-value).

### Validate the business action and its lifetime

Detailed guidance: [Validate the business action and its lifetime](input-validation-transformation-and-business-rules.md#validate-the-business-action-and-its-lifetime).

### Verify native capacity and integer conversions

Detailed guidance: [Verify native capacity and integer conversions](input-validation-native-and-verification.md#verify-native-capacity-and-integer-conversions).

## Verification

Test malformed, oversized, deeply nested, duplicate, unknown-field, encoding, canonicalization, semantic, and business-rule cases applicable to the changed boundary. Verify rejected input cannot reach a privileged sink or persistence path, including through a failure branch. Select cases from actual consumers and invariants, not from a compulsory attack order or an exhaustive payload list.

### Preserve the processing context

Detailed guidance: [Preserve the processing context](input-validation-native-and-verification.md#preserve-the-processing-context).

### Attribute observations before claiming effects

Detailed guidance: [Attribute observations before claiming effects](input-validation-native-and-verification.md#attribute-observations-before-claiming-effects).

## Failure modes

- Treating parsed schema, client approval, an authenticated identity, or an opaque wrapper as business validity or authorization.
- Validating one representation while using a later decoded, coerced, truncated, rebound, or stale value.
- Silently merging ambiguous inputs, binding unexpected fields, or continuing with partially validated state.
- Applying an unbounded regex/parser/rewrite process, or bounding wire size while leaving decoded complexity uncontrolled.
- Concluding that an accepted value is harmful, or a rejected probe proves safety, without identifying the reached boundary and authoritative effect.

## Related guidance

- [Injection prevention](injection.md), [file handling](file-handling.md), and [API security](api-security.md) own specialized sinks and interfaces.
- [Resource limits](resource-limits.md) owns work budgets and expansion limits.
- [Authorization](authorization.md) owns writable-field, object, actor, and action permission decisions.
- [XSS](xss.md) and [browser security](browser-security.md) own rendering, effective charset/DOM interpretation, redirects, and origin controls.
- [SSRF and egress](ssrf-egress.md) owns external XML resource resolution and outbound destination confinement; valid XML structure alone does not establish either.
- [Cryptography](cryptography.md), [untrusted execution](untrusted-execution.md), [error handling](error-handling.md), and [security verification](security-verification.md) govern protected state, executable inspection, partial failures, and evidence.

## Sources and current references

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011). The mechanisms above are conditional reasoning, not claims of current product prevalence or browser/server defaults.

- [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html): syntax/semantics, parser limits, field rules, Unicode, and regex guidance.
- [WHATWG URL Living Standard](https://url.spec.whatwg.org/), especially percent-encoded bytes and form-urlencoded parsing: component-specific interpretation, not application authorization. A parser validation error need not terminate parsing.
- [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648.html), sections 3–5, 8, and 12: encoding variants, padding contracts, and lack of confidentiality.
- [OWASP Business Logic Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html): authoritative values, transitions, combinations, concurrency, and scoped retries.
- [SEI CERT INT02-C](https://wiki.sei.cmu.edu/confluence/display/c/INT02-C.+Understand+integer+conversion+rules) and [INT31-C](https://wiki.sei.cmu.edu/confluence/display/c/INT31-C.+Ensure+that+integer+conversions+do+not+result+in+lost+or+misinterpreted+data): actual promotions, conversions, and representability.
- [CWE-120](https://cwe.mitre.org/data/definitions/120.html): copy-size and termination mechanisms, native-interface qualifications, and limits of hardening; not proof of a reachable deployment flaw.
