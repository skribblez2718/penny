# Assessing query structure and downstream authority

Read [the method](../method/method.md). Designs below are not findings, payloads, authorization or product guarantees. Verify version-sensitive behavior through primary documentation or controlled observation.

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants. Local N/V means null/violation; hypotheses must be fixed before execution.

## SQL grammar and binding

- **Goal/decision:** Test value, identifier, AST and raw-fragment influence at the final database parser, not the edge signature.
- **N/V:** N: input cannot introduce unauthorized structure. V: one fixture input causes a declared forbidden predicate, projection or statement-sequence change. Intentionally permitted expression structure is not a violation.
- **Benign/error:** A query DSL may intentionally accept expressions; familiar errors or reflection can falsely imply SQL control.
- **Setup/control/oracle:** Pin dialect (including Jet/ACE), driver, input shape and binder/emulated placeholders. Compare literal/inert/grammar-change cases; independently capture executed SQL.
- **Outcomes/limits:** Parsed change supports control, not login/host execution. Check batching and nested evaluation at the actual API; engine support is insufficient. Preserve encoding/checker/binder lineage. For generated scripts, observe the command-line client; a direct driver does not exercise its parser.
- **Class/stop/cleanup:** Inspect first; owned read fixture only after later write sinks are known. Stop before unknown mutations; remove query artifacts.
- **PoC:** Keep bytes, substitution, statements, parse and output mapping; list untested dialects/paths.

## Result and blind query oracles

- **Goal/decision:** Test projection, errors, Boolean/cost branches, serialization and metadata/history for disclosure of protected synthetic facts.
- **N/V:** N: forbidden labels do not affect observations. V: independently known classes cause a result, diagnostic or branch distinction.
- **Benign/error:** Public metadata/search may be intended; truncation, empty tables, challenges, cache drift and plan noise can misclassify results.
- **Setup/control/oracle:** Use small known data, existing/empty/missing/denied objects and unique row keys. Compare true/false/inert controls with database traces; calibrate ordering, collation, tokenization, stopwords and index freshness. Check directory ID representations against known records.
- **Outcomes/limits:** Claim only the observed fact/channel. Unordered aggregates do not identify row N; object IDs are not contents; own-session history is not cross-role access. Timing is not execution/identity.
- **Class/stop/cleanup:** Start with traces; bounded fixture reads only. No extraction loops, bulk exports or heavy queries; restore indexes/history/cache fixtures.
- **PoC:** Keep raw response/error, output lineage, row IDs, truth labels and matched timing conditions; record missing functions/truncated cases.

## Authentication and identity binding

- **Goal/decision:** Separate row selection, credential verification and principal binding, including raw digests and attacker-influenced verifier references.
- **N/V:** N: invalid fixture credentials fail with policy-bound identity. V: structure/reference influence authenticates an unintended owned principal.
- **Benign/error:** Alternate authentication/aliases may be valid; stale sessions, first-row assumptions or mixed-language tests may misattribute success.
- **Setup/control/oracle:** Use fresh sessions and known valid/invalid credentials. Trace actual interpreter, query and verifier inputs; independently check principal/action. Compare encoding, ordering, truncation, collation and uniqueness with committed account IDs.
- **Outcomes/limits:** A row/redirect is not login. Identity collisions require lifecycle/committed-state proof, not an inference of takeover of untested accounts.
- **Class/stop/cleanup:** Inspect gates first; approved synthetic lifecycle only. No credential lists or real hashes/tokens; restore accounts/sessions/notifications.
- **PoC:** Keep digest representation, verifier decision, selected row, pre/post account IDs and independent principal/action evidence.

## Mutation and delayed query consumers

- **Goal/decision:** Test insert/upsert scope and whether intermediate results/stored values become syntax at a later query or worker.
- **N/V:** N: only intended rows/fields change; later values stay literal. V: a fixture intermediate changes later structure or committed scope.
- **Benign/error:** Duplicate handling/trusted fragments may be intended; triggers, wrong record IDs, retries and rollback obscure effects.
- **Setup/control/oracle:** Trace store/retrieve/redirect/job/query chronology with unique record IDs. Compare inert stored value and one change; independently snapshot the whole small fixture and emitted statements.
- **Outcomes/limits:** Storage is not sink reachability. Read-like routes may reach writes; counts alone do not establish scope or reversibility.
- **Class/stop/cleanup:** Inspect later sinks first; mutation needs a disposable clone. Stop before broad predicates; restore database plus external effects.
- **PoC:** Keep per-attempt consumer/trigger identity, committed pre/post rows and job/file/message audit; list untested consumers.

## Graph and entity query languages

- **Goal/decision:** Separate Cypher pipelines/procedures from HQL/JPQL entity resolution and SQL translation; identify each interpreter.
- **N/V:** N: literals and grants preserve visibility. V: fixture structure, mapped property or procedure crosses policy.
- **Benign/error:** Graph expressions/public mappings may be valid; zero rows, absent procedures or unsupported SQL syntax can hide reachability.
- **Setup/control/oracle:** Pin language/build, mappings, dialect and grants. Compare positive/zero-row graphs or allowed/forbidden entity fields; independently observe canaries, entity parse and generated SQL parse.
- **Outcomes/limits:** SQL syntax is not universal. Procedure presence is not permission; preserve row flow, lexer agreement and external-loading distinctions.
- **Class/stop/cleanup:** Inspect first; small owned graphs/entities and benign callbacks only. Remove relations and delayed loads.
- **PoC:** Keep query, row-flow, resolved entity/property, grants, translation and distinct result/error/network observations.

## NoSQL selectors and search syntax

- **Goal/decision:** Separate scalar/operator binding, nested/duplicate constraints, aggregation joins, database scripting and search translation.
- **Select by consumer:** For a document selector vary one scalar/operator shape and observe selected fixture IDs. For an aggregation pipeline vary one join scope and read independently labeled related records. For enabled scripting compare inert/approved expressions and a declared forbidden callback using a disposable evaluator trace. For search translation vary one field/operator and capture emitted query plus matched fixture IDs. Script-disabled or unreached branches stay untested.
- **N/V:** N: literal semantics and scope survive. V: shape, field syntax or script exposes a forbidden fixture collection/field.
- **Benign/error:** Filter APIs may allow operators; unparsed brackets, disabled scripting or a find-only route can invalidate the case.
- **Setup/control/oracle:** Pin database/wrapper, parser, script settings, index and pipeline. Compare scalar baseline, inert object and one operator/field change; independently observe selector/pipeline, evaluator and labeled records.
- **Outcomes/limits:** Regex/comparison/error/timing oracles need known canaries. Database JavaScript is not host execution; library dispatch needs exact dependency and benign call evidence.
- **Class/stop/cleanup:** Inspect first; owned reads, disposable instrumented host checks only. No recovery loops; restore collections/indexes/callbacks.
- **PoC:** Retain wire shape, recursive constraints, pipeline, dispatch and output provenance; list untested query APIs.

## ORM and RSQL authority

- **Goal/decision:** Test selectors, relations/cycles, projection/include, option merges and SQL translation against object/tenant/field policy.
- **N/V:** N: mandatory scope and private fields hold. V: a selector/option reveals a forbidden fixture fact or applies another principal’s authority.
- **Benign/error:** Public relations/privileged projections may be valid; pagination, stale tokens, ignored operators and UI permissions mislead.
- **Setup/control/oracle:** Use a small labeled graph and owner/non-owner controls. Vary field segments, nested operators, unknown options, aliases, JSON paths/custom functions; independently observe options/AST/joins/SQL, field lineage and a harmless protected action.
- **Outcomes/limits:** Counts/collation are not exact recovery. Root checks may miss related nodes; raw analytics/mutation SQL and indirect methods need separate sink evidence.
- **Class/stop/cleanup:** Inspect first; owned reads, disposable method tests only. No cost amplification/broad live writes; restore graph/authority state.
- **PoC:** Keep full resolved path, expected field policy, query and independent action/result; record search/collation/indirect-call limits.

## LDAP filters and search-bind gates

- **Goal/decision:** Separate directory filter/decoding, entry search, password bind, group entitlement and provisioning failure accounting.
- **N/V:** N: assertions and every required gate/counter hold. V: input changes entry/gate or bypasses synthetic failure accounting.
- **Benign/error:** Wildcards/disabled local lockout may be intended; malformed filters, wrong backend or jitter may mimic results.
- **Setup/control/oracle:** Pin directory/client configuration. Compare known entries/attributes, valid/invalid binds and absent/present local accounts; observe decode values, filter/bind logs, external/local counters and independent entitlement.
- **Outcomes/limits:** Search is not authentication; group bypass differs from password bypass. Error/extra-bind timing needs known labels, not extraction loops.
- **Class/stop/cleanup:** Inspect first; bounded fixture binds with accepted lockout effects. No password search; restore provisioning/counters/sessions.
- **PoC:** Keep exact entry, filter, each gate, effective principal and correlated attempts; list untested decode paths.

## Database file and artifact boundaries

- **Goal/decision:** Separate function/overload grants, object ACLs, client/server reader, path authorizers and OS file permissions.
- **N/V:** N: forbidden fixtures stay inaccessible and restoration promises hold. V: unauthorized synthetic access or residual artifact occurs.
- **Benign/error:** Imports/sparse files may be intended; wrong reader/path, stale tails and byte-sum versus logical-length confusion mislead.
- **Setup/control/oracle:** Pin import mode/reader; distinguish cloud storage from OS remote paths. Compare owned existing/missing/denied files and inert objects; independently verify hashes, lengths, offsets/sparse regions, ACLs and filesystem audit.
- **Outcomes/limits:** SELECT may have side effects. File/attachment creation is not execution; rollback need not remove files. A superuser flag is not a full privilege inventory.
- **Class/stop/cleanup:** Inspect first; writes/retries require disposable storage. No executable/configuration replacement; remove owned objects/files and verify restoration.
- **PoC:** Keep resolved paths, reader process, grants, content lineage and database/filesystem pre/post state including rollback/retry.

## Database network and delegated identity

- **Goal/decision:** Separate resolution, connection, authentication, request shape and canary transfer; distinguish package/wrapper and destination grants.
- **N/V:** N: forbidden endpoints/identities fail. V: an independent observer sees a forbidden stage or harmless delegated operation.
- **Benign/error:** Federation/shares may be intended; DNS caches, timeouts, wallet errors and direct-tool success can misrepresent the web path.
- **Setup/control/oracle:** Pin web/wrapper roles, invoker/definer context, grants, ACL precedence and TLS/redirect policy. Compare allowed/closed/denied lab endpoints; independently trace receiver, matching authentication rule, service audit and final principal.
- **Outcomes/limits:** DNS is not connection/authentication/transfer. Distinguish socket and loopback TCP rules; credential names are not secrets. Resource/stored identity needs a synthetic cloud action.
- **Class/stop/cleanup:** Inspect first; closed-lab authentication/reconnection only. No sweeps, password search or credential capture; restore sessions/jobs/endpoints.
- **PoC:** Keep stage traces, method/header/redirect lineage, service identity, fixed-failure accounting and web-to-wrapper provenance.

## Database runtimes and native loading

- **Goal/decision:** Separate registration, placement, language/schema/function grants, loader paths, trust configuration and OS authority.
- **N/V:** N: application role cannot invoke forbidden capabilities/weaken policy. V: a benign initializer/handler/function exceeds policy.
- **Benign/error:** Administrative extensions may be intended; ABI mismatch, labels/markers or late SQL errors can hide actual effects.
- **Setup/control/oracle:** Pin build/ABI, canonical/writable paths, handler and effective role. In a disposable instrumented clone compare permitted/forbidden benign modules/functions; independently observe initialization before SQL failure and host identity.
- **Outcomes/limits:** Compatibility is not confinement; initialization may precede SQL success. Trust labels do not qualify custom handlers. File/process/network claims need separate effects.
- **Class/stop/cleanup:** Production inspection only; loading/policy mutation needs an authorized clone. No shells/live trust changes; remove owned objects/modules and rebuild.
- **PoC:** Keep gates/grants, module/handler identity, initialization chronology, harmless effect and recovery; do not transfer administrator results to the application.

## Automation and second-order evidence

- **Goal/decision:** Test serialized placement, workflow validity, classifier truth and freshness rather than scan completion.
- **N/V:** N: cases preserve prerequisites and match fixture truth. V: placement/transforms/hooks/redirects/stale state explain the label.
- **Benign/error:** Signing/normalization or offline analysis may be intended; hidden defaults, cached results and length thresholds can fabricate confidence.
- **Setup/control/oracle:** Pin tool/build/actions. Compare original/emitted requests and positive/negative/inert fixtures with independent query/effect traces. Track trigger record, redirects/method, signing/session refresh, transport and hooks; manually replay one minimized case.
- **Outcomes/limits:** Separate fresh/resumed/offline evidence. Recovery success does not validate final bytes; broad post-detection configuration is a risk, not an observed exploit.
- **Class/stop/cleanup:** Inspect actions first; bounded owned runs only. Stop on scope/state drift; no unapproved data/host actions. Clean tool/fixture/delayed state.
- **PoC:** Keep dates/artifact IDs, actual cases, raw responses, action/classification logs and independent replay; record sampled dimensions and omitted combinations.
