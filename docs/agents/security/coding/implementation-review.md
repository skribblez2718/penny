# Reviewing security-sensitive implementation paths

Use this guide when a security decision depends on several routines, a conversion, a resource changing hands, or shared mutable state. The deliverable is an explanation of why the decision holds on the relevant paths, or a specific gap. It is not a list of suspicious function names.

## Start with a decision, then check it from both ends

1. State a property independently of the implementation: for example, cancelling a reservation releases its capacity once and cannot release another customer's capacity. Name the actor, resource, decision point, and committed effect. Separate a missing policy decision from code that violates a known policy.
2. From the entry, trace the values and authority the decision uses. From the effect, work back to its guard and the callers that must satisfy it. Include jobs, retries, callbacks, and direct uses of a shared helper if they can reach the same effect. At the join, check that both traces describe the **same object, state version and actor**.
3. If documentation and code disagree, record the discrepancy; do not choose the more reassuring account. Find who owns the intended rule. Prioritize unresolved paths by exposed authority and consequence, not by lines of code. Record the guard or other evidence for any path treated as impossible; a path not yet read is a gap, not an exclusion.

## Check the contract at the call site

For a boundary routine, write down the caller's assumption beside the callee's guarantee. Focus on fields that could change the outcome:

| Question                                | What to compare                                                                                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What quantity crosses the boundary?     | Units, sign, width, allowed range, and whether a length describes input, required output, available capacity, or actual output. Check intermediate arithmetic **before** narrowing, allocation or access.  |
| What is usable on return?               | Distinguish complete success, partial progress, exhaustion and error. Identify which outputs were initialized and who owns each resource on **each** result. A positive count can still be a short result. |
| What can change while the caller waits? | Follow aliases, callbacks, retries and replacement of underlying storage. Invalidate borrowed references when their owner changes or releases the resource.                                                |

For example, a formatting routine can report the size **needed** even when it wrote only a prefix. If the caller publishes that count as the size **produced**, its length check established the wrong property. Trace requested capacity → usable capacity → actual output → count passed downstream. With an exact-fit and a too-small destination, only complete initialized output should be published as complete. If growth fails, the old value must remain valid under its documented owner or be explicitly invalidated; cleanup must not release it twice. See [input validation](input-validation.md) for capacity and [error handling](error-handling.md) for partial effects.

## Check every view of a mutable collection

When membership grants access or expiry removes it, identify the logical key, the duplicate policy, and every index used to find or remove a member. A normal sequential change can leave the primary index correct and the expiry queue stale. Check insertion, replacement and removal against the same rule. For structured keys, compare defined fields or a specified encoding; incidental storage bytes such as padding do not identify a principal or establish resource ownership.

Trace the removal of the last grant for a test key and insertion of a new grant with the same key. The expired grant must disappear from all lookups. Processing its old expiry entry must neither revive it nor remove the replacement. If two records compare equal as values, still decide release by **which resource each owns**, not by assuming their storage is shared.

## Check interruptions at the point of commitment

For shared state, name the invariant, every relevant reader and writer, and the operation that makes an update visible. State which transitions need exclusion, atomic comparison, or another consistency guarantee; a lock in just one writer is not such a guarantee. Include callbacks that can re-enter before the outer operation finishes, and paths that acquire the same resources in different orders.

Desk-check a normal transition and the interruption most likely to distinguish correct cleanup from a second effect. For the reservation, mark the owner, balance, and release obligation before cancellation, after the first release, and when a delayed completion arrives. The late callback must not release the capacity again or apply to a replacement reservation. A timed-out wait is not a successful acquisition; failure to observe completion is not evidence that the effect did not commit. Inspect what the next caller actually sees, not just the status returned to the first caller.

Hand off the short trace, the branch or caller not covered, and the observation that would settle it. When a shared assumption is wrong, review its other consumers and add a regression for the property, not just the reported input. [Security verification](security-verification.md) distinguishes a conclusion from source inspection from one supported by execution or deployment evidence.

Historical basis: Mark Dowd, John McDonald and Justin Schuh, _The Art of Software Security Assessment_ (2006), especially chapters 2, 4, 7 and 13. The examples here are review fixtures, not claims about a particular implementation.
