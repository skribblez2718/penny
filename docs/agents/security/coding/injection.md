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

Detailed guidance: [Trace the receiving interpreter](injection-analysis.md#trace-the-receiving-interpreter).

### Calibrate observations

Detailed guidance: [Calibrate observations](injection-analysis.md#calibrate-observations).

## Datastore construction

Detailed guidance: [Datastore construction](injection-query-interpreters.md#datastore-construction).

### SQL values and structure

Detailed guidance: [SQL values and structure](injection-query-interpreters.md#sql-values-and-structure).

### Stored values and delegated database code

Detailed guidance: [Stored values and delegated database code](injection-query-interpreters.md#stored-values-and-delegated-database-code).

### Procedure selection and semantic identity

Detailed guidance: [Procedure selection and semantic identity](injection-query-interpreters.md#procedure-selection-and-semantic-identity).

### Results, schema, and application decisions

Detailed guidance: [Results, schema, and application decisions](injection-query-interpreters.md#results-schema-and-application-decisions).

### Distinct observation channels

Detailed guidance: [Distinct observation channels](injection-query-interpreters.md#distinct-observation-channels).

## Other query interpreters

Detailed guidance: [Other query interpreters](injection-query-interpreters.md#other-query-interpreters).

### NoSQL query objects and executable predicates

Detailed guidance: [NoSQL query objects and executable predicates](injection-query-interpreters.md#nosql-query-objects-and-executable-predicates).

### XPath predicates and tree scope

Detailed guidance: [XPath predicates and tree scope](injection-query-interpreters.md#xpath-predicates-and-tree-scope).

### LDAP filters and distinguished names

Detailed guidance: [LDAP filters and distinguished names](injection-query-interpreters.md#ldap-filters-and-distinguished-names).

## Processes, evaluators, and formatters

Detailed guidance: [Processes, evaluators, and formatters](injection-execution-and-xml.md#processes-evaluators-and-formatters).

### Shells, executable selection, and arguments

Detailed guidance: [Shells, executable selection, and arguments](injection-execution-and-xml.md#shells-executable-selection-and-arguments).

### Source evaluation, callable selection, and templates

Detailed guidance: [Source evaluation, callable selection, and templates](injection-execution-and-xml.md#source-evaluation-callable-selection-and-templates).

### Format programs and logging

Detailed guidance: [Format programs and logging](injection-execution-and-xml.md#format-programs-and-logging).

## XML structure and resource resolution

Detailed guidance: [XML structure and resource resolution](injection-execution-and-xml.md#xml-structure-and-resource-resolution).

### Serialized structure and downstream decisions

Detailed guidance: [Serialized structure and downstream decisions](injection-execution-and-xml.md#serialized-structure-and-downstream-decisions).

### Entities and secondary resource loads

Detailed guidance: [Entities and secondary resource loads](injection-execution-and-xml.md#entities-and-secondary-resource-loads).

## Reconstructed requests and protocol framing

Detailed guidance: [Reconstructed requests and protocol framing](injection-protocol-construction.md#reconstructed-requests-and-protocol-framing).

### Parameter and URL reconstruction

Detailed guidance: [Parameter and URL reconstruction](injection-protocol-construction.md#parameter-and-url-reconstruction).

#### Generated links and action meaning

Detailed guidance: [Generated links and action meaning](injection-protocol-construction.md#generated-links-and-action-meaning).

### Interprotocol consumers

Detailed guidance: [Interprotocol consumers](injection-protocol-construction.md#interprotocol-consumers).

### HTTP headers, splitting, and caches

Detailed guidance: [HTTP headers, splitting, and caches](injection-protocol-construction.md#http-headers-splitting-and-caches).

### Mail headers, envelopes, and SMTP state

Detailed guidance: [Mail headers, envelopes, and SMTP state](injection-protocol-construction.md#mail-headers-envelopes-and-smtp-state).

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

Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), supplies historical investigative framing. Its old APIs, product prevalence, vulnerable-package examples, and platform defaults are not current deployment evidence. Use the actual maintained implementation's documentation; primary guidance still does not establish target reachability or effects.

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
