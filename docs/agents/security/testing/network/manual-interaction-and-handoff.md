# Manual network interaction and handoff

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** Segmentation, admission, and post-auth cases are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

Use this companion to continue the [manual network-service assessment](manual-assessment.md) after its passive inventory, healthy baseline, decision matrix, and safe family-operation selection. The assessment's purpose, safety boundary, packet header, and invariant continue to apply.

## Closed-topology safe interaction

Before segmentation, forwarding, relay, or tunnel work, draw a finite graph of owned endpoints/enforcement points. List allowed/denied directed edges, families, resolver paths, protocols, operations, and observers. Provide no public/default route or recursive discovery. Learned destinations remain out of scope.

1. Prove an allowed edge with one harmless application operation and source, enforcement, and receiver observations.
2. Hold application validity constant for the declared denied edge. Distinguish source refusal, routing failure, enforcement denial, receiver arrival, application rejection, and observer loss.
3. For a permitted tunnel/forwarded path, prove handshake, inner-packet delivery, application admission, and operation authority separately.
4. Stop on an unlisted destination, unexpected principal/data, degraded health, route leakage, physical coupling, or lost attribution. Do not follow the path.

**Harmless segmentation example:** An externally unrouted lab contains fixture-owned `client-a`, `client-b`, `gate-a`, `service-a`, and `observer-a`. Policy permits `client-a -> service-a` through `gate-a` for read-only `fixture-status` and denies the same `client-b` edge. Correlate source, gate, receiver, synthetic identity, and unchanged state. The denial needs gate evidence and no receiver event; the valid case proves observer health. Cover only those edges, route, family, state, operation, and time.

## Packet-to-endpoint correlation

Use a non-secret case ID/correlation marker. Preserve emitted/received originals and link derived decodes. Per hop record:

- observation point/interface, direction, timestamp/clock, filter, drops/loss, and instrumentation effects;
- addresses/ports, family, transport/session, protocol state, message ID, resolver answer/time;
- proxy/load-balancer/NAT/tunnel mapping, backend/handler, retries, redirects, reuse, and client repair;
- receiver/parser, accepted principal/session, authorization, executor, state change, downstream receipt, and audit.

Correlate on several attributes, not time alone; account for retransmission, multiplexing, pooling, translation, queues, and skew. Arrival is not acceptance/authorization; state may be stale. Redact payloads and reusable authentication material.

## Common protocol overlays

- **Protected transports:** record peer/service binding, trust source, protection, client proof, termination, and re-encryption. Encryption is not application authorization.
- **UDP/multicast/broadcast/discovery:** establish responder, direction, loss, and bounded response; never enumerate shared networks. Reply proves no later decision.
- **Proxy/NAT/load balancer/tunnel:** preserve original/translated peer, backend, metadata, inner/outer routes, and enforcement points.
- **Relayed/delegated authentication:** use disposable lab principals. Separate emission, recipient binding, acceptance, resulting identity, and operation; never capture/replay another party's credential.
- **Stateful/asynchronous:** pin prior state, resumption, retries, queues, retained messages, subscriptions, caches, transactions, and delayed consumers. Acknowledgement is not delivery.
- **Multiplexed/upgraded/dual-stack:** distinguish streams, protocol states, IPv4/IPv6, direct/proxied paths, and handlers. One variant covers no other.
- **Legacy plaintext:** prefer retained/configuration evidence; never send a reusable secret or infer exploitability from support.
- **Malformed input, OT, payment, hardware, privileged consumers:** require an instrumented disposable fixture and added effect authorization; otherwise remain passive.

## Harmless admission and post-auth examples

**Service admission:** In an isolated fixture, `service-a` exposes one read-only object. Compare `reader-allowed`, absent/invalid proof, and `reader-denied`, which authenticates but has no object grant. Keep route, state, object, and operation fixed. Record transport peer validation, verifier, accepted identity, authorization, response, and independent object audit; record no credential value. Expected outcomes are allowed read, failed authentication, and authenticated denial. Baseline failure is inconclusive.

**Post-auth authority:** A fixture broker has non-retained topic `fixture/status` and denied topic `fixture/admin`. A disposable reader may consume the status marker but may neither publish nor access admin. In one healthy session compare allowed consume, denied publish, and denied admin consume with fixed message content. Record ACL input, principal, decision, delivery observer, queue/retained state, and audit. Remove marker/session afterward. This establishes only those topic/operation decisions, not host or broker administration.

## Cleanup, interpretation, and remediation/retest handoff

Remove synthetic data, sessions, grants, routes, resolver/proxy changes, test keys, subscriptions, queues, caches, instrumentation, and observer changes. Inspect retries, jobs, callbacks, replication, consumers, and delayed delivery; rollback cannot retract external effects. Re-run the baseline and preserve restoration evidence; report incomplete restoration to its owner.

Classify each case as `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable` with reason. State signal, interpretation, alternatives, capability stage, demonstrated consequence, untested variants, and maximum claim. Retain the minimal [evidence bundle](../evidence/evidence-capture.md), never reusable credentials or unrelated packet content.

For a violation, link the packet/evidence to the [finding contract](../../findings/finding-report.md). Handoff:

1. violated invariant, decision/root weakness, routes/builds, and defensive owner;
2. authoritative prevention and separate least-privilege containment;
3. detection observer/correlation, health proof, redaction, alert owner;
4. sessions, credentials, grants, routes, queues, caches, records, and delayed state to retire/reconcile;
5. compatibility, deployment owner, corrected build/config, rollout/rollback, and proof on every claimed route;
6. original case, healthy baseline, benign denial, alternate route/representation, cleanup, and independent oracle;
7. residual gaps, unsupported variants, exception/expiry, reassessment trigger, retest owner, closure authority.

Follow [defensive remediation and retest](../../remediation/defensive-remediation.md). Edits, blocked packets, status changes, scanner results, and absent alerts are not closure. Retest the deployed correction with new evidence; preserve history and record revocation, cleanup, legitimate behavior, residual risk, and closure authority.
