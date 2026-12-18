# Database, cache and search decisions

## Evidence contract

Read the [shared method](../method/method.md) and [network contract](experiment-contract.md).
These are proposed comparisons, not findings, accepted coverage or authorization.
Bind build/date, configuration, identity/object, representation, route and prior state.
For each original question declare policy and outcomes, valid allowed baseline,
benign/denied control, one changed variable and independent oracle. H0: the declared
policy/state holds; H1: a corroborated contradiction at the named decision. Intended
delegation can explain success; stale state, wrong routes, repaired bytes and observer
loss can mislead. Invalid prerequisites or missing observers are inconclusive.

Inspect/passively observe first. Active cases need separate authorization, synthetic
owned fixtures, named destinations, actual engagement effect/rate limits and recovery.
Use disposable containment for parser faults, relay, privileged or availability effects;
OT needs an uncoupled simulator, without actuator, shared power or control connections.
Stop on unexpected data, authority, destinations, health loss or physical coupling.
Preserve input/response, pre/post state, independent effect, reproduction and blocked
cases. Separate reachability, control, benign effect, effective identity and impact.
Restore files, sessions, caches, queues and delayed work; rollback cannot retract delivery.
Redact credentials/third-party content; modified fixtures limit production transfer.

The canonical transition map
retains exact questions, original designs, chapter caveats, provenance and preimage
pages. Placement is not experiment equivalence. Source completeness, current technical
applicability, expressive independence and individual HYP/PoC acceptance remain blocked.

<a id="admission"></a>

## Listener admission and authentication

Compare allowed, absent, invalid and authenticated-but-denied accounts at each TCP/TLS/socket route; correlate process, verifier, session and harmless record access. Mongo/Cassandra gates, Redis ACL users, Influx API generations, HSQL database name and Kibana proxy/anonymous scope differ.

<a id="principal"></a>

## Authenticated identity versus effective principal

Compare one operation under login, user, owner, guest, contained, external and service contexts; observe final principal and committed result. SQL Server dbo/login/db_owner, MySQL privilege identity, PostgreSQL peer/trust, Oracle listener and Supabase JWT-to-RLS differ.

<a id="grants"></a>

## Effective grants, role administration and action dispatch

Reconcile a known ownership/role graph, then compare denied/allowed operations and reversible role changes with fresh-session evidence. Redis selectors, Elasticsearch index/cluster/API keys, PostgreSQL ADMIN/CREATEROLE and Redshift IAM/group grants remain distinct.

<a id="credential"></a>

## Secret artifacts, account mutation and downstream acceptance

Use synthetic known secrets/verifiers and authorized/denied artifact reads or reversible account changes. Observe permission, known-answer decoding, verifier acceptance and separate downstream operation. Key hierarchies, auth plugins, MFA and external auth forbid disclosure-to-login inference.

<a id="metadata"></a>

## Catalog, diagnostics and metadata visibility

Compare public/protected fixture names and fields under fixed method/role; inspect returned canaries with known inventory. Listener SID/service names, cache decoding, hidden indices, diagnostic endpoints, datasource serialization and exposed signatures are not value or invocation rights.

<a id="row"></a>

## Object, row, field, projection and inference boundaries

Compare two principals on known permitted/forbidden rows, fields, projections, embedding, sorting, pagination and counts; observe query and effective decision. Salesforce, ServiceNow and PostgREST counts/filters need known synthetic populations; approximate or omitted buckets limit inference.

<a id="grammar"></a>

## Query grammar, types and repeated consumers

Compare literal, structural, identifier, operator, scalar/array and encoding cases at every actual query use; preserve URL, parser output and query trace with known results. SQL/SOQL/ORM/document/PostgREST grammars differ. WHOIS/telephony and mixed file consumers need separate oracles.

**WordPress Q35:** fix one synthetic administrative task and actor; compare permitted task authorization with public/invalid nonce controls, observing the task authorizer's decision. Then separately vary inert query representations and synthetic inside/outside-bound file markers. Observe SQL interpretation via query traces/known results and out-of-bound file-read effects via resolved file, reader identity and canary bytes; keep these oracles distinct from task/nonce authorization and each other. Use [path resolution](../web/file-consumers.md#file-consumers-and-generated-artifacts) as the supporting file owner. Nonce acceptance or task dispatch proves neither SQL interpretation nor file-read authority; missing observers are inconclusive. Restore task/file state.

<a id="mutation"></a>

## Committed writes and administrative state

Compare harmless allowed/denied writes and admin actions using authoritative pre/post state. Read/list does not grant create/delete/reload/flush. TiDB/PD/TiKV, Elasticsearch auto-creation and linked authentication-policy writes require independent gates and restoration.

<a id="observation"></a>

## Completeness, timing, cost and telemetry attribution

Compare known populations, nodes, cursors, expiries and role transitions with independent manifests/events and cost. Preserve memcached slab/TTL limits, Elasticsearch PIT continuity, Mongo connection routing and ServiceNow history gaps; timing needs known-answer DB traces, not jitter.

<a id="parser"></a>

## Message framing and parser agreement

In disposable builds vary valid framing, lengths, compression and duplicate fields; correlate exact bytes, parser and role/key state. Memcached framing, Mongo decompression/error serialization and CouchDB privileged-user JSON differ. Reflected input is not noninput memory; fault is not execution.

<a id="dbfile"></a>

## Database privilege and server-side filesystem authority

Compare allowed/denied synthetic server reads, creation and overwrite under DB grants and OS ACLs; observe resolved path, process, owner/content and pre/post state. Directory objects, FILE/secure_file_priv, large objects and persistence destinations differ. Raw relation edits stay offline.

<a id="clientfile"></a>

## Client-side file disclosure to a database peer

Compare permitted/denied client file-transfer settings with an owned database-server simulator and synthetic client file; observe actual client read and emitted bytes. MySQL LOCAL INFILE is client, not daemon, authority; capability negotiation alone proves no disclosure.

<a id="consumer"></a>

## Stored content and a separately authorized consumer

Trace inert stored bytes to the separately authorized web/template/SSH/scheduler consumer and benign effect/identity. Compare denied/nonconsumable artifacts. Redis/MySQL persistence or export does not establish handler, trigger or login policy; FortiWeb also needs non-extracting query evidence.

<a id="artifacts"></a>

## Datasource-adjacent static resource containment

Compare canonical plugin-static paths with denied outside-directory synthetic markers; preserve raw/normalized route, resolved file, identity and canary bytes. Installed Grafana handler is required; static read proves no datasource access, write or execution.

<a id="impersonation"></a>

## Principal transitions across links and privileged work

Compare allowed/denied edges in an owned caller-to-executor graph; observe each accepting principal and harmless operation. SQL Server EXECUTE AS/double-hop/links, CouchDB cookie-to-peer-to-RPC and ServiceNow author/trigger/executor need separate edges, never recursive secret collection.

<a id="routine"></a>

## Definer routines, preprocessors and embedded interpreters

Compare creation and invocation rights independently for fixed owner/runtime and inert callback; observe dispatch, principal and synthetic effect. SECURITY DEFINER/RPC, Apex sharing, Oracle preprocessors, H2/HSQL Java, Redis Lua, Redshift UDF and ingest simulations have different prerequisites.

<a id="extension"></a>

## Native extensions and component-specific loaders

Inspect enablement, compatible binaries and loading permissions before comparing inert allowed/denied modules. Observe actual module/class provenance, load decision and benign effect/identity. Redis/MySQL/Galera/PostgreSQL/Grafana/SQL Server loaders cannot inherit each other’s capabilities.

<a id="config"></a>

## Configuration, triggers and delayed work

Compare allowed/denied configuration changes and separate restart/trigger/later consumption with authoritative pre/post state and identity. CouchDB config/runtime, database schedules and ServiceNow retained rules need disposable models; account deletion is not proof delayed authority vanished.

<a id="runtime"></a>

## Shared script state, lifetime and resource boundaries

Compare isolated sessions, script state, lifetime and bounded allocations using independent worker/state/health traces. Distinguish accepted script, retained shared state, interpreter authority and resource effects. Invalid baseline or lost observer blocks interpretation, not proof of containment.

<a id="execution"></a>

## Database-to-process claims and existing authority

Inspect existing DB-to-process rights, feature enablement, executable/proxy/service context; compare allowed/denied harmless fixture operations and observe actual launch/effect/identity. Admin/login/job acceptance is not host command authority or elevation; no shell/persistence proof.

<a id="transport"></a>

## Declared listeners, routes and independently protected hops

Compare declared listeners, direct/proxy routes and protected/unprotected hops with process and two-ended byte/peer traces. TLS on one hop does not protect another; certificate verification, authentication and object permission remain distinct. NAT/backends or stale captures mislead.

<a id="transfer"></a>

## Data transfer, outbound authentication and delegated cloud capability

Compare permitted/denied synthetic transfers and owned callbacks with both-ended credential destination, identity and final operation evidence. Separate DB egress, remote authentication, delegation and cloud capability; callback receipt is no relay success. Reconcile delayed transfers.

<a id="connections"></a>

## Connection descriptors, initialization and mediated access

Compare trusted/lower-trust driver, DSN, target, query and initialization choices in disposable fixtures; observe selected connector, destination, DB principal and separate interpreter effect. Tapestry, Spring, PDO and connector consumers differ; configuration acceptance is not activation.

<a id="replication"></a>

## Replication, feeds and remote data authority

Compare allowed/denied synthetic replication/feed/remote-data roles and independently known source/destination records and sequence state. Separate protocol authentication, stream permission, committed data and consumer authority; lag, retries and incomplete snapshots can mimic exposure or loss.

<a id="reflection"></a>

## Bounded UDP response accounting

Inspect requester policy; model bounded valid UDP request/response bytes and work in isolation with owned endpoints. No spoofed third-party workload. Response ratio alone establishes neither spoof feasibility nor production denial of service; preserve loss and truncation limits.

<a id="deployment"></a>

## Deployment identity and effective capability inventory

Reconcile package, actual listener, cluster/database identity, auth plugin/HBA, TLS, logs, service principal and managed-service limits. Compare known applicable/nonapplicable configurations. Banner, default port or configured setting is not effective capability or vendor applicability.

<a id="provider"></a>

## Provider hooks and temporary privileged consumers

Use provider-matched inspection or an isolated exact hook lifecycle; observe caller/owner transitions and synthetic staging state before/during/after temporary elevation. Index functions, migration instructions and tenant event triggers differ; local superuser simulation proves no provider boundary.

<a id="facade"></a>

## Administrative facade and saved database connections

Compare allowed/denied administration routes, then saved-connection scope using known objects. Correlate web identity, selected credential, DB principal and permitted/denied result. UI reachability grants neither every saved credential nor host authority; invalid saved state blocks stronger claims.

<a id="applicability"></a>

## Feature-specific technical applicability and claim ceiling

Inspect exact patched build, loaded feature, route and caller rights with current primary evidence or controlled observations. Keep Kibana dispatch, native MySQL/Connector handshakes and SQL Server token/link prerequisites distinct. Historical labels, Solr/SQLite aliases and missing facts confer no coverage.

## Historical navigation anchors

Family aliases retain context, not additional coverage. Removed question anchors redirect through the canonical old-to-new crosswalk.

<a id="amazon-redshift-endpoint-iam-and-delegated-function-authority"></a>
<a id="apache-solr-zabbix-grafana-kibana-and-kibana-dashboards"></a>
<a id="authentication-mode-and-login-scope-sql-logins-versus-integrated-mixed-mode-contained-users"></a>
<a id="cache-access-inventory-limits-and-bounded-udp-response-evidence"></a>
<a id="cache-framing-mutation-and-diagnostic-observation-experiments"></a>
<a id="cassandra-9042"></a>
<a id="cassandra-protocol-identity-keyspace-authorization-and-role-metadata"></a>
<a id="couchdb-5984"></a>
<a id="couchdb-route-parser-configuration-and-runtime-authority"></a>
<a id="databases-caches-and-search"></a>
<a id="elasticsearch-and-kibana-9200-5601"></a>
<a id="elasticsearch-effective-grants-search-scope-and-ingest-effects"></a>
<a id="execution-authority-outside-the-database-extended-procedures-external-scripts-agent-jobs-proxy-accounts-service-account-rights"></a>
<a id="families"></a>
<a id="family-sections"></a>
<a id="hsqldb-9001-and-h2-consoles"></a>
<a id="hsqldb-database-routing-and-java-routine-authority"></a>
<a id="influxdb-8086"></a>
<a id="influxdb-api-generations-token-verification-and-organization-scope"></a>
<a id="instance-reachability-and-enumeration-surface-browser-service-port-exposure-catalog-visibility"></a>
<a id="kibana-space-feature-and-backend-service-authority"></a>
<a id="linked-server-and-impersonation-chains-execute-as-login-mapping-double-hop"></a>
<a id="listener-identity-database-grants-and-preprocessing-authority"></a>
<a id="memcached-11211"></a>
<a id="mongodb-27017-27018"></a>
<a id="mongodb-command-object-parser-and-telemetry-evidence"></a>
<a id="mssql-1433-and-its-user-model"></a>
<a id="mysql-3306-and-mariadb"></a>
<a id="mysql-server-client-and-consumer-execution-boundaries"></a>
<a id="oracle-redshift-5439"></a>
<a id="oracle-tns-listener-1521-1522-1529"></a>
<a id="postgresql-5432"></a>
<a id="postgresql-role-file-runtime-and-managed-service-authority"></a>
<a id="redis-6379"></a>
<a id="redis-acls-persistence-consumers-and-runtime-lifetimes"></a>
<a id="sql-server-principal-chains-external-effects-and-execution-prerequisites"></a>
<a id="sql-server-principal-types-ownership-and-effective-role-authority"></a>
<a id="sqlite-sql-server-and-oracle-in-application-context"></a>
<a id="tidb-4000-10080"></a>
<a id="tidb-component-routes-status-data-and-independent-control-authority"></a>
