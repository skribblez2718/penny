# Hybrid, tenant and workload identity transitions

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Treat an on-premises change, synchronized cloud object, issued token and accepted cloud operation as separate states. These methods nominate comparisons, not a claim of complete provider-product coverage.

## Decision contract

The property is that synchronization, federation, workload issuance, recovery and tenant selection preserve the intended subject, audience, proof-of-possession context and resource scope. Establish the intended policy independently for each boundary. At that boundary, the null rejects a context disallowed by its policy; the violation accepts that context contrary to that policy. A later operation may still be denied without negating the earlier violation. Unauthorized cloud operations or committed synthetic effects are separate authorization or impact claims, each requiring its own permission, comparison and independent oracle.

## Comparison and oracle

Use two owned tenants/projects or otherwise isolated fixture scopes and independently entitled/denied principals. Record provider/component identity, connector rules, immutable object mapping, source of authority, selected tenant, audience, grant conditions, workload/release context and current versus issued authority. Change one object identifier, claim context, recovery binding or synchronization state.

Observe connector input/output, issuance, accepted identity and committed cloud state independently. A device-join flag or decryptable connector secret is not proof of cloud access. Evaluate policies for a specific action/resource including inherited, conditional and resource policies, then use a harmless operation only where inspection cannot settle behavior.

For recovery and deletion, distinguish initiation, proof, rebinding, notification, synchronization completion, revocation and existing sessions. For workload federation, compare otherwise valid synthetic contexts that differ in the trusted job/subject/audience. Record provider-specific semantics as unverified until supported by current primary evidence or controlled observation.

## Confounders and limits

Intended cross-tenant delegation may explain acceptance. Delayed connectors, tombstones, wrong authority source, cached policy, token refresh, local/cloud namespace confusion and observers reading different tenants can simulate it.

No real-account recovery, help-desk social engineering, production connector manipulation or third-party token use. Stop if a fixture maps to real identities or downstream scope is uncertain. Restore source and cloud state, revoke issued fixture authority and verify delayed jobs and sessions; rollback of one side does not prove global recovery. Bound claims to the observed action, tenant, route and state.

See [delegation](delegated-authority.md), [custody](credential-custody.md) and [certificate decisions](certificate-decisions.md). Fix owners: [authorization](../../coding/authorization.md), [authentication](../../coding/authentication.md), [supply chain](../../coding/supply-chain.md).
