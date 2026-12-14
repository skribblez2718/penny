# Lifecycle and detection evidence

Read the [overview](overview.md), [shared method](../method/method.md) and [analysis fidelity](analysis.md). Assess lifecycle and visibility without installing persistence, tampering with logs, hiding a process or intercepting real credentials.

## Lifecycle transitions

Separate configuration presence, one invocation, recreation after removal, survival across restart and survival across replacement/update. Null behavior follows the intended lifecycle and revocation policy; a violation is an independently observed retained or recreated capability beyond that contract. A single surviving process proves neither reboot persistence nor a parent mechanism.

Inspect activation, PID-1/service/scheduler chains, templates, installer repair loops, watchdog configuration and attachment ownership. In a separately authorized disposable fixture, use an existing harmless mechanism and synthetic marker to compare normal completion with the specific restart or cleanup transition. Observe the recreating parent and resulting identity. Active-file replacement may be undone by a template or management plane; a runtime repair loop does not establish reboot survival. A pinned object may survive only while its actual attachment or owner does.

Treat open, disable and reset of a watchdog as different effects with different risk. Do not reboot a production or safety-critical appliance to settle a claim. Record untested firmware update, boot, external-management and delayed-effect paths; cleanup of one visible instance does not revoke every source of recreation.

## Detection and attribution

The property is that the relevant authoritative effect is observable through the claimed collection path. Compare a known synthetic event and matched benign non-event with independent process, object and committed-state evidence. Record sensor position, event class, thread/process scope, namespaces, timing, retention, filtering and collection loss. Emission, collection, alerting and response are separate outcomes.

Executable identity can differ from process name, argv, backing path or an apparently normal service response. Mount-specific process views, rewritten directory/Netlink records, forged end-of-enumeration results and reader-specific bytes can invalidate one inventory without changing every underlying object. A normal syscall-table pointer or unchanged disk file does not prove the observed policy or executed bytes were authentic. Compare independently acquired state; do not implement concealment to test it.

Attach/debug/JVM/BPF behavior is bounded by effective permissions, process instance and lifecycle. Short-lived activity may be missed; load-time evidence can precede later observation loss. Report success returns separately from underlying effects and compare client-visible responses with edge and backend records. A selective proxy transformation or missing backend log may reflect a different processing location rather than no operation. Timestamp disagreement needs chronology and retention analysis, not automatic attribution to tampering.

## Credential and channel limits

Inspect token-handling paths independently of surrounding authentication configuration, using canaries rather than real secrets. Home stores, process environments, PAM helpers, service drop-ins and command lines have different readers and lifetimes. Readability proves exposure to the observed principal, not validity, account access or rotation failure. Use [credential acceptance](host-privilege.md#credentials-and-sessions) for those claims.

A control channel can use passive filtering or an existing protocol without a listening port. Assess only synthetic traffic between owned endpoints and record intermediary transformations and the actual boundary observation. Protocol-shaped bytes, mail-like traffic or STARTTLS appearance do not establish authenticated secure control. Do not create covert channels, move third-party data or alter detection controls. Negative evidence remains limited to the exercised event, vantage, lifecycle and retention window.
