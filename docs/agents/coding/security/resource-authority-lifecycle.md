# Resource handles and revocation

Use this guide when an operation returns a reference that can be kept and used later: an open resource, a service-side context, or a named coordination object. **Refusing to issue a new handle is not the same as disabling one already issued.** First determine what the reference means. A lookup key merely names an object; a capability can itself grant a right. Protect the latter as a credential. Neither its spelling nor the name of its type decides which it is.

## Establish what was acquired

If an operation requires a fresh object, require evidence of fresh creation before initializing or using it. Some creation interfaces can instead open an existing object. Where sharing is intentional, verify the namespace, object type, owner, rights and relevant state. A component allowed to wait for a completion signal need not be allowed to send it. Opening the event is not evidence that the intended producer completed the current job.

For example, start a fixture with a completed event from yesterday's job. Today's job with the same display name must not inherit yesterday's completion or reset another job's event. In the intended sharing case, the designated producer should be able to complete today's job and the observer should see **that** completion. Verify both cases; refusing to open any event would pass the first alone. For files, also apply [same-object acquisition and use](file-handling.md#bind-acquisition-and-use-to-the-same-object).

## Validate what a reference means at use

For a service-maintained context, resolve the reference under the issuing interface and expected state type. Establish whether the contract binds it to a principal, tenant, transaction or expiry, or deliberately allows transfer. Enforce that contract when resolving it, then decide whether the requested operation is permitted. Authenticating the caller does not distinguish two valid contexts held by that same caller. A deliberately transferable capability, conversely, should not be treated as proof of the original holder's identity.

Give one synthetic subject a valid draft reference and a valid approval reference. A draft lookup with its own reference works; presenting that same intact reference where an approval is required yields no approval data or effect. Repeat at the point of use after the context expires or its identifier is reused. A stale reference must not silently select its successor.

## Specify the revocation cutoff

Ask what must stop: issuing new references, starting new operations with old ones, or also finishing work already admitted. Determine where that promise can be enforced. Trace copies held by workers, queued jobs and helpers. Changing the issuer's identity, removing a name or closing one copy need not change the rights attached to another copy. Similarly, temporarily dropping a privilege is not permanent loss if the holder can restore it.

If use can be revoked through the resource owner, enforce the cutoff there. If the platform only checks rights when granting direct access, avoid giving out an irrevocable right when the product promises immediate withdrawal. Mediate the operation through a revocable owner, bound the lifetime with an explicit maximum delay, or end access for all holders before claiming completion. A lease with time left is not immediate revocation. None of these measures recalls data already delivered.

In a local fixture, keep an original and a permitted copy of a harmless reference. Establish normal use; withdraw the grant; then compare a fresh lookup, use of each old copy, and any operation already admitted. Check the protected effect against the stated cutoff, not merely an error or the disappearance of a registry entry. State which holders or in-flight effects were not observable. [Authorization](authorization.md) owns operation policy; [launch review](untrusted-execution.md#check-what-crosses-a-launch-boundary) owns what a child inherits.

Historical basis: Mark Dowd, John McDonald and Justin Schuh, *The Art of Software Security Assessment* (2006), chapters 9–13. The checks above apply to the actual resource owner's contract, not a particular operating system's handle semantics.
