# Authentication destination and channel binding

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

An emitted authentication, an accepted channel and an authorized operation are separate results. Model initiating identity, destination selection, accepting endpoint, protocol integrity, resulting identity and final object rights independently.

## Decision contract

The binding property is that authentication is accepted only for the destination and context allowed by independently established policy. The null rejects redirection or reflection disallowed by that policy; the violation is receiver acceptance of that disallowed context, even if every later protected operation is denied. An intended delegated path is not a violation merely because it redirects authentication. Resource authorization is a separate property: its null denies an independently non-entitled operation; its violation permits it. Testing that operation or claiming impact requires separate permission, comparison and an independent oracle.

## Comparison and oracle

Use an isolated topology containing only owned initiators, receivers and synthetic credentials. First establish intended direct authentication and a denied operation under a known non-entitled identity. Vary only destination selection, transport/session reuse, or binding state. Record actual mechanism and originating identity rather than inferring them from a callback.

Observe client emission, receiver acceptance, receiver-established identity, independently known operation policy and committed fixture state. A resolver lookup or COM activation is not proof of emitted authentication. A callback is not proof that any proposed relay target accepts it. A denied write does not disprove channel acceptance.

For file, document, device-management and discovery-driven paths, identify the exact consumer and who selects the destination. For local reflection, compare connection ownership, logon-session boundaries, cache lifetime and actual remote peer; a shared logical name does not prove a shared authenticated transport.

## Confounders and limits

Explicit delegation may authorize the path. Background traffic, a relay's own credentials, wrong transport, missing listener infrastructure, stale connections and delayed state changes can misattribute it. Require correlated sender/receiver evidence for acceptance and, only when a resource operation is separately tested, exact operation readback for that claim. Signing, binding and patch claims need current documentation or controlled exact-build evidence.

Do not coerce real users/production hosts, capture real credentials, reuse third-party tokens or expand to adjacent receivers. Stop when traffic leaves the fixture or credentials cannot be retired. Restore fixture changes, close transports and invalidate synthetic authority; verify no delayed effects. Scope the result to this initiating workflow, accepting protocol and operation.

See [delegation](delegated-authority.md) and [certificate decisions](certificate-decisions.md). Fix owners: [authentication](../../coding/authentication.md), [cryptography](../../coding/cryptography.md), [authorization](../../coding/authorization.md).
