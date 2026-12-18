# Assessing access and workflow authority

Apply the [shared method](../method/method.md); these experiment designs are not findings or test authority. Generic command-injection/webhook procedures remain separate.

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants.

<a id="route-authority"></a>

## Route identity and ingress authority

**Property/decision.** Equivalent protected operations must reach the same authority decision. Locate the effective method/override, proxy trust gate, canonical router, parameter resolver and actual byte-serving layer, including static files and hidden SOAP/business-process handlers.

**Hypotheses.** Null: equivalent routes enforce policy. Violation: a representation or caller metadata selects forbidden authority. Benign: an intentionally public route. Measurement failure: a generic/edge error is mistaken for the backend resource.

**Evidence.** With two owned principals and known objects, compare permitted, forbidden and nonexistent targets. Change one representation or declared parser interaction; preserve raw input and trace each hop, protocol translation and consumed identifier. Include direct origin, alternate host/IP and transport only when separately in scope; caller proxy/internal markers are not trusted identity. Observe backend selection and authoritative object read-back.

**Boundary/claim.** Inspect first, then authorized synthetic reads. Stop on unknown resources/writes; remove fixtures. Claim only the observed ingress/representation, not all routes or a historical bypass.

<a id="object-field-authority"></a>

## Object, relationship and field authority

**Property/decision.** Object selection, caller identity and writable/queryable fields are separate authorities. The object resolver, relationship validator, query planner and model binder must authorize the complete operation, including recovery-code generation/retrieval and credential/recovery-data writes.

**Hypotheses.** Null: ownership/identifier knowledge grants no extra field or relationship rights. Violation: forbidden read, search influence or write commits. Benign: explicit sharing. Measurement failure: echo/type errors or stale search data mistaken for persistence.

**Evidence.** Establish a principal/tenant/object/field matrix and valid create/edit/partial-update/GraphQL baselines. Compare known non-owner operations and composite relationships; vary identifier locations, owner components, casing and nesting without enumerating strangers. Test hidden-field query influence using independently labeled fixtures, not output redaction alone. Trace backend-only fields to file/interpreter/egress workers using inert markers and separately authorized sinks.

**Boundary/claim.** Inspect binding first, then one reversible fixture write. Stop before broad or real financial effects; restore fields/indexes. Claim read-back/audit-proven authority, not persistence or execution from echo/markers.

<a id="context-isolation"></a>

## Workflow, batch and worker context isolation

**Property/decision.** Each workflow, subcall and request must obtain its own scoped authority. Decision points differ: session workflow flags, batch dependency/context stores, and recycled worker-local identity initialization/cleanup.

**Hypotheses.** Null: prior work cannot seed later authority. Violation: a later operation inherits identity, assurance or unreadable data. Benign: explicit delegation. Measurement failure: hidden credential reuse or unconfirmed worker affinity.

**Evidence.** Use two synthetic identities and known permitted/forbidden operations. Compare isolated calls, ordered subcalls and separate requests with independently traced effective principal. Vary only prior workflow/object, batch order or confirmed worker reuse; include failure exits. For batch information flow, track a synthetic unreadable device-trust value through dependency substitution into an owned readable sink.

**Boundary/claim.** Inspect first, then bounded composition. For worker-reuse hypotheses, stop if worker affinity or identity is unknown; session-flag and batch-substitution comparisons instead require their own established identity, baseline, observation and containment. Clear context, sessions and sinks. Claim only the observed transfer: session flags, batch leakage and worker reuse require separate evidence.

<a id="current-authority"></a>

## Issued credentials versus current authority

**Property/decision.** Credential acceptance must follow documented current-authority policy. Inspect session validators, persistent/device-login resolvers, grant revocation, recovery/claim transitions and long-lived subscription checks rather than browser logout appearance.

**Hypotheses.** Null: retired credentials lose authority within policy. Violation: old capabilities survive or revive. Benign: documented grace. Measurement failure: automatic refresh replaces the observed artifact.

**Evidence.** Record synthetic issuance lineage, idle/absolute clocks and pre-change privileges. Compare a valid current credential, a deliberately retired credential and a fresh denied control after logout, password/reset, MFA activation or account claim as applicable. Preserve the exact artifact identity without publishing its value; observe resolved principal and a known protected result independently.

**Boundary/claim.** Inspect then exercise one owned credential. Stop on unknown grace policy; retire descendants/subscriptions. Claim that class/transition/time, not server revocation from cookie deletion or identity from issuance.

<a id="workflow-entitlement"></a>

## Business entitlement and reservation state

**Property/decision.** Flow admission, eligibility, reservation allocation/reaping and quote validation must enforce business entitlement across clients. Account count is not necessarily eligible-participant count; pricing must describe the current cart revision.

**Hypotheses.** Null: repetition respects entitlement and holds expire. Violation: extra rewards, persistent holds or stale quotes commit. Benign: intended repeat eligibility/reconciliation. Measurement failure: cached preview mistaken for committed inventory.

**Evidence.** Obtain the entitlement and release rules before testing. Compare an eligible fixture baseline and ineligible/expired control; change repetition, participant linkage, API client or one quote-dependent cart field. Correlate admission counters, reservation deadlines, cart revisions and independent committed inventory/value records.

**Boundary/claim.** Inspect before sandbox holds/rewards. Stop before production scarcity or external delivery; release holds, reverse rewards and reconcile expiry jobs. Small allocation evidence does not prove exhaustion.

<a id="payment-authority"></a>

## Payment authority and transaction binding

**Property/decision.** Merchant fulfillment must derive from the required trusted payment state. Decision points are checkout-capability resolution, integrity verification, event authentication/state consumption and the entitlement commit, not the browser success screen.

**Hypotheses.** Null: trusted state and transaction binding govern fulfillment. Violation: client control, portable capabilities or invalid events grant excess entitlement. Benign: approved credit. Measurement failure: wrong order/event correlation.

**Evidence.** Use a provider sandbox and disabled real fulfillment. Compare known paid/unpaid states and valid/invalid test-key integrity cases; change one consequential tuple field, lifecycle stage or event ordering. Inspect original event identity, merchant state, independent provider state and resulting synthetic entitlement. Record provider API/configuration/date rather than assuming universal event semantics. Include browser fields/cookies/responses, omitted/recomputed signatures, payment-link owner/order/lifetime, checkout owner/cart/amount/environment and event authenticity/order/idempotency.

**Boundary/claim.** Inspect before sandbox transitions. Stop if real money/goods/data or external fulfillment is implicated; retire links and reconcile events. Claim only proven payment transitions; generic webhook procedures remain separate.

<a id="value-conservation"></a>

## Numeric and monetary conservation

**Property/decision.** Numeric validators and ledger calculations must preserve authorized value across quantity, precision, rounding, currency conversion and refund transitions.

**Hypotheses.** Null: paired value remains compatible with policy. Violation: arithmetic/conversion/refund creates unauthorized value. Benign: contractual rounding/fees. Measurement failure: wrong units, period or posting delay.

**Evidence.** Identify actual numeric types, units, limits and exchange/refund rules. Compare ordinary sandbox values and boundary counterexamples; vary one arithmetic dimension, then declared conversion/refund interactions. Read paired synthetic balances and fulfillment records independently of totals displayed by the client.

**Boundary/claim.** Inspect/offline vectors before sandbox writes. Stop on real money or unresolved posting; reverse paired entries. Claim only that calculation/transition, not profitability or another provider.

<a id="atomic-transitions"></a>

## Atomic consumption, snapshots and idempotency

**Property/decision.** Check, issuance, consumption and commit must preserve one logical invariant across transactions, queues, routes and transports. Locate the entitlement transaction, snapshot boundary, identifier-delivery commit, account initialization and token-family/idempotency stores.

**Hypotheses.** Null: concurrent work preserves valid committed states. Violation: duplicate/excess/stale effects or token branches survive. Benign: intended reconciliation. Measurement failure: apparent overlap without shared contention.

**Evidence.** Begin with serial permitted and forbidden baselines and independently labeled state revisions. Compare an owner-approved bounded overlap, changing only ordering/overlap or a declared interaction. Trace arrival-to-worker timing, session locks, shards and backend choice; transport synchronization is not proof of contention. Include asynchronous/alternate endpoints and WebSocket handlers when they share the invariant. Independently count committed effects and artifact descendants. Cover single-use/numeric entitlements, finalize-versus-mutate snapshots, email/code delivery versus identity change, partial account/session creation, code/refresh descendants and same-key conflicting idempotency bodies.

Generation is distinct from redemption: use [concurrent secret generation](workflow-comparisons.md#concurrent-secret-generation) to test prediction/substitution and authority, not equality alone.

**Boundary/claim.** Inspect before owner-bounded fixture overlap. Stop on external duplication or lost containment; restore state, queues and token branches. Omit flooding recipes; claim the committed invariant failure, not universal raceability.

<a id="attempt-accounting"></a>

## Logical-operation budgets and lockout effects

**Property/decision.** Limiter keys and enforcement ordering must charge the protected logical operation and its declared aggregate dimensions. Notification cost, registration hashing, message delivery and lockout effects are independent from authentication success.

**Hypotheses.** Null: every logical attempt/effect is charged per policy. Violation: changed key/transport/lifecycle evades the declared budget. Benign: allowed burst/grace or per-source policy. Measurement failure: retries or connections counted instead of operations.

**Select by the deployed limiter.** First trace key construction: canonical parameters, asserted network/device identity and session renewal. Next locate charging: compare equivalent routes, methods, body types, batch aliases/wrappers and multiplexed operations at that point. Then trace lifecycle: resend, regeneration, decoys, windows and established streams. Finally inspect aggregation across configured accounts, owned sources and edge locations. Select only policy-relevant dimensions and declare interactions.

**Evidence.** Obtain configured dimensions, windows and allowed bursts. Compare a valid baseline and limited control using fixture counters and independent outcomes; change one key dimension or declared aggregate interaction. Owned distributed sources need separate authorization. Verify whether a blocked-looking response still evaluates/accepts a known correct synthetic secret. Observe legitimate-access and existence signals after fixture-only failures without guessing real credentials. Attribute each counter and effect to the selected key, charging point, lifecycle and aggregation boundary; response count alone is not accounting evidence.

**Boundary/claim.** Inspect counters before bounded synthetic work. Stop at owner limits or unexpected cost; drain queues, unlock fixtures and restore counters. No production stress/lockout campaign. Small evidence is not scale impact; absent global quotas need a global requirement.

<a id="challenge-decision"></a>

## Challenge enforcement and evaluation scope

**Property/decision.** Challenge enforcement belongs to the server operation, verifier, generator and serializer; a client challenge display is not its decision. Solver processing has a separate data/destination boundary.

**Hypotheses.** Null: required proofs are bound, secret and lifecycle-valid. Violation: omitted/replayed/transferred proof, exposed answers or measured solving defeats the claimed control. Benign: approved exemption. Measurement failure: stale solved state or unrepresentative set.

**Evidence.** Identify policy and expected threat model. Compare valid solved, unsolved and benign invalid fixture cases; vary one representation, context or lifecycle state and observe independent operation acceptance. Evaluate automation only on an owned labeled set with declared sampling and error rates. Inspect solver integration/data fields without transmitting them to a third party. Include omission/empty, method/type variations, client answer disclosure, replay and context transfer.

**Boundary/claim.** Inspect before bounded fixture decisions. No external solver transfer without separate data/destination approval. Stop on unexpected data/cost; retire proofs and erase sets. Claim measured enforcement/performance, not universal solver capability.

<a id="exposure-failure"></a>

## Independent exposure and fail-open paths

**Property/decision.** Actual credential configuration, published artifacts, lookup errors and failure paths must preserve access/disclosure policy. A stale public copy and an overload admission failure are distinct from route bypass.

**Hypotheses.** Null: credential/artifact/error/failure paths preserve policy. Violation: protected bytes, existence metadata or forbidden access emerge. Benign: public diagnostics. Measurement failure: historical cache, generic error or unrelated overload.

**Evidence.** Compare known public/private/nonexistent fixture objects and the active build/configuration. Inspect default/example credential activation and already available archived-copy provenance, without credential guessing or external archive collection. For fail-open hypotheses, inspect exceptional exits first; only an isolated fault-injection comparison with owner-accepted availability risk may observe independent access under failure.

**Boundary/claim.** No live stress or credential attack. Inspect first; isolated fault injection needs accepted availability risk. Stop on unexpected bytes/recovery loss; restore faults/copies. Claim observed exposure/fail-open only, not historical applicability.
