# Injection Analysis and Evidence

Companion detail for [Injection Prevention](injection.md). The canonical overview retains stable anchors for these sections.

## Trace the receiving interpreter

Identify the actual consumer, its construction API, grammar position, transformations, effective identity, and available capabilities. A search-order parameter suggests structural selection, not necessarily SQL; an expired-content flag raises an authorization question only against an established visibility policy. Feature names, framework names, a database's presence, and the front-end operating system are clues, not findings about a downstream component.

Include parameter **names and values**, route captures, bodies, cookies, headers, integration data, derived values, and persisted/session-held input. Follow the workflow through completion, asynchronous jobs, administrative processing, and synchronization. An intermediate response may precede the only write or interpreter invocation. A front end can safely accept a value that an independently privileged back end later treats as syntax.

Track original bytes, decoding, escaping, normalization, truncation, serialization, and final parsing separately. An escape character can change the meaning of an escape added by the application; later unescaping or truncation can invalidate an earlier transformation. Double escaping can corrupt data without providing safety at the final sink. Do not transfer a shell-escaping rule into JavaScript, XML, SQL, or a header, or revive automatic quote-escaping schemes as a universal defense. [Input validation](input-validation.md) owns representation and ambiguity policy; [XSS](xss.md) owns browser output contexts.

### Calibrate observations

Within explicit authorization, establish that the input influences the relevant operation before interpreting a difference. Compare ordinary valid values, a context-invalid value, and a meaning-preserving or known-opposite comparison appropriate to the suspected parser. Hold identity, tenant, workflow state, and other request fields comparable. Inspect the receiving construction or a safely captured parsed result where possible; a successful comparison need not require disclosure of real data.

A lone quote error, wildcard expansion, arithmetic-looking result, HTTP 500, or changed response length is weak evidence. The input may be ignored, a script may fail before a query runs, a browser parser may fail after it, or an unrelated validator may implement similar behavior. A decoded-looking token in an error suggests transformation but does not identify a particular filter. Connection failures can cascade from one failed connection; a diagnostic flag indicating password use does not disclose a password.

Use maintained clients for ordinary comparisons and state exactly what measurements count: wire octets, decoded characters, decompressed content, or rendered output. An incorrect body length, implicit character encoding, omitted line endings, incomplete read, retry, or redirect can manufacture an apparent delay or anomaly. HTTP/1.1 length-based framing counts octets, not string characters; other protocol versions require their own framing evidence.
