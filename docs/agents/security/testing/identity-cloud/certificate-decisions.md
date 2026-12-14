# Certificate issuance, mapping and key authority

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Keep enrollment, approval, signing, certificate validation, account mapping and resource authorization separate. A certificate file, a published template or a successful issuance response cannot establish all six.

## Decision contract

The property is that the issuer authorizes the requested subject and purpose, and each consumer independently validates the chain and maps it to the intended account. The null rejects an unauthorized fixture request or mismatched mapping; the violation issues or accepts it across that specific boundary.

## Comparison and oracle

- Record CA and template identity, publication state, effective enrollment/admin rights, agent restrictions, required approvals/signatures, requested extensions and issued extensions. Compare an entitled request with an otherwise identical denied synthetic request. Inspect the actual issued artifact and CA record, not just request-tool output.
- Change one subject source, purpose, policy linkage, request attribute, mapping entry or administrative right. Distinguish template creation from publication, enrollment from approval, and extension input from final precedence at issuance.
- Compare consumers separately: a successful certificate-authentication route does not establish another route. Observe accepted account and an independently authorized fixture operation, including foreign trust and explicit versus inferred mappings.
- Test key use and key export as different capabilities. A hardware signing operation does not demonstrate export; backup or provider administration may create another authority boundary. Use only fixture keys.
- For renewal and eviction, compare old and new artifacts after an owned account/template/mapping change. Observe renewal issuance, validation, revocation behavior and downstream sessions independently.

## Confounders and limits

Explicit alternate-subject authorization may be intended. Stale template caches, wrong consumers, partial chains, clocks, incomplete revocation observation or a certificate still mapped by another rule can explain an anomaly. Historical labels do not establish current mapping or patch defaults; obtain exact-build primary evidence before making those claims.

Stateful work requires disposable PKI and synthetic identities. Stop before changing shared trust stores, exporting real CA keys or enrolling another person's identity. Restore precise entries, retire fixture keys/certificates and verify remaining sessions and renewal paths. Issuance proves issuance; authentication proves only the tested consumer and account; impact requires the separate operation.

Use [custody](credential-custody.md), [relay](relay-and-binding.md) and [cloud transitions](cloud-transitions.md). Fix owners: [authentication](../../coding/authentication.md), [cryptography](../../coding/cryptography.md), [secrets](../../coding/secrets.md).
