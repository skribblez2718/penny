# Effective host authority and confinement

Read the [overview](overview.md) and [shared method](../method/method.md). The decision is whether this principal may perform this operation on this resource in its current execution context—not whether an account or group has a powerful-looking name.

## Host identity and policy

Record real/effective/saved identities as applicable, supplementary groups, capability sets, inherited handles, impersonation state, mandatory policy and actual resource reach. Compare a permitted synthetic operation with the same operation under a principal or policy state that should deny it. Observe the authoritative result and resulting object, not just a caller-reported success.

Distinguish authentication from authorization, a file grant from an exercised capability, inherited authority from a new grant, and intentional administration from a boundary failure. A credential drop can leave descriptors, threads or child processes with different rights. Login paths, wrappers and service managers can reset groups or sanitize environment state. Check the executing process after the relevant transition rather than relying on the account database or a configuration listing.

For PAM or other policy stacks, bind the decision to the actual service, include/substack behavior and effective options. One successful login does not establish another service's policy. For seccomp, SELinux or AppArmor, record the active process/domain/profile and specific operation; a denial on one process is not service-wide confinement. Alternative denial causes include missing resources, unmet preconditions and a different policy layer. Use matched allowed controls and an independent decision trace before attributing enforcement.

## Credentials and sessions

Separate readable credential material, valid identity proof, accepted session, delegated operation and effective resource authority. With synthetic accounts, keys and sessions, compare the intended principal with an out-of-scope or revoked counterpart. Record the verifier, identity mapping, scope, expiry, forwarding, caching and actual acceptance decision. File readability or an attachable socket does not prove a usable credential or agent operation.

Agent forwarding, terminal multiplexers, D-Bus and live-session reuse can expose existing authority without creating a new identity. Check socket ownership, peer checks, operation restrictions and whether the session or agent still holds the relevant grant. Account membership changes may not update existing processes. A relocated key store can change discoverability without defeating key protection. Use canaries and metadata rather than extracting real tokens, passwords or private keys; do not log authentication material.

## Namespaces and resources

State which boundary is claimed: process credentials, filesystem view, OS sandbox, container management, guest/host or resource budget. Record namespace membership, mount origins, inherited descriptors, capability/user-namespace relation, syscall policy, cgroup membership and reachable management endpoints. Compare an intentionally allowed fixture operation with a bounded operation the selected boundary should deny.

A visible host path proves visibility, not a completed escape. A mounted runtime socket may delegate management authority, but the reachable API and permitted action still need evidence. Restricted shells and changed roots do not alone describe all resource access. A resource failure can be a per-process limit, cgroup policy, host pressure or allocation failure; observe the actual enforcement point and avoid exhaustion experiments on shared systems. One denied operation neither proves universal confinement nor refutes a different permitted crossing.

For lower-trust writes consumed by a privileged job, loader, interpreter or service, continue with [privileged consumption](linux-escalation.md). For kernel or device authority, use [kernel and devices](kernel-and-devices.md). Report untested process instances, operations, policy states and deployment assumptions explicitly.
