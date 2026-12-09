# Windows service decisions
<a id="stable-family-anchors"></a>

## Decision and evidence contract
<a id="families"></a>
<a id="family-sections"></a>
<a id="windows-network-services"></a>


Apply [method](../method.md)/[contract](experiment-contract.md); all question evidence/authorization/stop/recovery/stage limits apply. Retain Samba/Linux/OMI/print distinctions. Failed prerequisites/observers: inconclusive; no equivalence. Inspect first; synthetic owned fixtures only, isolate relay/coercion/credential/race/fault/privileged effects. No real credentials/live tests. Acceptance/currency/independence pending.

## Listener identity and protocol admission
<a id="netbios-disclosure-and-protocol-specific-capability-evidence"></a>
<a id="listeners"></a>

Compare inventory/dispatch: compatible/incompatible clients, process/socket owners and route traces.

- NetBIOS: name-table/status disclosure vs datagram/session/SMB acceptance. Public discovery may be legitimate; WINS caches misattribute hosts. Names/MACs are not identity; `open|filtered` is not access.
- SMB: actual NetBIOS/TCP/QUIC negotiation and implementation/dialect/capabilities, not ports.
- RPC: mapper registration vs SMB/TCP/HTTP bind; disclosed internal/IPv6 addresses vs inventory/authorized route evidence. Advertised/stale/virtual endpoints may be unreachable; UUIDs prove no procedure rights.
- WinRM/OMI: package/process/handler, not shared ports/extensions. ARM: ALPN/HTTP2/gRPC compatibility vs resets. HP Insight: inspect autostart/redirect and both endpoints without activation.

Ceiling: listener/binding/disclosure; proxies/redirects/backend confusion limit attribution. Discovery never expands scope.

## Authentication, signing and channel binding
<a id="smb-dialect-signing-and-encryption-enforcement-per-server-and-per-share"></a>
<a id="authentication"></a>

Compare authentication: absent/invalid/accepted-but-denied/allowed synthetic identities. Pin mechanism, hostname/SPN/address, TLS/proxy, signing/encryption/channel binding; observe independently accepted identity.

SMB signed-session re-authentication: compare same-user/cross-user proofs on an existing signed session; observe independently session continuity, signing-key continuity, effective principal and allowed operation. Pin exact build; signing enforcement is not same-user enforcement. SMB: advertised vs enforced requirements per server/share; inspect rate/lockout policy without inducing lockout. RPC: hostname/address/mechanism/protection together. WinRM: hostname/IP/TLS/proxy/trust-list variants; disabled certificate checking is no baseline. LDAP: fixed object/base DN/filter while varying mechanism/protection.

## Share, filesystem and registry authority
<a id="share-and-registry-read-authority-anonymous-and-guest-access-share-acl-versus-filesystem-acl"></a>
<a id="files"></a>

Compare access/share/OS ACLs/owners: anonymous/guest/authenticated; direct visible/hidden objects vs listing; read vs write/ownership; registry separately. Compare in/out-of-tree wide-link/forced-UNIX-identity paths with final-file/principal traces.

Synthetic SYSVOL/config/backup secrets establish disclosure, not reuse/validity. Check scan manifests for depth/binary/oversize/DFS/skipped paths; protect reports.

## RPC directory, policy and session visibility
<a id="rpc-identity-samr-lsarpc-visibility-and-mutation-boundaries"></a>
<a id="rpcclient-and-samba-enumeration"></a>
<a id="rpc-policy"></a>

[auth][r0] or policy.

Compare SAMR/LSARPC results with synthetic manifests: user fields/descriptions/timestamps/account controls/memberships; partial password fields vs full effective password/lockout policy; domain/alias groups/domains/trusts with resolved/unresolved IDs.

Compare SAMR-denied/LSARPC-allowed translation and machine/domain SIDs without bulk RID cycling. Assess shares/sessions/open files/connections at current privilege. Classify rights queries, mutations and detectable bulk enumeration separately.

## RPC procedure, file and stateful-parser boundaries
<a id="msrpc-and-endpoint-mapper-135"></a>
<a id="rpc-binding-procedure-file-and-stateful-parser-comparisons"></a>

[Bind][r1] / procedures.

Compare permitted/denied callers at interface/procedure checks: benign RPC/DCOM operation, caller/effect audit. Delegation can explain success; transport authentication is no procedure grant.

- EventLog existence: existing/missing/denied paths vs filesystem truth; public paths/ACL errors can explain differences. No content/write inference.
- EventLog write: stable/interleaved validation in disposable filesystems; unique content/final-write audit identify source/destination/writer. Writable paths/stale artifacts/wrong SMB source mislead; write is not execution.
- NDR/context handles: valid ordered calls vs changed state/representation in snapshotted instrumented VMs; chronology/fault trace distinguish errors/stale handles/concurrency. Crash is not exploitability.

Ceiling: procedure/disclosure/write/fault; restore files/handles/deferred work, no uncontrolled write/availability escalation.

## Remote administration and execution evidence
<a id="remote-execution-authority-service-creation-named-pipes-scheduled-tasks-remote-registry"></a>
<a id="execution"></a>

Compare service manager, pipes/procedures, WMI/DCOM, scheduler, registry and remoting: inspect rights/Kerberos prerequisites; compare allowed/denied callers per harmless authorized fixture operation. SMB login grants none.

Independently observe dispatch, unique effect and OS/token identity. Delegation can explain success; existing tasks/delayed workers/exit codes mimic execution. No general shell to prove control.

Ceiling: measured primitive/principal, not conflated reachability/influence/execution/capability/impact. Verify services/tasks/pipes/registry/processes and downstream/delayed cleanup.

## Relay, coercion and client-triggered authentication
<a id="authentication-and-relay-surface-ntlm-versus-kerberos-coercion-paths-relay-targets"></a>
<a id="smb-and-netbios-137-138-139-445"></a>
<a id="smb-listener-file-authority-client-effects-and-relay-evidence"></a>
<a id="relay"></a>

SMB/NTLM: [signed-session re-authentication][r0], [bind][r1], [auth][r0], [files](#rpc-directory-policy-and-session-visibility), [policy](#rpc-procedure-file-and-stateful-parser-boundaries), [print][r2], [exec][r3], relay here.

Compare direct/redirected synthetic authentication in a closed owned lab: initiating emission, receiving acceptance and target-operation authorization need separate oracles. Match signing/integrity/channel/service binding; retain SMB protocol/flaw/build/identity/target-right prerequisites, WinRM NTLM/WS-Management endpoint rights, and LDAP mechanism/TLS/signing/channel binding/object context.

Compare inert vs synthetic UNC/URL-bearing content in the exact owned application/parser; observe emitter, trigger/state and recipient without retaining credentials. Intentional integrated authentication can explain emission; background traffic/caches/unseen hops can misattribute it.

Ceiling: emission, acceptance and operation separately. Coercion/arrival proves no acceptance; no automatic cross-protocol claim, third-party capture/replay or persistence. Restore sessions/caches and check delayed authentication.

## RDP negotiation and remote-logon authority
<a id="rdp-3389"></a>
<a id="rdp-negotiation-session-consent-redirection-and-client-exposure"></a>

RDP: logon / [sessions](#winrm-sessions-and-omi-dispatch).

Compare security/encryption/NLA policy with owned-client traces: separate pre-session admission, credential acceptance and remote rights; no real-session screenshots. Synthetic NTLM metadata/historical indicators need exact-build/current-primary-advisory corroboration. Compare known credentials within lockout limits; inspect Restricted Admin/hash-based prerequisites separately.

## RDP session, redirection and client boundaries
<a id="rdp-session"></a>

Compare owned desktops' allowed/denied reconnect/shadow rights: record consent/connection/disconnection independently. Compare channel/clipboard/file-transfer/automation using canaries/closed routes and actual recipient/object/effect. Separately inspect exact-client parser, existing sign-in backdoors and session-process access; logon proves none. Never install a backdoor; parser faults need isolated instrumented clients.

## WinRM sessions and OMI dispatch
<a id="omi-listener-ownership-absent-authentication-and-host-authority"></a>
<a id="winrm-and-omi-5985-5986"></a>
<a id="winrm-peer-binding-remoting-policy-and-session-authority"></a>

WinRM/OMI: [bind][r1], [auth][r0], [relay](#rdp-negotiation-and-remote-logon-authority), [exec][r3], sessions here.

Compare configuration rights, endpoint ACLs, dispatch and lifetime: fixture pre/post exposure, not production enablement; credentials vs session/command permission. Match benign command/script/interactive/alternative clients with endpoint/language-mode/COM/process traces. Compare creation/reuse/re-entry/closure and principal; client exit is not session destruction.

For OMI, compare valid/invalid/absent authentication at WS-Management dispatch using authorization records; observe harmless host action/OS identity independently. Verify package/build/backports, not installation alone.

## LDAP discovery, transport and object authority
<a id="ldap-389-636"></a>
<a id="ldap-discovery-transport-consumer-authority-and-artifact-interpretation"></a>

LDAP: objects / [auth][r0] / [consumers](#kerberos-service-identity-and-applicability).

Compare inventory/object ACLs with LDAP/Global Catalog: listeners/naming contexts/controls/referrals; never auto-follow referrals. Separate anonymous RootDSE from allowed/forbidden subtree/attribute reads; pin object/base DN/filter/protection.

Compare certificate-checked TLS simple bind with pre-upgrade/refused-upgrade/invalid-certificate fixtures; observe independently credential withholding. Match hostname/SNI routes and identity/operation, attributing backend selection before alleging bypass.

## LDAP consumers and credential artifacts
<a id="ldap-consumers"></a>

Compare attribute write and downstream authority separately: harmless synthetic changes require independent SSH/NSS/SSSD/sudo consumption/identity evidence. Writable data proves no privilege; caches/alternate identity sources can explain absent effects.

Inspect client-file permissions with synthetic bind secrets; no reuse. Compare known formats/complete-truncated backend artifacts; encoded/hash/placeholder values need not be plaintext. Filenames/legacy carving prove no credential validity/applicability.

## Kerberos service identity and applicability
<a id="kerberos-and-kpasswd-88-464"></a>
<a id="kerberos-client-prerequisites-service-authorization-and-build-applicability"></a>

Kerberos: service / [caches](#printing-admission-ownership-and-destination).

Compare owned tickets on allowed/denied objects: service audit, not KDC success. Correlate clock/DNS/realm/cache/SPN and intended-service use; failed prerequisites block interpretation. With NTLM disabled compare valid Kerberos/rejected mechanism and actual negotiation/outcome.

MS14-068/historical claims need actual controller build/update/restart vs current primary advisory, not another host/port.

## Kerberos cache and session evidence
<a id="linux-kerberos-cache-backend-visibility-and-access-isolation"></a>
<a id="windows-kerberos-session-cache-and-extraction-evidence-limits"></a>
<a id="ticket-stores"></a>

Compare synthetic collection/session manifests with selection and privilege-scoped access:

- Linux: process environment/backend vs actual store; all relevant collections/principals with omissions. Compare cross-user keyring/FILE/DIR permissions, complete/incomplete reconstruction and acquisition manifests. Inspect KCM socket/daemon/storage/test master-key rights separately; one blob/socket proves no usable cache.
- Windows: absent vs inaccessible logon-session TGT/service tickets; effective LSA Protection/Credential Guard vs configured settings/failed extraction. Separate current-user delegation/cross-session rights and passive triage/monitoring/harvesting/import-injection using fixture pre/post effects. Complete/truncated dumps need labeled tickets/AES test material; no universal extraction.

Ceiling/confounders: selection/visibility/isolation/format/mutation. Isolation/unused stores can explain absence; acquisition/enumeration/environment gaps mislead. No real extraction/retention/replay; restore caches/sessions and name unobserved stores.

## Printing admission, ownership and destination
<a id="ipp-discovery-trust-retained-jobs-and-scheduler-authority"></a>
<a id="lpd-queue-authority-and-downstream-interpreter-effects"></a>
<a id="pjl-language-dispatch-printer-files-and-document-execution-boundaries"></a>
<a id="printing-ipp-631-lpd-515-pjl-9100"></a>

IPP/LPD/PJL: admission/delivery here or [files/interpreters][r2].

Compare IPP/browsing-DNS-SD/LPD/raw-PJL dispatch/device/model/transport: bounded attributes/status; two users' allowed/denied inspection/submission/document-addition/cancellation/removal need spool-state evidence.

Separate IPP history/known-ID access/retained-deleted content despite denied listing. Compare advertised/intended printers using synthetic credentials/documents and recipient evidence. Trace SNMP URI/shared-cloud routes to authenticated destinations; LPD notifications to owned sinks.

Ceiling/confounders: admission/ownership/retention/delivery, not execution. Intended sharing can explain access; stale discovery/aliases/history without content mislead. No real documents/external recipients/production-device effects; reconcile spool/delayed delivery.

## Printing files, configuration and interpreter effects
<a id="print-effects"></a>

Compare final consumers in disconnected interpreters/uncoupled owned devices:

- LPD in/out-of-scope reads/reversible path mutations: final file/content/mode traces. PJL file grants separately; no destructive initialization/deletion.
- IPP URI/copy secret ACLs: synthetic values. Inspect SystemGroup/admin/file-directive rights before harmless scheduler file tests. Separately compare stable/racing listen-path symlinks with measured mode changes; group/old version alone proves nothing.
- LPD inert language/document controls vs extensions; SMB shell-based print config/job-description influence vs helper/process sink, without shell payloads.
- IPP metadata fetch/conversion/user-print trigger vs filter identity/effect; LPD helper arguments/process vs local effect. Queue/configuration acceptance proves no execution.
- PJL status vs reversible environment/ready-message changes. IPP firmware/interpreter and PJL XPS/font/TrueType: exact-model controls separating reach/fault/read-write primitive/benign callback; no deployable font/gadget chain.

Ceiling/confounders: stage/principal. Grants/extensions may be legitimate; stale spool/wrong interpreter/missing trigger misattribute effects. Restore files/modes/device/spool/delayed filters/notifications.

## Management protocol, fallback identity and evidence limits
<a id="arm-protocol-admission-fallback-identity-and-behavioral-evidence-limits"></a>
<a id="hp-insight-endpoint-activation-host-roles-and-local-artifacts"></a>
<a id="solarwinds-arm-55555-and-hp-insight-manager-compaq-agents"></a>

ARM/HP: [bind][r1] / management.

Compare ARM absent/wrong/trusted certificates at TLS/application admission: requesting is not requiring. Vary synthetic-token freshness/origin/channel/body binding; trace adopted stored-certificate identity. Inert types/instrumented filtering-deserializer sinks need separate harmless-effect/OS-token/delegated-acceptance evidence.

Preserve paired statuses/server-collector role/build/rejection stage; exit codes/incompatible clients prove no patched/vulnerable verdict. Compare firewall/address-family rules and timestamped volatile records; expiry/restart gaps limit history.

HP Insight: anonymous/nonadmin/admin vs actual host roles, never universal passwords; synthetic config/log ACLs by version/OS, not filenames as credential proof.

[r0]: #share-filesystem-and-registry-authority
[r1]: #authentication-signing-and-channel-binding
[r2]: #management-protocol-fallback-identity-and-evidence-limits
[r3]: #relay-coercion-and-client-triggered-authentication
