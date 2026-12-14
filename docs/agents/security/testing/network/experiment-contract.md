# Network decision and evidence contracts

## Applies when

Deriving an experiment from a network-service decision page. Read the
[shared method](../method/method.md) first. The method owns authorization, effect classes,
capability stages and the report format; this page binds those obligations to
network observations. Neither grants permission to test a system.

## Contract composition

A design consists of the question-specific section, its page's experiment and
evidence contract, this network contract and the shared method. A common heading,
listener, tool or protocol is not evidence that two questions are equivalent.
Each decision retains its own baseline, changed variable, oracle and claim ceiling.
Do not mark HYP or PoC acceptance merely because these fields are present.

The page's decision identifies the authoritative consumer. Before execution,
write the concrete intended decision and outcomes for the exact fixture. In an
inventory or applicability comparison, the null is agreement with independently
known fixture identity/state, not a presumption that the service is safe. In an
authority comparison, the null is the declared permitted/denied operation. In a
parser comparison, it is the declared logical message and resulting state. A
violation needs an independently corroborated contradiction of that expectation.

### Hypothesis obligations

| Requirement | Local evidence obligation                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HYP-01      | The question's goal/property names the protected decision; identify its subject, object and intended rule in the fixture.                                       |
| HYP-02      | Trace the named decision from lower-trust bytes, identity or stored state to the actual parser, authorizer, consumer or commit point.                           |
| HYP-03      | Bind the section's null to concrete permitted/denied or known-state outcomes before execution.                                                                  |
| HYP-04      | Bind the violation to a distinguishable independent observation, not a scanner label or status code.                                                            |
| HYP-05      | Evaluate the local benign explanation and measurement failure; retain competing explanations that predict the same signal.                                      |
| HYP-06      | Record exact implementation/build and observation date, effective configuration, peer/role, route, representation, prior protocol state and observer placement. |
| HYP-07      | Instantiate the local comparison with a valid baseline and benign/negative control. Name each changed variable and the independent oracle.                      |
| HYP-08      | Predeclare each case's expected response and authoritative effect. A failed baseline, lost oracle or invalid protocol state is inconclusive.                    |
| HYP-09      | Prefer inspection/passive evidence; active escalation needs the applicable method classes, exact effects and limits, stop triggers and tested recovery.         |
| HYP-10      | Use the section's ceiling; enumerate untested identities, routes, builds, state histories and downstream consumers.                                             |

### PoC obligations

| Requirement | Network-specific record                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| POC-01      | Component/artifact identity, exact observed build, effective configuration, route/hops, protocol role and observation date.        |
| POC-02      | Authorization reference and all effect classes; source, destination, principal/data scope, rate/effect limits and stop conditions. |
| POC-03      | Ownership of every synthetic principal, tenant, record, queue, file, device, key, resolver, relay and endpoint.                    |
| POC-04      | Minimized original interaction with valid baseline and benign counterexample; no imported source payloads or product chains.       |
| POC-05      | Pre-state, serialized interaction, original response/artifact, independent effect and post-state at the named decision.            |
| POC-06      | Separate reachability, influence/control, benign execution/mutation, effective identity/capability and supported impact evidence.  |
| POC-07      | Confounders, blocked/failed cases, observer loss, instrumentation changes and reproduction under the same prerequisites.           |
| POC-08      | Restoration evidence and delayed/external-effect inspection, not merely a successful rollback command.                             |
| POC-09      | Redaction/retention record; no reusable live credentials, third-party content or unnecessary packet bodies.                        |
| POC-10      | Link fix-verification observations to the PoC and route repair to the existing defensive owner.                                    |

## Choose the lowest sufficient experiment

- **Discovery and applicability:** reconcile inventory, process/socket ownership,
  selected handler and direct observation. A banner is a candidate identity. A
  missing reply can be routing, loss or an unhealthy observer. Inspect before
  opening a connection; do not expand the approved graph from discovered names.
- **Authentication and authority:** compare synthetic accepted, invalid/absent and
  authenticated-but-denied principals against the same object and operation.
  Service admission, delegated identity, object policy and downstream consumer
  authority need separate observations. A prompt or login does not settle them.
- **Protocol state and parsing:** keep envelopes and prior state valid while
  varying the local field, ordering, representation or state transition. Observe
  the actual consumer and state, including incomplete assemblies and failures.
  Use disposable instrumented builds for malformed or crash-prone cases; a crash
  proves neither memory corruption nor execution.
- **Relay/coercion and credential lifetime:** use only synthetic lab principals,
  initiating and accepting services and owned destinations. Compare binding,
  replay/expiry and intended service identity, then independently observe the
  resulting principal and permitted operation. Do not retain captured credentials.
- **Pivot/tunnel and segmentation:** declare a closed source/destination graph,
  permitted and denied edges, address families and resolver paths. Compare both
  ends and the enforcement point. A tunnel handshake does not prove forwarding;
  forwarding does not prove target application authority. No recursive expansion.
- **Privileged consumers:** inspect selection and authority before attempting any
  harmless lab effect. Observe worker identity, local effect and downstream
  acceptance separately. Use no shell, persistence, executable artifact or
  production deployment merely to demonstrate control. Instrumented substitutes
  can establish a branch without proving the unmodified runtime executes it.
- **OT, hardware and payment:** use a simulator or uncoupled device with no live
  actuator, financial settlement, shared power or production control connection.
  Inspect safety coupling before even a read: requests can have device effects.
  Protocol acknowledgment, simulated state and physical consequence are different
  claims. An unavailable safe fixture blocks escalation, not the retained question.

## Stop, restore and limit the claim

For each local comparison declare the actual effect ceiling and recovery owner.
Stop on unexpected data/principal, unlisted destination, health degradation,
new physical coupling or inability to attribute the selected handler. Do not
invent numerical rates from a method example: use the engagement's limits.
Reconcile timeouts and cancellations before retrying any consequential operation.

Check queues, retained messages, subscriptions, sessions, routes, cached policy,
exports, snapshots and scheduled jobs after restoration where applicable. A local
rollback cannot retract a delivered message, disclosed value or external effect.
Report missing cleanup evidence rather than calling the fixture restored.

A lab-only effect establishes that build and fixture. Record debug options,
modified clients, trust-store changes, test keys, disabled protections and altered
network topology. Transfer to production requires separate applicability evidence.
A current primary source or directly observed controlled behavior is required for
any version-sensitive claim; historical product/advisory labels are not facts.

## Review state

These contracts are design obligations, not executed PoCs or acceptance receipts.
Keep missing fixture details, technical applicability, source completeness and
expressive-independence checks visible. Independent reviewers must assess the
complete composition and its local distinctions before any terminal disposition.
