# Configuration transport, exposure and authority

This companion to [Configuration Security](configuration.md) owns detailed deployed-path transport, default/debug/administrative exposure, configuration authority and database file/extension analysis. The canonical page owns the baseline properties, requirements and completion checks.

## Transport completeness on the deployed path

Distinguish passive disclosure from active modification of unprotected traffic.
Protect navigation, redirects, script dependencies and state-setting paths, not just
the final sensitive page. Trace browser-to-edge and edge-to-origin transport and the
trusted scheme signal used by the application. TLS on one hop does not establish the
next hop's protection, certificate validation or coherent routing. Check delivered
responses and effective ingress policy under [deployment conventions](../../coding/deployment-conventions.md),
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
[deployment conventions](../../coding/deployment-conventions.md#directional-containment-and-maintenance).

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
  _The Web Application Hacker's Handbook_, second edition (2011). Historical product
  defects, prevalence and shipped-content examples are not current deployment claims.
