# Deployment and Environment Security

## Applies when

Work on deployed services, infrastructure, ingress, release paths, operational
configuration, health checks, migration/rollback behavior, or production operations.
Local-only runtime settings use [Configuration Security](../security/coding/configuration.md);
apply this guide when those settings affect a deployed service or release path.

## Security properties

- Development, test, staging, and production behavior are explicit; production refuses
  unsafe or incomplete configuration rather than silently degrading.
- Secrets and public configuration are separated, runtime identities are least-privilege,
  and filesystem, network, process, and credential capabilities are intentional.
- Ingress, trusted-proxy boundaries, public routes, privileged/admin surfaces, health
  endpoints, transport, migrations, rollback, and configuration drift are observable
  and tested on the actual deployed path.

## Requirements

- Select tooling, server, platform, package manager, database, container runtime, and
  deployment commands from the caller's system; this guide mandates properties, not a
  fixed topology.
- Validate typed runtime configuration at startup. Use safe production defaults, make
  client-visible configuration explicit, keep debug and detailed errors out of public
  production responses, and fail closed when a required control is absent.
- Use separate least-privilege identities and scopes for runtime, build, migration,
  administrative, and release operations. Limit writable storage, network egress, and
  trusted proxy sources to the capability each component needs.
- Define the public ingress path and verify that privileged/admin surfaces have
  intentional reachability and authentication/authorization layers independent of
  ordinary public traffic.
- Design health/readiness checks so they do not reveal sensitive data or create an
  alternate application ingress. If an origin is described as TLS-only, it must not
  expose a network-reachable cleartext application listener. A separate cleartext
  health listener is acceptable only when loopback-only or equivalently isolated,
  never forwarded as application ingress, and free of sensitive data; otherwise use the
  protected application listener.
- Plan migration, rollback, backup/restore, session/credential implications, and
  observable configuration drift before release. Verify the running deployment, not
  only a template or local command.

## Effective route and authority selection

Trace an authorized request from the listener to the final handler: destination address
and port, transport termination, TLS Server Name Indication (SNI), HTTP authority/Host,
proxy trust, rewritten path, application mount and the component enforcing access.
The application container may supply security decisions as well as presentation and
backend communication; application-source review alone cannot establish those controls.
Map exposed behavior to the effective component and configuration before attributing
it to business logic or assuming host compromise.

### Named and fallback hosts

Review both named-host policy and the listener's fallback behavior. Within explicit
host/address scope, compare expected authority with unexpected or IP-valued authority
where applicable, holding path and other request context constant. Account separately
for SNI and HTTP authority: they act at different stages, and a proxy may rewrite the
value passed upstream. Do not transplant an HTTP/1.0 no-Host example into another
protocol; a protocol rejection is not evidence of a security bypass.

A different response can be an intentional separate site, default-host selection,
routing rejection, cached representation or a different identity/state context. Use
known-resource/missing-resource controls and safe routing evidence to distinguish
these explanations. If a fallback exposes different content, establish its intended
policy and actual unauthorized effect rather than calling every difference a bypass.
An unexpectedly discovered host or application branch does not extend authorization
to investigate it. Reject unintended authorities or deliberately secure the fallback;
hardening one named host does not establish listener-wide protection.

### Paths, transports and observation points

Check that edge and application policy refer to the same effective operation after
normalization, rewriting and handler selection. For example, if an intended proxy
mapping sends a public documentation prefix to a different upstream prefix, compare
the recorded route at both sides before judging a path-based restriction. Decoding,
case handling, extension mappings, mounts and error-page redirects may differ by
component and version; neither a filename-like URL nor a matching status establishes
the final resource. The nginx proxy documentation illustrates URI replacement rules
for nginx, not a universal proxy algorithm.

Where both cleartext and TLS entry points are intended, compare their actual routing,
redirects and enforcement against the deployment contract. Record termination and
origin reachability, not just the browser-visible scheme. Equivalent names do not
prove equivalent policy, and a transport difference alone does not prove a bypass or
a testing advantage. Keep the TLS-only and isolated-health-listener requirements above;
an observed cleartext application path must not be relabeled as a health exception.

Record where observations were collected and the protocol used on that hop. For a
cleartext HTTP request sent to an explicit forward proxy over HTTP/1.1, ordinary
non-CONNECT requests use absolute-form rather than only a path and query (server-wide
OPTIONS is a separate case). The absolute URI includes the scheme and destination host
and any explicit port; otherwise the scheme's default port applies. This selects the
requested destination, not proof of a connection or origin processing: the proxy may
serve a cache entry, reject the request or use another upstream proxy, and origin
servers also accept absolute-form. HTTP/1.1 CONNECT instead uses authority-form,
containing the tunnel destination host and port. Do not generalize these request-target
forms to every HTTP version, proxy protocol or CONNECT variant.

For HTTPS carried through a conventional CONNECT tunnel, the relay does not expose the
tunneled HTTP plaintext; a TLS-intercepting observer instead terminates TLS and depends
on a distinct client trust arrangement. Caching or rewriting proxies may also change
the traffic under observation. Do not assume a capture shows what the origin processed,
or change certificate trust or install interception tooling without authorization.
This is an evidence boundary, not a requirement to intercept.

## Directional containment and maintenance

Evaluate containment by principal, capability, service and direction. Compare intended
inter-tier connections with effective network rules, credentials, filesystem grants,
process privileges and control-plane access. Application-to-database permission does
not imply database-to-application permission. Distinguish replies on established
connections from permission to initiate a new connection in the reverse direction.
Allowing only a database service can still permit harmful operations through that
service or its granted identity; it does not establish arbitrary host access either.

A tier, container or separate host is not itself evidence of isolation. Identify which
independent boundary prevents unintended file, credential, process and network access,
while preserving the service's required function. Apply
[egress](../security/coding/ssrf-egress.md) and [execution-surface](../security/coding/untrusted-execution.md)
guidance to the actual capability; do not prescribe separate physical hosts or assume
that low privilege and port restrictions prevent every escalation or lateral path.
Host and module patch state, credentials and permitted services remain relevant even
when another path is blocked.

Reduce unnecessary reachable modules and functions, constrain what retained ones can
do, and assign supported patch/advisory ownership. These are separate from one another:
a patched component can still expose an excessive administrative capability, and a
removed public route does not repair a vulnerable component used internally. Include
embedded servers, intermediaries and host support in that ownership. Follow
[dependencies](../security/coding/dependencies.md#advisory-applicability-and-patch-ownership)
for exact build, backport, supported-update and supplier response/fix-durability
evidence, and
[configuration](../security/coding/configuration.md) for defaults, diagnostics and management
surfaces. Verify effective runtime grants and drift rather than inheriting historical
service-account defaults, vendor response rankings or blanket containment assurances.

## HTTP protocol normalization and desynchronization

HTTP/2 binary framing reduces several HTTP/1.1 message-framing ambiguities on an
individual hop. It does **not** prove request-smuggling or desynchronization risk is
absent: HTTP processing is hop-by-hop, and protocol conversion, permissive parsing,
malformed fields, early responses, connection reuse, and intermediary disagreement can
still create a parser mismatch.

- Prefer a simple, consistently configured request path where appropriate, but do not
  require or reject a server solely because it speaks a particular HTTP version.
- Reject malformed messages; validate field names and values; reject prohibited or
  conflicting connection-specific/message-length semantics; and translate fields
  correctly at protocol boundaries.
- Minimize and inventory protocol conversions, patch intermediaries, control connection
  reuse where risk warrants it, retain edge protections, and test the real
  ingress-to-origin chain in an authorized controlled environment.
- Properly configured TLS can protect a transport hop. Verify the effective trust
  and identity checks that authenticate the intended peer on each TLS hop, including
  certificate-chain and expected server-name validation where applicable; encryption
  alone does not establish peer identity, and client authentication is not automatic.
  TLS does not replace coherent HTTP parsing. Potentially disruptive desynchronization
  probes are not routine production checks.

## Verification

- [ ] Production startup rejects missing or unsafe required configuration.
- [ ] Effective public/client configuration, secrets, identities, filesystem, network,
      proxy, headers, and privileged reachability are inspected in the deployed path.
- [ ] Health/readiness behavior has no contradictory transport or ingress claim.
- [ ] Migration, rollback, and recovery behavior are tested or explicitly reported as
      unverified.
- [ ] HTTP parsing and translation controls are evaluated across the real chain where
      relevant and authorized.
- [ ] Named/fallback authority selection, SNI, rewritten paths and alternate authorized
      entry points are attributed to their actual handlers; comparisons preserve
      identity, state, representation and cache context.
- [ ] Directional containment and retained service authority are inspected separately;
      bundled-component patch ownership and effective deployed fixes are evidenced.

## Current external references

- [RFC 9113, HTTP/2](https://www.rfc-editor.org/rfc/rfc9113.html), especially Sections
  8.1.1, 8.2, and 10.3, requires strict malformed-message and field handling and
  describes intermediary translation risk.
- [RFC 9112, HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html) defines the
  message-framing semantics that intermediaries must handle coherently; Sections
  3.2.2–3.2.3 distinguish absolute-form proxy requests from authority-form CONNECT.
- [nginx request processing](https://nginx.org/en/docs/http/request_processing.html)
  documents listener/default-server and name/path selection for its examples.
- [nginx proxy module](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass)
  documents normalized URI replacement, upstream header changes and error interception;
  reconcile these with the installed version and effective configuration.
- [mitmproxy's explanation of proxying](https://docs.mitmproxy.org/stable/concepts/how-mitmproxy-works/)
  distinguishes ordinary CONNECT relaying from its TLS interception and client CA trust;
  it is not a recommendation to install trust or a universal description of all proxies.
- Historical investigative framing: Dafydd Stuttard and Marcus Pinto,
  _The Web Application Hacker's Handbook_, second edition (2011). Its examples do not
  establish current vendor defects, defaults or transport-specific bypasses.
- Recheck platform-specific deployment and transport behavior against current primary
  documentation before implementation.
