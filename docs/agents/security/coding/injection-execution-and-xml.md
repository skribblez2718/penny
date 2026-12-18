# Injection in Processes, Evaluators, Formatters, and XML

Companion detail for [Injection Prevention](injection.md). The canonical overview retains stable anchors for these sections.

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
