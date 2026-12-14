# Authorization Policy and Targets

The [authorization overview](authorization.md) owns shared properties, core requirements, failure modes, completion context, and navigation. This companion owns the detailed policy, protected-target, deny, object, field, and ownership rules.

## Policy and target selection

Authentication establishes identity, not permission. An anonymous subject may legitimately
read public information; an administrator need not be allowed every user's private data.
Roles can group grants, but ownership, sharing, tenant membership, action, amount, and
state can impose additional conditions. Choose a model that expresses those requirements
rather than forcing them into one coarse role or requiring a separate role for each object.
Neither a single role per user nor RBAC itself is a universal requirement. Overly coarse roles can overgrant; proliferating fine-grained roles can make effective grants difficult to understand, audit, and manage accurately. Choose granularity from the policy and its maintainability, not a universal role count.

An identifier normally selects a resource; it does not establish entitlement. A well-formed
account ID can still select someone else's account. Unpredictable IDs can reduce discovery
but do not replace object authorization. With authorized fixtures, compare a known permitted
object and a known forbidden existing object while holding the subject and operation
constant. Verify which object was returned or changed: the parameter may be ignored or
bound to the current subject. Failure to guess an existing ID is not a denial test.

Treat delegation of resource grants, account disabling, grant revocation, and the default
for unmatched requests as separate policy decisions. Discretionary access control describes
an owner's or other authorized controller's discretion over access; account lock/expiry
does not establish an application's default-permit policy. Keep default-deny explicit
regardless of how roles or delegated grants are represented.

### Fields and derived disclosures

Permission to read an object is not permission to read every property or to change it.
Apply field-level read policy before delivery and writable-field allowlists before mutation,
including nested and bulk representations. A hidden control, masked display, or client-side
filter does not remove bytes already delivered. Compare the raw permitted response fields
and authoritative persisted effects, not just a page label or success status. A profile
change is not proof of account takeover without evidence of the resulting capability.

Even when a subject may see a sensitive field, the operation may need only part of its value. Omit unnecessary values or reduce them to the needed portion before serialization, rather than sending the complete value and masking it in the client. For example, a payment-method selector may need only a limited identifying suffix, not the full stored number; the appropriate portion depends on the operation, not a universal truncation format. Do not prefill a stored password beneath a masked control. Minimization complements authorization and [secret handling](secrets.md); it replaces neither.

Search is a separate disclosure path even when document retrieval is protected. Counts,
facets, snippets, and match/no-match results can reveal facts about inaccessible documents.
Apply visibility policy to the data participating in results and aggregates, not only to the
subsequent download. A controlled document containing a known synthetic fact can distinguish
retrieval-only protection from a search predicate that leaks that fact. Interpretation still
depends on corpus stability, document isolation, tokenization, and whole-word versus
substring matching; no match does not universally mean the fact is absent.

Intentionally public records can also create aggregate exposure without an object-authorization
defect. Establish the intended audience and permitted fields first; use
[anti-automation guidance](anti-automation.md) for abuse of otherwise permitted access.
Do not collect real users' records merely to demonstrate potential scale.
