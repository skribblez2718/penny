# Parser and native capability evidence

## Decision

Determine whether a real ingress reaches the claimed parser and which bounded capability follows from a reproducible defect. A decoder name, static warning, crash or harness success is not execution or authority evidence. Read the [overview](overview.md) and [shared method](../method/method.md).

## Reachability and defect comparison

Begin with inspection of the actual receiver, protocol/object shape, process and call path. Use a disposable instrumented fixture only when fault/availability effects and recovery are explicitly authorized. Establish a valid baseline and benign rejection case through the real ingress. Change one field, length, type or state dependency within the approved case space; preserve exact emitted input and receiver-consumed representation.

Predict a concrete invariant: bounds remain valid, types match before dispatch, parser state advances safely, or unauthorized object access does not occur. Reproduce an anomalous case from clean known state and correlate it with independent diagnostics. Ordinary validation or a pre-existing resource failure can explain a failure signal. A wrong harness ABI, hidden preprocessing, missed entry point or inaccurate reset can produce measurement error. Keep these explanations separate.

For mDNSResponder protocol-input safety, preserve the exact component/build and genuine untrusted ingress, input representation and parser state. Use existing crash/build artifacts, vendor advisories and root-cause analysis when active fault testing is not authorized. Keep denial of service, memory/logic defects and distinct privilege violations separate; historical CVEs do not establish current applicability. Use [transport and peer identity](network-and-peer.md) only as supporting guidance where transport or peer state affects reachability.

## Representation and object contracts

Inspect nested lengths, arithmetic width/sign/units, allocation size, stream extents, plane intervals, metadata, fonts and later consumers. Preflight success must refer to the objects actually consumed. Archive class allowlists do not authorize every action carried in those classes; confidentiality of serialized data is a separate [storage](storage-and-lifetime.md) decision.

For IPC, preserve message IDs, descriptor types/counts, rights dispositions, dynamic object types and reply/exception paths. For DriverKit, kernel, VM or coprocessor claims, identify the process/privilege domain where the failure occurred. Do not infer kernel compromise from a user-space service failure or from an off-card verifier accepting a package.

## Capability ladder

Record distinct evidence for reproducible root cause, controlled input influence, controlled read/write, control-flow influence, benign execution, effective identity and boundary crossing. Stop at the earliest stage sufficient for the assigned property. Escalation needs fresh scope and an independent oracle; production crashes must not become larger probes.

Allocator behavior, ABI, memory protection, pointer authentication, mitigation state and target build can change capability. A crafted address, symbolizable return chain or possible gadget is not proof of the actual transition. Use [observation validity](observation-validity.md) to establish code/trace identity and [confinement](platform-confinement.md) for any claim beyond the affected process.

## Automatic and stateful paths

For preview, message, media and fragmented inputs, identify what runs before user interaction and what requires an additional step. Preserve request history, assembly state, initialization and delayed processing. A locally injected parser argument may skip real delivery gates. Historical chains and patch comparisons require exact component/build/ingress support; generic campaign similarity cannot link causal stages.

## Stop, recovery and maximum claim

Stop on unbounded allocation, service instability, unexpected process/identity, or loss of diagnostics or isolation. Restore fixture snapshots and verify clean-state baselines; preserve minimized synthetic input and redacted diagnostics. Report only demonstrated capabilities, with missing ingress, root cause, mitigation, authority and transfer evidence explicit. No executable payload, production exploit chain or persistence recipe is required to preserve the assessment question.
