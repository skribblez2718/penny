# Browser runtime boundary experiments

Apply [the shared method](../method/method.md) and its per-property experiment/PoC record. These experiment designs are not findings or authority to execute. Use owned synthetic fixtures, predeclared controls/outcomes and independent effect traces. Record exact builds/configuration, identity, route, operator limits and recovery owner; retain reproduction, cleanup, delayed effects, redaction and untested variants. Missing baselines or observers mean blocked/inconclusive.

<a id="numeric-runtime"></a>

## Follow grammar, numeric and host transitions

**Decision.** Follow one parser/runtime boundary at a time. This anchor groups the following experiments; it does not give them a common oracle. Record build, module/strict mode and effective bindings. Null: values and capability selection preserve intended checks. A row's violation requires its own forbidden synthetic decision or traced benign invocation.

| Experiment                                                            | Valid baseline and changed variable                                                                        | Independent oracle                                                                                                | Benign explanation / measurement failure                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Numeric conversion and native/WASM sizes (supports parser conversion) | Known totals and safe near-boundary values; vary representation, width/sign or slice/allocation conversion | Compare independent arithmetic, parsed/coerced sizes and actual final byte ranges in an instrumented build        | Permitted rounding/pagination; wrong architecture, allocation failure or stale views    |
| Binding instantiation and exception ordering                          | Valid classic/module/strict fixture; change declaration/binding placement                                  | Trace binding identity before evaluation, argument effects before exceptions and catch-path state                 | Ordinary language semantics; invalid syntax or harness globals                          |
| Callbacks and host capabilities                                       | Known permitted callback; change only coercion/call form or supplied bridge                                | Actual callback/dispatch plus nonsensitive fixture-local effect and effective identity                            | Intended exposed helper; a harness-added privileged object is not production capability |
| Source reconstruction                                                 | Known owned artifact and corresponding source map; vary actual served artifact                             | Match fetched/executed hashes and independently seeded synthetic source field recovered from the matched artifact | Public debug source; stale maps or mismatched builds                                    |
| Client SQL/XPath selection (supports SQL/XML grammar owners)          | Known result set and authorized nodes/records; change one selector/representation                          | Independent fixture state and actual selected nodes/records; preserve emitted requests, cookie and database state | Intended query semantics; wrong database, parser or session                             |

For numeric representation agreement use [parser conversion](representation-parsers.md#coercion-normalization-and-identity); for source/evaluator authority use [template and expression](template-and-expression.md); database grammar belongs to [query structure](query-and-structure.md). This section supplies browser/runtime observation constraints, not competing grammar rules.

**Limits.** Inspect first; arithmetic/wrapper/native fixtures need separate disposable-lab approval. Regex/storage/memory hazards require isolated owner approval, never production stress. Stop on pressure, observer or containment loss; restore databases, files and hooks. Crash, corruption, invocation, sandbox escape and OS authority are distinct claims. Slicing, source disclosure and hidden globals alone prove neither execution nor impact.

## Runtime handoffs by actual decision

This page owns binding/exception ordering, callback dispatch and source correspondence; it does not own every question mentioning a wrapper or JavaScript. Grammar/encoding variants need the [final browser consumer](browser-execution.md#prove-interpretation-at-the-final-consumer) and its harmless execution oracle. Hidden-global discovery stays a callback/capability question until actual dispatch is proved.

- Import specifiers becoming server code: [source generation](template-and-expression.md#import-wrapper-source-generation), not source-map reconstruction.
- Wrappers invoking hidden decoders: [decoder reachability](object-reconstruction.md#establish-the-actual-reconstruction-path), not fetched/executed hash agreement.
- JSON construction adding members: [structured-member construction](representation-parsers.md#structured-members-and-parameter-collisions), not selected query rows.
- Client SQL and XPath grammar: [SQL binding](query-and-structure.md#sql-grammar-and-binding) and [XML/XPath selection](representation-parsers.md#xml-structure-and-xpath-selection); browser traces support the parser oracle.
- Native parser cost: [resource accounting](object-reconstruction.md#locate-cost-and-observer-limits-without-exhausting-systems) and [native boundaries](representation-parsers.md#object-reconstruction-and-native-defects); no production exhaustion.

## Bounded runtime resource accounting

**Decision and hypotheses.** Regex evaluation, storage and filesystem APIs must enforce their declared work/quota/lifetime policy. Null: excessive work is rejected before forbidden effect. Violation: a small approved fixture exceeds policy with independently attributed work or retained state. Normal finite computation and intended quota rejection are benign.

**Comparison and oracle.** Inspect actual limits, runtime/build, API and accounting first. In a separately authorized disposable runtime compare a small valid baseline, equal-size inert control and one bounded pattern/input-size or storage-operation change. Correlate operation identity, independent CPU/work/allocation or storage accounting, completion and pre/post-state. Warm engines, observer overhead, dirty storage and unrelated tasks can misattribute cost; errors or delay alone do not prove exhaustion.

**Limits.** No production stress or historical thresholds. Use actual owner budgets and recovery; stop at pressure, observer or containment loss. Terminate owned work, remove fixture entries/files and verify delayed effects and baseline. Claim measured stage/range only, not a universal denial-of-service or native defect.
