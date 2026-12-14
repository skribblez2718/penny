# Industrial protocol decisions

## Evidence contract

Apply [method](../method/method.md)/[contract](../network/experiment-contract.md). Failed controls: inconclusive. Uncoupled simulator only: no actuator/shared power/production control. Isolate parser/relay/resources; stop on coupling. Restore files/sessions/caches/queues/delayed work; delivery is irreversible. Delegation/stale state/retries/repaired bytes/capture loss mislead; modified fixtures limit transfer.

transition map: exact questions/designs/caveats/preimages, not equivalence/completeness/currency/independence/acceptance.

<a id="modbus-endpoint-semantics-function-authority-and-process-effects"></a>
<a id="modbus"></a>
<a id="modbus-endpoint-register-and-function-authority"></a>

## Modbus — endpoint, register and function authority

- <a id="modbus-q1"></a> **Transport/profile and reachability.** Compare declared TCP/serial/Security profile and allowed/denied paths; observe endpoint identity and both-ended traces.
- <a id="modbus-q2"></a> **Gateway and register interpretation.** Vary Unit ID, address base, scaling or byte/word order singly; compare known simulator values with decoded results.
- <a id="modbus-q3"></a> **Passive disclosure.** Compare known device/function/register activity with retained traffic; reconcile inventory and capture gaps without sending writes.
- <a id="modbus-q4"></a> **Read and diagnostic grants.** Compare permitted/denied read, diagnostic, file-record, FIFO and identification functions; observe dispatch and synthetic results.
- <a id="modbus-q5"></a> **Write and process-state gates.** Compare allowed/denied functions/ranges and simulator states; observe committed non-actuating values, not acknowledgements.
- <a id="modbus-q6"></a> **Independent implementation controls.** Separate allowed/denied edges, declared rate/replay policy and malformed frames; observe enforcement, duplicate state and isolated parser/health counters.
- <a id="modbus-q7"></a> **Active-effect classification.** Compare passive captures with same-value writes, toggle/restore and fuzzing in an uncoupled simulator; observe dispatch/state/health. Restoration does not make writes passive.
  <a id="dnp3"></a>

<a id="dnp3-points-telemetry-security-and-management-state"></a>
<a id="dnp3-link-point-control-and-telemetry-authority"></a>

## DNP3 — link, point, control and telemetry authority

- <a id="dnp3-q1"></a> **Link and application identity.** Compare known link addresses/roles with valid application replies and inventory; a port or frame alone is insufficient.
- <a id="dnp3-q2"></a> **Point interpretation and reads.** Vary group, variation, index or class singly against known point/event history and grants; observe decoded values and access audit.
- <a id="dnp3-q3"></a> **File-transfer authority.** Compare allowed/denied list/read of a labeled simulator file; observe file audit and exact bytes apart from point reads.
- <a id="dnp3-q4"></a> **Control transitions.** Compare direct vs select/operate with allowed/denied identities and valid/invalid selected state; observe control audit and independent simulated output.
- <a id="dnp3-q5"></a> **Unsolicited telemetry origin.** Compare approved/wrong owned publishers at an isolated master; correlate accepted source/sequence with historian state, not packet arrival.
- <a id="dnp3-q6"></a> **Protection layers.** Compare protected/unprotected and trusted/wrong/replayed test proofs; observe CRC, authentication, freshness and TLS confidentiality separately.
- <a id="dnp3-q7"></a> **Management authority.** Compare allowed/denied time, counter and unsolicited-report changes; observe clock, reporting state and health independently. Separately inspect or compare allowed/denied application stop/restart against a running uncoupled simulator baseline. Observe authorization, independent application state and recovery; acknowledgement, commit and physical effect differ. Missing observers are inconclusive; restore state. No live interruption.
- <a id="dnp3-q8"></a> **Reassembly and extension consumers.** Compare valid and changed fragments/objects/vendor handlers in an isolated instrumented stack; observe decoding, dispatch and policy/health, not crash-to-authority.

## State/protection chooser

## IEC 60870-5-104 — transfer state, commands and monitoring

<a id="iec-60870-5-104"></a><a id="iec-104-transfer-state-command-and-telemetry-comparisons"></a>[Decisions][r2].
<a id="iec-60870-5-104-q1"></a>[Transfer liveness][r2].
<a id="iec-60870-5-104-q2"></a>[Point interpretation][r2].
<a id="iec-60870-5-104-q3"></a>[Command state][r2].
<a id="iec-60870-5-104-q4"></a>[Telemetry acceptance][r2].
<a id="iec-60870-5-104-q5"></a>[Origin and protection][r2].
<a id="iec-60870-5-104-q6"></a>[Management mutations][r2].
<a id="iec-60870-5-104-q7"></a>[File/private parser paths][r2].

## IEC 61850 — MMS associations, objects, GOOSE and SV

<a id="iec-61850-mms"></a><a id="mms-association-object-control-and-subscriber-experiments"></a>[Decisions][r3].
<a id="iec-61850-mms-q1"></a>[Protocol provenance][r3].
<a id="iec-61850-mms-q2"></a>[Association trust][r3].
<a id="iec-61850-mms-q3"></a>[Model readership][r3].
<a id="iec-61850-mms-q4"></a>[File-service grants][r3].
<a id="iec-61850-mms-q5"></a>[Control state][r3].
<a id="iec-61850-mms-q6"></a>[Publisher trust][r3].
<a id="iec-61850-mms-q7"></a>[Transport/BER][r3].

## EtherNet/IP — sessions, CIP objects and process controls

<a id="ethernetip"></a><a id="ethernet-ip-session-object-backplane-and-process-control-boundaries"></a><a id="ethernetip-44818-and-industrial-discovery"></a>[Decisions][r0].
<a id="ethernetip-q1"></a>[Exposure provenance][r0].
<a id="ethernetip-q2"></a>[Admission][r0].
<a id="ethernetip-q3"></a>[Object readership][r0].
<a id="ethernetip-q4"></a>[Tag scope][r0].
<a id="ethernetip-q5"></a>[File scope][r0].
<a id="ethernetip-q6"></a>[Backplane reach][r0].
<a id="ethernetip-q7"></a>[Message routes][r0].
<a id="ethernetip-q8"></a>[Attribute/tag mutation][r0].
<a id="ethernetip-q9"></a>[Program protection][r0].
<a id="ethernetip-q10"></a>[Process controls][r0].
<a id="ethernetip-q11"></a>[Channel protection][r0].
<a id="ethernetip-q12"></a>[Session resources][r0].

## PROFINET — transport roles, topology and process authority

<a id="profinet"></a><a id="profinet-transport-roles-topology-and-process-changing-authority"></a>[Decisions][r4].
<a id="profinet-q1"></a>[Transport selection][r4].
<a id="profinet-q2"></a>[Role/security class][r4].
<a id="profinet-q3"></a>[Inventory disclosure][r4].
<a id="profinet-q4"></a>[Module interpretation][r4].
<a id="profinet-q5"></a>[Mutation authority][r4].
<a id="profinet-q6"></a>[Effect classification][r4].
<a id="profinet-q7"></a>[Segmentation and freshness][r4].

## BACnet — identity, priority, retained state and secure paths

<a id="udp-bacnet"></a><a id="bacnet-identity-priority-state-and-secure-path-authority"></a>[Decisions][r1].
<a id="udp-bacnet-q1"></a>[Responder evidence][r1].
<a id="udp-bacnet-q2"></a>[Object identity][r1].
<a id="udp-bacnet-q3"></a>[Property readership][r1].
<a id="udp-bacnet-q4"></a>[History/files][r1].
<a id="udp-bacnet-q7"></a>[Property mutation][r1].
<a id="udp-bacnet-q8"></a>[Priority selection][r1].
<a id="udp-bacnet-q9"></a>[Retained commands][r1].
<a id="udp-bacnet-q10"></a>[Input substitution][r1].
<a id="udp-bacnet-q11"></a>[Future operating windows][r1].
<a id="udp-bacnet-q12"></a>[Management admission][r1].
<a id="udp-bacnet-q13"></a>[Secret/message protection][r1].
<a id="udp-bacnet-q14"></a>[Secure/parallel paths][r1].

## BACnet router discovery and routed reachability

<a id="udp-bacnet-q5"></a>
Use a closed multi-network model: list owned sources/routers/network numbers, allowed/denied edges and hop/destination observers. Discovery cannot expand scope.
Compare allowed discovery/destination baseline and denied/unrouted controls; vary only
discovery scope or routed edge, holding identity/payload fixed. Correlate configured graph,
per-hop ingress/egress captures and destination receipts. H0: disclosure/forwarding match
policy; H1: independently observed forbidden disclosure/path. Separate advertisement, actual forwarding and application authority.
Intended routing is benign; stale tables, duplicate network numbers, loss or missing observers
make silence inconclusive. Preserve topology/routes/bytes/pre/post traces; remove synthetic
routes/pending traffic and verify the original graph. Claim observed edges only.

## BACnet BBMD registration and broadcast-distribution lifecycle

<a id="udp-bacnet-q6"></a>
Isolated BBMD/owned foreign device/synthetic receivers in a closed allowlisted graph; separate router discovery/property authority. Inventory authoritative tables,
admission rules, lifetime/clock and allowed/denied recipients. Compare entitled registration/
table changes and unentitled/invalid-proof controls; vary only principal or requested state.
Correlate authoritative tables and BBMD/receiver traces before registration, after acceptance/rejection,
after expiry and explicit removal, with matched inert broadcasts at every stage. Acknowledgement
proves neither registration nor distribution. H0: admitted state/forwarding follow policy and
lifecycle; H1: forbidden state/delivery persists. Static peers/grace/clock skew/cached traffic
may explain persistence; observer loss makes silence inconclusive. Record entry/lifetime/table
deltas and actual recipient set independently. Restore tables, remove registrations and verify
no queued/repeated delivery. Delivery is irreversible, not process control. Unsupported lifecycle operations block
that comparison; do not assume product support.

<a id="opc-ua"></a>

<a id="opc-ua-channel-application-user-and-node-authority-comparisons"></a>
<a id="opc-ua-channel-application-user-and-node-authority"></a>

## OPC UA — channel, application, user and node authority

- <a id="opc-ua-q1"></a> **Listener and endpoint provenance.** Compare discovery advertisements with owned listener/route inventory; observe each actual endpoint separately.
- <a id="opc-ua-q2"></a> **Enforced channel policy.** Compare accepted/denied policy/mode pairs against configured endpoints; inspect actual message protection, not advertisements.
- <a id="opc-ua-q3"></a> **User-token policy and inheritance.** Compare explicit/inherited effective token policies and trusted server certificates; observe synthetic password wire protection and activation separately.
- <a id="opc-ua-q4"></a> **Anonymous activation.** Compare advertised anonymous support with valid/denied activation; independently identify the accepted session principal.
- <a id="opc-ua-q5"></a> **Application certificate trust.** Compare trusted/unrelated/self-signed test applications under fixed endpoint policy; observe validation and accepted application identity.
- <a id="opc-ua-q6"></a> **Client validation before proof.** Compare trusted/wrong owned servers; correlate client trust decision before synthetic password emission with recipient traces.
- <a id="opc-ua-q7"></a> **Namespace resolution.** Compare known URI/node mappings across controlled builds; observe namespace indexes and browse-path-to-NodeId resolution.
- <a id="opc-ua-q8"></a> **Node readership.** Compare anonymous/password/certificate roles on entitled/forbidden nodes; correlate browse/read results with an independent entitlement matrix.
- <a id="opc-ua-q9"></a> **Write authority.** Compare advertised UserAccessLevel with allowed/denied writes to one non-actuating variable; observe principal audit and independent readback.
- <a id="opc-ua-q10"></a> **Method authority.** Compare allowed/denied users calling a harmless method; observe effective principal and independent simulator effect, not Call status alone.
- <a id="opc-ua-q11"></a> **History scope.** Compare entitled/forbidden nodes and time ranges with fixture synthetic history; observe returned markers and service audit.
- <a id="opc-ua-q12"></a> **File methods.** Compare allowed/denied read/write of synthetic FileType objects; observe backing bytes, storage identity and restored state.
- <a id="opc-ua-q13"></a> **Subscription lifecycle.** Compare entitled/forbidden monitored data/events; correlate synthetic changes with receiver evidence and post-close resource release.
- <a id="opc-ua-q14"></a> **Failure accounting.** Compare valid/invalid activation within owner limits; observe account/session counters and shared operator health, not rejection alone.
- <a id="opc-ua-q15"></a> **Self-trust challenge use.** Compare labeled test-certificate challenges and intended/wrong application proofs in HTTPS authentication; observe application acceptance apart from user authentication.
- <a id="opc-ua-q16"></a> **Cross-server signature binding.** Compare two owned trusted peers with matched/mismatched challenges; observe proof provenance and accepted application identity audit.
- <a id="opc-ua-q17"></a> **Test-key oracle.** Compare independently labeled ciphertext/error classes under an enabled policy with fixture vectors; observe decryption/signing discrimination and bounded request accounting.
- <a id="opc-ua-q18"></a> **Application/user gate separation.** Compare valid and changed policy/binding paths on an exact build; observe branch trace and application vs user acceptance separately.
- <a id="opc-ua-q19"></a> **Server binary decoder.** Compare valid and changed chunks/body/lifetimes in a disposable instrumented server; observe sanitizer/root cause and health, never infer execution from a fault.
- <a id="opc-ua-q20"></a> **Client consumer boundary.** Compare inert owned address spaces/artifacts in an instrumented browsing client; trace decoding/rendering/processing and benign effect oracle, no exploit-bearing server.
- <a id="opc-ua-q21"></a> **Cross-channel session continuity.** Compare session reassociation on owned channels with matched/mismatched certificates, policy and user identity; observe token acceptance and effective session identity separately.
- <a id="opc-ua-q22"></a> **Resource lifecycle.** Compare valid clients with bounded inactive sessions, handles, subscriptions, queues or interval changes; observe per-resource allocation/rejection/release and post-cleanup health.
- <a id="opc-ua-q23"></a> **Discovery and trust management.** Compare allowed/denied LDS/GDS registration/inventory/certificate/trust-list changes; observe authoritative state and actual client selection; restore trust.
- <a id="opc-ua-q24"></a> **Reverse-connect identity.** Compare matched/mismatched URI/endpoint/certificate identities in an owned reverse-connect pair; observe client validation before browsing or synthetic proof release.

## Family decision chooser

<a id="families"></a>
<a id="family-sections"></a>
<a id="iec-61850-mms-102-dnp3-20000-iec-60870-5-104-2404-modbus-502-profinet-ethernetip-44818-bacnet-47808-and-opc-ua-4840"></a>
<a id="lateral-vlan-segmentation-bypass-and-dds-rtps-discovery"></a>
<a id="operational-technology-protocols"></a>
Choose [Modbus](#modbus-endpoint-register-and-function-authority), [DNP3](#dnp3-link-point-control-and-telemetry-authority), [IEC 104](#iec-60870-5-104), [MMS/GOOSE/SV](#iec-61850-mms), [CIP](#ethernetip), [PROFINET](#profinet), [BACnet](#udp-bacnet) or [OPC UA](#opc-ua-channel-application-user-and-node-authority). Segmentation/discovery context: [closed graph](../network/network-control.md#routing-adjacency-redundancy-and-forwarding).

[r0]: ot-state.md#ethernetip-sessions-cip-objects-and-process-controls
[r1]: ot-state.md#bacnet-identity-priority-retained-state-and-secure-paths
[r2]: ot-state.md#iec-60870-5-104-transfer-state-commands-and-monitoring
[r3]: ot-state.md#iec-61850-mms-associations-objects-goose-and-sv
[r4]: ot-state.md#profinet-transport-roles-topology-and-process-authority
