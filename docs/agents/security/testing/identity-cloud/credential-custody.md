# Credential custody, derivation and retirement

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Inventory metadata, readable bytes, decryptable material, key use, export and current authentication capability are different claims. Preserve that distinction for live stores, offline backups, process memory and synchronized profiles.

## Decision contract

The property is that secret-bearing material and derived authority remain confined to the intended principal, scope and lifetime. The null denies an unauthorized fixture read/use/export or rejects retired material; the violation independently demonstrates one of those capabilities despite the restriction.

## Comparison and oracle

Establish a store containing only synthetic material, a permitted reader and a denied reader. Record user/machine/application scope, artifact identity, matching key/master-key chain, optional entropy, account namespace, hardware policy and current protection state. Change one reader context, artifact pairing, recovery grant or lifetime condition.

For offline stores, independently verify provenance, completeness, committed state and necessary paired artifacts before interpreting decryption. For memory or protected processes, establish the caller's actual access rights and active protection; a configured policy or method label is not a denial oracle. Prefer authorized artifact analysis; stronger extraction belongs only in a disposable fixture with no real credentials.

For managed passwords and derivation roots, distinguish directory read, decrypt entitlement, root-secret possession, derivation correctness and authentication. A root-key exposure hypothesis has a different scope from normal per-account retrieval. For offline-verifier questions use known synthetic secrets and owner-defined work bounds, not a cracking recipe.

Compare old material before and after rotation at the accepting service, accounting for key history, replicas, caches, renewal and existing sessions. Record whether rejection applies to fresh authentication or already issued authority.

## Offline verifier resistance

**Decision/H0/H1.** For each exposed record class, determine whether the retained material permits an independent check of a candidate secret without the online verifier, and whether the protection meets the owner's offline-resistance requirements. Null: the required key remains unavailable to the reader, or the verified construction and parameters meet the applicable offline requirement. A mismatch needs evidence of a self-contained verifier that lacks the required protection, not just a readable file or an online lockout result.

**Comparison/oracle.** Compare the intended protection with the actual versioned format and verifier implementation. Record the scheme and its parameters (including salt and work factors where applicable) and key provenance: who generates and holds the key, and whether the exposed artifact includes it or still needs a separately protected service or hardware key. Distinguish a password verifier from a public signature verifier, a reusable credential, and a protected key container. Use labeled synthetic reference records with known expected verification results to check format and interpretation; use independently sourced configuration and custody evidence to assess key availability and the owner-approved parameter baseline. No real secrets, guessing runs, or recovery attempts. Unknown format, key availability, or parameters leave the offline result inconclusive.

**Limit.** Report exposure, ability to verify offline, and resistance separately. Online throttling or lockout limits requests to the service, not computation on a retained copy. Synthetic reference checks do not establish production key custody or secret recovery.

## Confounders and limits

Intended recovery delegation can explain decryption. Wrong profile, mismatched keys, stale snapshots, truncated output, parser errors and format misclassification can explain failure. A listable vault entry may not permit retrieval; a decrypted value may not authenticate anywhere.

Stop on real secrets, unexpected third-party data, persistent interception or a shared backup. Destroy fixture exports and prove retirement; deleting a local copy does not revoke remote authority. Do not infer all-account exposure from one recovered fixture or export from one successful signing operation.

See [certificate decisions](certificate-decisions.md), [token context](token-context.md) and [observation](observation.md). Fix owners: [secrets](../../coding/secrets.md), [client data and permissions](../../coding/client-data-and-permissions.md), [session security](../../coding/session-security.md).
