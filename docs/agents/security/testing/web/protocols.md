# Protocol, Caching and Cost

This supporting lookup routes older family names to the primary assessment designs. Apply the [shared method](../method/method.md); the linked owner supplies hypotheses, controls, safe escalation and claim limits. These entries are not a second assessment standard or authorization. Remediation remains with the defensive control owners linked there.

## Family sections

### Cache poisoning: URL discrepancies, hop-by-hop headers, cache-key confusion, denial of service via cache

**Primary assessment:** [Decision design](http-boundaries.md#cache-identity-and-admission). Use isolated keys and independently observed reuse, never shared-edge poisoning.

### HTTP request smuggling and h2c/HTTP-2 downgrade behaviour

**Primary assessment:** [Decision design](http-boundaries.md#request-framing). Compare per-hop parser and connection observations, not only a second response.

### gRPC-Web, GraphQL and OpenAPI surfaces (Swagger UI)

**Primary assessment:** [Decision design](api-transports.md#schema-and-operation-binding). **OpenAPI/Swagger:** the linked schema design. **GraphQL:** [Selection authority](api-transports.md#graphql-selection-and-authority) and [work ownership](api-transports.md#graphql-work-ownership). **gRPC-Web/RPC:** [RPC translation and results](api-transports.md#rpc-translation-and-results). Discovery is not authority.

### Application-layer denial of service, ReDoS, HTTP/2 protocol DoS, performance.now timing tricks

**Primary assessment:** [Decision design](http-boundaries.md#work-and-cancellation-budgets). **HTTP resource accounting:** the linked work design. **Browser performance.now observations:** [Browser observation](browser-observation.md#cross-context-observation-channels). **Server branch timing:** [Matched server timing](server-timing.md#matched-branch-observations). A small request is not inherently safe.

### SSRF-prone platforms and URL-fetching features

**Primary assessment:** [Decision design](egress-destinations.md#url-identity-through-connection). Observe actual destination and caller authority through each redirect.

### Timing and resource pressure: performance.now measurement, forced heavy tasks, regular expression denial of service

**Primary assessment:** [Decision design](http-boundaries.md#work-and-cancellation-budgets). **Cost:** record accepted work and cancellation under the linked design. **Browser observation:** [Browser channels](browser-observation.md#cross-context-observation-channels). **Server latency:** [Server timing](server-timing.md#matched-branch-observations); latency alone does not identify cost.

### HTTP/2 protocol denial of service and request smuggling in HTTP/2 downgrades

**Primary assessment:** [Decision design](http-boundaries.md#translation-and-connection-authority). Treat framing, translation and connection reuse as separately observed decisions.

### SSRF allowlist and parser mismatch (redirects, `@`, encoded hosts, DNS-to-IP divergence)

**Primary assessment:** [Decision design](egress-destinations.md#url-identity-through-connection). Compare validator, resolver and connected peer identity.

### DNS rebinding and resolver-based bypass

**Primary assessment:** [Decision design](egress-destinations.md#url-identity-through-connection). Owned lab resolution changes do not authorize new destinations.

### Non-HTTP schemes and metadata endpoints (`gopher`, `dict`, `file`, link-local metadata services)

**Primary assessment:** [Decision design](egress-destinations.md#metadata-and-workload-identity). **Scheme dispatch, file modes and relay authority:** [Schemes and relays](egress-destinations.md#schemes-relays-and-client-ownership). **Metadata/workload identity:** the linked emulator design, never live credential services.
