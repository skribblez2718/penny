# Industrial admission, state and protection comparisons

Read the [industrial evidence contract](ot-protocols.md#evidence-contract), [network contract](../network/experiment-contract.md) and [shared method](../method/method.md). All authorization, uncoupled-fixture, independent-control/oracle, stop, restoration and claim-limit obligations apply. Designs only; no acceptance. Each row names its variable, observation and interpretation limit. Preserve known configuration, both-ended traces and pre/post state. Cleanup cannot retract delivery.

<a id="iec-60870-5-104"></a>

<a id="iec-104-transfer-state-command-and-telemetry-comparisons"></a>
<a id="iec-60870-5-104-transfer-state-commands-and-monitoring"></a>

## IEC 60870-5-104 — transfer state, commands and monitoring

Use an uncoupled station/master simulator with independent point/event history.

- <a id="iec-60870-5-104-q1"></a> **Transfer liveness.** Vary TCP reachability and valid STARTDT/STOPDT state; observe APDU exchange and transfer/ack state. A socket alone proves no data-transfer readiness.
- <a id="iec-60870-5-104-q2"></a> **Point interpretation.** Vary numeric address/type singly against known station/common-address and point fixtures; observe decoded values and read grants. Wrong mapping is not denial.
- <a id="iec-60870-5-104-q3"></a> **Command state.** Compare allowed/denied direct and select/execute operations with valid/invalid selection; observe command audit and simulated output. Acknowledgement is not actuation.
- <a id="iec-60870-5-104-q4"></a> **Telemetry acceptance.** Compare approved/wrong publishers and cause/state combinations; observe master acceptance and known event history. Arrival is not trusted telemetry.
- <a id="iec-60870-5-104-q5"></a> **Origin and protection.** Vary asserted origin, fresh/replayed test proofs and TLS/application identity separately; observe validation and accepted principal. Encryption alone grants no command rights.
- <a id="iec-60870-5-104-q6"></a> **Management mutations.** Compare permitted/denied clock, reset, session and parameter transitions; observe actual simulator state and queued telemetry. Reconnects can misattribute effects.
- <a id="iec-60870-5-104-q7"></a> **File/private parser paths.** Compare entitled/forbidden file/private-type requests and valid/changed frames in an instrumented stack; observe file audit, parser dispatch and health separately. Faults prove no execution.
  <a id="iec-61850-mms"></a>

<a id="mms-association-object-control-and-subscriber-experiments"></a>
<a id="iec-61850-mms-associations-objects-goose-and-sv"></a>

## IEC 61850 — MMS associations, objects, GOOSE and SV

Keep routed MMS and GOOSE/SV consumers separate in an uncoupled fixture.

- <a id="iec-61850-mms-q1"></a> **Protocol provenance.** Compare declared endpoint with actual MMS association and configured inventory; observe layered handshake/dispatch. Port identity is insufficient.
- <a id="iec-61850-mms-q2"></a> **Association trust.** Compare trusted/wrong peers and valid/absent synthetic proofs; observe peer validation before proof release and accepted identity. Separately compare protected/unprotected synthetic credentials at the wire boundary; retain captured wire representation and known observer coverage. Peer validation, credential visibility and accepted identity are separate outcomes. Wrong capture placement or missing controls is inconclusive; redact/discard canaries and restore trust/sessions. Authentication is not confidentiality; association is not object authority.
- <a id="iec-61850-mms-q3"></a> **Model readership.** Compare allowed/denied data-model/value reads; observe service audit and synthetic object canaries. Discovery and value grants differ.
- <a id="iec-61850-mms-q4"></a> **File-service grants.** Compare entitled/forbidden list/read/write on synthetic files; observe file-service identity, backing bytes and restoration. Object-read rights imply no file grant.
- <a id="iec-61850-mms-q5"></a> **Control state.** Vary functional constraint, role and direct/SBO state separately; observe control dispatch and independent non-actuating state. Acceptance is not process effect.
- <a id="iec-61850-mms-q6"></a> **Publisher trust.** Compare intended/wrong GOOSE/SV publishers and fresh/reordered/replayed frames; observe consuming application state. Keep identity, ordering, freshness and integrity distinct from MMS.
- <a id="iec-61850-mms-q7"></a> **Transport and BER parsing.** Vary valid/changed transport framing and BER lengths/types independently in a disposable instrumented stack; observe reassembly, decoder rejection and health. A fault proves no authority/execution.
  <a id="ethernetip"></a>

<a id="ethernet-ip-session-object-backplane-and-process-control-boundaries"></a>
<a id="ethernetip-44818-and-industrial-discovery"></a>
<a id="ethernetip-sessions-cip-objects-and-process-controls"></a>

## EtherNet/IP — sessions, CIP objects and process controls

Use a disconnected chassis/simulator with known slots, tags and files; cryptographic acceptance grants no per-action rights.

- <a id="ethernetip-q1"></a> **Exposure provenance.** Compare TCP/UDP identity and passive records with known device/listener inventory; observe endpoint provenance. Advertisement proves no operation grant.
- <a id="ethernetip-q2"></a> **Session admission.** Compare valid/absent/invalid proof while holding session framing valid; observe accepted client identity independently of handle allocation. A handle may only correlate requests.
- <a id="ethernetip-q3"></a> **Object readership.** Vary role and standard/vendor class/instance/attribute; observe authorizer and synthetic value. Public identity data need not imply protected reads.
- <a id="ethernetip-q4"></a> **Tag scope.** Compare allowed/denied names/types/definitions/values against known tag inventory; observe returned canaries and grants. Listing does not settle value access.
- <a id="ethernetip-q5"></a> **File scope.** Compare permitted/denied configuration/firmware/log reads in bounded synthetic files; observe exact bytes and file audit. No real-secret extraction.
- <a id="ethernetip-q6"></a> **Backplane reach.** Vary explicit route/slot within a closed chassis graph; observe dispatch and owned destination. Reachability is not destination authority.
- <a id="ethernetip-q7"></a> **Message routes.** Compare connected/unconnected routes for one logical operation and fixed principal; observe per-route authorizer/state. Different framing is not equivalent enforcement.
- <a id="ethernetip-q8"></a> **Attribute/tag mutation.** Compare allowed/denied writes to one non-actuating fixture; observe readback and writer identity. Status is not committed state.
- <a id="ethernetip-q9"></a> **Program protection.** Vary keyswitch and source/external-access protection on a disconnected model; observe effective policy, selected write/program path and committed state. A blocked tag write does not settle program authority.
- <a id="ethernetip-q10"></a> **Process controls.** Compare allowed/denied stop/reset/fault/interface operations in a simulator; observe management state/health independently of reads. No live control effects.
- <a id="ethernetip-q11"></a> **Channel protection.** Compare explicit versus implicit traffic under configured security modes with test keys; observe disclosure, altered-message acceptance and replayed-state acceptance separately. One protected channel does not cover the other.
- <a id="ethernetip-q12"></a> **Session resources.** Compare distinct connected-session lifetimes within owner limits; observe allocation, known-good-client health and release. Delay alone proves no exhaustion; restore sessions.
  <a id="profinet"></a>

<a id="profinet-transport-roles-topology-and-process-changing-authority"></a>
<a id="profinet-transport-roles-topology-and-process-authority"></a>

## PROFINET — transport roles, topology and process authority

Use independent device inventory and non-actuating state; identification, configuration, process data and alarms have separate grants. Wrong interfaces can mimic denial.

- <a id="profinet-q1"></a> **Transport selection.** Compare Layer-2 DCP/realtime and routed CM-RPC paths with actual dispatch/captures; keep S7 engineering separate. Port reach proves no raw-Ethernet path.
- <a id="profinet-q2"></a> **Role/security class.** Vary declared controller/device/supervisor role against configured security class; observe accepted role and policy. Unsupported roles invalidate denial comparisons.
- <a id="profinet-q3"></a> **Inventory disclosure.** Compare entitled/forbidden discovery and I&M fields against known station/IP/vendor/firmware/serial/module inventory. Observe returned bytes; public metadata is not control.
- <a id="profinet-q4"></a> **Module interpretation.** Vary slot/subslot/record-index against known topology/expected modules; observe resolved object. Stale maps can mimic policy failure.
- <a id="profinet-q5"></a> **Mutation authority.** Compare allowed/denied configuration, parameter, cyclic-output and reset actions in an uncoupled model; observe committed state/integrity validation. Admission is not process effect.
- <a id="profinet-q6"></a> **Effect classification.** Compare inspection with same-value writes, LED actions, cyclic relations and malformed-frame probes; observe dispatch, state/resources and health independently. Unchanged values do not make writes passive; effects need separate authorization.
- <a id="profinet-q7"></a> **Segmentation and freshness.** Compare allowed/denied raw-Ethernet and routed edges in a closed graph; observe both ends. Separately compare fresh/replayed test streams and accepted state; disclosure is not spoofing/replay authority.
  <a id="udp-bacnet"></a>

<a id="bacnet-identity-priority-state-and-secure-path-authority"></a>
<a id="bacnet-identity-priority-retained-state-and-secure-paths"></a>

## BACnet — identity, priority, retained state and secure paths

Use synthetic devices/non-actuating properties and simulated time; clean up subscriptions and retained commands.

- <a id="udp-bacnet-q1"></a> **Responder evidence.** Compare valid/invalid fixture replies with parsed device responses and both-ended capture. Successful UDP send establishes no responder.
- <a id="udp-bacnet-q2"></a> **Object identity.** Vary device ID/IP/object reference singly against known inventory; observe resolved target. Duplicate IDs and stale discovery misattribute access.
- <a id="udp-bacnet-q3"></a> **Property readership.** Compare allowed/denied device/object-list/present-value reads; observe known canaries and authorizer. Discovery is not property authority.
- <a id="udp-bacnet-q4"></a> **Historical/file scope.** Compare allowed/denied trend/alarm/schedule/file reads by class; observe exact synthetic records/bytes. A grant in one class does not cover others.
- <a id="udp-bacnet-q7"></a> **Property mutation.** Compare allowed/denied writes on one non-actuating property; observe effective state and principal. Acknowledgement proves no commit.
- <a id="udp-bacnet-q8"></a> **Priority selection.** Vary writer/priority and relinquishment against known supervisory values; observe priority array and effective value. Accepted storage need not win arbitration.
- <a id="udp-bacnet-q9"></a> **Retained commands.** Compare reset/restoration with fresh-state controls; observe surviving priority entries and effective values. A session close need not remove authority; clear retained commands.
- <a id="udp-bacnet-q10"></a> **Input substitution.** Vary out-of-service state and permitted/denied synthetic input writes; observe substitution source and effective present value. No physical input/actuator coupling; writable storage alone proves no substitution.
- <a id="udp-bacnet-q11"></a> **Future operating windows.** Compare entitled/forbidden schedule/time changes using simulated clock; observe stored schedule and later non-actuating effect. Immediate inactivity proves no future safety.
- <a id="udp-bacnet-q12"></a> **Management admission.** Compare allowed/denied DCC and ReinitializeDevice with configured required/optional/absent test passwords; observe admission, communication/reinitialization state and recovery. Password omission need not violate policy; no real restart.
- <a id="udp-bacnet-q13"></a> **Secret/message protection.** Compare synthetic management secrets and fresh/replayed state-changing messages with test-key captures and accepted state. Visibility is not reusable authority; redact values.
- <a id="udp-bacnet-q14"></a> **Secure/parallel paths.** Compare trusted/wrong BACnet/SC peers on direct/hub paths and separately enabled UDP routes; observe certificate validation and per-operation grants. Secure transport does not close a weaker parallel path.

BACnet routing and BBMD state remain separate: [router discovery](ot-protocols.md#bacnet-router-discovery-and-routed-reachability), [distribution lifecycle](ot-protocols.md#bacnet-bbmd-registration-and-broadcast-distribution-lifecycle). Modbus, DNP3 and OPC UA: [industrial chooser](ot-protocols.md#family-decision-chooser).
