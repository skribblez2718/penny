# Network control, discovery and routing decisions

## Evidence contract

Read the [shared method](../method.md) and [network contract](experiment-contract.md).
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

## Response origin and disclosure


Declare the expected responder, record set and permitted audience independently. A violation is protected synthetic information reaching an excluded audience or a false record being accepted as authoritative. Intended public metadata is a benign alternative; wrong backend, wildcard answers, stale snapshots and capture gaps can mimic exposure. Disclosure is not service access or ownership.

- <a id="nc-dns-q1"></a> Authoritative/recursive/forwarding behavior and optional diagnostic responses. Oracle: observed flags/answers with corroboration; mutable version strings are not authoritative build evidence.
- <a id="nc-dns-q3"></a> Query, reverse lookup, wildcard/minimal response and SRV handling. Oracle: synthetic known/absent names and provenance; ANY responses and advertised service records are not complete inventory or reachable-service proof.
- <a id="nc-dns-q4"></a> NSEC/NSEC3 proof generation. Oracle: test-zone chain and known candidate recovery, preserving hashing, candidate dependence and Opt-Out limits.
- <a id="nc-dns-q14"></a> Nondelivery generation and header serialization. Oracle: supplied or isolated synthetic failure artifacts, without sending external mail.
- <a id="nc-mdns-q3"></a> Publication policy. Oracle: Synthetic identifying metadata and observer-position comparison.
- <a id="nc-ws-discovery-q2"></a> Discovery-response construction. Oracle: Synthetic device metadata and exact response fields.
- <a id="nc-whois-q1"></a> Object-type routing and response construction. Oracle: Owned synthetic registry records and exact query/response provenance.
- <a id="nc-whois-q3"></a> Reconnaissance parser/cache/source selection. Oracle: Matched owned-record snapshots with timestamps and field-level differences.


## Delegation, validation and cache admission


Declare allowed requesters, trusted delegation, validation outcomes, query context and cache lifetime before cases. A violation is a denied transfer/recursion, invalid trust result, out-of-context insertion or disallowed referral accepted at the named consumer. Planned rollover, split views and explicit fallback can be legitimate; stale caches, incomplete transfers, clock skew and hidden retries can mislead. Inconsistent records do not establish takeover or provider claimability.

- <a id="nc-dns-q2"></a> Transfer ACL and zone selection. Oracle: owned test zone, allowed/denied requester controls and complete-transfer evidence.
- <a id="nc-dns-q5"></a> Resolver access policy and outstanding-query handling. Oracle: uncached owned-name comparison with independent authoritative observation; the availability flag alone is insufficient.
- <a id="nc-dns-q7"></a> Parent referral, NS address resolution and authority/serial publication. Oracle: owned-zone parent/child/server comparison; inconsistency is not automatic provider claimability.
- <a id="nc-dns-q9"></a> EDNS sizing, truncation and TCP retry. Oracle: bounded owned-zone responses and correlated UDP/TCP client behavior.
- <a id="nc-dns-q10"></a> CDS/CDNSKEY/DS processing. Oracle: synthetic rollover states and independently validating resolver outcomes, not key-tag comparison alone.
- <a id="nc-dns-q11"></a> Denial-proof validation. Oracle: known nonexistent test names, valid/invalid proof controls and independent validator evidence.
- <a id="nc-dns-q12"></a> Cache expiry and authoritative publication. Oracle: controlled test-record transition, elapsed time and multiple cache observations; low TTL alone is not unauthorized write authority.
- <a id="nc-dns-q15"></a> Resolver query generation. Oracle: isolated packet observations and complete sample provenance; scanner selection or a “random” label is not unpredictability proof.
- <a id="nc-dns-q16"></a> Reply validation and fallback-query creation. Oracle: isolated ECS/non-ECS response controls and cache-insertion trace; unexpected missing context is distinguished from a deliberately initiated non-ECS query.
- <a id="nc-mdns-q1"></a> DNS-SD record resolution. Oracle: Known synthetic PTR/SRV/TXT/address chain and expiry behavior.
- <a id="nc-whois-q2"></a> Client/gateway referral resolver. Oracle: Owned referral chain, per-hop responses, and recorded destination decisions.
- <a id="nc-whois-q6"></a> Hardcoded/service-discovered server selection. Oracle: Owned obsolete mapping and resolver/client destination trace.


## Client selection, origin trust and downstream authority


Declare the intended peer, browser origin, credential recipient and allowed operation separately. A violation needs evidence of the disallowed selection, pre-validation release or downstream grant, not an advertisement alone. Explicit trust exceptions and pre-enrollment can be legitimate; cached sessions, reused browser policy and automatic retries can hide the decision. Redirected authentication is not receiving-service authority, and a registry field is not ownership proof.

- <a id="nc-dns-q8"></a> Service-binding publication and client consumption. Oracle: synthetic records and client route evidence; mere record absence is not treated as an exploit.
- <a id="nc-dns-q13"></a> CAA evaluation and issuance audit. Oracle: owned-domain policy and timestamped certificate metadata; CT/CAA mismatch is a lead, not automatic misissuance.
- <a id="nc-mdns-q5"></a> Client service selection and peer validation. Oracle: Owned legitimate/rogue service comparison.
- <a id="nc-mdns-q6"></a> Client content/authentication dispatch. Oracle: Synthetic document/credential markers at an owned sink.
- <a id="nc-mdns-q7"></a> Separate authentication binding and receiving-service authorization. Oracle: Closed-lab synthetic identity, accepted principal, and bounded operation—not discovery spoofing alone.
- <a id="nc-mdns-q9"></a> Browser ICE: compare raw local candidates with temporary names of narrower lifetime/resolution scope under effective per-origin policy. Oracle: owned-origin signaling, candidate bytes and timed same-link/off-link resolution; a name alone proves no address secrecy.
- <a id="nc-ws-discovery-q3"></a> Service reached through the advertised address. Oracle: One owned endpoint’s discovery record correlated with independently observed service authorization.
- <a id="nc-ws-discovery-q4"></a> First-response selection, endpoint validation, and enrollment. Oracle: Closed-lab legitimate/rogue responder comparison and client selection trace.
- <a id="nc-ws-discovery-q5"></a> Client authentication dispatch. Oracle: Synthetic credentials and owned recipient logs, with validated-peer control.
- <a id="nc-whois-q8"></a> Automation’s authoritative ownership decision. Oracle: Synthetic contact/ownership variants compared with an independent ownership record.


## Segmentation and effective implementation controls


Declare permitted and denied directed edges, address families and discovery gateways in a closed graph. Null: delivery and acceptance match that graph; violation: a denied edge carries the synthetic interaction to its authoritative consumer. Intended reflection can be legitimate; loss, asymmetric routing and a control applied to the wrong process can mimic enforcement. Verify both endpoints and the enforcement point; silence alone proves nothing.

- <a id="nc-mdns-q2"></a> Responder source checks and discovery gateways. Oracle: Closed multi-segment topology with per-hop packet evidence.
- <a id="nc-mdns-q10"></a> Per-implementation configuration and enforcement. Oracle: Configuration attribution plus observed fixture traffic; no assumption that one switch disables all.
- <a id="nc-ws-discovery-q1"></a> Compare multicast/unicast and IPv4/IPv6 routing, filtering and responder binding. Oracle: matched fixture requests/replies at both endpoints and enforcement points; silence is not proof of absence.


## Conflict handling, parsing and bounded response cost


Declare valid message/state, permitted resource use and expected harmless consumer result. A violation needs independently observed state, interpretation or bounded cost contrary to that rule. Normal name collision, deliberate decoding and configured response sizing can be benign; driver/client repair, stale fragments and instrumentation can distort observations. Parser and availability comparisons remain disposable-lab designs; crashes do not establish corruption, execution or privilege.

- <a id="nc-dns-q6"></a> UDP response sizing and requester handling. Oracle: isolated bounded size/work measurements or configuration evidence; spoofed third-party traffic and amplification workloads are omitted.
- <a id="nc-mdns-q4"></a> Probing/conflict state machine. Oracle: Isolated synthetic names and registration/rename/recovery trace.
- <a id="nc-mdns-q8"></a> Relevant network parser, local API, or gateway path. Oracle: Build/configuration evidence and isolated root-cause observation; preserve local-versus-remote distinction.
- <a id="nc-ws-discovery-q6"></a> Compare a bounded request with replies sent to its true versus different apparent origin: are replies disproportionate? Oracle: isolated owned sender/responder/recipient captures, destination attribution and byte/work accounting; no public spoofing or load.
- <a id="nc-whois-q4"></a> Gateway parser and backend construction. Oracle: Synthetic records and instrumented query/argument traces with benign controls.
- <a id="nc-whois-q5"></a> Query framing/decoding and resource limits. Oracle: Disposable implementation diagnostics and bounded resource observations.
- <a id="nc-whois-q7"></a> Downstream renderer/interpreter. Oracle: Inert synthetic markers followed to the actual sink; independent execution oracle only in a fixture.


## DHCP and DHCPv6 configuration authority

Compare trusted and untrusted owned offers/replies under fixed lease/client state;
independently observe installed address/resolver/search/proxy options and subsequent
owned-destination traffic. Separate DHCPv6 from RA default-router authority and other
resolver sources. Compare renewal/rebinding/expiry with healthy controls and effective
state over time. Approved redundancy/reservations may be intended; cached leases,
interface selection, sleep and clocks mislead. Acknowledgment is not installed or used
configuration. Inspect allocation limits without exhausting pools; restore lifetimes.

<a id="nc-dhcp-offer-authority"></a>
<a id="nc-dhcpv6-ra-authority"></a>
<a id="nc-dhcp-lifecycle"></a>

## Local discovery, WPAD and credential destination

Compare trusted, absent and competing owned replies independently for LLMNR, NBT-NS,
mDNS and SSDP, observing lookup, accepted name/service, selected peer and connection.
For WPAD separately vary DHCP/DNS URL discovery, redirect, PAC bytes/consumer and proxy
selection against approved manual configuration; observe effective final route.
Compare verified/wrong-identity owned peers for synthetic authentication dispatch,
recipient, accepted identity and granted operation separately. Intentional discovery/
delegation may explain selection; protocol fallback, direct fail-open, stale caches
and reused sessions mislead. No rogue services on shared networks or live credentials;
restore proxy, resolution and authentication state. Reply/arrival is not relay authority.

<a id="nc-local-response-authority"></a>
<a id="nc-wpad-proxy-authority"></a>
<a id="nc-local-authentication-binding"></a>

## Routing adjacency, redundancy and forwarding

Compare permitted/denied EIGRP peers and synthetic prefixes with known auth/domain/
interface policy; vary peer, route and attributes independently. Observe adjacency,
update acceptance, chosen route, installed forwarding entry and endpoint delivery.
For GLBP/HSRP separately compare membership, authentication, priority/preemption and
failover with election/virtual address/neighbor and delivery evidence. Intended metrics,
redistribution/load sharing may explain selection; convergence, split brain and stale
neighbors mislead. Election is not interception. Inspect first; parser/replay/resource
or termination cases need disposable routers, healthy transition controls and process/
route/recovery oracles, not floods or production priority changes. Compare directed
permitted/denied edges before/after one resolver/gateway/route transition across families
and discovery paths; inspect enforcement and both endpoints. NAT/asymmetry/capture gaps
can mimic isolation. Restore routes, neighbors, caches and delayed updates; forwarding
is not application permission and discovery never expands the approved graph.

<a id="nc-routing-adjacency"></a>
<a id="nc-routing-redundancy"></a>
<a id="nc-routing-state-resilience"></a>
<a id="nc-segmentation-forwarding"></a>

## Stable family navigation

Legacy context only; each exact original comparison remains separate in the map.

<a id="dhcp-and-dhcpv6"></a>
<a id="dns-53"></a>
<a id="dns-roles-delegation-integrity-and-response-context-cache-admission"></a>
<a id="eigrp-glbp-hsrp-llmnr-nbt-ns-mdns-wpad-and-ssdp"></a>
<a id="families"></a>
<a id="family-sections"></a>
<a id="mdns-5353-and-lpd-515"></a>
<a id="mdns-publication-service-selection-and-implementation-specific-privacy"></a>
<a id="naming-discovery-and-address-services"></a>
<a id="whois-43-and-internet-wide-indexing"></a>
<a id="whois-referral-parser-and-ownership-decision-provenance"></a>
<a id="ws-discovery-response-provenance-and-client-enrollment-trust"></a>
