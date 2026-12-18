# Hardware, physical and OT decision boundaries

Start with [the shared method](../method/method.md) and the [hardware evidence contract](lab.md#evidence-contract). Select the component that makes the decision, not the tool that can see it:

- [Firmware and artifact decisions](firmware.md): acquisition identity, provenance, stage selection, updates, recovery, attestation and secrets.
- [Physical interfaces and host decisions](interfaces.md): attachment, debug, bus interpretation, managed sessions, DMA and native consumers.
- [Radio, contactless and receiver decisions](radio.md): observation, credential verification, freshness, dispatch and connected services.
- [Observation and fixture evidence](lab.md): trace attribution, modified fixtures, side-channel evidence, and interpretation of recorded faults.
- [Industrial protocol decisions](ot-protocols.md#evidence-contract): industrial endpoint, gateway, command and state semantics. Use this page for the physical effect boundary, not industrial protocol authorization details.

## Safety

**Trace detection, acceptance, committed state and physical effect separately.** A badge read, exit-sensor event, remote-control acknowledgement or controller event is not evidence that a door moved, a setpoint took effect or an alarm recovered. Establish the intended recipient, authority, operation, interlock/lock state, and whether command handling is relative or replaces a complete state. In retained records, correlate one expected benign event and one approved non-actuating or rejected case with a separate state observer. For queued actions compare final rejection and delayed state; no immediate change does not rule out forwarding or cached work. Prefer independently labeled simulation records for link loss and recovery. A new benign state transition or simulated loss check must be separately authorized and contained in an owned inert fixture, with a separate state observer. Common alternatives include normal latch/priority behavior and prior queued events; missing timestamps or skew defeat causal attribution.

Scope simulator evidence to the simulated state machine and deployment assumptions. Do not exercise a live access barrier, vehicle, alarm, process output or shared radio channel. An owned fixture does not qualify if it can affect a live process or safety function. If physical coupling, shared power, live traffic, real identifiers or unexpected output appear in a fixture, stop and refer the boundary to the equipment owner. Verify any fixture reset and cleared queues independently; restoration does not undo delivered signals or actions.

## Reconcile the site boundary before attributing effects

Reconcile the engineering inventory, external connections, zone and access policy, and passive records with the process owner. Identify which installed roles supervise, decide, commit and actuate. Record the operating envelope, qualification constraints and recovery limits by mode. An available update is not an approved or qualified change; a deferred update does not establish that a particular vulnerability is reachable. For enforcement on a named path, use the [industrial protocol evidence contract](ot-protocols.md#evidence-contract); monitoring and rejection are distinct.

For a retained supervisory event, separate unauthenticated information disclosure, authenticated session issuance and effective role. Compare management acknowledgement with per-controller committed state, and local alarm generation with independent delivery or operator-side receipt. Attribute a process deviation only with time-aligned independent process evidence and consider ordinary cycling, local overrides and equipment faults. Whether installed protection bounds a given effect requires process-safety review of the actual equipment and protection design; lack of a harm record is not evidence of safety. Do not induce a live event to close an evidence gap.
