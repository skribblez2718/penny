# Configuration Security

## Applies when

Changing runtime settings, public/client configuration, CORS, trusted proxies, headers, debug behavior, error exposure, or startup validation.

## Security properties

- Runtime policy is explicit, typed, validated, least-privilege, and fails closed.
- Public and privileged surfaces, client-visible values, proxy trust, and error behavior are intentional.

## Requirements

- Use typed startup validation with safe production defaults and explicit environment separation; do not require a particular file layout.
- Separate public/client configuration from secrets. Define trusted proxies, CORS, headers, debug, logging, and feature exposure deliberately.
- Fail startup or disable unsafe capability when required controls/configuration are absent; review privileged/admin reachability separately from ordinary public traffic.

## Investigating effective runtime policy

Treat configuration as the policy actually used by a running component, not merely a
file in the source tree. Identify startup inputs, environment-specific overrides,
container/framework settings and proxy rules that can change the decision. Record
safe evidence of their effective values and precedence without copying secrets into
reports. A setting's name or documented default does not establish its deployed value.

For an authorized comparison, keep the identity, role, tenant, session state, method,
representation and route explicit. Compare a known resource and a deliberately absent
resource under the same conditions before interpreting a candidate response. Examine
content, redirects and the producing handler, not just status or length: a successful
status can be a generic fallback, and a denial can conceal resource existence. Cache
state, negotiated rendering and intermediary error substitution can invalidate an
otherwise plausible comparison. A negative result covers only the exercised context.

A different error for an absent name with a different extension can indicate handler
selection rather than a real file. Correlate with routing and handler configuration;
do not infer a language, resource inventory or vulnerable handler from the suffix alone.
Use [deployment conventions](../deployment-conventions.md#effective-route-and-authority-selection)
for complete ingress, host and normalized-path attribution, and
[dependencies](dependencies.md#establish-identity-before-applicability) for component identity.

### Rebuilds and temporary network rules

Verify sensitive routing and storage policy on a clean install and after a rebuild or restore that can change handlers or inherited permissions. If a private document normally passes through a privileged renderer, an absent renderer must disable the route rather than expose the underlying file. Compare effective handlers, public roots and rights on a synthetic private document; the fact that a normal page still works is not a check of the missing-handler case.

When a gateway can create temporary inbound permissions as a side effect of another flow, static ingress policy is only the starting state. Disable unused helpers. For required ones, bind each grant to the intended peers, operation and lifetime, including failure, timeout and restart behavior. Inspect the effective rules before, during and after an approved fixture flow: only the intended permission should appear and it must retire as specified. Network reachability still does not authenticate an application caller.

State which event may create or renew a temporary permission. It must belong to the current exchange, come from the expected direction, and occur in the phase that permits the grant. Compare a valid event with a delayed event from an ended exchange: the latter must neither create a permission nor extend its lifetime. If an intermediary cannot see the evidence required to authorize the grant, do not infer it from traffic alone. This limits automatic grants; it does not require inspecting every payload or blocking unrelated traffic.

### Identity policy outside application code

Authentication may be enforced by a container, external provider or ingress layer;
route and role declarations can live outside the handler. Missing inline checks do
not prove missing enforcement, and a correct-looking descriptor does not prove the
running route is protected. Compare effective declarations, overrides and precedence
with route/method coverage, principal-to-role mappings and programmatic role checks.
Use version-matched platform documentation before interpreting a named descriptor or
setting; historical Java and ASP.NET tables are not current defaults.

Keep session timeout, expired-ID handling, cookie attributes and revocation as separate
properties under [session security](session-security.md). An idle timeout or newly
issued identifier does not by itself demonstrate revocation of old authenticated state.
Coordinate those lifecycle observations with the effective configuration and
[authorization](authorization.md) decisions, rather than inferring them from a template.

### Handler selection and final resource

A handler can be selected from one path interpretation before later decoding changes
the path/query boundary and hence the resource it acts on. Compare the selected handler,
representations before and after decoding, final object and authorization decision with
an ordinary-path control. A directory listing might instead be intentionally enabled;
a default index document does not settle either explanation. Require effective routing
and final-object evidence under [input validation](input-validation.md) and
[file handling](file-handling.md), not a suffix alone. The historical JRun example is
not a present-server claim; the sparse Jetty comparison does not establish the same
cause or impact. HTTP/1.1 framing evidence likewise does not define path decoding or
unchanged HTTP/2 or HTTP/3 behavior.

### Forwarded identity and edge attribution

Trace a client-address value from the connection through each trusted proxy to every
consumer. Determine which hop strips, replaces or appends caller-supplied forwarding
fields, which proxy sources are trusted, and whether an alternate origin path avoids
that boundary. A forwarding header's presence does not make it authoritative. Even
correctly attributed metadata remains data at logging, query and rendering sinks;
apply [logging](logging-monitoring.md), [injection](injection.md) and
[output-safety](xss.md) controls there.

State what an address/location rule is intended to establish: network membership,
physical geography or identity. A trusted connection-derived egress address can support
a network restriction without proving who or where a person is. Reported coordinates
and proxy-derived values need their own provenance and assurance; a changed location
signal is not automatically a changed identity. Supplementary network restrictions can
still be useful. Their strength depends on the selected architecture and policy, not
a universal ease-of-bypass assertion; [authorization](authorization.md) owns entitlement.

Validate host/authority at the intended ingress and application boundaries, and trace
which value each intermediary forwards to route selection, redirects and URL generation.
Compare named-host, fallback-host and separately approved direct-origin paths with the
same identity and resource. A response difference can mean a different route, not an
authorization bypass. Keep protocol-valid rejection separate from fallback routing;
legacy no-Host behavior is not a universal contemporary request recipe.

Host/authority can select a route; User-Agent and Referer are descriptive claims, not
proof of user identity or authority. Banners and framework-looking names are also
only leads. A rejection may come from an edge filter, middleware or application
validation. In an authorized controlled comparison, correlate harmless input changes
with edge and application observations to locate the decision. Where relevant, account
for query, body and cookie channels, content types, repeated fields and decoding at
each consumer under [input validation](input-validation.md). Do not presume historical
framework aggregation rules. A blocked request does not prove sink safety; passage
through a filter does not prove a sink flaw. Do not disable a production defense merely
to improve observation.

## Transport completeness on the deployed path

Distinguish passive disclosure from active modification of unprotected traffic.
Protect navigation, redirects, script dependencies and state-setting paths, not just
the final sensitive page. Trace browser-to-edge and edge-to-origin transport and the
trusted scheme signal used by the application. TLS on one hop does not establish the
next hop's protection, certificate validation or coherent routing. Check delivered
responses and effective ingress policy under [deployment conventions](../deployment-conventions.md),
not only source settings.

Assess HSTS and mixed-content policy for supported clients. HSTS learned from a valid
HTTPS response affects later requests; an HTTP redirect alone does not protect an
initial cleartext exchange. Record applicable host/subdomain coverage, expiry and actual
client preload state rather than inferring enrollment from a header token. Mixed-content
blocking/upgrading depends on the resource and client policy; top-level navigation is
not simply another subresource check. In an authorized fixture, distinguish a request
that was never sent, an upgraded request, a blocked response and content that actually
executed. No visible execution alone does not establish transport completeness.

Do not assume source-era silent mixed-script execution, HTTP overwrite of Secure cookies,
plugin HTTP/HTTPS origin confusion or background-request behavior on current clients.
The historical invalid-proxy workaround is not a current defense recommendation. Use
[session security](session-security.md) for current cookie integrity and attributes and
[browser security](browser-security.md) for execution/origin controls; do not invent a
replacement chain where a historical bridge is unsupported.

## Default content, debug and administrative authority

Inventory shipped and reachable capabilities, including unlinked paths, auxiliary
listeners, samples, diagnostics, installation-specific manuals and old artifacts.
A robots exclusion, hidden link or relocated default path is not access control.
Distinguish an exposed name from actual source disclosure, old-code execution,
log/secret disclosure or unauthorized operation. Compare with known missing-resource
behavior and the intended audience before assigning an effect. Remove unnecessary
content; explicitly constrain and maintain anything retained.

A diagnostic response may expose live module, path, environment or configuration
state; a static example or generic manual may not. Inspect only the evidence needed
to distinguish these cases, without collecting unnecessary sensitive values. Check
production errors from early request rejection through framework and application
failures, including proxy-generated responses. Keep public errors minimally disclosive
and diagnosis available through protected channels under [error handling](error-handling.md).
Debug compilation, displayed errors, logging and header checks are distinct controls;
verify their actual platform/version semantics rather than copying legacy setting tables.
An upload-enablement flag does not establish temporary-file isolation, and encrypted
configuration does not establish key custody or runtime access restrictions; apply
[file handling](file-handling.md) and [secrets](secrets.md) separately.

Samples can be unsafe because of a defect or because their intended capability is
inappropriate for the audience. Reflection alone is not executable browser injection;
check its output context under [XSS prevention](xss.md). A sample that edits session
values does not prove access to another application's state: establish session identity,
application scope, authorization and the relevant before/after state under
[session security](session-security.md). Do not generalize historical sample behavior
to a current installation.

Keep management discovery, credential initialization and granted capability separate.
Review intended reachability on the normal path and on separately authorized listeners;
a reachable login page is not evidence of successful authentication or administrative
power. Check the actual product's provisioning policy: generated, operator-supplied,
mandatory-change or disabled bootstrap credentials must not be inferred from an old
password list. Use [authentication](authentication.md) and [secrets](secrets.md) for
credential lifecycle, and [authorization](authorization.md) for the protected operations.
Do not try credentials, deploy code or change state without authorization for that action.

### Deployment operations are executable authority

A management interface can share public ingress without sharing the public audience's
authority. Separately identify who may reach it, invoke its operations, publish an
artifact and run the resulting code, and with which runtime identity. Map authorization
to the deployment operation across effective methods, rewrites and alternate invocation
paths under [API security](api-security.md) and [authorization](authorization.md).
A method named safe is not an access grant. In supplied traces or an explicitly approved
isolated fixture, distinguish dispatch, authorization, publication, deployment events and
execution; a login page or accepted upload alone does not establish the full chain.
Do not deploy code merely to assess reachability. Historical JBoss/JMX and HEAD behavior
are not current defaults, reliable exploitation promises or recipes to reuse.

## Exposure reduction and configuration authority

Remove unnecessary handlers, methods, modules and proxy capabilities according to the
application's needs, not a universal GET/POST-only rule. Disable unintended directory
listing rather than assuming an index page protects all directories. A required proxy
needs explicit destinations and [egress confinement](ssrf-egress.md); an unintended
forward proxy is not made safe by hiding its URL.

Check who can change each security-relevant setting as well as its current value.
A disabled feature is not an independent boundary against an identity permitted to
re-enable it. Configuration authority, execution permission and runtime identity are
separate facts; host-facing execution capabilities also require
[untrusted-execution](untrusted-execution.md) review. Reachability reduction, supported
patching and least privilege address different risks, as detailed in
[deployment conventions](../deployment-conventions.md#directional-containment-and-maintenance).

### Database file and extension policy

For the selected database/runtime, separate application data grants, host-file authority,
executable-library placement and extension registration/loading. Inspect effective grants,
service OS path permissions, allowed file locations and loader configuration; a file grant
alone does not establish access to every path or successful code loading. Check who can
change those restrictions or restore disabled features, including through another identity
or administrative path, without changing settings or exercising host capabilities.

For example, MySQL 8.4 documents `FILE`, service-readable/writable paths, `secure_file_priv`
location restrictions and no overwrite of existing files. Its loadable-function mechanism
requires the library in `plugin_dir` and `INSERT` on the `mysql` system schema for
registration. These are distinct prerequisites, not proof that a file-write capability
can satisfy them. Do not generalize historical plaintext data storage, arbitrary file
access or automatic UDF execution; storage engines, representation, encryption and actual
permissions matter. [Untrusted execution](untrusted-execution.md) owns execution containment;
[file handling](file-handling.md) owns path/content safety.

Separate runtime accounts by required action/data scope and inspect their effective
capabilities, not account names alone. Patching, feature removal and least privilege can
bound residual impact without making unsafe queries safe; [injection prevention](injection.md)
remains a separate requirement and evidence claim.

Inspect delivered artifacts and headers for sensitive content. Recipient-visible
bundles or compiled components are not secret storage; obfuscation does not establish
confidentiality, nor does it guarantee recovery of the original source. Minimize
unnecessary disclosure without indiscriminately stripping license or needed support
metadata. Banner removal and resource renaming do not repair vulnerabilities or
replace authorization. Use the actual server's documented controls, not obsolete
banner tools, plugin assumptions or blanket comment-removal rules.

## Failure modes

- Hardcoding a configuration topology, provider, server, or default deployment command.
- Trusting forwarded headers from arbitrary sources, exposing debug/error internals, or shipping server configuration to clients.
- Using environment variables as the only configuration or secret mechanism.

## Verification

- Test invalid/missing configuration, production-safe defaults, client artifact contents, CORS/proxy behavior, headers, and privileged-surface reachability.
- Inspect effective runtime configuration rather than source templates alone; for deployed services, inspect the deployed configuration. Apply browser, ingress, and privileged-surface checks where those surfaces are affected.
- Preserve request context, missing-resource controls and response provenance for exposure findings; record cache, handler and edge confounders and the limits of negative results.
- Separate confirmed diagnostic/artifact disclosure, administrative reachability, credential state and operation authority. Recheck retained samples and configuration-changing privileges after relevant changes.

## Related guidance

- [Secrets](secrets.md) owns credential lifecycle.
- [Browser security](browser-security.md), [deployment conventions](../deployment-conventions.md), and [error handling](error-handling.md) cover related domains.

## References and applicability

- [Django 5.2 deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/)
  illustrates separate debug, host, secret and error controls; these are Django-specific,
  not defaults for other frameworks.
- [nginx real-IP module](https://nginx.org/en/docs/http/ngx_http_realip_module.html)
  documents trusted address replacement and recursive selection for that module, not a
  universal forwarding-header trust algorithm.
- [OWASP WSTG v4.2, administrative interfaces](https://owasp.org/www-project-web-security-testing-guide/v42/4-Web_Application_Security_Testing/02-Configuration_and_Deployment_Management_Testing/05-Enumerate_Infrastructure_and_Application_Admin_Interfaces)
  supports separating management surfaces from ordinary user functions; its example
  paths and credential lists are not evidence about a current deployment or permission
  to perform its suggested tests.
- [nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass)
  documents configured URI, host, method and upstream-TLS behavior for nginx, not a
  universal parser or evidence of a deployed value.
- [RFC 6797](https://www.rfc-editor.org/rfc/rfc6797.html), sections 8 and 14.6,
  defines HSTS processing and the bootstrap limitation; it is not a current cookie
  integrity or mixed-content implementation matrix.
- [W3C Mixed Content](https://www.w3.org/TR/mixed-content/), Candidate Recommendation
  Draft (23 February 2023), distinguishes upgrading, blocking, navigation and user-policy
  exceptions; validate actual supported-client behavior separately.
- [MySQL 8.4 privileges](https://dev.mysql.com/doc/refman/8.4/en/privileges-provided.html)
  and [loadable functions](https://dev.mysql.com/doc/refman/8.4/en/create-function-loadable.html)
  support the scoped file/loader example, not a universal database escalation model.
- Historical investigative framing: Dafydd Stuttard and Marcus Pinto,
  *The Web Application Hacker's Handbook*, second edition (2011). Historical product
  defects, prevalence and shipped-content examples are not current deployment claims.
