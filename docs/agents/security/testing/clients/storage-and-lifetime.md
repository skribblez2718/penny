# Stored data and resource lifetime

## Decision

Determine which resolved object an actual principal can read, write, replace or retain, and when that authority ends. Metadata visibility, enumeration, traversal, secret decryption and object mutation are different operations. Read the [overview](overview.md) and [shared method](../method/method.md).

## Resolved-object comparison

Use a disposable store with independently labeled allowed and denied synthetic objects. Establish a valid operation and observe object identity, bytes and effective rights. Compare one changed path representation, ancestor, link, grant or caller while keeping the intended operation constant. Include nonexistent and denied controls; a generic failure cannot distinguish missing storage from confinement.

The null predicts the authorized object and operation only. Independent evidence of access to the denied fixture object falsifies that property. Intended shared storage or a prior authorized copy can explain visibility. A stale cache, wrong namespace or acquisition tool with higher authority is a separate measurement failure.

## Lookup and transition variants

Distinguish leaf ownership from writable ancestors; final-component no-follow from intermediate traversal; directory enumeration from entry mutation; and read from replace/delete. For movers, extractors, downloads and imports, compare the authorized destination with the final resolved object. Mounts, metadata paths, duplicate entries, collisions and intermediate copies can change the lookup. Do not use protected system files as probes.

Inspect fresh creation without overwriting an existing object. Preserve rights from creation through use, including inherited ACLs and flags. A higher-owned file can still have lower-trust write authority. [Launch selection](launch-and-load.md) owns any later executable consumer; a write alone does not demonstrate execution or persistence.

## Keys, caches and residual access

For keychain, app-suite, bookmark, provider/tree and row-scoped grants, record issuer, intended holder, namespace/access group, operation and lifetime. Compare valid scoped use with an ungranted synthetic object, then separately compare expiry/revocation and already-open holders. Known plaintext test records distinguish actual secret use from metadata or encrypted-record visibility.

Boot/unlock/relock, account change, logout, uninstall/reinstall, migration and synchronization can change availability. Keep each exercised state explicit; one negative query does not establish absence across all stores or states. Record [consent](consent-and-intent.md) and effective platform grants separately from storage permissions.

## Disclosure and acquisition boundaries

Use synthetic canaries for logs, clipboard, analytics, reports, memory, backups and exports. Observe who can obtain the actual value, not just a path or index hit. A weaker exported copy is a new resource with its own protection and retention. A privileged acquisition proves that acquisition channel, not ordinary-app access. [Observation validity](observation-validity.md) owns snapshot completeness and tool-induced disclosure.

## Maximum claim and cleanup

Name the object, principal, operation and exercised lifetime. Do not infer universal vault/key access from root, broad file consent or one successful query. Stop on foreign data, an unexpected mount/object or a non-restorable state. Remove synthetic copies and grants, close fixture handles, inspect queued export/synchronization effects and verify restoration. Deletion of one file is not proof that all copies or issued capabilities were revoked.
