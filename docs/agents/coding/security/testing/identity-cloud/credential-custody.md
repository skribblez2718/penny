# Credential custody, derivation and retirement

Use the [shared method](../method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Inventory metadata, readable bytes, decryptable material, key use, export and current authentication capability are different claims. Preserve that distinction for live stores, offline backups, process memory and synchronized profiles.

## Decision contract

The property is that secret-bearing material and derived authority remain confined to the intended principal, scope and lifetime. The null denies an unauthorized fixture read/use/export or rejects retired material; the violation independently demonstrates one of those capabilities despite the restriction.

## Comparison and oracle

Establish a store containing only synthetic material, a permitted reader and a denied reader. Record user/machine/application scope, artifact identity, matching key/master-key chain, optional entropy, account namespace, hardware policy and current protection state. Change one reader context, artifact pairing, recovery grant or lifetime condition.

For offline stores, independently verify provenance, completeness, committed state and necessary paired artifacts before interpreting decryption. For memory or protected processes, establish the caller's actual access rights and active protection; a configured policy or method label is not a denial oracle. Prefer authorized artifact analysis; stronger extraction belongs only in a disposable fixture with no real credentials.

For managed passwords and derivation roots, distinguish directory read, decrypt entitlement, root-secret possession, derivation correctness and authentication. A root-key exposure hypothesis has a different scope from normal per-account retrieval. For offline-verifier questions use known synthetic secrets and owner-defined work bounds, not a cracking recipe.

Compare old material before and after rotation at the accepting service, accounting for key history, replicas, caches, renewal and existing sessions. Record whether rejection applies to fresh authentication or already issued authority.

## Confounders and limits

Intended recovery delegation can explain decryption. Wrong profile, mismatched keys, stale snapshots, truncated output, parser errors and format misclassification can explain failure. A listable vault entry may not permit retrieval; a decrypted value may not authenticate anywhere.

Stop on real secrets, unexpected third-party data, persistent interception or a shared backup. Destroy fixture exports and prove retirement; deleting a local copy does not revoke remote authority. Do not infer all-account exposure from one recovered fixture or export from one successful signing operation.

See [certificate decisions](certificate-decisions.md), [token context](token-context.md) and [observation](observation.md). Fix owners: [secrets](../../secrets.md), [client data and permissions](../../client-data-and-permissions.md), [session security](../../session-security.md).
