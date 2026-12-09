# Management platforms, appliances and cloud control

## Scope and experiment contract

Apply [method](../method.md) and [network contract](experiment-contract.md) per question, including H0/H1, controls/oracles, authorization, restoration and claim limits. Designs, not results/permission/equivalence. Failed prerequisites/observers are inconclusive. Inspect first; synthetic owned isolated fixtures; current primary evidence for version claims. Redact secrets/third-party content. No live deployment, persistence, real-secret recovery, fan-out, reboot or power change.

<a id="adb-pairing-effective-device-authority-and-debug-lifecycle"></a>
<a id="beyondtrust-remote-support-origin-handling"></a>
<a id="check-point-management-identities-token-transitions-and-file-consumers"></a>
<a id="cisco-sd-wan-control-plane-cisco-smart-install-and-tacacs"></a>
<a id="citrix-netscaler-fortinet-fortiweb-check-point-and-sonicwall-management"></a>
<a id="proxmox-ve-and-vmware-esxi--vcenter"></a>
<a id="proxmox-ve-and-vmware-esxi-vcenter"></a>
<a id="sd-wan-route-normalization-and-staged-peer-authority"></a>
<a id="smart-install-applicability-configuration-transfer-and-parser-capability"></a>
<a id="tacacs-transport-message-trust-and-command-fallback-decisions"></a>
<a id="families"></a>
<a id="family-sections"></a>
<a id="management-platforms-and-appliances"></a>
<a id="decision-shape"></a>
<a id="interpretation-and-safe-escalation"></a>
<a id="stable-family-anchors"></a>
## Management-plane admission

**Decision:** Listener, proxy, protocol and application gates must admit only the intended client/interface. TLS completion, banners, HTTP status and transport cookies are not sufficient authentication evidence.

**Compare:** fix protected synthetic operation; vary network position, direct/proxy route, raw/normalized path or valid/no/wrong proof. Observe bytes/backend/authentication stage/session/harmless protected operation. H0: admission policy holds; H1: unintended admission/operation attributable to that variable.

- Separate OS/central APIs, native bind/SOAP login, claimed/certificate identity, token mint/audience and ticket issuance/redemption. A public login response proves no access to a differently normalized internal CGI.
- Separate SSO proof from customer/device mapping; signed fields from serialization, current session lookup and expiry. Claimed client identity needs verified provenance.

Separate protocol/route/staged-MFA/pairing/remoting fallback binding; observe validator/usable session.

**IPMI admission:** compare cipher selections retaining/removing password authentication; observe negotiated policy/usable session. Separately compare pre-authentication RAKP exposure with synthetic known-secret verifiers; observe emitted material, not password recovery. Neither proves host-local BMC account-administration rights; compare allowed/denied local operators with controller account audit/state. No console/power effects.

**Proxmox MFA:** compare absent, empty and migrated factors with valid/invalid synthetic proofs; separately observe factor lookup/challenge validation/usable session. Vary request-intent/CSRF proof under one authenticated principal; observe commit. Missing-factor and intent decisions differ.

Synthetic default/guest accounts only; no guessing. Bind agent IDs to socket/certificate/approval/RPC policy.

**Limits:** Public endpoints or pre-enrolled peers can explain success; stale sessions, redirects or wrong backends can mimic bypass. Do not infer downstream authority.

<a id="docker-engine-api-2375-2376-and-registry-5000"></a>
<a id="engine-api-authority-container-routes-and-observer-effects"></a>
<a id="jenkins-ci-agents-and-build-services"></a>
<a id="kubernetes-helm-and-tiller-44134"></a>
<a id="sap-client-context-endpoint-authorization-and-cross-system-trust"></a>
<a id="tiller-client-identity-and-delegated-deployment-or-grant-authority"></a>
<a id="zabbix-and-zenon--motioneye-monitoring"></a>
<a id="zabbix-and-zenon-motioneye-monitoring"></a>
## Effective role and delegated capability

**Decision:** Per-operation authorizers and executors must preserve intended capabilities across inherited roles, service accounts, host contexts and downstream services. Control admission is not data permission.

**Compare:** fix object/action; vary synthetic reader/operator/admin, identity class or delegation. Observe policy, dispatch, executor, independent state/downstream acceptance. H0: declared grants hold; H1: forbidden operation/grant, not job ID/role label.

- Separate backup controller access, job admission and data-server acceptance using both-ended transfers. Compare production/backup network, group and console identities; shared credentials may hide failed separation.
- Observe daemon UID, rootful/rootless mode, namespaces, mounts and capabilities. Separate container exec, egress and destination authentication; management access needs route/daemon evidence, not a mounted-socket assumption.
- For AAA fallback compare deny, group-member unavailability and restoration in the same session. Bind method list, local privilege, timeout handling and TLS/legacy path; one unavailable member does not settle fallback.

Delegated deployment requires API-identity, namespace and effective-grant evidence, not assumed cluster-admin. Device contexts, app isolation, component grants and BMC/host console rights remain distinct. Use non-disruptive models for host instructions and concurrent cancellation.

For agents/cloud scripts, observe authoring, triggering, dispatch, target ownership and executor independently; retain inherited-role and machine/user distinctions.

**SAP GUI transit:** fix synthetic client/account/transaction; compare expected protected/unprotected transit using credential canaries, negotiation and attributable captures. Wrong hop/cached sessions/incomplete capture are inconclusive. Confidentiality differs from transaction/command authority; restore sessions/redact canaries. No real credential capture.

**Limits:** Intended delegation/inheritance, cached policy, UI-only evidence or wrong worker identity mislead. Claim observed grants/executors only, not root/unrestricted pivoting.

## Configuration, updates and privileged consumers

**Decision:** Field/file writes must not silently authorize another destination, activation path or privileged consumer. Admission, storage, trigger and execution differ.

**Compare:** vary allowed/denied fields/paths under one role, then activation separately; disposable nonessential files/inert settings only. Observe canonical path, inode/owner, effective settings, consumer and pre/post state. H0: approved confinement/consumption; H1: forbidden commit/escaped file/consumer transition, not upload/reflection.

- For SOAP/support/provider-console transfers compare rooted/relative paths, normalization, shares and filesystem rights. Retain browser/native providers, present/absent response address, direction, token/address binding and temporary/final rename. No reply does not mean no effect; compare zero-reported-length empty/nonempty streams with consumed bytes/hashes.
- Compare linked authentication-policy writes with fresh-login source/group decisions. Reconcile timeouts/cancellation and committed work before retries.

Trace upgrade/CLI/generated-file inputs into the interpreter and identity; compare ordinary/inert log fields through scheduled/restart consumption.

**SAP policy:** inspect effective authorization, password, logging, SNC, RFC and protected-method configuration apart from writes/activation. Pin build/client/deployment; compare configured/effective values and allowed/denied synthetic operations with authorizer/verifier/audit/channel/RFC-method evidence. Inheritance/inactive settings/wrong clients mislead; missing observers are inconclusive. No historical thresholds/source commands; restore approved fixture state.

**Limits:** Unconsumed files/intended normalization/symlink races/caches/retries/wrong inodes/altered observers mislead. Execution/privilege/durability need separate oracles.

<a id="ndmp-10000-and-backup-data-management"></a>
<a id="ndmp-metadata-and-independent-data-transfer-authority"></a>
<a id="veeam-backup-and-replication-and-the-service-provider-console"></a>
## Backup, restore and protected material

**Decision:** Visibility, reads, encryption, recovery, restored credentials and live-service trust remain independent. Readable archives/restored images prove no live-host access.

**Compare:** known-answer synthetic artifacts/test secrets/disposable recovery copies. Compare owner/reader/guest reads by hash, not listing; vary encryption, correct/absent/invalid recovery password, machine/identity context and current verifier trust separately. H0: read/decrypt/restore/retention policy holds; H1: forbidden content/plaintext or recovery-policy contradiction.

- Compare existing/new jobs under one role against encryption policy; inspect output.
- Compare management/repository-writer models against disposable immutable copies; independently check integrity/restore. Never destroy, encrypt or corrupt real recovery data.
- Use offline copies for limited-region change/recovery questions. Chunk maps, key metadata and processing telemetry do not prove complete modification or successful restore; compare known changed regions and recovered state. Missing regions stay unknown.

**Limits:** Public metadata, inactive keys or intended recovery delegation can explain exposure. Wrong snapshots, incomplete extraction or failed restore observers can mimic protection/loss. Claim only measured artifacts and recovery/verifier contexts.

<a id="registry-action-scope-image-history-and-downstream-artifact-authority"></a>
## Package provenance and deployment selection

**Decision:** Installed identity, publication, deployment resolution and runtime authority differ. Labels, ports and historical fingerprints proves no patch/advisory applicability.

**Compare:** reconcile package/build/config, process/listener, responses/handler. Behavioral controls: known patched/unpatched/non-product, full faults/statuses/rejection stages. H0: independently known identity/selection policy; H1: corroborated contradiction, not scanner labels/byte thresholds.

- Distinguish management HTTP, VPN/DTLS, frontend/server/agent and BMC/host; retain namespaces, compatible framing, controller role and enabled feature. Inventory autostart/redirect managers from existing evidence without activation.
- Fingerprints/executable versions only corroborate identity; unknown mappings stay unknown. Two-stage protocol/SOAP checks establish only observed branches. Silence, filtering, generic faults and incompatible resets are inconclusive.
- **Registry history:** compare entitled/forbidden readers of earlier image layers and build metadata using removed-file canaries and exact layer lineage; observe retrieved bytes/digests. Removal from the final filesystem does not erase prior layers/metadata. Do not launch images.
- Compare approved identity with the actually resolved digest, especially mutable references. Separately observe harmless workload identity/mounts/capabilities; publication is neither deployment nor runtime effect.
- Isolate extraction with inert traversal/symlink fixtures; never auto-launch untrusted images. Compare tooling privileges/mounts/hooks with a minimal independent observer; instrumentation changes may invalidate transfer.

**Limits:** Backports, disabled features or shared proxies explain some differences; stale artifacts, wrong binaries and client repair distort attribution. Claim only established identity, publication right, resolved digest or observed capability.

<a id="apc-style-p2p-cameras-and-cs2-32100"></a>
<a id="camera-rendezvous-command-artifact-and-recovery-boundaries"></a>
<a id="sap-saprouter-3299-and-sap-message-server"></a>
<a id="saprouter-discovery-route-identity-and-local-origin-confusion"></a>
## Tenant, object and destination boundaries

**Decision:** Consumers must bind reads, mutations, invocations and delegation to intended tenant/site/client, record, field, device and destination. Locators/signatures/transport admission are not object authorization.

**Compare:** two owned tenants/devices, allowed/denied synthetic objects. Fix action/state; vary tenant/object/field/recipient, then UI/direct/API/bulk path. Observe context/namespace/commit/canary. H0: declared scope holds; H1: consumer accepts forbidden object/field/action.

- Separate federation authenticity from customer/device-to-admin mapping; preserve SAP client accounts, public metadata and RFC cross-system trust as different gates.
- For camera/cloud control, IDs are locators. Separately trace rendezvous/direct/relay sessions, per-command login, recording ownership and upload policy with mock cloud/generated media, never third-party devices.
- Preserve cloud site/application/caller context and per-action permission in small bounded batches. Public metadata/signatures may be legitimate; compare invocation rights separately.
- Compare guest/self-registered identities separately. Test history, incidents, attachments and infrastructure metadata by class. Control sockets/agent tasks need node ownership despite valid browser sessions.

Compare widget/Table API/custom-system-context and UI ACLs, including caller-selected tables, fields, sharing mode, sorting and pagination.

For RFC/forwarding/egress use a closed source/destination/service graph and both-ended identity/action evidence; client context and local-origin claims never expand scope.

**Limits:** Intended sharing/delegation or shared test accounts explain some access. Wrong client context, caches, missing pages or controller-only observation conceal failures. Discovery never expands scope.

## Parser, protection and observation distinctions

- Compare literal/structured synthetic query inputs at every use site with DB traces and known predicates. Separate syntax control, wildcard/count inference, timing confounders and later file consumption; never extract real values.
- Use test-key vectors for confidentiality, signed fields, canonicalization, freshness, binding and semantic permission. Compare password/hash/invalid-secret acceptance offline. Independently label AAA sessions; test pre-auth errors/replay only in closed test-key topologies. Deobfuscation is not login; legacy results prove no TLS behavior.
- Use exact-build disposable instrumentation for parser/type-filter/error paths. Distinguish DTLS physical spans, logical assembly and cumulative capacity including saved headers/fragments. Rejection/reset/exhaustion may mimic faults; faults do not prove execution/privilege. Exploit artifacts are not passive detection.
- Reflection, file placement and logged markers are not execution. Compare harmless markers at the actual UI/interpreter/log consumer with independent effect/identity evidence. Compare synthetic packet access with namespace/capability policy; process visibility is not capture authority.

## Revocation, recovery and claim limits

Compare pre/post-revocation permission, not connection closure or upgrade. Use old/new credentials, active/inactive channels, pairing-key removal, restart state and fresh operations. Include impersonation after account disable/delete, durable enrollment and inherited roles. Compare immutable events with issuance/role/file/dispatch timelines; deduplicate channels and retain expiry/restart gaps. Missing logs do not prove inactivity.

Disposable models for post-removal event rules; isolated impairment for retry/recovery health observations. Neither authorizes persistence nor proves production availability.

Stop on unexpected data/principals, unlisted destinations, degraded health, lost attribution or physical coupling. Reconcile jobs, transfers, scheduled/log-triggered work, files, caches, routes, credentials and sessions before claiming restoration. Check both ends/restart state where applicable; rollback cannot retract disclosure or delivered effects.

transition map: current ownership, including eight Splunk primary keys Q1–Q5/Q7–Q9. Historical companion is not current; original designs/caveats preserved. Source completeness, independence, applicability and HYP/PoC acceptance pending. No child migration.
