# Effective object rights and policy consumption

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

A descriptor grants rights on a particular object and operation. It does not prove that the next service consumes the change, that a policy applies, or that a replication request returns protected data.

## Decision contract

The property is that each read, create, move, reset, attribute change, owner/DACL change, replication operation and policy application requires its intended authority. Database reads additionally require the database engine's own login/user and effective-permission decision; directory entitlement alone does not establish database entitlement. The null denies a non-entitled fixture operation; the violation commits it or propagates authority beyond its authorized scope.

## Comparison and oracle

- Read the complete effective token and descriptor with the correct object/property mapping. Compare independently entitled and non-entitled principals, including explicit denies, inherited rights, owner rights, object class and protected-object propagation.
- Use an owned object to compare direct modification with ownership followed by DACL modification, group-member changes, or a move into a different inheritance scope. Observe each intermediate right and final descriptor separately. Restore exact entries, not an entire descriptor that may contain concurrent legitimate edits.
- For policy, distinguish creation, publication/linking, content modification, client selection, version/extension processing, retrieval identity and actual application. Use a harmless fixture setting and independently read the client result.
- For replication, establish naming context and combined rights before one minimized synthetic-data request in a disposable directory. Authentication, replica registration, request authorization and secret-bearing output are separate claims. Never retrieve real directory secrets to strengthen proof.
- For ephemeral objects, compare live identity, deletion, retained attributes, quotas, primary-group membership and downstream policy/cache state. Object disappearance need not revoke already issued authority.
- For database read scope, use an isolated database fixture with independently labeled synthetic canaries in allowed and denied databases, tables and columns. Record the server login, mapped database user, active database, effective roles/permissions and any impersonation or ownership context. Establish one entitled read and a known denied read, then change only the requested database, table or column while preserving session identity. Predeclare the null as denial outside the independently documented grant; the violation is return of the denied canary. Use an owner-maintained fixture inventory and separately collected engine audit/session evidence to establish the returned canary and effective login/user, not a directory group name or client success code. Intended role inheritance, ownership chaining, stale sessions or default-database confusion can explain apparent overreach. Missing audit coverage or the wrong connection can misattribute it. Stop at the minimum canary read; no bulk extraction or real data. Retire fixture connections and remove temporary users, grants and canaries, verifying restored permissions. The result covers only the exercised database/object/column and execution context, not general directory control.

## Confounders and limits

Legitimate delegation may explain a write; stale replica data or incomplete descriptor projection may explain an apparent mismatch. A graph edge or group name is not an effective-right oracle. Track immutable object identity, replica, timestamps and changed entries.

Stop if shared policy, real passwords, recovery state or unrelated directory objects would change. Restore owned objects and validate both authoritative state and delayed consumers; a reverse write cannot erase credentials already issued. Bound claims to the object, operation, consumer and replica observed.

Use [delegation](delegated-authority.md) for onward identity and [cloud transitions](cloud-transitions.md) for synchronization. Route fixes to [authorization](../../coding/authorization.md) or [configuration](../../coding/configuration.md).
