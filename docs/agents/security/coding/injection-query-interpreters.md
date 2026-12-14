# Injection in Query Interpreters

Companion detail for [Injection Prevention](injection.md). The canonical overview retains stable anchors for these sections.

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

| Channel                                | Discriminating evidence and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Direct, transformed, or delayed output | Correlate a harmless known value with a returned field, numeric conversion, selected document/resource, or later normal readback. Indirect resource mappings must be stable and unambiguous; encoding, character units, numeric range, hidden fields, and row consumption constrain interpretation.                                                                                                                                                                                                                 |
| Application Boolean branch             | Compare known-opposite conditions against a responsive baseline. Constant login failure is not an oracle; account existence, MFA, state, rate controls, and other predicates can mask or mimic the distinction.                                                                                                                                                                                                                                                                                                     |
| Conditional error                      | Distinguish a condition-linked error/no-error branch from ordinary result changes. Detailed errors need not be exposed. Evaluation, optimization, row existence, and exception handling can defeat the expected branch; do not assume universal short-circuit behavior.                                                                                                                                                                                                                                             |
| Data-bearing diagnostic                | Show correspondence between a harmless selected value and diagnostic content. A conversion error containing an operand differs from a parser-location hint. A deliberately thrown exception carrying output requires an additional callable/evaluator capability; it does not follow from a conversion error. Redaction and diagnostic limits can change visibility without repairing query construction.                                                                                                           |
| Timing                                 | Compare condition-correlated timing with benign controls and relevant baseline variation. Network latency, queues, retries, caches, contention, timeouts, and multiple query invocations confound attribution; one input may multiply a delay across sinks. Character-wise and bitwise predicates are different inference representations, not proof of equivalent cost or Unicode behavior. Check current units and function availability; do not use long waits or expensive computation as routine confirmation. |
| Out-of-band effect                     | Separate interpreter execution, connection initiation, allowed egress, and receiver collection. A subquery can execute while an outer login fails, and a batch can execute without returning its results. No callback may mean denied grants, disabled features, blocked egress, name-resolution failure, or a broken collector. Use only expressly approved controlled destinations and non-sensitive markers.                                                                                                     |
| File-backed or stored effect           | Correlate the write, approved location, content, and later reader or delivery/synchronization step. A changed argument or stored row does not prove that executable content was consumed or a message transmitted. File permissions and downstream interpretation remain independent requirements.                                                                                                                                                                                                                  |

Where an implementation exposes them, DNS lookups, HTTP requests, mail/TCP operations, remote-database connections, and network-backed file operations are distinct capabilities with different grants, routing, and collector prerequisites. None follows automatically from query control. A connection attempt, receiver acceptance, and returned data are different observations.

Error suppression can reduce disclosure but does not establish separation or remove every inference channel. A negative result covers only the exercised inputs, states, identities, reachable sinks, and observation channels. [Security verification](security-verification.md) owns evidence scope; [secure error handling](error-handling.md) owns safe external diagnostics.

## Other query interpreters

The NoSQL, XPath, and LDAP guidance is in [Other Query Interpreters](injection-other-query-interpreters.md).

### NoSQL query objects and executable predicates

See [NoSQL query objects and executable predicates](injection-other-query-interpreters.md#nosql-query-objects-and-executable-predicates).

### XPath predicates and tree scope

See [XPath predicates and tree scope](injection-other-query-interpreters.md#xpath-predicates-and-tree-scope).

### LDAP filters and distinguished names

See [LDAP filters and distinguished names](injection-other-query-interpreters.md#ldap-filters-and-distinguished-names).
