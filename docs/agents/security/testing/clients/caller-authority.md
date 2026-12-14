# Caller and delegated authority

## Decision

Determine whether each sensitive operation uses the authenticated caller and authorized object at the point of committed effect. Connection acceptance, service discovery, signature identity and operation permission are distinct. Read the [overview](overview.md) and [shared method](../method/method.md).

## Operation comparison

Create an owned service fixture with an entitled caller, a known non-entitled caller and a synthetic object. First establish a valid entitled operation and independent committed-state observation. Repeat the same valid operation as the non-entitled caller, changing only caller authority. Include an allowed low-privilege operation to distinguish total connection failure from action-specific denial.

The null predicts no forbidden committed effect. A forbidden synthetic mutation attributed to the denied caller supports an authorization failure. Intentionally public behavior or a separately authorized deputy may explain success. A stale result, wrong service domain or a tool running with shell/debug authority can produce a measurement error. Correlate request, authenticated identity, object resolution and final state before interpretation.

## Identity continuity and asynchronous work

Record how the service establishes caller identity and keeps it bound to each request. PID lookups, connection-wide mutable identity, reply processing, delayed callbacks and reused authorization references can change that association. In a contained fixture, compare independently labeled callers and delayed operations only where concurrency is within scope. A response from one request is not proof that its identity governed the eventual operation.

For cached/shared rights, compare fresh authorization, permitted reuse, expiry and revocation using synthetic principals. Record the operation and lifetime the right actually covers. A signed client can still have a modified address space; admission identity and runtime integrity require separate evidence.

## Handles, brokers and transitive authority

For descriptors, fileports, Mach rights, shared memory, sandbox extensions and Binder delegation, record the issuer, holder, receiving namespace, allowed operation and cutoff. Compare valid use with a denied principal or expired grant. Examine inherited handles and mutable operation flags separately from ordinary path authorization. Closing one local handle does not establish revocation of copies.

Trace every broker/provider/daemon hop through the final backend. One service's output must not silently become instructions for a more capable service. Use [storage resolution](storage-and-lifetime.md) for path/object identity, [navigation bridges](navigation-and-bridges.md) for forwarding, and [confinement](platform-confinement.md) for actual backend capability.

## Provider and message variants

Keep read rows/fields, insert, update, delete and custom operation branches distinct. Valid message types do not authorize their actions. Equivalent path spellings, backend URI dereferencing and query-structure influence require their own comparisons with valid objects. Scalar command-line probes do not cover typed or nested arguments; an in-process invocation is not proof of external delivery. A failed complex argument reconstruction is a blocked prerequisite.

<a id="practice-mediated-actions"></a>

## Attribute mediated actions at the authority boundary

For local helpers, agent tools and hosted sessions, compare approved and denied
synthetic actions under the same entry point. Separate content origin, user intent,
policy admission, effective identity, destination, dispatch and committed effect.
Use configuration and redacted, attributable records to check whether project or
page data changed effective startup or tool policy before trust was established.
A model suggestion, captured page string or registered tool is not permission.
Cache reuse, role inheritance and unmatched logs can mimic successful dispatch.
For reads and exports, compare object visibility with the authoritative access
record; for remote actions, distinguish connection from the receiver's decision.
Keep purpose and recipient limits explicit at every hop.

## Bounded claim

Report the exact caller, service/operation, object and committed synthetic effect. Enumeration shows discovery, not authentication or compromise. Do not infer unrestricted privilege from one granted handle. Stop on foreign objects, unexpected ambient identity or uncontrolled queued work. Revoke fixture grants, drain only authorized work, remove synthetic records and verify denied and allowed baselines after restoration.
