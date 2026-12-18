# Delegated and foreign authority

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Model a chain as independent authentication and authorization decisions. Trust direction, a delegation flag, a foreign SID, or control of an SPN-bearing object nominates a path; none establishes the final resource right.

## Decision contract

The property is that referral, protocol transition, delegation and foreign-identity acceptance preserve the intended subject, service and resource scope. Establish the intended policy independently at each hop. The null rejects an identity, service binding or scope disallowed at that hop; the violation accepts it contrary to that policy. A downstream denial does not negate an earlier acceptance-policy violation. Final resource authorization and impact are separate claims requiring their own permission, comparison and independent oracle; no final operation is needed to establish the earlier violation.

## Comparison and oracle

Record the requesting service, represented user, evidence ticket, destination service, account restrictions, stored trustee SID, trust endpoints and resource policy. Establish a valid delegated baseline and an otherwise comparable nondelegable/unauthorized principal. Change only the resource descriptor, service binding, evidence-ticket condition, or referral path at issue.

Observe issuance at each involved authority and the identity accepted by the final service. Compare stored immutable identifiers with name-resolution output. Only if a separate resource-authorization claim is needed and permitted, exercise one harmless operation whose grant and denial are independently established. Keep write access to delegation configuration distinct from the permission to use it.

For foreign paths, compare allowed and disallowed directions and independently check filtering, transitivity and resource rights. For managed-account migration, record both predecessor/successor objects, effective writes and actual validation; do not infer current patched behavior from a historical technique name. For multi-hop routes, preserve failure at each hop instead of labeling the entire chain successful.

## Confounders and limits

An explicit delegation or legitimate migration may explain acceptance. Stale authorization data, wrong SPNs, unsupported client behavior, cached referrals and incomplete foreign-group resolution can simulate a failure or success. A rejected final write can coexist with successful authentication.

Use closed synthetic domains/services only for stateful delegation or key-derived experiments. Stop at any foreign endpoint outside the authorized topology. Restore exact changed attributes and memberships; retire issued authority and verify effective rejection. Do not generalize one resource result to forest-wide control.

See [authentication](authentication.md), [token context](token-context.md) and [relay](relay-and-binding.md). Remediation belongs to [authorization](../../coding/authorization.md) and [session security](../../coding/session-security.md).
