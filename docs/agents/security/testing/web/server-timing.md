# Attributing server-side timing evidence

Apply the [experiment record](../method/method.md#write-the-experiment-before-running-it) and [PoC record](../method/method.md#production-safe-poc-record) separately to each property. Local records add domain evidence; they do not replace authorization, environment, reporting-state or retention requirements. Inspect first; active fixtures need separate approval and actual operator limits. Stop if scope, identity, baseline, observer, containment or recovery is lost. Restore fixtures and verify delayed effects. Missing prerequisites mean blocked/inconclusive; negative results cover only exercised variants.

## Matched branch observations

**Decision/H0/H1.** Determine whether input-dependent latency corresponds to a hidden server branch, parser or request-construction decision. Null: matched cases produce no forbidden observable distinction attributable to that decision. Violation: repeated controlled observations separate independently labeled branches beyond the allowed information policy.

**Comparison/oracle.** Inspect branch reachability and clocks first. Use owned synthetic labels, a valid ordinary request and a benign same-shape control. Predeclare the changed variable, expected outcomes, sampling/order plan and owner-supplied repetition/cost bounds. Alternate pair order and retain every raw observation, canceled/failed case and timestamp; compare both orders rather than selecting only large differences. Independently correlate request IDs with server branch/parser/construction traces and service time. Cache state, queues, worker selection, warmup, locks, retries and network/observer jitter need matched controls or explicit blocked attribution. Intended variable work is benign; a response classifier or one outlier cannot label the branch.

**Limit/proof.** Inspection or existing passive evidence first. Active work requires separately authorized finite disposable fixtures, cancellation and recovery. No delay amplification, production stress, secret extraction or guessing loops. Stop on budget/control/observer loss; cancel work and verify idle queues/cache restoration. Timing supports only the exercised labeled distinction, not execution or recovered content.

## Destination timing attribution

**Decision/H0/H1.** A destination-dependent delay must be attributed to actual resolution, routing, connection or permitted service work, not presumed internal reachability. Null: the owned destination comparison stays within policy; violation requires stage-specific independent evidence.

**Comparison/oracle.** Use the matched/order-controlled design above with owned known allowed/denied destinations and a checked receiver. Hold representation, credentials and cache/connection reuse constant; correlate resolver, socket, worker and receiver stages independently. Intentional routing is benign; DNS caches, queued retries and incomplete receiver logs confound timing.

**Limit/proof.** No internal endpoint sweeps or live metadata access. Close sockets, cancel retries and verify delayed effects. [Egress](egress-destinations.md#fetcher-attribution-and-secondary-consumers) owns destination/service conclusions; this page owns timing design and branch attribution. A timeout proves neither connection nor service authority.
