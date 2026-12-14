# OT process safety and controlled security work

## Applies when

Use this guide when security work could reach an OT process, safety function, actuator, controller, engineering station, or queued command. Apply the [shared method](../method/method.md), [hardware contract](lab.md#evidence-contract), [OT decisions](overview.md), and applicable [protocol guide](ot-protocols.md#evidence-contract). It grants no operating, maintenance, radio, or test authority.

Default to inventory/source review, retained event/process records, and approved passive captures. Next use an inert model, prerecorded case, or uncoupled simulator with synthetic identities. Never use a live process to close an evidence gap.

## Ownership and management of change

The process owner determines whether a system is live, safety-related, qualified, redundant, in maintenance, or uncoupled. Before active or state-changing work, use site management of change (MOC). Record rationale, assets/modes, hazard review, dependencies, qualification impact, test/acceptance plan, window, permit or lockout/tagout (LOTO), fallback, recovery owner, approvals, and evidence. An update, vendor instruction, assessor request, or login is not MOC approval.

Name process/control owners, safety authority, operations/test leads, permit/LOTO authority, local operator, observers, and recovery decision maker. Any stop authority may stop work. Only the process/site authority approves return to service; assessors cannot declare process safety.

## Establish the safe envelope

The process owner defines the safe envelope from the hazard analysis and equipment state: modes, material/energy, limits and rates, timing, controller/protection state, environment, local staffing, prohibited transitions, stop thresholds, and safe hold, shutdown, or evacuation. Cybersecurity evidence cannot replace process-safety analysis.

Map supervisory, controller, safety, local, maintenance, wireless, gateway, replay, schedule, redundant, remote, restart, and retry paths; reconcile drawings/inventory with as-built state. Shared power, field wiring, radio, process material, actuator coupling, or production routing defeats isolation.

Keep interlocks, trips, guards, alarms, relief, and safety functions in service unless site safety process governs maintenance. Never bypass protection to expose a result. Confirm work cannot consume protection margin or mask a demand. Configuration alone does not prove protection availability.

## Permit, isolation, and local control

Follow site permit-to-work and LOTO for hazardous energy and process isolation. Authorized site roles select isolation points, apply locks/tags, verify energy state, control keys and shift transfer, and release permits. Network disconnect, software inhibit, emergency stop, controller mode, or displayed zero does not replace required physical isolation.

Define local presence, trustworthy indications, manual/independent control, communications, and authorized safe-state action if remote control or telemetry fails. Verify fallback without an unapproved demand. If fallback depends on the system under test, redesign or block work.

## Warning: a same-value write can actuate

**Treat every write as active, even when it writes the value already displayed or later restores the original value.** Writing the same value can trigger edge or command semantics, select/operate state, pulse outputs, priority changes, latches, watchdogs, recipes, recalculation, counters, timestamps, audit actions, retries, downstream forwarding, or device-specific side effects. Readback equality does not prove that no command was dispatched or no physical effect occurred. Toggle-and-restore is never a passive control, and restoration does not undo a delivered action.

Use retained evidence or an inert simulator for write semantics. Any authorized benign change needs process-owner approval of object, representation, route, lifecycle/state, and independent effect observers. Stop if semantics or coupling remain unknown.

## Synchronized execution and observers

Use a run sheet and one conductor. Before each case, roles confirm target, mode, envelope, interlocks, communications, observers, stop phrase, and recovery. Synchronize clocks and record residual skew; otherwise use an event marker and preserve ordering uncertainty.

Observe layers independently as applicable:

1. emitted command and acting identity;
2. gateway or receiver acceptance;
3. controller interpretation and committed state;
4. safety-system and interlock state;
5. process variable from an independent instrument or historian whose health is proven;
6. physical equipment state observed locally; and
7. alarms, downstream dispatch, queues, retries, and operator receipt.

Acknowledgement, echoed value, controller tag, HMI display, historian sample, or no alarm cannot alone prove effect or safety. Stop on observer loss, clock ambiguity, wrong mode, degraded protection, unexplained movement, stale data, communications loss, new alarms, or envelope breach.

## Redundancy, queues, and rollback

Map active/standby, voting, failover, shared I/O, replicated configuration, and common dependencies before testing. Redundancy can repeat, mask, or delay an effect; it is not isolation. Record which member was active and verify state on every member and shared field device. Do not provoke failover on live equipment merely to prove a security property.

Inventory pending writes, schedules, batch steps, buffers, messages, retries, controller queues, sessions, and recovery jobs. Rejected or disconnected commands may execute after reconnection, role change, reboot, or failover. Freeze/drain only by approved procedure; verify source, intermediary, and consumer. A clear display does not prove cancellation.

Rollback is configuration, not a safety control. It may not restore counters, mode, recipes, calibration, retentive memory, safety signatures, identity, queues, or delivered actions. Define forward recovery and safe state too. Validate backups, compatibility, trust anchors, anti-rollback, and controller/safety configuration before the window.

## Defensive change companions

Route findings through MOC and qualification for the complete lifecycle:

- bind firmware and configuration to exact equipment, revision, slot, safety qualification, and installed state;
- verify normal, alternate, recovery, and service boot paths; authenticate updates and enforce approved anti-rollback policy without blocking authorized safe recovery;
- govern debug and maintenance access by lifecycle state with named authorization, time limits, logging, and closure verification;
- harden and inventory engineering workstations, restrict administrative and removable-media use, protect credentials, verify tool and project-file integrity, and own patching and known-good reimaging;
- segment enterprise, engineering, management, controller, safety, vendor, wireless, and lab paths with default-deny policy and monitored, owner-approved transfer points;
- test recovery using inert or offline replicas, protected backups, replacement equipment, local operating procedures, and loss-of-communications assumptions;
- decommission by removing process access, remote trust, keys, identities, licenses and sensitive configuration; clear retentive and redundant storage and verify disposal evidence.

Controls must not defeat deterministic operation, safety response, local control, recovery, or qualified configuration. Record compensating controls and exception owner.

## Closeout and evidence

After each case, account for commands, queues, alarms, overrides, permits, locks/tags, sessions, routes, firmware/configuration, controller/safety state, redundancy, process variables, and equipment. The site authority checks return to service and releases permits. Retain the approved run sheet, MOC/permit references, exact artifact and configuration identity, synchronized observations, observer health, baseline/control, stop events, restoration evidence, unresolved deviations, and maximum claim. Minimize retained process data; preserve original/derivative lineage under approved custody and retention.
