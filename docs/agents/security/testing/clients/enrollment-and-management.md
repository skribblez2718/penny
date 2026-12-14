# Enrollment and management authority

## Decision

Determine whether device admission, user authentication and management operations are independently authorized and bound to the intended device and administrator. A serial, profile, attestation chain or agent installation can identify a route without authenticating its possessor. Read the [overview](overview.md) and [shared method](../method/method.md).

## Admission comparison

Use a separate lab organization with owned devices and synthetic users/administrators. Establish a valid enrollment with independently observed device association. Compare one missing or mismatched proof, device binding or enrollment route; include a benign rejected case without changing unrelated prerequisites. Inspect server-side association and assigned authority, not only a success screen.

The intended outcome rejects admission or limits management when proof is absent. A synthetic association or management effect under an unauthorized fixture identity contradicts it. Pre-existing enrollment or an intended self-service policy can explain success. Cached profiles, a different server or incomplete reset can mislead the observer. If a clean denied/allowed pair is unavailable, leave the comparison blocked.

## Device proof versus user authority

Record which challenge establishes device possession, which authenticates the user, and which authorizes each management operation. Attestation must be interpreted with its key, challenge, context and freshness; acceptance of a chain is not user authentication. Serial-format observations do not prove an authentication weakness.

Compare automated, alternate and self-service routes only under the same declared policy. Separate local restrictions from server enrollment checks and transport protection from operation authorization. Do not import historical deployment defaults or uncertain protocol behavior as current facts.

## Management effect and delegation

Inventory the actual administrator role, device scope, policy assignment and agent capability. In the owned fixture, compare an allowed low-effect action with the same action under a denied role or unassociated device, observing committed policy and agent behavior independently. Server configuration that redirects an agent, script delivery and enterprise-profile visibility are separate boundaries, not consequences of enrollment count alone.

If directory tickets, device identity material or process arguments are involved, use synthetic credentials only. [Caller authority](caller-authority.md) owns delegated operations; the identity/directory testing owner is needed before drawing a ticket-authorization conclusion. Exposure of a credential-looking string does not prove usable impersonation. Never retain reusable material to strengthen the report.

## Recovery and claim limits

Enrollment can trigger delayed policy, application installation, lock, wipe or persistent management. Do not issue those actions merely to show administrator power. Use inspection when effect scope or device recovery is unknown. Establish restoration ownership and export only minimized synthetic evidence before an authorized change.

Report the exact admission or management operation, device, role and observed authority. A compromised lab administrator does not establish unrestricted fleet control. Remove fixture associations and profiles only within the approved recovery plan, account for queued jobs, restore normal policy and confirm device state. Missing original bodies, current protocol support and untested alternate routes remain explicit review gaps.
