# Transport and peer identity

## Decision

Determine which peer authenticated, which session/action it authorized and which traffic policy actually governed the exchange. Discovery, routing visibility, certificate acceptance, pinning, pairing and operation authorization are different claims. Read the [overview](overview.md) and [shared method](../method/method.md).

For protocol-input parser or memory/logic-safety questions, including mDNSResponder, use [parser and native capability evidence](parser-and-capability.md#decision) as the primary decision owner. This page supports transport reachability and peer/session state; a peer-identity comparison cannot substitute for a parser experiment.

## Peer and operation comparison

In a closed topology, establish a valid exchange between owned peers with synthetic identities. Compare a known denied peer or mismatched session/action binding, keeping routing and protocol state valid. Observe both the receiving service's identity decision and the completed synthetic operation. A listener connection, status word or handshake response alone does not establish end-to-end authority.

The intended outcome rejects the denied identity or operation. A completed forbidden fixture action contradicts it. Existing pairing, intentionally public discovery or a separately authorized session may explain success. Wrong destination, stale pairing state, proxy repair or an unobserved transport can mislead measurement. Establish an independent channel baseline before interpreting silence.

## Routing, TLS and local policy

Identify the actual networking and verification implementations and their effective configuration. Compare unchanged client behavior, observation-only routing and an explicitly modified trust fixture separately. Test-CA acceptance, system trust and application pinning are not interchangeable. Proxy visibility does not establish what an unmodified client accepts.

For firewall, VPN, DNS, delegated networking and queued/peer-assisted egress, record original caller, effective policy, accepting peer and eventual traffic. Compare the same owned destination under an allowed and denied policy state. Include delayed or privileged replay only if its scope and recovery are authorized. A protocol name, displayed rule or process name is not proof of enforcement; keep [confinement](platform-confinement.md) and [observation validity](observation-validity.md) as separate supporting evidence.

## Proximity and remote-control variants

For screen sharing, remote input, debugging, proximity transfers and paired companions, separate service exposure from authentication and post-auth object/action scope. A remote session must remain bound to the intended user and device. File copy, screen content, automation and device operations require separate synthetic comparisons; one granted action does not authorize all of them.

For relay, APDU and challenge-response questions, establish both ends and the completed fixture operation under explicit isolated-lab authority. Distinguish protocol status from useful relay, service selection and user selection. Never use a live payment route, real credentials or another person's paired device. Unverified cryptographic or protocol prerequisites remain blockers rather than inferred weaknesses.

## Destination and timing variants

For rich responses and transfer metadata, distinguish object construction, receipt-time fetch, user-triggered navigation and eventual content consumption. Observe a uniquely labeled owned destination and actual initiator. Route [navigation](navigation-and-bridges.md) and backend operation authorization separately. No callback means neither no fetch nor safety without a valid observation channel.

## Claim and recovery

State the peer, session, policy and completed action actually exercised. Stop on unexpected external traffic, account/device confusion, service instability or missing containment. Restore proxy/trust/routing changes, unpair fixture peers as authorized, inspect queued work and verify the original baseline. A modified fixture or one denied exchange cannot qualify all deployed transports or versions.
