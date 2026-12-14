# Broker, registrar and processing decisions

## Evidence contract

Apply [method](../method/method.md)/[contract](experiment-contract.md) per design. Failed controls are inconclusive; delivery irreversible; delegation/stale state/retries mislead.

transition map: questions/designs/caveats/preimages, not equivalence/completeness/currency/independence/acceptance.

## Connection identity

<a id="identity"></a> Compare absent/invalid/valid proofs, trusted/wrong peers per endpoint; observe config/handshake/principal. Separate registry/mapper/RMI-object/EPMD-node/Gluster-brick reach, OTP SSH/Hadoop web/RPC identity. AMQP: version/plugin listeners, SASL anonymous/password/certificate, local/remote loopback gates; plaintext differs from TLS. MQTT: version/CONNECT/CONNACK/auth/TLS audit. Advertisement/cookie/connection is not object authority.

<a id="client-proof"></a> NATS: compare trusted/mismatched owned servers before CONNECT. Correlate client certificate/name validation, synthetic proof emission ordering and recipient traces. H0: no proof to unvalidated peers; H1: pre-validation release. Trust exceptions/reused sessions/wrong listeners mislead. Reset trust/sessions; server acceptance is not client validation.

**MQ:** independently inventory client, administrative REST and messaging REST with config/route evidence. Compare absent/invalid/valid/denied synthetic proofs on fixed operations; observe web-role admission apart from queue/topic OAM/commit. Admin-route presence/absence does not by itself establish messaging-route availability. Wrong routes/disabled features/stale roles mislead; missing observers are inconclusive. Use current authoritative build evidence; restore sessions/roles.

## ACL and resource authority

<a id="grants"></a> Compare permitted/denied actors on fixed operations/resources, vary resource; observe authorizer, identity and committed state/recipient. Keep MQ channel/OS mapping, inquiry/browse/get/put, pub/sub/subscription management, QREMOTE receiving identity and direct-denied/alias resolution distinct. Hadoop asserted/proxy identity and HDFS list/read/create/overwrite differ; Gluster needs source/certificate, volume/filesystem grants. MQTT exact/wildcard/system/retained ACLs need tenant receipts. Compare RabbitMQ API/UI roles and NATS node-local monitoring with fixture inventories/sources. Public metadata/stale roles/missing subscribers mislead.

AMQP: compare configure/publish/consume/bind/delete by vhost; present/absent/forbidden passive names need response/authorizer evidence. Compare 1.0/0-9-1 routes with existing/absent queues and delivery; HTTP deletion needs independent queue existence. Compare broad bindings with original/copied receipts; Event headers need known admin events/denied readers.

<a id="token-role"></a> MQ: compare valid/expired/revoked tokens, then changed/underprivileged roles on one operation. Observe token validation/principal and current role/OAM separately. H0: valid proof AND current grants; H1: expired/revoked proof or withdrawn grants authorize. Clean jar: identify the subject token, not another session. Grace/clocks/caches mislead; retire tokens/restore roles.

## Persistent-session and retained state

<a id="state"></a> Compare prior owners/offsets/expiry with fresh-state controls; observe independently stored messages, consumer/ack state and recipient. Separate AMQP altered/replayed IDs from committed freshness/authorization and stream offset/time scope; MQTT ClientId resumption/displacement and Sparkplug birth/death ordering. NATS compares known sequence/subject markers, direct-get API publish/reply-subscribe grants without listing/consumer rights, and pre/post consumer/ack state against non-consuming retrieval. Expiry/new traffic/missed birth mislead. Restore subscriptions/offsets/sessions; delivery is irreversible.

## Consumer authority

<a id="consumer"></a> Compare inert allowed/denied/unconsumed inputs; observe consumer/effect/executor.

- **Caller/consumer:** separate EPMD RPC vs SSH handler, RMI client registry substitution, per-object serialization/class loading and JMX connection filters/MBeans.
- **Activation:** separate Gluster scheduler path/symlink consumption, Hadoop binary/loader/SUID authority and MQ service creation/start vs trigger monitor and PROCESS association.
- **Dispatch:** separate MQTT publisher filesystem, Sparkplug alias/type/sequence and offline protobuf/topic parsing; RabbitMQ consumer validation vs broker routing.
- **Limits:** workers/missing triggers/dirty runtimes/exception labels mislead. Acceptance/fault/load/process authority differ; no shell/persistence proof.
  <a id="arguments"></a> RMI Q4: retain [method grants][r0]; fix permitted method/principal, compare inert valid/lower-trust argument representations. Observe validation, argument consumer, independent benign effect/executor identity. H0: method capability holds; H1: forbidden consumer/effect. Intended behavior/normalization/wrong overload/untriggered consumer mislead. Inspect code; isolated server, no shell/persistence; restore state. Call success is not safe interpretation/execution.

## Cluster, job and resource limits

<a id="jobs"></a> Compare allowed/denied REST/RPC jobs/management; observe queue/launch identity/output. Independently inspect allocation/health, exact-build AMQP/Gluster server/FUSE parser faults. Backlog/wrong builds/backports mislead; admission is not execution. Use owner limits; restore jobs/delayed consumers.

## Callbacks

Compare allowed/denied owned AMQP-shovel/MQTT-retained-URL destinations. Observe consumer/broker/recipient/credential use/identity/transfer/final operation separately. Health traffic/retries/wrong requester/unrouted data mislead. Restore bridges/retained inputs/credentials/delayed effects. Arrival is not relay/target authority.

## MQTT browser credentials and WebSocket routes

<a id="mqtt-mosquitto-q10"></a> Use an owned bundle/account and closed browser/proxy/broker route. Inspect delivered scripts/configuration and credential audience/lifetime. Compare entitled/unentitled bundle readers and valid/absent/expired proofs on one WebSocket path; vary browser origin, proxy route and direct listener. Use valid-handshake and allowed/denied topic controls. Trace artifact/browser/proxy identity, broker principal/ACL audit and independent recipient state. H0: intended audiences/proofs/routes alone receive grants; H1: a forbidden case gains corroborated broker access/delivery. Public config need not be proof; frontend login/upgrade is not topic authority. Cached bundles/stale sessions/wrong backends/absent subscribers mislead. Revoke proofs, clear bundles/caches/sessions/subscriptions and inspect delayed delivery. Redact secrets; claim measured routes only.

## Artifact evidence and service-record ownership

<a id="artifacts"></a> Compare test cookie/CCDT/key/error-control logs and file/process/reader ACLs/lifetime; observe reads/expiry, not labels. RabbitMQ: bind backend/hash construction to generated test passwords/known vectors. RMI: export times/config constrain IDs/scanner labels. Separate NATS password, NKey/JWT and TLS verifier roles, test-secret publication/retention/readership/expiry; redact values.

<a id="records"></a> NATS DNS: compare allowed/denied update/recreation across removal/expiry in an owned zone. Correlate ownership/update audit and client resolution, not stale cache/advertisement; restore both. Record control is not broker acceptance.

<a id="epp-registrar-identity-object-lifecycle-and-delegation-integrity"></a>
<a id="registrars"></a>

## Registrar object lifecycle and delegation

Compare registrar/object entitlements on domain/contact/host/status/extension commands; observe audit/commit. Separate secret read/reset/generation/lifetime/replay/post-transfer invalidation, approval/lock/async state. Compare variant/sibling/expiry/deletion/re-registration/glue with publication; DNSSEC needs grants/delegation evidence. Poll/change/maintenance queues need tenant grants and dashboard/email/webhook oracles. Async review/stale snapshots/retries/wrong objects mislead. Restore objects/locks/queues. Provisioning is not DNS authority; no real registration/acquisition.

**Transfer serialization.** Compare competing transfer/approval/lock with serialized isolated-model baseline. Bind approval to object/version; reconcile final owner/version/lock/audit. Approval/status is not atomic commit.

**Transfer-secret authority.** Vary synthetic role/channel for disclosure/reset/unlock across UI/API/support/export, contrasting nameserver/contact edits. Observe registrar, secret readership and object state separately; channel/contact grants imply no transfer right.

<a id="pre-auth"></a>

## Registrar transport and pre-auth consumers

Compare owned test/production-like endpoints/greetings/extensions separately. Separate valid/truncated framing before XML/auth, mTLS/source/login/backend identity and client validation before test proofs. Disposable XML/schema cases: denied local/external resources vs inert controls, parser/file/network audit. HTTPS gateways need two-session cookie/proxy/cache/log comparisons. Rotation/warnings/attempt policy need auth state/counters. Public capabilities/framing repair/cached sessions/wrong backends mislead. Reset sessions/keys; greeting/TLS/login/object rights/XML effect differ.

<a id="jdwp-exposure-identification-and-invocation-authority"></a>
<a id="remote-gdb-attachment-file-operations-and-inferior-execution-authority"></a>
<a id="debuggers"></a>

## Debugger attachment and execution authority

Compare JDWP bindings/known JVM handshakes, not ports. GDB: compare allowed/denied attachment, extended-remote, file I/O and executable selection in a disposable inferior. Inspect classes/symbols/events/state, shell/fork/execute rights and handler config first. Separate dispatch, inferior effect and service/inferior identity. Debug power/stripped symbols/wrong process/stopped threads mislead. No arbitrary command proof; restore inferior/session/files. Exposure proves neither invocation nor elevated OS execution.

## Question decision chooser

No equivalence.

<a id="rmi-object-paths-client-trust-and-jmx-authority"></a>

- <a id="java-rmi-q1"></a>[Registry/object][r1].
- <a id="java-rmi-q2"></a>[Client registry][r2].
- <a id="java-rmi-q3"></a>[Object filters/loading][r2].
- <a id="java-rmi-q4"></a>[Method grants][r0]; [argument consumers](#arguments).
- <a id="java-rmi-q5"></a>[JMX identity][r1], [grants][r0], [MBeans/filters][r2].
- <a id="java-rmi-q6"></a>[Export evidence][r4].
  <a id="mq-identity-mapping-object-authority-and-downstream-execution"></a>
- <a id="ibmmq-q1"></a>[Client/admin/message REST][r1]; [grants][r0].
- <a id="ibmmq-q2"></a>[Channel principal][r1].
- <a id="ibmmq-q3"></a>[Inquiry/browse/get/put][r0].
- <a id="ibmmq-q4"></a>[Pub/sub/admin][r0].
- <a id="ibmmq-q5"></a>[QREMOTE receipt/identity][r0].
- <a id="ibmmq-q6"></a>[Direct/alias][r0].
- <a id="ibmmq-q7"></a>[Service/launch][r2].
- <a id="ibmmq-q8"></a>[PROCESS/trigger][r2].
- <a id="ibmmq-q9"></a>[Token vs role/OAM](#token-role).
- <a id="ibmmq-q10"></a>[CCDT/key evidence][r4].
  <a id="mqtt-and-mosquitto-1883"></a>
  <a id="mqtt-session-ownership-and-sparkplug-consumer-state"></a>
  [Browser/WebSocket](#mqtt-mosquitto-q10); other decisions below.
- <a id="mqtt-mosquitto-q1"></a>[Version/TLS][r1].
- <a id="mqtt-mosquitto-q2"></a>[Topic ACL][r0].
- <a id="mqtt-mosquitto-q3"></a>[Publisher files][r2].
- <a id="mqtt-mosquitto-q4"></a>[URL authentication](#callbacks).
- <a id="mqtt-mosquitto-q5"></a>[Session owner][r3].
- <a id="mqtt-mosquitto-q6"></a>[ClientId expiry/displacement][r3].
- <a id="mqtt-mosquitto-q7"></a>[Birth/death order][r3].
- <a id="mqtt-mosquitto-q8"></a>[Alias/type/sequence][r2].
- <a id="mqtt-mosquitto-q9"></a>[Protobuf/topic decoder][r2].
  <a id="nats-4222"></a>
  <a id="nats-subject-isolation-broker-identity-and-retained-message-state"></a>
- <a id="nats-q1"></a>[CONNECT gates][r1].
- <a id="nats-q2"></a>[Node-local monitoring][r0].
- <a id="nats-q3"></a>[Account/subject grants][r0].
- <a id="nats-q4"></a>[DNS lifecycle](#records).
- <a id="nats-q5"></a>[Identity before proof](#client-proof).
- <a id="nats-q6"></a>[History scope][r3].
- <a id="nats-q7"></a>[API/reply grants][r3].
- <a id="nats-q8"></a>[Retrieval/ack state][r3].
- <a id="nats-q9"></a>[Secret expiry/roles][r4].
  <a id="erlang-epmd-and-distribution-4369"></a>
  <a id="erlang-mapper-distribution-peer-and-independent-ssh-authority"></a>
- <a id="erlang-port-mapper-daemon-epmd-q1"></a>[Mapper/node reach][r1].
- <a id="erlang-port-mapper-daemon-epmd-q2"></a>[Cookie ACL][r4].
- <a id="erlang-port-mapper-daemon-epmd-q3"></a>[Cookie/naming][r1].
- <a id="erlang-port-mapper-daemon-epmd-q4"></a>[RPC/UID][r2].
- <a id="erlang-port-mapper-daemon-epmd-q5"></a>[OTP SSH proof][r1].
- <a id="erlang-port-mapper-daemon-epmd-q6"></a>[SSH effect/UID][r2].
  <a id="hadoop-asserted-identity-storage-operations-and-executor-authority"></a>
  <a id="hadoop-hdfs-and-yarn-50030-50060-50070-50075-50090-8088"></a>
- <a id="hadoop-q1"></a>[Web/RPC authentication][r1].
- <a id="hadoop-q2"></a>[Proxy/HDFS identity][r0].
- <a id="hadoop-q3"></a>[HDFS operations][r0].
- <a id="hadoop-q4"></a>[REST jobs](#jobs).
- <a id="hadoop-q5"></a>[RPC/web jobs](#jobs).
- <a id="hadoop-q6"></a>[Loader/SUID][r2].
  <a id="amqp-resource-management-retained-event-and-consumer-boundaries"></a>
- <a id="amqp-q1"></a>[Listener versions][r1].
- <a id="amqp-q2"></a>[SASL/loopback/cert][r1].
- <a id="amqp-q3"></a>[TLS/plaintext][r1].
- <a id="amqp-q4"></a>[Vhost operations][r0].
- <a id="amqp-q5"></a>[Passive names][r0].
- <a id="amqp-q6"></a>[1.0/0-9-1 routes][r0].
- <a id="amqp-q7"></a>[HTTP deletion][r0].
- <a id="amqp-q8"></a>[Error-log secrets][r4].
- <a id="amqp-q9"></a>[Binding copies][r0].
- <a id="amqp-q10"></a>[Replay/commit][r3].
- <a id="amqp-q11"></a>[Offset/time scope][r3].
- <a id="amqp-q12"></a>[Event readership][r0].
- <a id="amqp-q13"></a>[Shovel lifecycle](#callbacks).
- <a id="amqp-q14"></a>[Inert effect][r2]; [allocation](#jobs).
  <a id="gluster-management-volume-and-privileged-consumer-boundaries"></a>
  <a id="glusterfs-24007-24009-49152"></a>
- <a id="glusterfs-q1"></a>[Mapper/brick reach][r1].
- <a id="glusterfs-q2"></a>[Volume grants][r0].
- <a id="glusterfs-q3"></a>[Scheduler paths][r2].
- <a id="glusterfs-q4"></a>[Server/FUSE faults](#jobs).
  <a id="rabbitmq-management-consumer-and-test-vector-boundaries"></a>
- <a id="rabbitmq-management-q1"></a>[Management admission][r1].
- <a id="rabbitmq-management-q2"></a>[API/UI grants][r0].
- <a id="rabbitmq-management-q3"></a>[Routing/consumer][r2].
- <a id="rabbitmq-management-q4"></a>[Backend/hash][r4].

## Family decision chooser

- <a id="ajp-proxy-admission-forwarded-authority-and-backend-framing"></a>[backend][r7]/[handlers](web-runtimes.md#backend-records-and-frontend-translation).
- <a id="ibm-mq-1414-amqp-and-rabbitmq-5671-5672-15672"></a>[questions][r8].
- <a id="epp-700-ajp-8009-splunkd-8089-and-remote-gdb-1234"></a>[EPP](#registrar-object-lifecycle-and-delegation)/[TLS](#registrar-transport-and-pre-auth-consumers), [AJP][r7], [Splunk](#splunkd-management-sidecar-restore-and-executable-consumers), [debug][r9].
- <a id="families"></a><a id="family-sections"></a><a id="kafka"></a><a id="message-brokers-and-processing-runtimes"></a>[questions][r8]; Kafka context: [identity][r1]/[grants][r0]/[state][r3].
- <a id="java-rmi-and-jdwp-1099-8000"></a>[RMI](#java-rmi-q1), [debuggers][r9].
- <a id="splunkd-management-sidecar-restore-and-executable-consumers"></a>[admission](platforms-and-appliances.md#management-plane-admission), [material/restore](platforms-and-appliances.md#backup-restore-and-protected-material), [activation](platforms-and-appliances.md#configuration-updates-and-privileged-consumers), [DB options](databases.md#connection-descriptors-initialization-and-mediated-access).

[r0]: #grants
[r1]: #identity
[r2]: #consumer
[r3]: #state
[r4]: #artifacts
[r7]: web-runtimes.md#handler-and-configuration-selection
[r8]: #question-decision-chooser
[r9]: #debugger-attachment-and-execution-authority
