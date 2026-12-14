# Injection in Other Query Interpreters

Companion detail for [Injection in Query Interpreters](injection-query-interpreters.md) and [Injection Prevention](injection.md).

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
