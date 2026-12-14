# Hardware lab operations and defensive controls

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The qualified workflow is a **target-specific template** and remains blocked until the named lab, hazard, instrument, observer, and recovery adapters are approved. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Applies when

Use this guide when authorized security work handles, powers, instruments, faults, updates, or transmits from hardware. Apply the [shared method](../method/method.md), [evidence guide](../evidence/evidence-capture.md), and [hardware contract](lab.md#evidence-contract). It grants no authority or hazard qualification.

Prefer source review, retained captures, inert artifacts, and synthetic cases, then an uncoupled owned fixture. New connection, power, firmware change, fault, transmission, or output needs written authorization for its effects.

## Qualified workflow

Create one candidate/confirmed inventory row per device/revision, firmware image and active slot, boot/recovery path, interface/debug port, key/configuration store, update/service path, radio, host tool, process/actuator coupling, observer, and protective control. Record owner, provenance, exact state, fixture adapter, hazard class, reachability evidence, and unresolved qualification or source gap; inventory is not permission or accepted coverage.

Identify device/revision, owner, firmware/lifecycle state, energy, hazardous materials, attachments, radio, safety functions, data, and paths beyond the bench. Shared power, earth, antennas, networks, process wiring, actuators, charged storage, or queues defeat isolation.

Before work, record:

1. property, least intrusive method, maximum claim, and why retained or inert evidence is insufficient;
2. qualified operator, safety reviewer, equipment and recovery owners, and required hazard/site authorizations;
3. reviewed connection plan, energy/signal limits, instrument ratings, containment, protective equipment, and emergency response;
4. variables and bounds, baseline, controls, trigger, independent observer, stop conditions, and recovery;
5. evidence location and retention, plus disposition of devices, media, synthetic keys, and modified firmware.

Use a pre-job review and written connection/power sequence with one controller and any required qualified observer. Stop on unknown revision, unexpected energy, odor, smoke, swelling, heat, motion, arcing, containment loss, unstable instruments, unexplained reset, observer loss, or unapproved connection. Do not improvise around a stop.

## Physical and electrical safety

- **Electrical and ESD:** Use an ESD-controlled area suitable for the device. De-energize before moving leads when feasible; discharge stored energy by the approved design procedure and verify it. Identify supply ownership, reference potential, polarity, current limit, and protective devices before power-up.
- **Mains and high energy:** Keep mains, high-voltage, high-current, and unknown-energy work in a rated guarded station with qualified personnel. Instruments, probes, leads, fusing, isolation, clearance, and enclosures must match the actual source and measurement category. Never defeat protective earth, guards, interlocks, or overcurrent protection.
- **Batteries:** Apply chemistry-specific charging, storage, transport, containment, and fire controls. Reject damaged, swollen, hot, deeply discharged, unknown, or modified packs. Prevent shorts; stop on abnormal voltage, temperature, odor, sound, or shape.
- **Thermal and mechanical:** Bound temperature, duty cycle, pressure, stored energy, motion, pinch/projectile hazards, and fixture stability. Guard and uncouple outputs. Sensors do not replace protective controls.
- **Probes and instruments:** Confirm bandwidth, maximum input, common-mode range, grounding, isolation, attenuation, loading, and power ratings. A grounded probe clip can short a node through protective earth. Use a reviewed differential or isolated arrangement where references differ; never remove safety earth to create isolation. Secure leads and minimize exposed conductors.

Record deviations, damage, protective-device operation, and overloads. A reading does not prove safety or representativeness.

## Calibration, trigger, and baseline

Record instrument and firmware identity, calibration status/due date, probe and fixture, compensation/zeroing, attenuation, coupling, bandwidth, sample rate, gain, filters, reference, clock, trigger source/level/position, pre-trigger interval, averaging, and relevant environment. Preserve raw acquisitions when permitted and record each transform.

Prove the observation path with a known reference. Capture a healthy baseline, noise/reset control, and known-unobserved case; reacquire after setup changes. A stable trace, automatic trigger, decoder label, or calibration sticker is not an oracle. Report missed triggers, clipping, saturation, aliasing, loading, drift, drops, and observer effects.

## Fault and stress bounds

Prefer retained benign fault records. Active work needs separate approval for variables, closed ranges, sampling, repetitions, dwell/duration, energy/thermal limits, reset policy, abort thresholds, and prohibited regions. Bounds come from ratings, characterization, and approved safety limits—not escalation. Do not cross destructive thresholds.

Preassign each attempt a case ID. Report the full denominator: planned, attempted, validly stimulated/observed, reset, no-effect, observer-lost, aborted, and not run. Calculate deviation only over cases with valid stimulus, trigger, target state, and independent decision observation; retain every category. Never drop resets, capture failures, outliers, or stopped cases to improve a rate. Reset, malformed output, timing shift, or status change alone is not a security-decision fault.

## RF containment and regulatory ownership

Classify the setup before energizing it:

- A **conducted** test confines RF to rated cables, connectors, couplers, attenuators, and loads. Verify impedance, frequency/power ratings, heat, receiver protection, and leakage. Leakage through an antenna, cable, enclosure, or unintended radiator creates a radiated concern.
- A **radiated** test intentionally or foreseeably couples through space. Use only an approved chamber/site with documented confinement, controlled access, and approved frequency, power, modulation, antenna, duration, and stop criteria. A shield box or low-power setting is not proof of containment.

Name the spectrum/regulatory and equipment/site owners. They determine licensing, authorization, interference controls, and records; assessors cannot self-approve compliance. Independently monitor confinement. Stop on leakage, unexpected receivers, emergency-communications risk, or out-of-boundary signals. Reception authority does not confer transmission authority. Never jam, replay third-party traffic, collect live credentials, or use live control identifiers.

## Defensive lifecycle companions

Route findings to controls covering normal, recovery, service, and retirement paths:

- inventory hardware/firmware, acquisition provenance, active slot, configuration, and key ownership;
- verify every boot handoff and recovery path against protected trust anchors; separate measurement from enforcement;
- authenticate updates, bind model/revision/region/transaction, verify full installation and activation, and fail safely across interruption;
- enforce anti-rollback across normal, alternate, recovery, factory, and service paths, with approved exceptions and auditable monotonic state;
- govern debug, test pads, consoles, boot straps, and service credentials by lifecycle; production access is disabled or strongly authorized, time-bounded, logged, and reviewed;
- decommission by revoking identity/authority, removing keys and sensitive configuration from all storage, clearing queues, and retaining verification;
- use controlled engineering workstations with named administrators, least privilege, approved integrity-checked tools, protected credentials, removable-media controls, logging, and patch/reimage ownership; separate them from ordinary browsing and uncontrolled networks;
- segment lab, update, management, safety, and production paths with default-deny routing and governed transfer points;
- maintain tested images, protected offline backups, key-recovery ownership, spares, and reconstitution that restores trust and safe configuration, not only availability.

## Closeout

Return power, firmware, boot/debug, protections, network/RF, interlocks, queues, instruments, and guards to baseline. Verify health independently; quarantine uncertain devices. Retain only necessary redacted evidence with acquisition lineage, calibration/trigger metadata, denominators, stop events, cleanup, custody, and claim limits. Rollback cannot undo a delivered signal, update, command, or physical action.
