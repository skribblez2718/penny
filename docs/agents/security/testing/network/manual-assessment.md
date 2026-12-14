# Manual network-service assessment

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** Family-operation rows are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Purpose and safety boundary

Use this authorized procedure for network-service admission, identity, post-authentication authority, protocol state, or segmentation. Compose it with the [shared method](../method/method.md), [manual procedure contract](../method/manual-procedure.md), [network evidence contract](experiment-contract.md), applicable family page, and [interaction and handoff procedures](manual-interaction-and-handoff.md). It is not permission to interact.

Inventory is **passive first**: inspect approved architecture, configuration, ownership, resolver state, existing flows, logs, and captures before creating traffic. Discovery never expands scope. No broad scan, live credential, capture/replay, third-party destination, destructive mutation, persistence, availability experiment, or production parser stress. Without isolation, baseline, observer, or recovery, record `blocked/not-run`.

## Packet header and invariant

Before interaction record:

- case IDs, authorization reference, targets, sources/destinations, families, protocols, identities/data, window, and operations;
- effect classes; engagement rate/duration/concurrency/effect/destination limits; exclusions, stop trigger, recovery owner;
- environment, build/config, role, route/hops, date, observers/health, and evidence location;
- fixture owner/isolation, synthetic principals/objects, pre-state, reset/delayed-work check, retention/redaction;
- property/decision, boundary, hypotheses, benign alternative, measurement failures, baseline/control, oracle, claim limit, and gaps.

The invariant is:

> Only the intended source and authenticated identity may reach the selected handler; the service must bind that identity to the intended peer and transport, authorize each operation and object at the authoritative boundary, execute with no greater effective authority, and produce only the declared effect on the declared endpoint.

Transport, authentication, accepted identity, authorization, execution, commitment, and downstream effect are separate decisions.

## Passive-first inventory and coverage state

Create one row per service/route/address-family/handler; do not merge by port or label.

| Field               | Record                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Identity/provenance | Stable row ID; source artifact/log/capture; collection time and clock basis                    |
| Candidate endpoint  | Name, address, family, port/channel, transport, interface/zone, expected role                  |
| Implementation      | Process/socket owner, package/build, container/VM/device, selected handler, effective config   |
| Intended policy     | Allowed sources/peers, authentication, principal mapping, operations/objects                   |
| Route               | Resolver answer, proxy/load balancer/NAT/tunnel hops, backend, enforcement point               |
| Observers           | Source, enforcement, receiver, authorizer, executor, state store, consumer; health/blind spots |
| Coverage/limits     | State, discovery gaps, stale inputs, unobserved routes/families, exclusions, next check        |

- **Candidate:** inventory, configuration, listener, banner, schema, or discovery indicates a possible service. It is not confirmed reachability or coverage.
- **Observed:** existing traffic was passively seen at a named healthy observation point. Record source, destination, direction, time, interpretation, and capture limits. Observation does not prove handler selection or permission.
- **Exercised:** an authorized interaction reached the intended decision with interpretable receiver evidence. Append `exercised-no-violation`, `violation`, or `inconclusive` under the [coverage ledger](../../assurance/acceptance/coverage-and-freshness.md). Timeout, failed prerequisite, and unhealthy observer are not exercised coverage.

Reconcile against known deployment state. Banner, listener, packet, and one backend/family prove neither implementation identity, reachability, application acceptance, nor other variants.

## Healthy admission baseline

Before a changed case, establish a synthetic allowed principal and harmless operation baseline.

1. Confirm source, destination, route, endpoint, build/configuration, protocol role, and pre-state independently.
2. Prove observer health with a known visible event and, if possible, a known-unobserved control; record loss, filtering, sampling, clock skew, and backend ambiguity.
3. From the approved source, complete the valid protocol transition with a disposable synthetic identity supplied outside the evidence record.
4. Correlate emitted representation, receiver/parser, transport peer decision, authentication, accepted identity, authorization, executor identity, and independent effect.
5. Verify the expected harmless state, remove it, and prove restoration.
6. Freeze non-tested dimensions. For admission compare valid allowed, absent/invalid, and authenticated-but-denied principals with the same valid protocol state and object. Do not induce lockout.

Stop as inconclusive or blocked if the baseline fails or backend, identity, route, oracle, or observer becomes ambiguous.

## Decision and evidence matrix

| Decision                      | Fixed comparison                                                                          | Required evidence                                                                 | Claim ceiling                        |
| ----------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------ |
| Reachability/handler          | Same source, route, family and state; endpoint versus known-unobserved control            | Exact emitted representation, receiver trace, socket/process/handler identity     | Interaction reached named handler    |
| Transport identity/protection | Same operation/identity; intended peer versus owned wrong-identity/refused-policy fixture | Negotiation, peer-policy decision, hostname/SNI/service binding, selected backend | Named transport decision             |
| Authentication                | Same route/object/operation; allowed, absent/invalid, accepted-but-denied principals      | Mechanism, verifier decision, session, lockout/rate-policy context                | Authentication outcome for mechanism |
| Accepted identity             | Same authenticated case; inspect mapping/delegation                                       | Authoritative principal, tenant/account mapping, session identity                 | Service accepted named principal     |
| Post-auth authority           | Same session/object; permitted versus denied operation/role                               | Policy inputs, authoritative allow/deny, dispatcher, object/tenant scope          | Named operation authorization        |
| Effective authority           | Same harmless authorized operation                                                        | Executor UID/role/capabilities/service account or delegated capability            | Effect ran with observed authority   |
| Committed/downstream effect   | Baseline, changed case, benign control                                                    | Independent store/device/consumer pre/post-state, correlation and audit           | Named reversible fixture effect      |

Handshake, login, status, queue ID, acknowledgement, or forwarding cannot prove a later decision.

## Per-family operation matrices

These are safe operation classes/oracles, not command catalogs; use the linked family decision.

### Data, file, runtime, and processing

| Family owner                                       | Healthy synthetic operation                                 | Boundary comparison                                                         | Authority/effect oracle                                           |
| -------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [Databases, caches, search](databases.md)          | Read one fixture record                                     | Reader versus writer/admin; own versus denied object                        | Effective role, row/field policy, committed state                 |
| [Broker and processing](brokers-and-processing.md) | Publish/consume one non-retained marker where allowed       | Topic/queue/tenant and producer/consumer role                               | ACL, accepted principal, delivery and retained/queued state       |
| [Unix/file/remote](unix-daemons.md)                | Read one fixture file or harmless session property          | Export/share/path/account and read/write boundary                           | Export/filesystem policy, UID/GID, file/session state             |
| [Windows services](windows-services.md)            | Read one fixture share/object or benign management property | Guest/allowed/accepted-but-denied; share versus procedure/filesystem policy | Accepted principal, channel policy, ACL/procedure decision, state |
| [Web runtimes](web-runtimes.md)                    | Request one fixture handler or benign state                 | Public/management handler, tenant/object, loader/action role                | Selected build/handler, authorizer, worker and store state        |

### Control, edge, platform, wireless, and industrial

| Family owner                                           | Healthy synthetic operation                                    | Boundary comparison                                                      | Authority/effect oracle                                             |
| ------------------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| [Network control/discovery](network-control.md)        | Resolve one owned test name or observe approved configuration  | Cache/authority, allowed/denied segment, legitimate/owned alternate peer | Selected responder, installed route/resolver state, delivery        |
| [Edge, mail, media](edge-and-media.md)                 | Deliver one synthetic message or fetch one fixture description | Relay/recipient/allocation/media destination and role                    | Accepted identity, queue/mailbox/allocation, destination receipt    |
| [Platforms/appliances](platforms-and-appliances.md)    | Read one benign management property                            | Reader/operator/admin, direct/proxy, tenant/site/object                  | Control policy, delegated capability, worker and config state       |
| [Wireless](wireless.md)                                | Use an owned peer and isolated provisioning fixture            | Intended/owned alternate peer, enrollment, permitted/denied forwarding   | Both-end association/authentication, installed policy and receipt   |
| [Industrial protocols](../hardware-ot/ot-protocols.md) | Read uncoupled simulator metadata                              | Role/object/function against denied simulator object                     | Simulator authorizer/state; no actuator, process or safety coupling |

For discovery/artifact-only work use [recon](recon.md); active validation needs separate authorization. Clean up sessions, records, queues, retained state, files, routes, registrations, caches, and delayed work created by the operation.

Continue with [manual network interaction and handoff](manual-interaction-and-handoff.md) for closed-topology interaction, packet correlation, protocol overlays, cleanup, and retest.
