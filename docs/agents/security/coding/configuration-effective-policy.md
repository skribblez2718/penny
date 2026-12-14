# Effective configuration and routing policy

This companion to [Configuration Security](configuration.md) owns the detailed investigation of effective runtime policy, routing, handlers, forwarded identity and edge attribution. The canonical page owns the baseline properties, requirements and completion checks.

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
Use [deployment conventions](../../coding/deployment-conventions.md#effective-route-and-authority-selection)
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
