# Edge, mail and media decisions

<a id="families"></a>
<a id="family-sections"></a>
<a id="media-payment-and-remote-access-edge"></a>

## Experiment and evidence contract

[Method](../method/method.md)/[contract](experiment-contract.md); no acceptance/authority.

<a id="stable-family-anchors"></a>

## Mail endpoint, metadata and mailbox decisions

- Match SMTP submission/transfer capabilities/authentication/listener config; distinguish IMAP implicit TLS/upgrade.
- Compare valid/absent/forbidden recipients/lists/headers/nondelivery/completion/NTLM against fixture topology; trace pre/post-login IMAP greeting/challenges.
- Compare valid/invalid/policy-denied SMTP test proofs with independent attempt counters/account state.
- Compare owned/delegated/forbidden IMAP mailbox/message IDs/header-body canaries with grants; login is not mailbox authority.

Public metadata/delegation/catch-all may be intended; stale labels/challenges/backends mislead. Restore messages/attempt state; metadata is not mailbox access.

<a id="mail-transport-security-opportunistic-starttls-stripping-callback-desync-after-upgrade-downgrade-paths"></a>

## Mail peer protection and transport policy

- Vary SMTP protection/pre-post-TLS IMAP proof admission; observe negotiation/synthetic-content capture.
- Compare trusted/mismatched SMTP-route/IMAP-client peers, refused/required upgrades: client abort/no proof differs from server enforcement.
- Compare owned-domain MTA-STS policy/effective MX routes/enforcement/cached policy.
- Correlate synthetic TLS failures/owned sink receipt/delayed delivery; report creation is not delivery.

Opportunistic protection/aggregation may be legitimate; capture/routing/cache/sink failures mislead. Reconcile caches/reports; encryption is not identity.

<a id="mail-submission-and-relay-authority-open-relay-authenticated-submission-vrfyexpn-enumeration-dsn-leakage-sender-authentication-enforcement"></a>

## Mail relay, submission and destination authority

- Compare gateway/direct-origin delivery for one owned domain/tenant alias; receiving-hop traces establish mandatory mediation.
- Compare allowed/denied gateway/backend sender-recipient pairs, trusted/untrusted PROXY/XCLIENT overrides; inspect authorizing identity, not logs/advertisements.
- Compare accepted/rejected submission, allowed/denied owned destinations via queue IDs/receipt/stored bytes. Acceptance is not delivery; rejection need not prevent consumption.
- Compare same-owner/forbidden autodiscover redirects in owned fixtures; observe destination/confidential-field forwarding.

Connector trust/split routing may be legitimate; DNS/retries/missing captures mislead. Reconcile queues/discovery within scope; delivery is not execution.

## Mail transaction and upgrade state

- Compare valid/invalid sender-recipient-data-abort-end via envelope/data state.
- Compare fresh/reset sessions for retained recipients/data/authority.
- Separately vary declared/size and authentication protection; observe actual-size/mechanism enforcement.
- Compare pre/post-TLS greeting/discarded state/recomputed capabilities.

Session retention may be intended; repair/reconnects/incomplete traces mislead. Reconcile sessions/queues; state isolation is not relay authority.

## Mail framing and byte-preserving delivery

- Trace synthetic bytes across hops; compare logical boundaries/committed transaction/delivered-message counts.
- Compare chunking/fallback; verify exact bytes/reached next-hop parser.
- Compare field/line variants, authorized/delivered sender.
- Count dot-transparency transformations across authorization, signing and delivery. Compare raw delivery with MIME rendering; display is not wire-byte evidence.
- Compare byte-preserving/tool-reserialized captures and exact package/config, not historical labels.

Normalization may be intended; tool repair/missing captures mislead. Reconcile messages/queues; framing is not sender/signing authority.

## Mail sender authorization, signing and disposition

- Vary owned envelope domains, exact-domain SPF records and delegation; record evaluator inputs rather than assuming parent-policy inheritance.
- Compare valid/modified DKIM-covered content and header-only presence; record verified domain/covered fields.
- Independently vary visible sender/authenticated envelope/signing identity; compare alignment verdict/receiver disposition/raw delivered sender-content.
- Compare account/alias/delegated senders through authorization and final canonical signing; record transformation/order. Valid signing is not sender-use authority.
- Compare subdomain/sender variants against alignment/reporting policy/verdict/owned report receipt. Separately validate valid/invalid brand-logo/certificate artifacts, not display.

Delegation/receiver policy can explain delivery; DNS/rendering/delayed reports mislead. Restore DNS/artifacts/test keys/report queues.

<a id="local-delivery-and-mail-triggered-execution-aliases-pipes-forward-files-permissions-on-spool-and-delivery-programs"></a>

## Local delivery and asynchronous consumer authority

**Owner:** delivery/filter/notifier/TLS-parser callback lifetime.

- Compare inert rejected input/harmless notifier marker via field provenance/independent effect/process identity; logging is not execution.
- Compare local submitter roles at fixed package/routes; measure delivery privilege.
- Compare protected/lower-writable filters/parents via canonical file/permissions/hash/consumption/delivery identity; unused writability is not execution.
- Disposable instrumented builds: compare TLS teardown/chunk wrappers/repair chronology; observe callback ownership/buffer lifetime, not crashes.

Unused filters/cached handlers/instrumentation mislead. Restore files/permissions/notifier/queue/callback state. No shell/persistence; instrumentation is not normal execution.

<a id="socks-1080-squid-3128-and-http-proxies"></a>
<a id="socks-negotiation-destination-and-resolver-comparisons"></a>

## Proxy admission, destination and resolver decisions

- Compare allowed/invalid/absent/authenticated-but-denied SOCKS/HTTP-forwarding principals via proxy audit/owned-recipient marker.
- Compare CONNECT/BIND/UDP allowed/denied destinations with direct-denied and two-ended traces; controlled names/logs identify client/proxy DNS.
- Compare HTTP/CONNECT address-family/hostname policy using selected sockets, not requested strings.

Proxy-only paths/resolver views may be legitimate; DNS/NAT/capture gaps mislead. Close relays/restore routes; forwarding is not application authority.

<a id="squid-relay-manager-and-framing-isolation"></a>

## Proxy management, framing and cache isolation

Compare entitled/forbidden manager actions/password policy with synthetic values.
In an isolated proxy-origin pair compare labeled requests/follow-up responses at both parsers; per-user variants need unique responses/clean second reader. Public actions/shared content may be intended; reuse/repair/warm caches mislead. Clear cache/connections; relay proves no manager disclosure/framing control/cross-user delivery.

<a id="ike-negotiation-proofs-client-routing-and-asynchronous-parser-lifetime"></a>
<a id="pptp-1723-and-ipsec-ike"></a>

## VPN negotiation, identity and proof

- Correlate IKE/NAT-T/listeners/config; UDP loss/filtering/rejection and transforms/user authentication/PFS differ.
- Compare timing/Vendor IDs with build evidence; valid/invalid group/user fixtures at matched loss/rate state with passive leakage observation.
- Offline verification: test-key transcripts, known-secret vectors, algorithm-matched tooling only. Group PSK proof is not user password.
- Vary group/user XAuth/EAP proofs; separate SA/user acceptance. Compare capability/proof via verifier-dispatch traces, not flags.
- Compare valid/invalid per-transport certificate proofs via account/phase evidence; phase 1 is not internal access.

Group-only policy may be intended; loss/wrong vectors/partial traces mimic bypass. Remove SAs/test state; negotiation/fingerprints are not forwarding.

<a id="openvpn-wireguard-and-remote-access-concentrators"></a>

## VPN peer validation, forwarding and parser lifetime

Compare owned peers: validation before synthetic proof emission; no LAN interception. Compare healthy/failed tunnels with both-end/physical-interface traces: blocking/fallback/forwarding/application authority differ. Exact-build disposable IKE only for valid/bounded malformed identity/certificate inputs and pre-verification memory traces. Correlate asynchronous fragment ownership/SA teardown using sessions/NAT-T-aware parsing. Split routes may be intended; capture/sanitizer gaps mislead. Restore routes/SAs/fragments. Crash/corruption/control/execution differ; no OpenVPN/WireGuard-specific claim.

<a id="pptp-tunnel-stages-and-synthetic-transcript-analysis"></a>

## PPTP stages and synthetic transcript analysis

Compare listener/GRE/PPP completion via interface/endpoint traces. Pair generated challenge/response, username/fields with independent recording and mismatched controls. Test-key/authoritative-vector MS-CHAPv2 verification differs from known-plaintext decryption and fixture-service authentication; observe each. Intended refusal/omitted GRE/wrong pairing or derivation explain failure. Close tunnels/discard test secrets/restore routes; no live secret capture.

<a id="sip-5060-and-turn-3478"></a>

## Signaling identity, registration and dialog authority

- Compare allowed/denied controllers and registered endpoints for gateway commands/management grants. Separate H.323 admission, translation, conferencing and gateway authority.
- Compare scoped config/references for signaling transports/methods/WebSocket routes/auxiliary management with traces. Referenced/reachable/exercised differ; no scope expansion.
- Vary registration, method and authenticated identity vs contact/header/expiry; inspect committed SIP bindings.
- **Registration attempts:** compare valid/invalid/denied synthetic identities at matched state/owner limits. Independently observe authentication/attempt counters/account state; restore counters/accounts/bindings. Nonces/caches/resets mislead; WebSocket rate/resource health is not account attempt policy.
- Vary dialog IDs, sequence, branches and contact routes separately; identify the affected session with cross-dialog denied controls.
- Vary capability/accounts under matched state, not response families; observe source-address mapping/effective identity on unauthorized requests.
- Vary digest proposals/test-secret vectors for offline guessing/fallback; record algorithm. Compare intended/mismatched TLS peers separately; encryption is insufficient.
- **Wire confidentiality:** compare protected/unprotected signaling using synthetic credential/metadata canaries, attributable captures/known coverage. Wrong hop/missing capture is inconclusive; redact/restore sessions. Passive disclosure/digest guessing/certificate validation differ.
- **Dialog issuer:** compare trusted/untrusted issuers and valid/invalid synthetic dialog state; independently observe endpoint response emission/recipient. Issuer trust differs from guessing/algorithm fallback; emission proves no recovery/authentication.
- Compare WebSocket session/origin/rate policy at front end/registrar; isolated bounded resource tests need counters/health, not delay.

Delegation/public methods may be intended; stale bindings/NAT/nonces mislead. Restore dialogs/registrations/resources; signaling is not media/cross-call authority.

## Media destination, format and per-call isolation

Vary SDP destination/format/attribute grants; observe socket/parser before consumption. Compare multiplexed calls for identity/encryption/isolation; valid/replayed/wrong-peer RTP under selected key/security mode for confidentiality/authentication/freshness/peer validation. SDP/ICE pre-auth parsing needs disposable feature-enabled/disabled builds/memory traces. Multiplexing/negotiation may be intended; loss/wrong stream/altered test keys mislead. Release sessions/delayed packets. Description is not delivered access; crash is not exploitability.

<a id="rtsp-and-streaming-554-8554"></a>
<a id="rtsp-description-authentication-and-delivered-media-authority"></a>

## RTSP description, authentication and delivered media

Vary valid/absent paths/versions; trace framing/handler. Compare entitled/forbidden DESCRIBE metadata apart from valid/invalid Basic/Digest (nonce/realm/URI/algorithm); observe approved-failure lockout/health. Correlate SETUP/PLAY, received generated pattern and teardown. Repeat credential/media protection/authority per TCP/UDP/interleaved/ONVIF/vendor route. Public descriptions/route policy may be intended; cached descriptions/stale sessions/wrong-path capture mislead. Release sessions/buffers/reconcile accounts. Description/setup/delivery differ; no inherited route result.

<a id="turn-credential-lifetime-peer-policy-and-allocation-accounting"></a>

## TURN credential, peer and allocation authority

Compare valid/expired/forbidden proofs with allocation logs; allowed/denied UDP/TCP peers with two-ended traces. Allocation is not permission/delivery. Vary address form/IPv4/IPv6 translation/policy precedence; observe sockets. Compare bounded allocation/release with per-user/global counters/health. Permission lifetime/NAT may be intended; stale proofs/missed traffic/leaked allocations mislead. Release/expire allocations/permissions/channels; check delayed traffic. No broad relay claim.

<a id="iso-8583-payment-sockets"></a>
<a id="payment-socket-identity-replay-and-transaction-lifecycle"></a>

## Payment socket framing, identity and transaction lifecycle

Uncoupled processor/synthetic cards only; no settlement/real card data.

- **Committed accounting:** vary duplicate/distinct transactions, reconnects, repeated IDs and cache windows; observe commits and amount/currency/type lifecycle/accounting apart from UI policy. Retries/reversals/hidden commits mislead; reconcile transactions.
- **Original-card binding:** compare same-card/wrong-synthetic-card on one permitted transaction. Separate terminal UI/independent processor commit. Cache/retry/prior reversal mislead; reconcile card/transaction state. Merchant/lifecycle checks do not settle original-card identity.
- **Object ownership:** vary own/foreign-merchant refund/void; observe original ownership and commit, not supplied RRN/terminal/merchant.
- **Admission identity:** raw TLS/bootstrap differs from HTTP. Vary valid/mismatched/incomplete merchant-terminal-device binding and pre-auth messages; observe socket identity and unauthorized approvals independently.
- **Representation validity:** vary valid/malformed lengths, bitmaps, missing fields and EMV-TLV disposably; observe parser and accounting state. Rejection proves no absence of approval.

Reset transactions/cache; simulation proves no financial impact.

<a id="bitcoin-and-peer-to-peer-node-ports-8333-18333-38333-18444"></a>
<a id="bitcoin-peer-identity-and-advertised-address-provenance"></a>
<a id="dns-tunnelling-and-exfiltration-dnscat-style"></a>
<a id="ssdp-and-upnp-device-spoofing"></a>

## Peer identity and advertised-address provenance

Compare network/capabilities/config/fixture labels; retain peer/time for bounded advertised addresses. Contact no new peers. Stale gossip may be intended; wrong network/extraction/provenance loss mislead. Close sessions/minimize metadata. Addresses prove no reachability/authorization; negotiation no wallet/RPC access.

<a id="telecommunications-and-carrier-signalling-surfaces"></a>

## Telephony routes, confidentiality and privileged consumers

Compare static/dynamic/source-matched peers, dial-plan grants, IVR destinations/extension syntax under the actual driver; observe destination sets, not acceptance. Separate Click2Call/manager commands, spying/recording/cross-call grants, RTP redirection/injection/mixing and signaling/audio/media DTMF. Generated streams/two-ended ownership evidence only; test-secret/digest vectors prove no production credentials. Trace config writes to process/identity/local secret ACLs. Bounded parser/load cases need exact-stack disposable instrumentation/independent health. Intended routing/NAT/cached dialogs/nonces/missing media traces mislead. Restore calls/bindings/recordings/delayed work; no external calls/real secrets/production availability effects.
