# Injection Prevention

## Applies when

Untrusted data reaches query, command, template, expression, interpreter, header, URL, path, or protocol construction.

## Security properties

- Data remains data; it must not acquire unauthorized structural authority over interpreter syntax, control flow, or transport framing, or unauthorized resource-selection authority. Safe construction can still let data select an independently authorized record or destination.
- Construction uses context-aware safe APIs, parameterization, structural allowlists, and encoding.

## Requirements

- Use parameterized/bound query APIs, argument-vector process APIs qualified by the actual executable and platform, typed protocol builders, and structured template/query APIs.
- Allowlist tokens when a parameterized API cannot represent identifiers or grammar; never escape a general language as if it were a value.
- Treat templates, expressions, headers, URLs, paths, shell commands, query languages, and protocol serialization as distinct contexts.

Safe construction and input validity answer different questions. A legitimate name containing punctuation should remain a value, not require a language-wide blacklist. Conversely, binding a value does not authorize the selected record, recipient, file, destination, or operation. Apply [authorization](authorization.md) independently at the executing boundary.

## Trace the receiving interpreter

Identify the actual consumer, its construction API, grammar position, transformations, effective identity, and available capabilities. A search-order parameter suggests structural selection, not necessarily SQL; an expired-content flag raises an authorization question only against an established visibility policy. Feature names, framework names, a database's presence, and the front-end operating system are clues, not findings about a downstream component.

Include parameter **names and values**, route captures, bodies, cookies, headers, integration data, derived values, and persisted/session-held input. Follow the workflow through completion, asynchronous jobs, administrative processing, and synchronization. An intermediate response may precede the only write or interpreter invocation. A front end can safely accept a value that an independently privileged back end later treats as syntax.

Track original bytes, decoding, escaping, normalization, truncation, serialization, and final parsing separately. An escape character can change the meaning of an escape added by the application; later unescaping or truncation can invalidate an earlier transformation. Double escaping can corrupt data without providing safety at the final sink. Do not transfer a shell-escaping rule into JavaScript, XML, SQL, or a header, or revive automatic quote-escaping schemes as a universal defense. [Input validation](input-validation.md) owns representation and ambiguity policy; [XSS](xss.md) owns browser output contexts.

### Calibrate observations

Within explicit authorization, establish that the input influences the relevant operation before interpreting a difference. Compare ordinary valid values, a context-invalid value, and a meaning-preserving or known-opposite comparison appropriate to the suspected parser. Hold identity, tenant, workflow state, and other request fields comparable. Inspect the receiving construction or a safely captured parsed result where possible; a successful comparison need not require disclosure of real data.

A lone quote error, wildcard expansion, arithmetic-looking result, HTTP 500, or changed response length is weak evidence. The input may be ignored, a script may fail before a query runs, a browser parser may fail after it, or an unrelated validator may implement similar behavior. A decoded-looking token in an error suggests transformation but does not identify a particular filter. Connection failures can cascade from one failed connection; a diagnostic flag indicating password use does not disclose a password.

Use maintained clients for ordinary comparisons and state exactly what measurements count: wire octets, decoded characters, decompressed content, or rendered output. An incorrect body length, implicit character encoding, omitted line endings, incomplete read, retry, or redirect can manufacture an apparent delay or anomaly. HTTP/1.1 length-based framing counts octets, not string characters; other protocol versions require their own framing evidence.

## Datastore construction

### SQL values and structure

Bind **every** value at each statement boundary, including values retrieved from storage or sessions. Review raw-expression escape hatches in drivers and ORMs as well as ordinary calls. A prepared statement that binds two search fields but concatenates a third is only partially protected. Searching source for query keywords or API names helps locate candidates; confirm controllability and dataflow before calling a site unsafe.

Values, identifiers, projection lists, sort expressions, and direction keywords occupy different roles. A bound department value does not protect a concatenated ordering expression. Use fixed application-approved mappings for structural choices the API cannot bind, with separate permission checks for the chosen resource. A character-valid identifier can still name an unauthorized table or field. Quote escaping is not a substitute for structural selection and does not address unquoted numeric contexts.

Where authorized and observable, distinguish a controlled change in result ordering, which supports an ordering-position hypothesis, from a harmless known constant appearing in a returned field, which supports a projection-expression hypothesis. Uniform errors for arbitrary invalid tokens can conceal either structural context. Neither observation alone proves injection: approved sort/field mappings, application-side processing, or reflection can produce similar effects. Correlate final query construction or a safely captured parsed result with the actual dialect's ordering and select-list semantics and the application's row/field consumption.

Do not assume the insertion point is a SELECT predicate. Ordering, projection, INSERT values, updates, and other statement positions impose different grammar, cardinality, type, and mutation constraints. An expression legal in a predicate need not be legal in an ordering clause. Driver batching, nested expressions, coercions, concatenation, comments, and mode-dependent syntax require evidence for the actual database and driver. Similar syntax does not uniquely identify a product or version; compare independent dialect-sensitive observations or inspect configuration rather than guessing from one error.

Some products support **executable comments**: apparently commented content can be parsed as SQL, with execution gated by a version threshold, rather than treated only as ignored text or a lexical separator. Treat this as a product-, version-, mode- and insertion-context-dependent hypothesis. MySQL 8.4 documents one such mechanism and distinguishes server parsing from client preprocessing. Do not infer portability or an exact version from a single response.

### Stored values and delegated database code

A safe initial insert stores data; it does not make that data permanently safe to concatenate. Trace later profile edits, reports, password changes, audit processing, and background jobs back through query construction. For example, a literal profile name may be stored correctly, then become query syntax when a report builds a new statement from it. The later failure implicates that second boundary, not the original binding API.

Review procedure invocation **and** procedure bodies, triggers, and user-defined functions. A bound call can reach internally concatenated dynamic SQL. Determine definer/invoker execution, grants, tenant binding, and installed/enabled capabilities along the complete call chain. A constrained connection account can invoke a more privileged shared routine; definer execution alone is not proof of injection. Shared processing of different tenants' stored values can amplify a later construction flaw despite segregation elsewhere.

Distinguish a software defect in a privileged package from intentionally granted file, network, external-library, or process functionality. Neither an old package exploit nor a feature name establishes a current escalation path. Exact version/patch, callable entry point, grants, and effective execution identity condition the conclusion. Query control, database authority, host access, and egress are separate findings, not automatic stages of a compromise.

### Procedure selection and semantic identity

If caller input selects a stored routine, base policy on the resolved schema/package/routine and its execution authority, not a prefix of the submitted spelling. Ignored leading whitespace, character conversion or canonicalization, quoted identifiers, and accepted labels before a call are distinct interpretation hypotheses. Establish the actual gateway/database grammar, character set, conversions, identifier case rules, and version before treating any two spellings as equivalent. Quoting can change identity rather than preserve it; a label or historical character mapping may not be accepted at all.

Compare the front-end decision with a safely captured invocation and the database-resolved routine under the effective caller/definer context. Passing a text filter does not demonstrate invocation or unauthorized execution. Distinguish a policy that omits an entire privileged namespace from one that recognizes a protected namespace only under some spellings: broader exclusion coverage alone does not repair semantic disagreement.

Prefer server-owned mappings from permitted operation identifiers to fixed authorized routines, bind argument values with the supported API, and constrain unbindable structure separately. Recheck authority at execution; neither a character-valid name nor a bound argument authorizes the routine. Do not generalize old PL/SQL gateway bypass syntax, character mappings, or package defaults to maintained deployments.

### Results, schema, and application decisions

Interpret execution separately from result consumption. For a UNION-like result combination, establish matching column counts and corresponding type compatibility under the selected dialect; acceptance does not ensure the application displays the extra row or field. Inspect raw returned content and result-processing behavior, not just a visible table. Original column labels do not establish where returned data originated. NULL/type compatibility, expression evaluation, and any FROM requirement must come from the actual engine, not a cross-database recipe.

Metadata visibility, accessible data, selected columns, and displayed columns are different scopes. Catalogs, names, case rules, and permissions vary; seeing an object in metadata does not establish read access. In an authorized schema review, inspect relevant column metadata as well as table names; visible headings may describe neither accurately. Combining fields into one displayed value or inserting a computed value into an ordinarily readable profile can create channels absent from the immediate response. Keep those transformations visible in the evidence chain.

Broadened results do not establish a particular authenticated identity or authorization effect. Check surviving predicates, grouping, ordering, row count, and first-/multi-row handling. Balancing a trailing delimiter need not remove the restrictions that comment truncation would remove. Do not assume the first matching account is administrative, or equate two syntactically valid queries without comparing their actual row sets. These distinctions apply to any query used to make identity or visibility decisions.

### Distinct observation channels

Select a minimally consequential channel that is authorized and actually observable; this is not an escalation order or an extraction recipe.

| Channel | Discriminating evidence and limits |
| --- | --- |
| Direct, transformed, or delayed output | Correlate a harmless known value with a returned field, numeric conversion, selected document/resource, or later normal readback. Indirect resource mappings must be stable and unambiguous; encoding, character units, numeric range, hidden fields, and row consumption constrain interpretation. |
| Application Boolean branch | Compare known-opposite conditions against a responsive baseline. Constant login failure is not an oracle; account existence, MFA, state, rate controls, and other predicates can mask or mimic the distinction. |
| Conditional error | Distinguish a condition-linked error/no-error branch from ordinary result changes. Detailed errors need not be exposed. Evaluation, optimization, row existence, and exception handling can defeat the expected branch; do not assume universal short-circuit behavior. |
| Data-bearing diagnostic | Show correspondence between a harmless selected value and diagnostic content. A conversion error containing an operand differs from a parser-location hint. A deliberately thrown exception carrying output requires an additional callable/evaluator capability; it does not follow from a conversion error. Redaction and diagnostic limits can change visibility without repairing query construction. |
| Timing | Compare condition-correlated timing with benign controls and relevant baseline variation. Network latency, queues, retries, caches, contention, timeouts, and multiple query invocations confound attribution; one input may multiply a delay across sinks. Character-wise and bitwise predicates are different inference representations, not proof of equivalent cost or Unicode behavior. Check current units and function availability; do not use long waits or expensive computation as routine confirmation. |
| Out-of-band effect | Separate interpreter execution, connection initiation, allowed egress, and receiver collection. A subquery can execute while an outer login fails, and a batch can execute without returning its results. No callback may mean denied grants, disabled features, blocked egress, name-resolution failure, or a broken collector. Use only expressly approved controlled destinations and non-sensitive markers. |
| File-backed or stored effect | Correlate the write, approved location, content, and later reader or delivery/synchronization step. A changed argument or stored row does not prove that executable content was consumed or a message transmitted. File permissions and downstream interpretation remain independent requirements. |

Where an implementation exposes them, DNS lookups, HTTP requests, mail/TCP operations, remote-database connections, and network-backed file operations are distinct capabilities with different grants, routing, and collector prerequisites. None follows automatically from query control. A connection attempt, receiver acceptance, and returned data are different observations.

Error suppression can reduce disclosure but does not establish separation or remove every inference channel. A negative result covers only the exercised inputs, states, identities, reachable sinks, and observation channels. [Security verification](security-verification.md) owns evidence scope; [secure error handling](error-handling.md) owns safe external diagnostics.

## Other query interpreters

### NoSQL query objects and executable predicates

Identify the actual lookup, query builder, operator language, or evaluator. “NoSQL” is not a single grammar or a safety property. Keep operator selection under application control, validate value types, and reject unexpected structured/operator-bearing input where a scalar is required. A query object alone does not prove safety if caller data can supply its operators or executable expressions.

Dynamically generated JavaScript predicates are source-code construction, distinct from ordinary typed field matching and from operator injection. Determine whether the selected server/driver permits any evaluator, which configuration enables it, and how the resulting function is serialized. A Boolean-looking result or reflected function text does not demonstrate evaluation or the claimed account selection. Prefer non-evaluating query APIs; do not transplant legacy driver examples or assume their evaluators exist in supported versions.

### XPath predicates and tree scope

Bind variables in fixed expressions using the selected engine's supported API; keep paths, axes, functions, and namespaces under application control. A narrow character domain is appropriate only when the business field genuinely has that domain, not as a universal restriction on names or free text. Numeric positions can also be expression positions without any quote delimiter.

XPath keyword spelling and XML element-name matching are **case-sensitive**. A case mismatch can invalidate an expression or select different/no nodes, so check spelling and namespace-resolved names before interpreting a failed comparison. String-value comparison/collation is a separate, version-specific question; do not infer a universal SQL case rule from this distinction.

Selected nodes and the application's use of them determine impact. SQL-like Boolean differences do not identify SQL: XML tree navigation may explain them. In an authorized controlled tree, compare query-specific navigation/count behavior with an established Boolean channel. Known-schema tests address named fields; schema-blind tests infer names, parent/child relationships, counts, positions, and values relative to a context node. Counts and string lengths can delimit a controlled comparison, but do not establish byte counts or Unicode representation. “Blind” still requires an observable distinction.

Do not infer an entire document is reachable from one differential response. Context node, selected node kinds, namespaces, whitespace text nodes, XPath version, and string/Unicode semantics constrain navigation and positional claims. Hidden element names are not an authorization boundary when controllable navigation can discover them; a fixed child index from a different parse is not evidence about this tree.

### LDAP filters and distinguished names

Use filter-specific value construction/escaping for search assertions and distinguished-name-specific construction for DNs; the two contexts are not interchangeable. Preserve legitimate values and encoding rules rather than imposing an arbitrary alphanumeric-only filter. Keep search base, scope, filter structure, returned attributes, and directory permissions explicit. Returned attributes are a separate API choice, not something arbitrary filter control necessarily changes.

The enclosing operator and insertion position matter. A caller-controlled extra branch within an OR filter can bypass restrictions attached only to existing branches; a wildcard inside an authorized branch does not establish that effect. A conjunction or simple match does not inherit the same broadening semantics. Inspect every repeated insertion and compare returned entries with the independently known permitted scope.

Require one complete parsed filter and reject trailing or ambiguous structure. Do not assume concatenated top-level filters are accepted or ORed: that is an implementation claim, not a general LDAP rule. The standard string grammar describes one filter, with filter lists inside logical operators. Acceptance, truncation, and client/server translation require evidence from the actual implementation. A generic error, wildcard result, or assumed common attribute does not identify LDAP injection. DN changes likewise require evidence about component boundaries and the resulting directory operation, not reuse of filter semantics.

## Processes, evaluators, and formatters

### Shells, executable selection, and arguments

Prefer a purpose-built library operation over a subprocess. Where a subprocess is necessary, fix the authorized executable and preserve separate argument boundaries without activating a shell for untrusted input. Inspect the selected overload, shell option, executable resolution, platform, environment, working directory, and any remote component. An API name such as “exec” or “start” does not establish these properties.

Separate three questions: can the caller choose the executable, alter shell syntax, or change the fixed program's options/operands? Failure of a shell-separator comparison rules out none of the other two. The child program's own argument grammar remains a separate boundary even without a shell. Validate authorized options, destinations, and operand roles; use an option terminator only where that executable documents it. A filename-like API can also dispatch a pipe or evaluator, so follow actual call forms rather than labels.

An argument-vector API can avoid an explicitly invoked shell for supported executables, but does not guarantee a shell-free launch. For example, Python's `subprocess` documentation warns that Windows may launch `.bat` or `.cmd` files through a system shell regardless of the library arguments, potentially applying shell parsing without Python-added escaping. Check the actual API, executable and platform rather than treating an argument list or `shell=False` as proof. If a batch launch is unavoidable, follow the selected version's documented handling; this is not a general recommendation to enable a shell.

Redirection, substitution, argument splitting, and executable options have different effects. An output-location option may enable file placement without launching another command. A diagnostic containing caller text may become executable only if written to an execution-capable location and consumed later. Inspect generated content and subsequent readers; buffer-safe string construction does not establish interpreter safety. Apply [file handling](file-handling.md) and [SSRF and egress](ssrf-egress.md) to those capabilities separately.

Shell operators and escaping are interpreter-specific, including success/failure-conditional execution. Do not infer the shell from the web server's OS or generalize one platform's separators. Compare final arguments or controlled parser results where possible. Direct output, a harmless evaluated marker, timing, callbacks, and file-backed results have different evidential limits; reflection of the whole submitted expression is not execution. Process authority and confinement bound the consequence even when execution is established.

### Source evaluation, callable selection, and templates

Caller-controlled source text, an expression/AST, template source, and a callable name are distinct execution surfaces. Search beyond functions named eval, but do not label every callable helper a source interpreter. A caller-selected existing function may expose capabilities or information without allowing arbitrary syntax. Constrain dispatch to authorized operations and arguments; avoid user-derived dynamic source, includes, and evaluator substitution.

Keep trusted template source separate from render data. If user-authored templates or expressions are a product requirement, use the actual engine's documented controls and independently enforce capability/resource boundaries under [untrusted execution](untrusted-execution.md). Engine-specific sandbox advice is not proof about other engines, extensions, exposed objects, or browser output contexts. Autoescaping output does not make untrusted template source safe.

### Format programs and logging

Keep the format string fixed and pass untrusted text as a value through the actual formatting/logging API. A bounded, terminated intermediate string can still become a format program when passed as the next formatter's control argument. Review indirect logging and diagnostic paths as well as direct display.

Native formatter directives can affect argument interpretation, reads, and, in some APIs/configurations, writes through pointers. That is not merely cosmetic formatting, but neither a percent character nor a crash establishes the vulnerable call site or code execution. printf-style and other formatter families have different grammars and restrictions; suppression of one conversion class does not prove separation for all others. Establish reachability, API/signature, decoding, enabled conversions, ABI, and runtime mitigations. Prefer call-site review and controlled fixtures; crash-prone probing requires separate approval of availability risk. [Logging and monitoring](logging-monitoring.md) owns safe diagnostic emission.

## XML structure and resource resolution

### Serialized structure and downstream decisions

Use a structured XML builder/serializer to place values in their actual element/attribute contexts; validate the intended schema and semantics separately. Generic HTML escaping terminology is not a sufficient XML construction contract. Well-formed XML or a DTD does not prove that an operation, value, or state transition is authorized.

In SOAP and other structured messages, unsafe concatenation can introduce competing elements, suppress intervening structure across separately controlled fields, or change the operation. A server-derived state flag loses authority if caller data can change its enclosing message. Inspect serialization order, parsed tree, namespaces, schema, duplicate-element policy, and the executing component's selected value. Where field order is unknown, compare authorized isolated cross-field interactions in both orders rather than assuming request order is serialization order. First-/last-value assumptions need actual evidence; invalid unmatched comments are not valid XML behavior and must not become a permissive fallback.

A controlled malformed/balanced contrast, equivalent empty-element forms, normalization, or cross-field interaction may identify XML processing, not SOAP specifically or an unauthorized decision. Correlate with the receiving tree and business result. Apply the same construction rules to immediate, stored, and derived values; do not treat a quiet first parse as coverage of later serialization.

### Entities and secondary resource loads

External entity resolution can add file or network authority to parsing. Establish DTD/entity policy, resolver invocation, permissions, substitution, and any response or secondary-consumer path separately. XML input alone does not show enabled external resolution; successful substitution need not reach the caller. Request and response formats can differ. Lack of disclosure does not prove lack of resource access.

Disable unnecessary DTD/external-entity processing and external resolution using the selected provider's supported controls. Where external dependencies are required, constrain them to approved resources with explicit resolvers and independent file/egress controls. Inspect effective configuration at **each** parse and transformation phase, including wrappers, custom handlers, XInclude, schemas, stylesheets, and initial document loads. An entity setting is not a universal switch for every secondary load.

Bound internal expansion and any compressed-input expansion separately from external access. A documented component default does not establish the behavior of every wrapper, installed version, handler, or processing phase. Verify the provider and linked libraries actually in use; apply [resource limits](resource-limits.md), file handling, and egress guidance to the relevant capability instead of generalizing a historical parser default.

## Reconstructed requests and protocol framing

### Parameter and URL reconstruction

Use typed request/URL builders with component-specific encoding. Follow incoming bytes through route matching, decoding, rewrite captures, serialization, and downstream parsing. A path segment safely captured as data can become query syntax after decoding and interpolation. Compare the incoming, reconstructed, and parsed request rather than assuming the public URL describes the back-end operation.

Parameter injection can add a **new** back-end field; parameter pollution concerns duplicate values and their selection. The first does not require the second. In either case, a caller must not gain control of privileged fields merely because the receiver assumes the front end generated them. Determine accepted separators, decoding passes, duplicate handling, field policy, and operation selection for every component. A new field may be silently ignored, so unchanged output proves neither injection nor safety. Compare a known influential non-sensitive field or inspect the constructed request before making a stronger claim.

#### Generated links and action meaning

A decoded request value copied into a later link must remain one value, not become query separators or additional action fields. Construct name/value pairs with the URL builder's value API, not a query string assembled from decoded text. For example, `URLSearchParams.set(name, value)` takes separate data values; passing interpolated query text to its string constructor instead requests parsing. Preserve any application-owned action fields independently, and apply the required HTML attribute encoding when embedding the finished URL. Correct markup escaping alone does not preserve URL grammar.

Compare the incoming parsed value, emitted link, browser-resolved URL, clicked request, and each downstream consumer's parsed parameters and selected operation. Establish rejection, first-value, last-value, list, or concatenation behavior at each consumer; the browser API's documented behavior does not establish the server/router's policy. Duplicate acceptance alone is not evidence of attacker-selected action. Prefer captured construction and a controlled non-mutating selection where these settle the question.

Several injected fields, an on-site redirect, or further decoding during later navigation can change subsequent action meaning. Trace each relevant reconstruction rather than treating initial validation or one failed encoding as complete coverage. A legitimate CSRF token generated with the altered link may be processed normally: it does not repair injection or establish that the visible action matches the executed one. Keep [CSRF protection](csrf.md), action authorization, and [navigation permission](browser-security.md#navigation-destinations) separate from value-boundary preservation.

### Interprotocol consumers

At a non-HTTP service, enforce the intended protocol's framing, supported negotiation, and command/data boundaries for the actual connection state, including during recovery. Distinguish rejection of a command from refusal of a session or closure of a connection. Preserve legitimate protocol-defined error recovery: under normal SMTP operation, [RFC 5321 §3.8](https://www.rfc-editor.org/rfc/rfc5321.html#section-3.8) expects a 500 reply to an unknown command while awaiting further instructions, not closure merely because the command is unknown. Detected attacks can instead justify defensive gating or termination under a protocol- and threat-context-specific policy ([§7.8](https://www.rfc-editor.org/rfc/rfc5321.html#section-7.8)); neither unconditional continuation nor blanket disconnection follows. Where a consumer rejects or skips HTTP-looking input but processes later bytes from an HTTP body as service commands, retain that conditional cross-protocol mechanism as an investigation question, not proof of delivery, authority, or effect. Choose protocol isolation, negotiation, and attack-detection/refusal controls for the actual service; wrong-protocol rejection is not categorically nonconformant. Use the actual protocol's typed/length-aware construction; safely delimiting a value does not authorize a command.

Authenticate and authorize service operations independently of the client's network position or a browser's response-read restrictions. Internal reachability and CORS are not service permission. In an authorized isolated inspection, correlate the bytes delivered, parser state, selected command, effective identity, and controlled result. An accepted connection, ignored header, or reflected error does not by itself establish command execution. Current APIs, body serialization, port blocking, and other browser policies may prevent delivery in the first place.

Treat service execution, browser acceptance of the response, rendering/script execution, execution origin, and cookie eligibility/access as separate claims. Reflection by a non-HTTP service does not prove browser XSS; cookie port scope alone proves neither rendering nor readable credentials. [Browser security](browser-security.md#network-and-protocol-consumers) owns those client conditions. Do not infer a universal browser-to-service-to-XSS chain from historical protocol tolerance.

### HTTP headers, splitting, and caches

Use protocol header APIs that reject invalid control characters, not HTML encoding or direct writes to a protocol stream. Validate the field's own value grammar as well. Caller data in redirects, cookies, or other response headers can cross framing boundaries only if the effective serializers/parsers permit it; inspect actual fields and bytes, not page source or reflected percent-encoded text.

Track layered decoding, control-character rejection, partial removal, and protocol translation across application, server, gateway, and client. Single-line-ending tolerance and null-related behavior are component-specific, not universal bypasses. A new header, changed cookie, redirect, or response body supports its own finding; none alone demonstrates cache poisoning.

For a splitting/association hypothesis, compare origin framing, outstanding request/response association on each connection, intermediary protocol versions/translations, cache keys, eligibility, revalidation, and a separately retrieved controlled cached representation. Extra response-looking text is not proof that another URL or user received it. HTTP/1.1 ordered association is not a model to transplant unchanged into other versions. Properly configured and authenticated HTTPS protects data in transit on the relevant hop; it does not repair unsafe response construction or prove safety behind TLS termination. Do not test shared-cache poisoning without explicit isolated scope and cleanup authority.

### Mail headers, envelopes, and SMTP state

Determine whether the feature uses a structured mail API, a command-line mailer, or a raw protocol client. Include hidden/disabled fields and all submitted mail-related input; their UI presentation grants no authority. Recipient authorization/abuse policy, header serialization, and protocol framing remain different controls. A fixed visible To field does not prove a fixed recipient set.

Use a maintained structured message/address API, field-appropriate validation, and explicit authorized envelope recipients. Keep caller data from introducing new header fields; a validated subject/address value is not raw multi-header text. Header folding and newline normalization belong to the selected serializer, not hand-written string concatenation. Inspect generated headers **and** envelope recipients: APIs differ in whether/how To, Cc, or Bcc determine delivery, and Bcc may not appear in the transmitted message.

SMTP DATA framing is a separate boundary. In SMTP's DATA mode a dot-only line terminates the message, so a correct client applies the protocol's transparency/dot-stuffing rules to preserve body data. Use that supported framing, not a blanket ban on legitimate dot-only body lines or a reconstructed legacy transcript. Raw caller text must not terminate DATA and become commands creating another message. Check actual client serialization, line endings, state transitions, server acceptance, and relay policy; added mail headers are not the same effect as a second SMTP transaction.

Within explicitly approved mail-testing scope, correlate controlled headers, envelope records, protocol/message boundaries, queue records, and recipient-side observations. HTTP success is not delivery evidence; absent mail may reflect queueing, rejection, or collection failure rather than safe parsing. LF/CRLF input representations and repeated encoding can change what reaches the mail component, so inspect final serialization. A mail feature is not proof of a subprocess; if one exists, review its executable and arguments under the process boundary above. Apply [anti-automation](anti-automation.md) to authorized delivery volume and abuse separately.

## Failure modes

- Concatenating untrusted strings into SQL, shell, templates, headers, URLs, paths, or protocol messages.
- Treating output encoding as a replacement for safe query/command construction.
- Replacing a known unsafe API with an equivalent dynamic evaluator.

## Verification

- Review all affected sinks and construction paths; test representative delimiter, metacharacter, encoding, and parser-confusion payloads.
- Use static analysis where available and verify that untrusted arguments cannot become shell syntax, including through platform-specific implicit shell launches; an argument list or `shell=False` alone is not proof.

Select non-destructive comparisons for the actual grammar and authorized environment, not a universal payload list or mandatory attack order. Do not perform real delivery, callback, file placement, long-delay, mutation, crash, or cache-association tests merely because they could improve visibility; approve the exact effects and observation destinations first. Prefer synthetic records, captured construction, and isolated fixtures where these settle the question.

For each claimed boundary, record the input's provenance, transformations, final construction, engine/driver/version/configuration, effective identity, comparison, observation channel, competing explanations, and limit. Corroborate behavior independently of a scanner's label or another tool repeating the same inference. Repeat affected checks after repairs, including later stored-data consumers, delegated routines, and relevant protocol translations.

Where SQL runs locally in a client or embedded/Wasm component, trace remote messages/comments through its binding API, local mutations, and later queue/synchronization consumers too. Do not prescribe the obsolete Web SQL API or assume every client has SQL. A local query anomaly does not prove access to every record or successful outbound delivery; ordinary punctuation surviving usability tests is not security verification. [Browser security](browser-security.md) owns client authority and storage boundaries.

## Related guidance

- [Input validation](input-validation.md) constrains external data.
- [XSS](xss.md), [SSRF and egress](ssrf-egress.md), and [untrusted execution](untrusted-execution.md) own adjacent contexts.
- [Authorization](authorization.md), [file handling](file-handling.md), and [resource limits](resource-limits.md) own allowed actions and capability bounds.
- [Secure error handling](error-handling.md), [logging and monitoring](logging-monitoring.md), [configuration](configuration.md), and [security verification](security-verification.md) own diagnostics, effective settings, and evidence.

## References and applicability

Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011), supplies historical investigative framing. Its old APIs, product prevalence, vulnerable-package examples, and platform defaults are not current deployment evidence. Use the actual maintained implementation's documentation; primary guidance still does not establish target reachability or effects.

- OWASP: [SQL injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html), [LDAP construction](https://cheatsheetseries.owasp.org/cheatsheets/LDAP_Injection_Prevention_Cheat_Sheet.html), [XPath binding](https://cheatsheetseries.owasp.org/cheatsheets/XPath_Injection_Prevention_Cheat_Sheet.html), and [NoSQL security](https://cheatsheetseries.owasp.org/cheatsheets/NoSQL_Security_Cheat_Sheet.html) qualify construction by context and API.
- OWASP [OS command injection defense](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html), [Jinja sandbox documentation](https://jinja.palletsprojects.com/en/stable/sandbox/), and [CWE-134](https://cwe.mitre.org/data/definitions/134.html) cover distinct process, template, and native formatter boundaries; Jinja advice is engine-specific.
- [PostgreSQL 18 sorting](https://www.postgresql.org/docs/18/queries-order.html) and [select lists](https://www.postgresql.org/docs/18/queries-select-lists.html) distinguish ordering from projected expressions. These semantics support conditional interpretation, not injection findings from output alone.
- [MySQL 8.4 comments](https://dev.mysql.com/doc/refman/8.4/en/comments.html) documents version-gated executable content and client/server parsing differences, not a portable SQL comment rule.
- [XPath 3.1 §2](https://www.w3.org/TR/xpath-31/#id-basics) and [XML 1.0 §1.2](https://www.w3.org/TR/REC-xml/#sec-terminology) distinguish case-sensitive language/name matching from value-comparison rules; use the actual XPath version.
- [Python 3.14 subprocess security considerations](https://docs.python.org/3.14/library/subprocess.html#security-considerations) documents the Windows batch-file exception to assuming a shell-free launch; it is not a universal contract for process APIs.
- OWASP [XXE prevention](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html) discusses provider-specific XML controls, not one universal parser default.
- [RFC 4515 §§2–3](https://www.rfc-editor.org/rfc/rfc4515.html#section-3) defines LDAP filter structure and value representation. [RFC 9112 §§2.2, 6, 9.2, 11.1](https://www.rfc-editor.org/rfc/rfc9112.html#section-11.1) addresses HTTP/1.1 parsing, framing, association, and response splitting, not arbitrary behavior of every gateway or HTTP version.
- [WHATWG URL](https://url.spec.whatwg.org/#urlencoded-parsing), especially form-query parsing/serialization and the [URLSearchParams API](https://url.spec.whatwg.org/#interface-urlsearchparams), defines component boundaries and API-specific duplicate behavior, not every server's parameter policy.
- [RFC 5321 §4.5.2](https://www.rfc-editor.org/rfc/rfc5321#section-4.5.2) specifies SMTP DATA transparency. [Python smtplib](https://docs.python.org/3.14/library/smtplib.html#smtplib.SMTP.sendmail) illustrates why envelope recipients, message headers, and serialization must be reviewed separately; its API behavior is not universal.
