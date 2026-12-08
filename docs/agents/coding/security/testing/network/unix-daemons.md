# Unix daemon and FTP decisions

## Contract

Apply [method](../method.md)/[contract](experiment-contract.md). 190 remain Unix primary; 4 IMAP and 9 BMC edge/platform routes; no new supports/equivalence. Failed prerequisites/observers are inconclusive; delegation/stale state/normalization mislead. No relay scans/secrets/shells/persistence/suspect activation. Redact; retain bytes/state/delayed effects.

## FTP channel/account admission

<a id="ftp-21-and-bounce-behaviour"></a>
<a id="ftp-channel-identity-file-operations-and-cross-protocol-consumers"></a>
[Admission](#ftp-channelaccount-admission), [file/commands](#ftp-commandfile-consumers), [bounce](#ftp-bounce-decisions) or [relay](#ftp-relayrecipient-decisions).

Trace active/passive control/data through NAT/firewalls. Compare trusted/wrong TLS peers and proof/data protection; keep verification on. Compare anonymous/valid/invalid accounts on public/private features/list/read/write. Separate admin/user listeners/credentials/paths; tunnels bypass no login.

## FTP command/file consumers

Trace inert URL delimiters to web-to-FTP commands/state; web-login identity variants through Lua session serialization/reload, not FTP sockets. Inspect test user/admin XML ACLs/verifiers; app credentials prove no OS access. Compare create/replace/append/unique/resumed writes using offsets/content/size/owner. Mapped application roots need path/permission, consumption, benign effect and identity evidence, not upload success. Inspect build/process/socket provenance without activation; absent pre-trigger listeners are inconclusive.

## FTP bounce decisions

<a id="ftp-foreign-peer-admission-and-reachability-interpretation"></a>

Compare owned control/foreign peers with admission/recipient traces. Separate IPv4 `PORT`, IPv6 `EPRT`, client/credential prerequisites. Correlate transfers with listening/closed recipient arrival, not syntax. Timeout/abort/missing/skipped/confirmed-closed differ. Compare allowed/denied privileged/high ports and foreign-address/egress policy; monitoring is not prevention. Receiver/filesystem faults mimic denial.

## FTP relay/recipient decisions

<a id="ftp-staged-relay-and-recipient-processing-boundaries"></a>

Establish staging writes/proofs/destination permission/relay reach; second-server retrieval/write authority differs. Compare staged bytes/recipient capture, not pre-checks. Vary line endings/restart offsets/lifetime/port restrictions singly or declare interactions. Separate parser acceptance/benign effect/delivery. Keep source/offset lineage/staging/captures/cleanup; deletion retracts no delivery. Receipt proves no execution/identity.

## NFS exports and identity

<a id="rpcbind-and-nfs-111-2049"></a>
<a id="nfs-export-namespaces-identity-mapping-and-downstream-privilege"></a>

Correlate versioned discovery/active exports; missing mount lists prove no absence. Compare client routes, AUTH_SYS/Kerberos, host/source-port rules, nonroot UID/GID/groups and root/all-squash mappings against object/read/write effects, not option names. Compare inside/outside handles and nested filesystem visibility; disabled subtree checks prove no escape. Privileged artifacts need final ownership/mode and separate local-consumer acceptance/effect/identity, not escalation payloads.

## RPC, NIS and sessions

<a id="rpc-registration-nfs-dependencies-and-nis-disclosure"></a>
<a id="rpc-binding-provenance-and-rusersd-session-disclosure"></a>

Join RPC program/version/transport to live bindings/responses; stale/dynamic ports mislead. Verify NFS-version dependencies/file grants; port-111 filtering proves no alternate-endpoint denial. Compare rusersd active/empty synthetic sessions with timestamps; empty/late output is not denial. Compare anonymous/authorized NIS maps against known namespace/resolver use, distinguishing verifiers/placeholders. Session/account labels prove no credentials; never reuse discovered secrets.

## SSH peers and accounts

<a id="ssh-22"></a>

Correlate package/algorithms/host keys/effective authentication/include/match/trust-artifact roles. Compare valid/invalid/disabled accounts within owner limits; no guessing. Existing/nonexistent users need matched order/load/server traces, not timing. Separate synthetic key acceptance/session grants. Baseline GSSAPI time/naming before realm/service/ticket/account changes. Compare trusted/wrong host keys.

## SSH session authority

Compare alternate authentication/root password-key rules, not advertised strength. Preserve complete signed single-/multi-principal certificate strings in account mapping. Separate transfer/shell/command/terminal grants and forwarding/tunnels/destinations/per-key rules under forced SFTP/chroot. Fixed owned host/identity graphs/test keys only; no recursive collection. Resolve SFTP symlinks under shared-filesystem consumer identity/namespace.

## SSH state/parser/artifacts

Compare pre/post-auth connection operations, alternate transitions and client-supplied success against server state. Trace rekey/login-helper identity; repairs do not exclude residual compromise. Instrument exact-build parser/signal-race cases to separate disconnect/fault/exhaustion/control. Inspect installed/loaded supply artifacts without execution; backports/debug scheduling limit applicability.

## Telnet and login helpers

<a id="telnet-rlogin-rexec-and-rusersd-23-513-512-1026"></a>
[Telnet](#telnet-and-login-helpers), [host trust/rexec](#legacy-host-trust-and-commands) or [RPC/sessions](#rpc-nis-and-sessions).

Correlate options/inetd/xinetd bindings/management sources/identity; support is no flaw. Compare NTLM metadata, whole wrapped/unwrapped protection, ordinary/disabled/alternate authentication/attempt policy. Trace environment/username to helper arguments; no bypass strings. Malformed option/CLI needs isolated firmware/sanitizer/health evidence. Compare listener-enabling roles; restore disabled state/exposure.

## Legacy host trust and commands

<a id="legacy-remote-login-host-trust-and-identity-resolution"></a>
<a id="rexec-framing-account-policy-shell-identity-and-callback-scope"></a>

rlogin/rsh: compare trusted/untrusted hosts, system/per-user trust (including privileged users), PAM/username checks, controlled DNS/local/IP/home-trust changes and resolved identity. Cleartext is not passwordless admission. rexec: retain framing/status/lengths; compare present/absent/wrong-password/ineligible users/counters. Trace test secrets across wire/process/automation. Independently observe benign command/shell/UID/groups/capabilities/restrictions. Compare stderr callback/no-callback egress; failure hides results. Sibling gates differ.

## File and metadata authority

<a id="unix-and-file-services"></a>
<a id="tftp-69"></a>
<a id="tftp-rsync-873-rusersd-and-finger-79"></a>
[TFTP/rsync](#file-and-metadata-authority), [RPC/sessions](#rpc-nis-and-sessions) or [diagnostics](#diagnostics-and-forwarding).
<a id="tftp-negotiated-flows-path-confinement-and-provisioning-trust"></a>

For TFTP correlate negotiated UDP transfer IDs, not initial ports. Compare present/absent/denied filenames, byte-exact modes, create/overwrite and canonical inside/outside/separator/absolute paths. Timeouts prove no existence result. Plan out-of-band cleanup; provisioning needs separate boot/firmware selection/authenticity evidence, no live changes.

<a id="rsync-peer-trust-transfer-confinement-and-privileged-consumers"></a>

rsync: distinguish package/protocol versions; compare trusted/wrong daemon/SSH/TLS peers, listed/hidden modules, unknown/denied/challenged/empty outcomes. Observe list/read/create scope/UID/GID/sender-receiver symlinks/final paths. Isolate malicious-peer file-list/checksum/filter parsing; pulls are active. Separate metadata ownership/ACL/xattr/device/mode authority. Compare scheduler source/destination/filter/log/batch races, forced-wrapper paths/options, proxy/helper/hook/converter attribution. Downstream scheduler/application/SSH acceptance of synthetic secrets/files needs independent effect/identity.

## AFP metadata/parsers

<a id="afp-548"></a>
<a id="afp-volume-metadata-backend-and-parser-confinement-evidence"></a>

AFP: compare DSI/UAM negotiation/package, guest/cleartext/DHX-family/enabled methods, valid/invalid/ineligible users and volume list/read/write grants. Inspect canonical paths/metadata symlinks; retain fork/AppleDouble/xattr canaries. Bind pre-auth metadata/OpenSession bounds/share-writer auxiliary parsing to `ea`/notification/FCE/Spotlight/UAM/PAM state with per-path instrumentation. Crash is not authority.

## Build/repository consumers

<a id="distcc-3632"></a>
<a id="distcc-admission-compiler-authority-and-build-result-trust"></a>

distcc: separate IP/GSS rejection/parser failure; observe executable selection/compiler argument-source authority/build identity-containment. Compare transport source/object canaries and wrong principals/peers; original/altered returned objects need hash/final-link behavior evidence. Admission proves no artifact trust.

<a id="subversion-transport-history-and-client-consumption-boundaries"></a>

Subversion: compare native/HTTP(S)/SSH, anonymous listing/read/commit and logs/revisions/diffs/properties against path grants. Inspect synthetic versioned vs hook/config secrets. Compare failure policy/wrapper restrictions; observe externals/credentials at owned endpoints. Isolate control-character path health cases; trace Windows conversion/launch arguments. Reconcile offline revision/metadata inventories, not filesystem/network authority.

## Block and kernel services

<a id="iscsi-3260"></a>
<a id="iscsi-target-authority-no-write-observation-and-separate-ha-trust"></a>

iSCSI: reconcile IQNs/portals/sessions/NAT/VIPs/stale nodes/IPv6 scope. Compare two initiators/LUN grants; discovery/CHAP proves no encryption/write scope. Verify image hashes/block-write traces despite read-only flags/automount/journals. Separate CTL HA authentication; isolate kernel diagnostics.

<a id="nfsv4-and-ksmbd"></a>
<a id="ksmbd-stateful-fuzzing-observability-and-defect-triage"></a>

KSMBD decisions:

- **Claim validity:** minimize sanitizer/race cases; reproduce pinned-build root cause. Throughput/crashes prove no portable capability; record instrumentation limits.
- **State/resource validity:** compare coherent vs changed session/tree/file IDs, compound budgets, truncated tails and related IDs; observe dispatch and resource lifetime across concurrency, multi-socket reconnects and mutation/minimization/crossover dependencies. Invalid prior state is inconclusive.
- **Observation integrity:** reconcile worker traces with remote KCOV and independently verify compression/framing/decompression/integrity. Keep CREATE/ACL/stream/IOCTL sizes and offsets; capture or decoder repair is not reached-handler evidence.
- **Fixture representativeness:** compare lease/durable/multichannel/oplock/ACL/stream coverage in ordinary and relaxed guest/NTLM/credit/connection fixtures. Judge directed/capture seeds by handler/state novelty, not volume; relaxation limits transfer to ordinary deployments.

## Diagnostics and forwarding

<a id="finger-79-ident-113-and-echo-7"></a>
<a id="finger-identity-disclosure-hooks-and-recursive-forwarding"></a>
<a id="ident-connection-disclosure-and-assertion-consumption"></a>
<a id="echo-byte-reflection-and-diagnostic-service-composition"></a>

For Finger compare null/long/profile, valid/invalid, single/batch fixture replies; trace wrapper/hooks/client-output consumers to benign effects, no stagers. Compare direct/recursive forwarding with owned destination logs. For Ident correlate live port pairs/process owners, NAT/expiry/reversal/cache; separate labels from downstream authentication. For TCP/UDP echo correlate one token; inspect/model multiplication/loops without spoofing/live feedback.

## Mailbox state and identity

<a id="imap-and-mail-store-access"></a>
<a id="imap-transport-identity-metadata-and-mailbox-authority"></a>
<a id="pop-transport-upgrade-mailbox-state-and-credential-logging"></a>

IMAP: [peer/upgrade policy](edge-and-media.md#mail-peer-protection-and-transport-policy) and [metadata/mailbox authority](edge-and-media.md#mail-endpoint-metadata-and-mailbox-decisions). Unix support: daemon/socket/config identity, not mailbox assessment.

POP: separate capability/NTLM disclosure/pre-STLS denial; compare suppression/rejection/invalid peers/automatic ports, buffered plaintext/encrypted capabilities. Observe retrieval/delete/reset/quit; APOP needs successful test exchange/exact challenge; separately check debug-log test passwords.

<a id="irc-registration-information-visibility-and-operator-authority"></a>

For IRC compare TLS/registration/authentication, topology/channel/user/host/admin visibility and operator grants under synthetic roles/effective policy, not historical credentials.

## Display/client authority

<a id="vnc-5900-6000"></a>
<a id="x11-6000"></a>
<a id="x11-display-admission-and-cross-client-observation-or-input-authority"></a>

VNC: compare RFB types/subtypes/encrypted-anonymous modes, framebuffer/clipboard/input/credential protection; known-password limits, session continuity/no input, proxy/direct/namespace routes/socket owners, synthetic legacy/XDG/file/registry stores. X11: compare display/TCP/Unix authorization, authority ACL/NFS mapping/test-cookie matching without retention. Separately observe synthetic events/primary/clipboard/pixels. UI injection needs focus/provenance/benign effect/identity, not queue arrival/enumeration.

## Management authority

<a id="snmp-161-162"></a>

SNMP: compare request/notification transports/families/models, synthetic community/security-name grants (agent traces, not timeouts), v3 auth/privacy and object/view/source-family reads/writes with process/log/extension/notification canaries. Compare owned sources under source-only policy with agent traces/recipient capture: unauthorized effect differs from actor-visible reply. Classify original test secrets, localized keys or account labels; separately authorize fixture-verifier checks. Exposure/labels prove no reusable authority. Reconcile OIDs/resolution/provenance/cost/retention.

Extensions: separate read/create/modify grants from writable wrapper files without MIB rights; trace canonical selection/benign execution/identity. Compare read/set/cache triggers and storage/delete/restart/cache restoration; verify binaries/lengths/permissions/config. Configuration-copy: compare telemetry/admin exports, live merge/startup replacement and success/failure/incomplete rows against file/config/cleanup evidence. AAA authority differs from disclosure. Compare ACL family/type/context and save/reload decisions; isolate parser memory/health tests.

<a id="ipmi-623"></a>
<a id="ipmi-session-proofs-controller-secrets-and-host-isolation"></a>

BMC: [platform admission](platforms-and-appliances.md#management-plane-admission) owns the design; that page also owns provenance, protected material, controller/host rights and parser decisions. Unix support: interfaces/process/socket/ACLs, not controller authority. No live console/reboot/persistence.

## Time and monitoring

<a id="ntp-and-time-services-123"></a>
<a id="time-service-control-exposure-source-influence-and-nts-identity"></a>

Separate NTP/chrony-monitoring/NTS-KE visibility/management/rate policy with Mode 6/7 synthetic peer/client/clock metadata. Pin build/role/input direction, including diagnostic clients. Model reflection without spoofing; queries prove no spoof feasibility. Vary source/DNS/delay on isolated clocks with monotonic/reference oracles. Observe NTS certificate/ALPN/TLS/cookie/non-NTS consumers, not handshakes. Compare operator/path dependencies, not names/IPs.

**Server-response loop:** check server-role/non-NTS prerequisites. Isolated two-server packet model only: compare request-only/response-versus-request validation; observe both endpoints/independent traffic after fresh client requests stop. Each response must elicit another peer response. H0: exchange ends; H1: continued traffic without fresh requests. Retries/query replies/reflection/amplification differ; wrong roles/protection/missing captures are inconclusive. No trigger/spoof/live feedback; reset queues/state, verify quiescence. Model only.

## Review limits

<a id="families"></a>
<a id="family-sections"></a>

Not accepted/integrated.
