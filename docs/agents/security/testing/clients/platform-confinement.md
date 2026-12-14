# Effective platform confinement

## Decision

Determine which policy and capabilities govern the actual operation, including children and delayed consumers. UID, administrative group, root, sandbox, privacy consent, system-integrity policy, signing and backend authority are independent dimensions. Read the [overview](overview.md) and [shared method](../method/method.md).

## Effective-operation comparison

Use an owned application with a known permitted synthetic operation and a known denied one. Establish both baselines and inspect effective policy/identity. Change one grant, inherited capability or lifecycle transition while holding object and operation constant. Observe the attempted operation and resulting state independently of an entitlement string or policy-query return value.

The null predicts that the denied operation remains denied unless the specific grant authorizes it. A correlated fixture effect outside that scope contradicts the policy. An intentionally narrow exception or legitimate broker can explain success. Querying the wrong process, mount, policy generation or cached object can mislead measurement. A missing operation baseline blocks an isolation conclusion.

## Grants and policy composition

Record declared versus effective entitlement, applied custom profile, platform policy and policy-specific aggregation. A label, container symlink, listed service or lookup exception is not a complete escape. Test the concrete operation that the grant is claimed to permit. Different deny-check and privilege-grant composition rules require exact-build support; do not infer them from similarly named controls.

Keep executable-memory, JIT, library-load, debug/task, filesystem, device and IPC capabilities separate. Trust-cache labels, DriverKit rights or an accepted extension do not automatically confer a kernel primitive. [Admission](admission-and-integrity.md) owns code admission and [caller authority](caller-authority.md) owns service/deputy authorization.

## Inheritance and lifecycle

Compare parent and child identity, applied policy, descriptors, ports, environment and allowed operations at the actual creation/exec transition. A non-heritable grant and a heritable one require different comparisons. A pre-existing handle can retain capability even when a new lookup is denied. [Storage lifetime](storage-and-lifetime.md) supplies the holder/cutoff evidence.

For boot, migration, service-sandbox and protected-path hypotheses, establish the prerequisites without reproducing a historical bypass chain. Root may be necessary yet insufficient; writable parents, absent paths, mount state, policy initialization and actual privileged consumer all matter. A permitted write is not a later unsandboxed execution claim; use [launch selection](launch-and-load.md) for that consumer.

## Device and account variants

Evaluate actual restrictions on administrative, service, guest and ordinary app identities rather than deriving authority from names or shared Unix identity. Keep locked-device connectivity, connected coprocessors and host policy separate. Emulator, modified-device and analyst-injected policy evidence requires [modified-fixture](modified-fixtures.md) transfer limits. An available interface is not proof of useful control.

## Claim and restoration

Report the exact denied/allowed operation, object, process and policy state. Do not infer universal escape or lasting authority from one exception. Stop before boot-policy changes, uncontrolled privilege propagation or non-restorable mutation without separate approval. Restore fixture grants/policy and inherited resources, check delayed or reboot effects only within scope, and re-establish the original denied and allowed cases.
