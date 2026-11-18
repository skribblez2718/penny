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

Identify where a value first enters each receiving component and what the component will do with it. Include path segments, query and body fields, cookies, headers, multipart metadata, raw bodies, nested serialized values, integration messages, and retrieved records. A path segment may select an account, date, or category rather than name a filesystem object. Map channels to handlers and dependencies, not just to visible pages.

Hidden controls, disabled controls, preset links, script-generated values, and cookies issued by the server are still client-carried input when submitted. Parameters in image requests, navigation, or form action URLs can affect business processing as well as visible form fields. Browser constraints and encryption of the connection do not constrain the sending endpoint. Client validation is useful feedback, but bypassing it is not itself a vulnerability: establish missing authoritative enforcement and an undesirable effect.

Separate request-derived values, container-derived metadata, authenticated identity, trusted configuration, and stored user content. An authenticated principal's chosen display name is not thereby safe query or markup syntax. Search direct, aggregate, raw, and wrapper-mediated reads; a familiar accessor name or apparently internal variable does not establish provenance. Initialize security-relevant state explicitly on success and failure paths so that ambient input cannot supply a decision flag. If a framework interprets a submitted name as an array, object, or indirect reference, check that shape rather than assuming a scalar. Historical request-to-global-variable behavior is not a default to assume in a modern runtime.

Acceptance rules must express legitimate use. A fixed product selector can require exact membership; names and discussion text may legitimately contain punctuation, multiple scripts, or security-related examples. An allowlist can permit broad text while bounding length. A denylist can supply a detection signal, but cannot enumerate every equivalent expression a later interpreter recognizes. Unusual content can also be legitimate text, stale state, or a serialization mistake; do not infer intent from its appearance.

Syntax membership is not semantic validity, ownership, or sink safety. A valid account identifier still needs [authorization](authorization.md); a valid comment still needs safe [rendering](xss.md). Taint removal, a pattern capture, or a validator's successful return is evidence only of that mechanism's contract. Check whole-value match semantics, match success, captured value, character classes, and newline behavior. Bound input before regex matching and constrain regex work with an appropriate engine or supported timeout; near-matches can cost more than obvious failures. A permissive capture can discard a taint label without establishing safe use, while an overrestrictive pattern may simply reject legitimate resources.

### Parse one logical request

Select the parser from an explicitly accepted interface contract, not merely a caller's Content-Type assertion. Validate the outer envelope and the inner fields. For nested JSON, XML, multipart, binary, or custom-delimited data, a malformed envelope may be rejected before the field of interest is ever consumed. Within authorized checks, compare valid envelopes carrying controlled primitive changes; arbitrary byte corruption answers a different question. Do not invoke native object deserialization, class loading, or object hooks merely to inspect an untrusted message; use non-executing format inspection where possible and apply [untrusted-execution controls](untrusted-execution.md) if inspection can execute behavior.

Define missing, empty, null, repeated, unknown, scalar, and collection cases separately. Bind only intended writable fields, including in nested objects. An unpublished parameter may be ignored, reflected, persisted, or change policy/debug behavior: inspect which outcome occurs. Production security policy must not become request-controlled because a field was absent from the published form.

Duplicate handling must agree wherever a security decision is made. Consumers may select the first value, select the last, concatenate, or retain a list; query, body, and cookie collections may have different precedence. Specify rejection or an intentional multi-value policy and preserve source location. Compare parsed values and ordering at the edge, framework, validator, and operation, not just identical transport bytes. Accepting a duplicate is not itself a bypass: demonstrate that validation and execution used materially different meanings. A framework family name does not establish the selected version's aggregation rules.

### Assemble the message before trusting its meaning

When a component reassembles, inspects or translates messages, identify the unit the endpoint will act on. A delivery fragment is not necessarily a record. Track actual coverage of the required range: the right byte total can include the same range twice while leaving a gap. Apply the protocol's rules for duplicates, conflicts and completion; do not guess a meaning that the endpoint could interpret differently. A streaming parser may emit independently complete records without waiting for the whole stream.

Validate each field against its immediate enclosing object, not merely the outer input. Decode defined wire fields rather than trusting in-memory layout or padding. Bound expanded output and traversal work separately from input size; require each parser step to advance, consume a bounded reference, or stop. Keep incomplete assemblies scoped to the correct peer/flow and subject to time, memory and count [limits](resource-limits.md). Expiration must release provisional state, not commit a partial message or associate it with a later exchange.

In a local parser fixture, deliver one harmless record whole and across different legal chunk boundaries. Compare the logical record and policy decision at inspection and consumption. For range-based assembly, include a fixture whose summed lengths equal the declared size but whose ranges leave a gap. It must not produce a complete-record effect. Let an incomplete assembly expire and verify that reserved capacity is returned. Where the protocol defines recovery, preserve it; rejection need not terminate unrelated work. [RFC 9413](https://www.rfc-editor.org/info/rfc9413) explains the risks of guessing at ambiguous protocol semantics; the applicable protocol defines the actual rules.

For protocols with replies that populate shared state, separate three decisions: can the reply be parsed, does it match an outstanding request to the intended peer, and **which records is that peer entitled to assert**? Matching the exchange does not authorize every well-formed record in it. In a fixture containing an unrelated record, check the cache or state store after processing, not just the parser's success result.

Carry the scope of an accepted claim through storage and reuse. If a peer can supply a *routing hint* for a name but cannot establish its owner, caching the hint under that name must not turn it into an ownership assertion. Compare a later routing lookup with an ownership lookup after both kinds of record are present: each must use only records authorized for that purpose. This applies even if the two records happen to have identical values; value equality does not make their sources interchangeable.

### Compare the representation that will be consumed

Decode according to the actual protocol, then apply field-specific normalization before equality and authorization comparisons. Retain the parsed value or typed object for use rather than validating one string and later rebuilding another. This is not an instruction to decode repeatedly until text looks familiar: each nested protocol owns its decoding step, and later consumers must not unexpectedly reinterpret already accepted data.

Distinguish data bytes from grammar. Percent encoding represents bytes; whether those bytes become a separator depends on the component, parser, and decoding stage. In form-urlencoded parsing, a literal plus is replaced by a space before percent decoding; this is not a rule for every URL component, cookie, header, or body format. Entering percent text in a form can add another encoding layer. Compare intended input, serialized request, received bytes, and parsed value before attributing rejection to a database or other inner consumer.

Agree on text encoding and malformed-input behavior. Where a field needs Unicode normalization for comparison, define the form and apply it consistently with the field's meaning. Do not apply compatibility folding or lossy best-fit conversion indiscriminately: it can erase legitimate distinctions or produce characters not present at validation. Visual resemblance is not delimiter equivalence. Legacy percent-u notation and permissive malformed/overlong decoding require evidence from the actual components; do not assume they are supported.

Base64 or hexadecimal appearance is a representation hypothesis, not proof of encryption, integrity, sensitivity, or modifiability. Establish the format, alphabet, padding policy, invalid-character policy, and coherent round-trip interpretation before treating decoded fields as meaningful. Base64 and base64url are different alphabets; their enclosing protocol determines whether padding can be omitted. Encoding does not protect confidentiality. Integrity protection and binding to an actor, operation, object, and freshness context are separate questions for [cryptography](cryptography.md) and the state owner. Even an authentic client-carried value may be stale or inappropriate for the current business action.

For paths, distinguish three mechanisms: later decoding can reveal separators; character removal can alias a protected name without traversal; different stages can disagree about where the path ends and dispatch begins. Record the representation, selected handler, and final resolved object. A public-looking prefix is not authorization for a private object. Preserve policy through handler-specific processing and authorize the resolved resource under [file handling](file-handling.md) and [authorization](authorization.md). Do not infer filesystem access from path shape or transfer a historical server's behavior to a current stack. Browser redirects and server fetches additionally need their respective [origin](browser-security.md) and [destination/egress](ssrf-egress.md) controls; parsing alone cannot grant either capability.

### Keep transformation guarantees valid

Trace the representation through rewriting, storage, retrieval, encoding, truncation, decoding, and final consumption, including asynchronous and failure branches. A login may lead to a query, profile retrieval, a structured service message, browser output, or failure-notification mail. Passing the first check does not permanently label data safe for all these consumers. Use context-specific safe construction at each sink; boundary validation does not endorse historical string-escaping recipes in place of [injection-safe APIs](injection.md).

Several composition failures need different explanations:

- **Deletion creates adjacency.** Removing a matched substring can join its surroundings into a new prohibited token. Repeating one filter to a fixed point does not help if a later filter recreates the earlier token.
- **Decoding or conversion creates new syntax.** A later decode or lossy character mapping can introduce a delimiter absent from the checked representation. Keep decoder order and count explicit; acceptance by one layer does not prove acceptance by the next.
- **Truncation destroys a structural guarantee.** Cutting escaped or encoded text can split a pair or unit. Where strings are interpolated into a query, two fields can then interact across the original boundary. Length/parity-correlated errors can support a truncation hypothesis, not establish authentication bypass. Bound original data appropriately and use safe sink construction rather than silently cutting a supposedly sanitized string.
- **Lexical matching approximates a different language.** Case, token separation, comments where accepted, quote-free value expressions, alternate operations, and surviving surrounding syntax are separate reasons a signature can miss equivalent structure. Current dialect, driver, grammar, and context determine which are real. Do not import historical claims about comments inside keywords or separator-free statement batches as universal behavior.
- **Termination changes logical extent.** An embedded NUL may be rejected, preserved, escaped, ignored, or treated as the end of a string. Filter termination can hide a suffix from checking; downstream termination can instead discard later constraints. In an LDAP chain, the latter requires both decoding to a literal NUL and an API that treats it as termination; native implementation alone proves neither. LDAP has no SQL-style comment mechanism to assume here.

For a rewrite-based design, establish both convergence and the final consumer-visible safety property. Compare the actual repeat/stop predicate with every transformation that can change the value. If repetition is triggered only by deletions, a pass containing only decoding or another non-deletion change can stop even though the representation changed; nothing deleted does not mean stable or safe. Recursive escaping can grow indefinitely; a stable result can still have the wrong semantics. Prefer rejection of invalid input to speculative cleaning. Where transformation is part of legitimate functionality, define its output contract and validate the resulting value at the next boundary. Output sanitization for intentionally rich content is a separate, maintained rendering boundary, not a universal ingress cleaner.

### Separate length, type and value

A browser maxlength, serialized size, decoded character count, storage capacity, numeric type, and business maximum answer different questions. Declare whether a limit counts bytes, code points, code units, collection items, or another domain unit. Apply relevant bounds before and after expansion or conversion. Reject unintended coercion, silent truncation, and numeric overflow; do not quietly change the requested action to make it fit.

To isolate length handling, hold the expected type and character domain constant while varying length around actual interface and storage bounds. To isolate type handling, preserve valid envelopes and unrelated fields while varying scalar/collection or numeric grammar. Distinguish rejection, ignored data, normalization, truncation, and successful authoritative use. Acceptance beyond a UI limit may be intentional; it does not establish injection or memory corruption. An edge URL limit may stop a request before a different body or backend boundary is exercised; that is path-specific evidence, not permission to exceed authorized limits.

Numbers need explicit grammar, sign, range, units, precision, and rounding rules. A parsed integer is not necessarily an allowed quantity. Use actual numeric types to derive representability boundaries; textual hexadecimal, raw binary bytes, and Base64-wrapped binary fields are not interchangeable fixtures. Establish field width, byte order, accepted radix/case, and the relationship between a claimed length and its associated data before interpreting a boundary response.

### Validate the business action and its lifetime

Write the actual invariant before selecting test variations. Derive prices, discounts, ownership, and other security-relevant values from authoritative data, or verify a deliberately protected representation and its applicable context; do not trust a submitted total or checked flag. A changed hidden price may be ignored, used as a selector, recalculated, or committed. Relate the carrier-specific change to the authoritative amount, transaction state, and eventual effect, not merely to a response label.

Keep distinct business failures distinct:

- **Stage and field ownership:** a shared binder must not accept an earlier-stage field without its validation, overwrite a derived field, or admit an applicant-supplied reviewer decision. In an insurance quote, accepting either a desired premium or desired coverage can be legitimate; allowing later inputs to set both independently breaks their calculated relationship. Separate per-stage writable fields, derivation rules, and role authorization. Persisted invalid content reaching a reviewer is additionally a stored-rendering boundary, not proof of script execution merely because binding succeeded.
- **Sign and action meaning:** if a downstream transfer service interprets a negative amount as a positive transfer in the opposite direction, an upper-threshold check on the submitted signed number may authorize the wrong economic action. Define canonical source, destination, magnitude, units, and precision, then apply approval policy to that action. Negative values may be valid for reversals in another domain; do not ban them universally. Verify affected accounts, final balances, required approval, and whether the resulting value is usable before claiming loss.
- **Derived-value lifetime:** a bundle discount must remain consistent with eligibility when the order commits. Adding qualifying items and later removing them can leave stale adjustments if pricing is applied only once. Compare equivalent final baskets reached by different histories, and inspect the committed total rather than treating a stale display as an incorrect charge. Recompute or revalidate at the authoritative commitment point; not every discount needs blanket deferral until checkout.
- **Accumulation:** individually permitted low-value operations can violate a specified aggregate balance, stock, reward, or approval invariant. Distinguish an intended per-operation threshold from an actual cumulative rule; do not invent a rule the business does not require. Check the resulting aggregate state, including the sequence needed to make it consequential.
- **Transition and actor binding:** skipping, repeating, revisiting, or moving parameters between stages or actors can bypass assumptions even when every request parses. Define valid transitions and actor/object binding. Missing data can retain stale session values, default, or be consumed only later. Check deferred consumption and partial state after errors, not just page access or immediate validation messages.

Use invariant-appropriate atomic checks and concurrency controls when competing requests can invalidate the state used for a decision. A transaction name alone does not establish isolation or cross-system atomicity. For retryable external effects, follow the actual integration's scoped idempotency contract, parameter binding, retention, and reconciliation rules; do not assume global exactly-once behavior. These are additional current engineering considerations, not conclusions about an unexamined deployment. [API security](api-security.md) and [error handling](error-handling.md) own interface retry and partial-effect handling.

### Verify native capacity and integer conversions

Apply native reasoning only where a request-controlled value reaches native code, including through a managed-language extension or foreign-function interface. Library presence or a long-input error alone does not establish reachability. Trace the actual signatures, lengths, units, ownership, and lifetimes through wrappers and conversions.

For a copy into fixed or allocated storage, prove that the destination fits the bytes actually written, including required terminator space. A counted API does not prove this: supplying the source length as the count is not a destination-capacity check. Separate these mechanisms:

- An unchecked copy can overwrite adjacent stack or heap storage. Saved return information and allocator metadata are possible neighbors, not universal layouts. Compiler, ABI, allocator, and mitigations affect consequences.
- A counted loop can fill the buffer correctly and then write its terminator one byte past the end. Account for that write separately; a small overwrite is neither harmless nor proof of control-flow impact.
- A bounded copy can leave data unterminated without writing out of bounds. A later string consumer may then read beyond the intended extent, potentially exposing earlier request data. Distinguish this over-read from the terminator overwrite above; caching, session mix-ups, and shared state can also explain unexpected content.
- Corruption can manifest during a later allocation, release, or use rather than during the triggering request. Preserve request history and diagnostic correlation; intermittency is compatible with delayed corruption but does not diagnose it.
- Sizing arithmetic can overflow or narrow before allocation while the copy still uses the original extent. Check intermediate types, representability of additions/multiplications, allocation failure, and the exact allocation/copy arguments.
- A signed negative count may pass a signed upper-bound-only test and then become a large unsigned copy count. That is not the same as a comparison already using an unsigned operand such as sizeof: evaluate actual promotions, type ranks, widths, and conversions. Establish both lower and upper bounds before conversion, and tie the checked count to the data actually consumed. A check of an unrelated length cannot constrain a later uncounted copy.

Do not assume all integer overflow wraps, all short integers have a particular width, or every negative mixed-type comparison succeeds. Derive boundaries from the actual language and data model. Fixed formatter syntax is another independent property: a short value used as a format program is not made safe by a length check; use [injection prevention](injection.md) for that sink. Prefer safe representations and capacity-aware APIs, but verify their contracts rather than replacing one API name and declaring the error removed.

## Verification

Test malformed, oversized, deeply nested, duplicate, unknown-field, encoding, canonicalization, semantic, and business-rule cases applicable to the changed boundary. Verify rejected input cannot reach a privileged sink or persistence path, including through a failure branch. Select cases from actual consumers and invariants, not from a compulsory attack order or an exhaustive payload list.

### Preserve the processing context

Use a known-good baseline and controlled deviations within explicit authorization. Keeping other fields valid improves attribution when early rejection hides later paths; it does not replace tests of interacting fields and workflow transitions. Test combinations where individually valid inputs can produce an invalid action. An isolated negative result may simply omit a necessary state, actor, later step, or coordinated parameter.

Preserve required identity, session, form state, and serialization. Where wrapping depends on a per-form pad, nonce, challenge, or token, a value generated for a different form can fail to unpack before business validation runs. A client-supplied checked marker is not evidence that validation ran. Producing correctly wrapped invalid content is not evidence that the server accepted it. Do not transplant obsolete applet/plugin tooling or custom obfuscation as an inspection or security recommendation.

Record the representations actually observed: form value, transmitted request, edge-parsed input, application value, consumer argument, and final state where available. Tools can encode, decompress, normalize, or repair framing automatically. A rendered preview is not byte-exact evidence. Separate cache reuse, stale pages, expired state, proxy limits, and alternate handlers from fresh execution. Disabling scripts can break the normal request path; a valid replayed baseline often isolates the server question more cleanly.

### Attribute observations before claiming effects

A numeric coercion error can identify a reached conversion boundary, not prove safe handling elsewhere or SQL interpretation. The first error among several invalid inputs can hide later processing; identical messages need not mean identical causes. A reflected transformation in one route can inform a hypothesis about another only when there is evidence that the transformation is genuinely shared. Decoding opaque content, a timing difference, or a parser error does not by itself establish forgery, an oracle, unauthorized access, or execution.

Compare equivalent application-consumed values across input locations when investigating inconsistent filtering. Blocking even on an unused parameter can suggest an intermediary, but application/framework validation can look similar. Include duplicate precedence, omitted fields, reconstructed values across fields, and handler changes as competing explanations. Reflection is not execution and a block page does not identify the enforcing component without corroboration.

For native paths, exceptions, partial responses, connection closure, outages, and unexpected data are leads. They can instead reflect controlled rejection, resource exhaustion, proxy behavior, or unrelated faults. Seek internal diagnostics or controlled local instrumentation that connects the input to the invalid memory access or conversion. A crash is not proof of memory corruption, and memory corruption is not proof of code execution; absence of a crash does not exclude an over-read or small overwrite. Use only authorized, contained checks; do not induce production faults to strengthen attribution.

State the identities, states, routes, representations, and observation channels actually exercised. Negative evidence covers those conditions, not the whole application. Keep source inspection, documentary support, controlled results, and deployment observations distinct under [security verification](security-verification.md). Independent behavior evidence remains necessary before claiming a particular implementation satisfies the guidance.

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

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011). The mechanisms above are conditional reasoning, not claims of current product prevalence or browser/server defaults.

- [OWASP Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html): syntax/semantics, parser limits, field rules, Unicode, and regex guidance.
- [WHATWG URL Living Standard](https://url.spec.whatwg.org/), especially percent-encoded bytes and form-urlencoded parsing: component-specific interpretation, not application authorization. A parser validation error need not terminate parsing.
- [RFC 4648](https://www.rfc-editor.org/rfc/rfc4648.html), sections 3–5, 8, and 12: encoding variants, padding contracts, and lack of confidentiality.
- [OWASP Business Logic Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html): authoritative values, transitions, combinations, concurrency, and scoped retries.
- [SEI CERT INT02-C](https://wiki.sei.cmu.edu/confluence/display/c/INT02-C.+Understand+integer+conversion+rules) and [INT31-C](https://wiki.sei.cmu.edu/confluence/display/c/INT31-C.+Ensure+that+integer+conversions+do+not+result+in+lost+or+misinterpreted+data): actual promotions, conversions, and representability.
- [CWE-120](https://cwe.mitre.org/data/definitions/120.html): copy-size and termination mechanisms, native-interface qualifications, and limits of hardening; not proof of a reachable deployment flaw.
