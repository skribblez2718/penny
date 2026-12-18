# Testing network services and segmentation

## Applies when

Assessing exposed services, protocol state, transport identity, management planes,
post-authentication authority or segmentation. Read the [shared method](../method/method.md)
and [network evidence contract](experiment-contract.md). Start from the named
security decision, not a port list or a product fingerprint.

## Checks to derive

- **Identity and route:** establish exact implementation/build, effective config,
  source position, address family, intended peer and selected handler. Inventory,
  banner, listener and observed reachability are different evidence classes.
- **Service admission:** compare synthetic intended-allowed, invalid/absent and
  authenticated-but-denied identities with the same valid protocol state.
- **Post-auth authority:** observe the actual file, command, topic, object, tenant,
  data path or worker operation. A successful login does not establish its scope.
- **Protocol state:** vary one representation or transition with valid controls;
  observe parser/consumer state, errors, retries and delayed work independently.
- **Segmentation and forwarding:** use a declared closed graph of owned endpoints.
  Compare permitted and denied edges with observations at both ends and the
  enforcement point. A tunnel handshake is not a successful forwarded operation.
- **Evidence provenance:** correlate emitted bytes, selected identity/handler and
  independent effects. Stale DNS, caches, NAT, load balancing, client repair and
  observer loss can produce false positive or negative interpretations.

## Conditional lab escalation

Use inspection/passive evidence first and the lowest sufficient authorized class.
Production may permit only a deliberate read or connection. Do not turn that into
an arbitrary global one-connection rule: matched controls and bounded stateful
experiments can require several interactions under the engagement's actual limits.

In a separately authorized closed lab, retain synthetic relay/coercion, credential
lifetime, protocol pivot/tunnel, post-auth authority, test-key oracle and harmless
instrumented execution experiments. Their value is distinguishing the decision
and independently evidenced capability, not reproducing a published product chain.
No credential theft, persistence, uncontrolled propagation, public destination,
service disruption or real-data extraction is part of these designs.

## Production-safe limits

Discovery does not expand scope. Record authorization, identities/data, source and
destinations, rate/effect limits, stop conditions and recovery owner before action.
Stop on unexpected data, identity, destination, degraded health or physical effect.
OT, payment, malformed parser and privileged-consumer experiments need suitable
isolated fixtures and every applicable method effect class. When unavailable,
keep the check blocked rather than substituting unsafe production activity.

## Evidence and fix owner

Each specific decision section owns its comparison, independent observation and
claim ceiling. The network contract and shared method own the full HYP/PoC record.
Keep reachability, influence/control, benign execution/mutation, effective identity
and impact separate. Record pre/post state, reproduction, failed cases, cleanup,
delayed effects, redaction and important untested variants. Presence of a design or
valid link is not an independent review receipt.

After stating the observed decision completely, route repairs to
[authorization](../../coding/authorization.md), [authentication](../../coding/authentication.md),
[configuration](../../coding/configuration.md), [cryptography](../../coding/cryptography.md),
[file handling](../../coding/file-handling.md), [untrusted execution](../../coding/untrusted-execution.md)
or [deployment conventions](../../../coding/deployment-conventions.md), as applicable.

## Analysis evidence and source-to-sink review

Compare positive/negative code fixtures and an independently known source snapshot
with actual entrypoints, call paths, operand storage/aliasing, validated versus raw
representations and final consumers. Trace static return buffers, config types/lengths/
absence/dispatch and Unicode/ANSI/executable quoting separately; model output or tool
agreement proves none. Pin languages, build inputs, analysis database and query packs;
record wrapper/interfile blind spots, failed/skipped/duplicate work and checkpoint
recovery. Distinguish source, dependency, container and infrastructure results.
Recovered names, source maps and deobfuscation require acquisition/transform provenance,
not invented semantics. Use inert offline inspection, not untrusted unpacking execution.
Remote source upload, credentials and service permissions require explicit authorization.
Incomplete builds or observers are measurement failures;
intended aliasing/dispatch can be benign. Require independent path/effect evidence before
claiming reachability or impact; analysis completeness is limited to evidenced inputs.

For instrumented custom RPC, compare independently known remote objects/methods with
actual dispatcher reachability, not reflection names alone. Hold message validity and
protocol state fixed while varying serialization or reliability flags; preserve emitted
bytes, handler entry and independent receiver state. Local method presence, dropped
traffic or repaired framing can mislead; declared delivery semantics may be benign.
File placement, asset consumption and native parser capability need their own owners.

## Stable navigation

Older family anchors are retained for links, not as proof of source-question
coverage. Select the service-specific decision through the network index.

<a id="corpus-topic-areas-and-what-this-page-derives-from-each"></a>
<a id="families-the-corpus-writes-differently"></a>
<a id="related-guidance"></a>
<a id="spelling-variants"></a>
<a id="what-the-evidence-gives-you"></a>
