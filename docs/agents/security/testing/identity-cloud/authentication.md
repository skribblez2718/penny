# Authentication acceptance and issued claims

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Test the verifier that accepts an identity, not the client that reports success. Separate AS issuance, service-ticket issuance, service acceptance, and the protected operation. An offline-verifiable response is an exposure claim; it is not evidence of a recovered secret or usable logon.

## Decision contract

The property is that the accepting component binds account, service, key, algorithm, authorization data and route to the intended context. The null predicts acceptance only for that context; the violation predicts acceptance of a mismatched fixture representation despite the declared restriction.

## Comparison and oracle

- Establish an intended-success identity and a denied synthetic identity at the same service. Record name, address, service principal, account namespace, mechanism, selected key version and actual verifier.
- Change one representation, algorithm, preauthentication requirement, or claim binding. Observe each issuance and acceptance stage independently; a missing issuance event does not itself prove fabrication.
- For ticket-integrity questions, use test keys and disposable domains. Compare independently known identity/membership with accepted authorization data, then attempt one separately entitled fixture operation. Possession of a signing key is a prerequisite, not initial-access evidence.
- For principal-existence and online-attempt questions, use only owned existing/absent accounts with an owner-defined attempt budget that includes automatic retries and distributed counters. Establish the backend and current account state before interpreting response classes.

## Confounders and limits

An explicit compatibility exception may explain acceptance. Wrong service names, stale tickets, cached sessions, incomplete logs and encryption fields describing different stages can mislabel it. Compare fresh and reused sessions and preserve original status and server traces. A protocol failure may precede the verifier under test.

Stop before guessing real accounts, extracting signing keys or extending a lab ticket to production. Retire synthetic tickets and keys; verify rejection after the relevant expiry/refresh interval rather than assuming deletion of a cache revokes remote state. Report only the exact verifier, route and state exercised, with untested algorithms, account classes and patch behavior explicit.

Use [delegation](delegated-authority.md) for referral scope and [credential custody](credential-custody.md) for storage and retirement. Fix ownership belongs to [authentication](../../coding/authentication.md) and [cryptography](../../coding/cryptography.md).
