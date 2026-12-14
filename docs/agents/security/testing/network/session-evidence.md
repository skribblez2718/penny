# Evidence for decisions that cross a service boundary

Use these comparisons when a reply from one component is offered as evidence of
another component's decision. Work from authorized records, effective policy,
source review, benign synthetic histories or retained regression results. If
those sources cannot answer the question, mark the result unknown. Do not recreate
an outage, solicit credentials, or generate traffic to fill a missing observation.

## Bind identity proof to its recipient and purpose

Reconstruct the configured reference identity before interpreting the event:
principal, peer, service, scope, transaction and lifetime. Compare a known normal
binding against a recorded denial or synthetic history with one changed relation.
Use the receiver's decision record and an independent issuer, device or policy
record. An offer, intermediate proof or transport handshake is not final
acceptance. A first trusted hop is not proof for later hops. Keep method selection,
peer validation, inner data class, current credential status and issued rights
separate. Record these as redacted classes and outcomes, never as usable secrets.
An approved alias, overlapping renewal window or an unobserved hop can explain an
apparent mismatch. Confirm account mapping or actual service authority separately.

## Confirm installed state

Follow a declared policy through receipt, acceptance and use. Compare matching
initial states with a permitted counterpart and a denied or inapplicable case.
Read both controller and consumer records: a lease offer does not set resolver
state, and a route announcement does not install a next hop. Record the active
policy revision, device role and state epoch. A planned failover or propagation
delay can produce temporary disagreement. For address assignment or route
selection, use the [network control comparisons](network-control.md).

## Confirm delivery across the declared boundary

Name the source and receiving roles, address family, direction and plane at both
ends. Compare effective policy with the destination's record of delivery and a
known permitted path under the same policy. An assigned role, acknowledged
session change, or reachable gateway cannot prove delivery to another service.
One family or one direction does not establish parity. An expected shared
service or a collector missing the receiving leg can explain the apparent gap.
Claim only the delivered class or action attested at the destination; content
access and subsequent authorization need their own evidence.

## Verify lifetime and service recovery

Align the event, decision, and service-health clocks. Compare normal turnover with
a retained failure history for the same role, workload and build. Look for a
policy-relevant change to admitted work or effective state, then use independent
health, cleanup or recovery records. Account for maintenance, ordinary retries,
permission expiry, observation loss and stale role state. A restart alone does
not diagnose parser failure; elevated resource use alone does not establish a
missed service objective. Affected-build evidence establishes applicability only,
not a reproduced outage. Do not turn historical observations into a load threshold.

For a grant, credential, cached record or invite, compare the issued and retired
identities against the decision at the consuming service after cutoff. A deleted
local copy does not establish revocation elsewhere; a stale display does not
show continued use. Distinguish intended grace, continuing old sessions and
fresh acceptance. When evidence concerns a mount, worker or session, record
which resources the cleanup actually released and which state was left behind.
