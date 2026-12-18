# Network-reachable web runtime decisions

<a id="stable-family-anchors"></a>

## Scope and experiment contract

<a id="application-servers-and-web-runtimes"></a>
<a id="families"></a>
<a id="family-sections"></a>

Split families: choose the consumer or [web policy](#general-web-decision-owners), not equivalence.

Apply [method](../method/method.md)/[contract](experiment-contract.md). Failed prerequisites/observers are inconclusive; no equivalence. Inspect first; synthetic owned disposable fixtures. Preserve failures; modified fixtures limit transfer.

## General web decision owners

[Web policy](../web/AGENTS.md); runtime owns consumers.

## Deployment identity and applicability

<a id="adobe-coldfusion-aem-and-dnn"></a>
<a id="apache-tomcat-manager-host-manager-and-deployed-contexts"></a>
<a id="identity"></a>

Join packages/updates, assemblies/modules, features/connectors/settings to the reached process/handler. Compare present/absent/denied routes. Disabled features are benign; filtering/stale/wrong observations mislead. Banners/scanners are leads, not affectedness. Retain ColdFusion
updates; AEM vs Forms/service packs; DNN provider/error/session settings; IIS global/out-of-tree
modules; Tomcat HTTP/AJP contexts; JBoss generation/invokers; Jira/CMS/plugin/theme and Roundcube service
inventory. Include WordPress must-use/secondary loaders and inactive theme hooks. For Next.js inventory
App/Pages, nested/dynamic/catch-all routes, methods and rewrites. References/manifests need served-byte
evidence; identity is not affectedness.

## Handler and configuration selection

<a id="traefik-nginx-apache-iis-nodeexpress-flask-werkzeug-wsgi-jsp-servlet-nextjs-angular-vuejs-laravel-symfony-and-spring"></a>
<a id="handlers"></a>

Vary direct/rewrite/error/indirect inert-resource routes; observe object/handler/bytes/identity. Aliases may be intended; stale config/vhosts/caches mislead.

- **Apache:** retain extension/alias vs resolved-file suffix, filesystem-root/
  DocumentRoot, UserDir single-dot paths, query-bearing substitutions, PHP downstream
  paths, compatibility flags and expression conditions. CGI local redirects/response
  metadata need separate handler, proxy-destination and local-socket observations.
- **Nginx:** retain inherited roots, alias prefixes, `try_files` arguments, internal
  locations, rewrite-before-access, empty/default maps, upstream internal redirects
  and error interception. Verify nested/status-dependent headers in emitted responses.
- **IIS/CGI/PHP/Tomcat/DAV:** retain per-directory writers, PATH_INFO/PATH_TRANSLATED,
  cookieless paths, extension normalization, PUT/partial writes and both COPY/MOVE
  objects. An internally selected Razor view may differ from direct URL admission.

**AJP inclusion:** vary include-style metadata against an ordinary resource control and a harmless protected fixture denied by direct access. Independently resolve the backend servlet path; correlate include metadata, selected resource and returned canary bytes. Disclosure is not execution.

**Joomla layouts:** inspect the resolver and record its required naming/directory/file structure. Compare ordinary and missing layouts with an owned inert PHP marker outside the template root, with that structure present/absent. Trace layout-to-include resolution, resolved path and marker bytes; selection alone proves no inclusion or execution.

## Backend records and frontend translation

<a id="cgi-fastcgi-9000-and-php-fpm"></a>
<a id="fastcgi-caller-parameters-script-selection-and-parser-integrity"></a>
<a id="backend"></a>

Compare intended frontend/unintended synthetic callers at validly framed FastCGI/FPM/uwsgi listeners. Trace bytes/parameters, socket/pool policy, script/module/callable, worker identity and later state. Trusted callers are benign; repaired lengths/wrong pools/helper-only packets mislead.

**AJP:** vary connector caller and required/absent/wrong secret; observe admission. Separately vary metadata provenance, principal vs role, identity vs arbitrary attributes, and HTTP-to-AJP reinterpretation; trace frontend bytes and backend identity/roles/attributes/operation. Connector trust grants no per-field authority.

Keep FastCGI script targets, administrative directives, inclusion/filesystem policy, extension loading and
mailer selection distinct. Check reported restrictions against actual callable behavior in the serving SAPI.
For uwsgi retain Python-home/cwd/import selection, environment/settings, writable-vs-loadable artifacts,
request-local vs enduring loads and socket/PID authority. A fetch must separately support scheme,
destination and byte fidelity before establishing backend reachability. CGI/PHP-CGI needs query-to-argv,
Windows code-page/quote reparsing, request-derived environment vs trusted redirect provenance, and
outgoing proxy-environment traces. Observe argv/script selection even on errors. HTTP owns framing; reset
workers and verify later requests.

## Management admission and activation

<a id="coldfusion-aem-apache-tapestry-artifactory-geonetwork-ispconfig-jira-confluence-sharepoint-dnn-umbraco-bolt-cms-drupal-joomla-moodle-prestashop-wordpress-roundcube-rocketchat-meshcentral-salesforce-servicenow-supabase-postgrest-swagger-ui-spring-actuators-spring-data-binding-telerik-ui-and-livewire"></a>
<a id="spring-data-binding-and-classloader-manipulation-spring-actuators"></a>
<a id="management"></a>

Compare absent/denied/reader/writer roles per operation/port/host/context; observe flags/method gate/committed state. Separate read/mutation/activation/deploy. Public telemetry is benign; disconnected consoles/realms/stale roles mislead.

Retain AEM console backend/session and import scope; ColdFusion RDS enablement/RPC operations; Apache
status/config/balancer roles; Tomcat GUI/script/status/Host Manager; JBoss console/API/deploy; Traefik
entrypoint/base-path coverage. Profiling, monitoring, service-agent catalog/KV and typed/untyped config need
field-level canaries. Delete, snapshot, reload and shutdown flags are separate; inspect disruptive
capabilities. Spring Actuators/JMX needs registration/exposure, environment write, load, refresh and later
DB/interpreter consumption separately. Gateway creation/refresh needs selected-backend evidence;
function-header and writable-property expressions are different contexts. Session list/delete, SBOM,
heap/registry and logger disclosure have independent gates. Exporters use egress. Health checks need
remote/local script settings, ACL, consuming process and benign effect. Console access alone is neither mutation nor execution.

**Spring binding:** vary binder eligibility/input format with harmless/invalid-value controls. Separate nested traversal, route-local restrictions and classloader authority; observe binder path/resolved object/operation. Pin runtime/container/packaging; traversal/setter errors prove no classloader control.

## Loader lifecycle and reflection order

<a id="php-object-creation-and-__get--__set-chains"></a>
<a id="php-object-creation-and-__get-__set-chains"></a>
<a id="telerik-ui-and-aspnet-ajax-handlers-and-viewstate-knowledge"></a>
<a id="loaders"></a>

Vary inert type, acceptance and fresh/prior worker state; trace resolution/construction/initialization/validation/invocation/finalization. Initialization may be intended; dirty workers/lifetimes/missing dependencies mislead. Exceptions undo no effects.

Choose the evidence needed for the claim:

- **Selected implementation:** trace Telerik WebResource handler/branch/assembly separately from other handlers; PHP class/constructor/nested-selector/unresolved-name autoload selection. Pin IIS module/assembly and servlet package/access/JVM/Servlet constraints.
- **Effects before or after refusal:** compare Telerik constructor-before-interface/key checks and delayed finalizers with construction/validation/lifetime traces. Separate constructor-read config from file writes; exceptions undo neither. Trace PHP archive-metadata and logs/sessions/uploads-as-config consumers.
- **Persistent selection authority:** separate Telerik resolver registration, writable probe location and later assembly load. Independently observe IIS/servlet registration order, bytes, class definition/initialization/residency; timestamps prove no residency.
- **Reconstruction boundary:** separate SharePoint BDC storage/default-value materialization, type/reflective assignment across LOB variants and checked fragments reassembled as parser input; observe storage/reconstruction/parser separately.

Object/file owners own policy and placement. Dispose workers/registrations; construction, loading and execution are separate claims, including after rejection. For binding decisions use [management](#loader-lifecycle-and-reflection-order); partial-write/session reconstruction uses [activation](#activation).

## Runtime restrictions and native consumers

<a id="imagemagick-ghostscript-formulacsvlatex-rendering-jsp-memory-shells-perl-php-ruby-and-python-helper-behaviour"></a>
<a id="php-disable_functions-as-an-execution-boundary-imagick-ioncube-shellshock-era-win32std-php-7-variants"></a>
<a id="runtime"></a>

Compare serving-SAPI [restrictions](#ssr-loaders-actions-and-representations) with allowed/blocked benign calls and worker/child identity. Blocklists are not OS sandboxes; CLI/SAPI/ABI/extension/startup mismatches invalidate comparisons. Keep creation,
replacement, evaluation, callbacks, FFI, embedded Perl/native extensions, DB/file/network and Unix socket
authority distinct. Retain cwd-relative containment, listing vs reads, alternate extension
readers/writers, loader environment/startup, mailer argv/shell initialization and descriptor handoff. Worker
execution is not kernel elevation.

For Imagick/ImageMagick/media helpers pin coder/delegate/backend, policy order/case, installation/search
paths and scheduled identity. Compare disabled/inert and enabled benign processing; retain delegate argv,
PDF/video options, SVG intermediate rewrites, nested coders, check-vs-reopen bytes, temporary rename,
metadata and publication. File transforms and command owners own their sinks. Native lifetime/length faults
need matched isolated sanitizer/state evidence, not a crash or public exploit label.

## SSR loaders actions and representations

<a id="ssr"></a>

Vary HTML/data/prefetch/loader/action grants; observe work/resources/bytes/state. Hydration may be public; build/payload/router drift misleads. Page denial need not stop child work.

- **Next.js:** retain middleware recursion metadata, segment prefetch, locale-less
  Pages data paths and external parameter forms. Build-specific action IDs are not
  grants; direct Server Actions need their own checks. RSC/Flight needs separate
  decoder/type/callable, source-disclosure, resolver-cost and browser-effect evidence.
- **SSR frameworks:** retain parent/child dependencies, selective invalidation,
  concurrent denied layouts/child loaders, classic/Single Fetch, client-substituted
  framework data, SPA/build metadata, reconstructed host/path, case/encoded rules and
  Nitro rules. Development file exposure needs bytes across suffix/raw-target cases.
- **Angular/Nuxt/React/Vue:** retain transfer state, raw-content parse/serialization,
  SSR credential forwarding and client/server evaluation. Initial-state and attribute/
  event output require final-browser evidence; ordinary escaping does not cover DOM
  APIs, translated bindings, trust-bypass APIs or imperative navigation.

## Cache writers and later consumers

<a id="sitecore-client-cache-keys-and-pre-auth-handlers-servicesapi-xaml-ajax-binaryformatter-sinks"></a>
<a id="cache"></a>

Vary cold/warm and changed/unchanged state with two principals and clean later reads; observe writer/key/bytes/consumer/retrieval. Reuse may be public; invalidation/false hits mislead. HTTP owns policy; runtime dimensions:

- Django backend/serializer, directory replacement vs ownership/sticky bits,
  directive case, wildcard `Vary` whitespace and cookie-setting branches; Flask
  session bodies/refreshed cookies; Angular transfer-state HTML.
- Next.js data-request redirect headers, RSC/HTML, reflected metadata, refresh and
  Pages SSR: first establish build, App/Pages router, SSR versus static/ISR mode and
  deployment/CDN applicability. Compare direct-origin and CDN cold/warm requests with
  and without data-request metadata; observe emitted cache policy, key, stored bytes
  and a clean later reader. A header change alone proves no shared-cache delivery.
  Retain SSR adapter rewrites into immutable-asset caches and JSON-vs-HTML payloads.
- Sitecore event dispatch, cache-write callers, language/device/login/user/parameter/
  query/index keys and privileged editor conversion with separate state handles;
  Bolt active theme, saved template and actual warm/fresh consumption.
- Artifactory metadata-only/content-only/paired refresh and consumer lock/integrity/
  local-cache/lifecycle settings; WordPress query records, embeds and changesets.

## Product dispatch and delegated authority

<a id="dispatch"></a>

Vary UI/direct/alternate handlers; observe dispatcher/identity/capability/state. System work may be intended; pre-login state/hidden UI/stale roles mislead.

Retain Tapestry page/component and every completed-setup stage; Drupal bulk/edit, formats/modules and Field
UI callable/arguments; DNN personalization/error paths; Joomla layout prerequisites; Moodle formula edit
capability/wizard state. WordPress needs authenticated/anonymous AJAX, REST/direct PHP, render nonce vs
capability, package source/activation, public initialization identities, integration headers/keys and
retained historical roles with target-user/fresh-session checks. Browser-mediated account/plugin actions
need victim capability/intent apart from server activation.

Preserve Aura site/app and per-action batches, Apex system-context grants, PostgREST backend role/RLS/owner
RPC, ServiceNow widget/Table API and interactive/machine/guest identities. ServiceNow rules/schedules,
inheritance, impersonation revocation, policy graph changes and tenant-to-MID tasks need
creation/dispatch/agent/executor evidence. Retain Jira project/plugin/macro/setup context; MeshCentral
enrolled-node proof vs WebSocket action vs node execution; Roundcube session backend, IMAP/Sieve,
LDAP/learning and plugin/bootstrap consumers; GeoNetwork stylesheet/render and fetch/retrievable output;
Swagger definition/config precedence vs credential destination. Generic query, identity, API, browser
and egress decisions use their web owners.

With test secrets separate disclosure/decryption, verifier acceptance, exchange and downstream operation:
IIS machine/Data Protection app/purpose, SharePoint farm scope, Artifactory blank/absent join-secret
fallback/bootstrap revocation, Spring heap/registry, ServiceNow Discovery/LDAP/vault and MeshCentral
certificate/nonces/server/node binding.

## Deployment activation and observation limits

<a id="activation"></a>

Vary storage-only/inactive/harmless activation disposably; observe bytes/loader/trigger/identity/effect/undeployment. Deploys may be intended; caches/locks/ABI/missing triggers mislead. Retain WAR/realm, AEM package/bundle/render, CMS installation, Ruby
boot/eager-load/install-to-later-render, Spring setter-to-container log/file and IIS/PHP startup activation.
Writes do not prove host or cross-service execution. **Tomcat partial writes:** vary isolated staging/session-store collision, then reconstruction; trace bytes/session object/reconstruction and independent benign effect separately. Pin write/session settings/dependencies; server errors are not execution.

Reconcile independent event/state and module/config provenance. Conditional modules/packed cookies/forged timestamps/missing telemetry/hidden plugins/transformed logs leave channels incomplete; absence is not proof. Nginx/Traefik timeout, blocked-read cancellation, retained backend resources, stream lifetime
and native root cause need separate HTTP work/cancellation or isolated instrumentation evidence, not client
waiting. No production installation/persistence/secrets/destructive file/share proof/load campaign. Claim exercised builds/routes/states/stages only.

Question map: historical designs/routes, not acceptance. transition map: current owners; original questions/caveats preserved.
