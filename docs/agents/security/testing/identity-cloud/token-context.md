# Effective token, session and handle authority

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

Identify the token that actually performs the operation. Account name, administrator membership, integrity label, a held privilege and unrestricted system capability are not synonyms.

## Decision contract

The property is that token acquisition, duplication, impersonation, process creation and session/desktop access remain limited by the caller's intended authority. The null denies an unavailable right or confines the result; the violation obtains or uses an unintended capability in a synthetic session.

## Comparison and oracle

Record process and thread identity, token type, impersonation level, groups including deny-only/restricting SIDs, present/enabled/removed privileges, integrity, session and object DACL. Establish allowed and denied fixture operations before changing a privilege state, token source, logon type or handle-transfer path.

Observe acquisition rights separately from duplication rights, primary-token construction, process-creation permission, resulting child identity and independently permitted resource operation. A present privilege is not proof that a target protected process permits access. Impersonation binds to an actual authenticated client context, not to a pipe name or arbitrary buffered message.

Compare local and outbound identities, fresh and existing logons, restricted and unrestricted same-account tokens, and interactive placement versus service execution where material. Session listing, attachment, view/control consent and credential delegation are independent boundaries. For inherited handles, establish exact object identity and granted rights rather than merely finding a process-type handle.

## Confounders and limits

Intended broker delegation may explain capability. A stale thread token, wrong LUID, `OpenAsSelf` interpretation, cached tickets, filtered network logon or wrapper status can misattribute it. Use independently collected token/access results and child/operation observations, not a displayed SYSTEM label.

Use only synthetic sessions and owned processes; stronger token/handle experiments require a disposable host. Stop before entering a real user's desktop, collecting credentials or altering shared service authority. Revert impersonation on every exit, close acquired handles, terminate fixture children and verify session/credential cleanup. A successful launch proves only that process and tested capability, not unrestricted access.

See [directory rights](directory-rights.md), [custody](credential-custody.md) and [object identity](object-identity.md). Fix owners: [authorization](../../coding/authorization.md), [session security](../../coding/session-security.md).
