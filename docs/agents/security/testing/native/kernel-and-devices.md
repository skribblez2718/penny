# Kernel object, device and guest boundaries

Read the [overview](overview.md) and [shared method](../method/method.md). Kernel, device and guest work needs explicit isolation, recovery and effect authorization. A process-level result does not establish kernel authority; guest execution does not establish host execution.

## Kernel object ownership

Bind every handle, reference, page, mapping, waiter and deferred callback to an owner and generation. Null behavior preserves valid ownership and permissions through acquire, share, cancel, timeout, rollback and release. A violation is stale use, wrong-owner mutation, duplicate release, unauthorized sharing or retained access after the promised revocation cutoff.

Inspect the relevant ownership transitions first. In a disposable instrumented kernel fixture, compare successful completion with one controlled failure or cancellation, recording references, backing and callback chronology independently. Include asynchronous work, reentrancy, shared mappings, cross-subsystem handoff and partial initialization. Clearing a proxy flag is insufficient if the actual waiter owner remains blocked; releasing a virtual mapping does not prove device or physical aliases have been revoked.

Distinguish retained virtual address from recycled physical backing, refcount from lifetime guarantee, and reusable storage from a live object. Debug allocator timing, missing callback execution, unexercised race windows and instrumentation can hide a defect or create a misleading anomaly. State the exact observed operation and primitive, not arbitrary kernel control. Stop before uncontrolled corruption, availability loss or any shared-host effect.

## Device and virtualization

Identify the principal's actual path to the device node, IOCTL, shared queue, guest device model, mapping API or firmware operation. Null behavior validates operation-specific bounds and ownership, and confines translations and effects to authorized resources. Node permissions or a permitted device open do not establish safe handler behavior; a driver installed on the host is not proof that this principal reaches it.

Compare a valid synthetic operation with a controlled denied or boundary case in an isolated recoverable environment. Record host/guest roles, driver/device model/firmware builds, queue and buffer ownership, CPU/device mapping state, translation stages and effective mitigation configuration. Observe which component receives the input and which backing it can access. Device reset, teardown and stale mappings can differ from ordinary process cleanup.

A firmware or upstream version resemblance does not establish vendor-build applicability. VBS/HVCI, tagging, IOMMU/SMMU policy and guest-granted devices need exact effective-state evidence, not assumed defaults. A guest crash, driver fault, rooted test device or nonconfined lab proves only that environment. A missing fault can reflect an unexercised path or diagnostic mode; a fault can be correct enforcement.

## Authority and recovery limits

Read-only code/configuration and redacted trace evidence may be sufficient to leave an applicability question open. Active work must have a disposable host or device, known recovery procedure, synthetic data and no other tenants or safety-critical function. Do not load modules, manipulate watchdogs, attempt an escape or reflash hardware merely because this page names a boundary. Keep absent recovery, uncertain translation ownership and unverified deployment mitigations as blockers.

Use [host confinement](host-privilege.md#namespaces-and-resources) for management grants and namespace claims, [exploitability](exploitability.md) for runtime transition limits, and [analysis fidelity](analysis.md) for evidence provenance.
