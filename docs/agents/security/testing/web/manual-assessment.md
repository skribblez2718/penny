# Manual web and HTTP API assessment packet

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/coverage/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The shell/Python loopback scaffold is an **inert executable fixture**; route examples are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Purpose and boundary

Turn an authorized web/API question into a reproducible manual experiment. Apply the [shared method](../method/method.md), [manual procedure](../method/manual-procedure.md), [evidence capture](../evidence/evidence-capture.md), and [coverage ledger](../../assurance/coverage/coverage-and-freshness.md); this packet grants no authority. Before requests, record sponsor, target, identities, data, destination, window, effect classes/limits, stop trigger, and recovery owner.

Prefer inspection/passive evidence. Examples are harmless fixture demonstrations, not universal APIs. They require explicit loopback synthetic fixtures and disposable credentials; never substitute production, shared, third-party, link-local, private-network, or metadata destinations. Stop on ambiguous scope, identity, baseline, observer, containment, or recovery.

## Discover invariant operations

Inventory decisions, not URL strings. State each invariant as:

> For **principal** in **prior state**, **operation** on **object/field/destination** through **route/representation** is allowed or denied by **authoritative component**, producing **committed outcome**.

Build rows from authorized source/router configuration, UI workflows, bundles, schemas/clients, proxy rules, logs, passive traffic, workers, and owner documentation. Discovery never expands authorization. Record:

- operation/owner; effective host, route, method/remote operation, version, and intermediaries;
- input locations, content type, parser/normalization, and later consumer;
- principal, tenant, object, field/relationship, entitlement, and expected policy;
- valid workflow, session prerequisites, prior state, concurrency/idempotency key, delayed work, and cleanup;
- provenance, build/configuration, observer, and surface state.

Group routes only when policy, code/configuration, state behavior, and evidence meaning match; otherwise preserve role, tenant, object, field, parser, transport, backend, version, and workflow variants.

### Surface states

- `candidate`: discovered/generated lead; deployment and reachability are unproved.
- `observed`: passively seen at a named point; the decision was not deliberately exercised.
- `exercised`: emitted interaction reached the intended decision with interpretable receiver evidence.

After exercise use the coverage ledger's result states. A rejected prerequisite is not `exercised`; a candidate is not coverage.

## Discover schemas and alternate routes

Reconstruct conservatively with provenance. Validate OpenAPI/WSDL/WADL, GraphQL SDL/introspection, RPC descriptors, generated clients, forms, JavaScript calls, WebSocket subprotocols, and passive messages against one known-valid decode. Unresolved fields and disabled documented operations remain unresolved.

Consider only stack-supported, authorized alternatives:

- method, version, host, path alias, trailing/case/normalized path, gateway versus origin, and method override;
- query, form, JSON, XML, multipart, binary/text RPC, GraphQL, batch, WebSocket, subscription, and asynchronous worker entry;
- duplicate/case/escaped members, wrappers, optional/null/empty shapes, content-type fallback, and parser/reserializer order;
- direct object lookup versus search/node/relationship routes; single versus batch; synchronous versus queued or callback result.

A schema reference is only a candidate; transport success and equal HTTP status do not establish application authority. Record generated and emitted bytes after all transformations.

## Browser capability and SPA discovery

Discover actual available browser tools or installed automation through the agent's supported execution interface. Prefer an isolated authorized browser context; a shell plus a functioning browser runtime is browser access even without a tool named browser. Record attempted methods, actual version/profile, observation channels and failures. Do not use unrelated personal sessions, install integrations or change persistent host trust without applicable authority.

For SPAs and dynamic clients, follow normal rendered navigation and authorized authenticated workflows; observe resulting API calls, lazy routes, DOM consumers, storage, workers and asynchronous effects. An initial HTML shell, sparse metadata/schema endpoint or static crawl does not establish absent functionality or complete discovery. Separate invalid bootstrap/session/observer setup from a protected outcome.

If no browser works, continue best effort using available HTTP clients, public delivered assets, approved traces and authorized source. These can settle narrower server-side decisions but cannot alone establish browser execution, actual cross-origin/cookie behavior, interaction or worker persistence. Keep browser-dependent discovery and exercise gaps explicit and use [Needs human testing](../method/classification-and-proof.md#needs-human-testing) where needed. Do not convert absent browser observation into a negative result or a complete SPA coverage claim.

## Capture and replay safely

1. Capture a valid synthetic workflow and minimum headers/body. Record build, route, principal, object/state, representation, clock, tool/version, transformations, and correlation ID.
2. Preserve originals in the approved evidence store. Redact credentials, personal data, keys, and unrelated content; retain fixture labels for safe reacquisition.
3. Rebuild explicit fields. Disable automatic redirects/retries unless tested; verify encoding, duplicates, session continuity, and final emitted bytes.
4. Replay the unchanged baseline. Stop if receiver, authorizer, backend, or state differs.
5. Run benign control then changed case; vary one decision variable unless testing an interaction. Serialize stateful cases and reset pre-state.
6. Observe parser, decision, effective principal, response, independent state/effect, audit, and observer health separately.
7. Restore, rerun baseline, cancel work, and check delayed callbacks, caches, subscriptions, sessions, and artifacts.

Treat captures as untrusted; never privilege-render active evidence. Tools are replaceable, exact bytes/state/observers are not.

## Baseline, changed, and control patterns

- **Object/field:** owner-known permitted baseline; peer/forbidden reversible change; absent/denied control; policy plus state/audit oracle.
- **Parser:** canonical baseline; one duplicate/wrapper/type/encoding change; same syntax as inert text; bytes, parse, and consumed-value oracle.
- **Browser:** inert/permitted baseline; one fixture context change; marker as text-only control; final DOM/realm/effect oracle.
- **Egress/webhook:** registered loopback baseline; destination/resource change; unregistered receiver control; connect, receiver, and job oracle.
- **Concurrency:** serial allowed/denied baseline; bounded two-operation overlap; serialized control; committed revision/descendant oracle.

Alternate order when cache, warmup, or timing can confound. Response differences, reflection, connections, and acknowledgements do not prove parser control, browser execution, service authority, or committed mutation.

## Independent oracles and stop rules

Choose an oracle with a different failure mode: fixture policy, read-only state/audit view, receiver log, browser trace, queue inventory, or authorizer trace. Clients sharing a cache/parser are not independent. Prove observer health with known-visible and known-unobserved cases; unhealthy silence is inconclusive.

Stop on unexpected identity/data/destination, real or third-party content, unknown mutation, unplanned redirect/fetch, observer loss, cost drift, external delivery, or failed restoration. Stop at the earliest authorized capability stage that settles the property.

## Local synthetic fixture contract and worked examples

The complete guarded fixture contract and examples moved to [Web/API local fixture examples](manual-fixture-examples.md).

### Object and field authorization

See the [object and field example](manual-fixture-examples.md#object-and-field-authorization).

### Parser control without executable content

See the [parser-control example](manual-fixture-examples.md#parser-control-without-executable-content).

### Browser interpretation at the final consumer

See the [browser-consumer example](manual-fixture-examples.md#browser-interpretation-at-the-final-consumer).

### Egress and webhook destination binding

See the [egress and webhook example](manual-fixture-examples.md#egress-and-webhook-destination-binding).

### Bounded concurrency and atomic consumption

See the [bounded-concurrency example](manual-fixture-examples.md#bounded-concurrency-and-atomic-consumption).

## Evidence-to-claim matrix

| Evidence reached                         | Supported claim                            | Does not support                         |
| ---------------------------------------- | ------------------------------------------ | ---------------------------------------- |
| source/schema/route reference            | candidate surface                          | deployed or reachable operation          |
| emitted bytes plus receiver correlation  | named boundary reached                     | interpretation or authority              |
| parser snapshot plus consumed value      | named representation interpreted           | forbidden effect                         |
| policy input plus authoritative decision | decision for named principal/object/state  | committed outcome                        |
| final browser/worker/process trace       | harmless execution in named realm/identity | broader authority or impact              |
| independent state read-back              | named mutation committed or protected      | another route, tenant, or version        |
| receiver plus connect/job lineage        | attributed fixture egress                  | arbitrary destination/service access     |
| restored state plus healthy baseline     | recorded fixture restoration               | absence of delayed or unobserved effects |

Maximum claims remain bounded to exercised principals, objects, fields, states, routes, representations, builds, environments, and observers.

## Alias lookup

Resolve familiar family names through the authoritative [alias-to-owner map](overview.md#common-family-aliases-to-decision-owners), then return here for fixture execution and evidence handoff.

## Cleanup, report, remediation, and retest handoff

Restore applicable records, authority, subscriptions/sockets, queued/delayed work, caches/indexes, browser state/workers, files, observers, and evidence. Record pre-state, action, post-state, delayed-work check, healthy baseline, owner, and unrestored items.

Update coverage with provenance, surface/result state, evidence/oracle, maximum claim, untested variants, next check, and freshness trigger. Use the canonical [finding report](../../findings/finding-report.md) for report context, reproduction, applicable source-to-sink analysis, custody, and lifecycle status.

Hand remediation the violated invariant, authoritative component, root cause, routes/versions, prevention, containment, detection, response/revocation, compatibility, deployment proof, verification cases, and residual risk under [defensive remediation](../../remediation/defensive-remediation.md). Retest in a new bundle with corrected build/deployment proof; original baseline, violation, and benign control; root-cause-selected alternate routes/representations and delayed effects; independent state oracle; cleanup; and unresolved coverage. Classify the retest explicitly. Closure needs authorized deployed-route, regression, cleanup/revocation, and residual-risk decisions; status changes and scanner passes are insufficient.
