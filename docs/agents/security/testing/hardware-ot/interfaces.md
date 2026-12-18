# Physical interface and host decisions

Apply the [hardware evidence contract](lab.md#evidence-contract). Separate electrical validity, protocol identification, effective authorization and independently observed effect. Prefer existing records. Attachment, powering or other interface effects require separate written approval for an isolated owned fixture, including its host and peripherals, within the shared effect, stop and recovery limits. Do not attach to, drive, write or reconfigure live or uncontrolled equipment.

## Attachment

Match connector/pad and signal role to board revision, supply ownership and a retained known-interface observation. Check a plausible competing interface or inactive route before attributing an idle level or connector to debug. Wrong voltage assumptions, instrument loading, contention, scan mode and unsupported parts can look like policy denial. Do not infer active access from a valid footprint or recognizable device family.

## Decode

Validate framing using existing known transactions and matched part/firmware metadata. In a held-out synthetic record, check whether annotated timing, direction, address units, bus lane and payload region match a separate ground truth. A plausible ID or checksum cannot repair misaligned captures; a status response is not a completed operation. Keep acquisition ranges and unknown bytes explicit when records are reconstructed into artifacts.

## Debug

Use lifecycle-specific capability and authorization records. Compare actual debug, scan, trace, read, and write privileges against a known allowed operation and a recorded denial for the same transport and lifecycle state. Enumeration, read-only output and host reachability do not establish control of the processor or peripheral; a quiet line may reflect inactive routing. Distinguish documented capabilities from observed grants. Do not infer persistence from any read observation. New debug observations require explicit authorization for the specific operation and lifecycle state and independent evidence of the result; fixture debug enablement does not establish access on shipped hardware.

## Peripheral

Compare host function admission and effective session or service permissions for the recorded peripheral. Observe interface identity changes separately from accepted input, focus, network authorization and any queued action. A legitimate approved alternate profile and stale enumeration are alternative explanations for changed descriptors. Prefer existing benign input and focus evidence. Any new benign input check must stay within the approved fixture host and session, with no live destination or downstream action. Management authority on the peripheral and authority on the host are different decisions.

## Kiosk

Determine which process owns the session, object access or delegated launch at startup, recovery and ordinary operation. Compare approved and denied broker records for a known synthetic object while holding acting identity and policy fixed. Distinguish ability to list, read, write and launch. Visible system UI can be inert; a path spelling may refer to another object, and a queued task need not run. Use an independent session or process record for effect. For offline integrity keep volume state separate from later session decisions. Limit conclusions to the documented OS build and management mode.

## DMA

Identify device-facing mappings, IOMMU policy and host-side interpretation of shared data. Compare expected allowed mappings and recorded denied reach in the relevant startup, locked or operating state; reconcile platform handoff with independent OS state. Ordinary shared buffers can explain authorized access without arbitrary host reach. Driver consumption, parser correctness and code execution are separate evidence stages; no direct memory operations are needed for this review.

## Optical egress

Can an emitter inside the protected area be observed by a sensor outside the approved physical boundary even when ordinary network egress is absent? Map emitters, receivers and sightlines from authorized inventory and as-built isolation records. Compare retained observations from a benign synthetic source under matched visible-path and blocked-path conditions, with independently obtained network-egress records for the same interval. Check ambient light, reflections and gaps in either observer’s coverage. A signal attributable to the visible path without corresponding network activity distinguishes optical exposure from ordinary network traffic in that setup; it does not establish data transfer, usable range or exposure in another configuration. If coverage or attribution is missing, report the result as inconclusive.

## Parser

Review bounds, lifetime, source/recipient ownership and data-versus-command assumptions for the exact consumer, including pre-authentication ingress and retry or cleanup. Compare existing known-good and safely rejected regression records with matching source or fix evidence. Timeouts, normal rejection and early parse failure can look similar; a crash does not establish defect class, allocator control or execution. Treat an enabled interface, dormant consumer and actual policy crossing as different findings. A separately authorized isolated fixture may use benign conformance cases with independently known expected results; exploit inputs and exploit-development procedures are outside this guidance.
