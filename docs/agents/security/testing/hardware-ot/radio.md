# Radio, contactless and connected service decisions

Apply the [hardware evidence contract](lab.md#evidence-contract). Prefer retained, authorized, redacted or synthetic evidence. Any new benign radio or contactless check requires separate written approval for the exact action, an isolated owned fixture, synthetic data, verified confinement of emissions and receiver effects, and applicable spectrum compliance. Do not transmit outside containment, interfere with other users, replay real traffic, collect credentials or control live equipment. Route endpoint/transport depth to [network services](../network/AGENTS.md) and physical effects to [hardware and OT](overview.md#safety).

## Radio observe

Keep receiver coverage, raw observation, compatible decode and application meaning separate. Compare labeled existing reference recordings with held-out records and exact front-end, interval and transform metadata. A capture gap, gain difference, wrong sampling assumption or unsupported decoder may explain nondetection or apparent frames. Treat timing, polarity and state labels as uncertain without a second representation or known ground truth. Conclusions about range or shielding apply only within comparable conditions. Ability to receive does not establish authorization to emit.

## Radio auth

Follow receiver decisions in order: framing, peer and role binding, message authenticity, freshness and context, and the downstream control or data grant. Compare retained accepted and rejected records with the same intended action but independently documented identity, state or freshness differences. Keep join and operational counters distinct, and check whether lifecycle transitions affect their policy. A checksum, receiver lock, transport encryption or matching preset is not proof that a command was authorized. Legitimate defaults, restored state and dropped observer records are alternatives; stop at the deepest independently evidenced decision.

## Credential

Find the actor that makes the grant, not the tool that reports a badge, tag, device or service name. Compare existing authorized and denied decisions for the same synthetic operation while holding interface, credential family and lifecycle stable. Distinguish discovery from attribute and transaction authority; support for verification is not evidence it was enabled. Keep payment intent, local presence, value reconciliation, peer identity and authentication separate. Do not collect credential data to fill an evidence gap.

## Service

Identify the operative policy for each hop, including device provisioning, gateway peer validation, broker topic delivery, multicast filters, management dispatch or workflow privileges. Compare retained allowed and denied records for the same synthetic tenant, scope or operation, using independent receiving-side attribution. A connection may serve public defaults; upload, receipt and dispatch are not state change. Document exposed signaling separately from the protected tunnel or session, and hold any conclusion that depends on unavailable deployment or exact-build evidence.
