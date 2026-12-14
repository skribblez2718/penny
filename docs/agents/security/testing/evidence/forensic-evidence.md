# Forensic evidence and claim limits

Use this guide to establish what retained evidence supports. A case record does not
expand collection authority. Use the [shared method](../method/method.md) for separately
approved experiments and [discovery evidence](../network/discovery-evidence.md) for
asset attribution. Follow the relevant domain owner for enforcement questions.

<a id="practice-acquisition"></a>

## Establish custody and observation coverage

Record the evidence owner, authorized scope, source identity, acquisition time,
format, tool version, and any collection-induced changes before examining a copy.
Bind original and working copy by digest; inventory segments, mounts, namespaces,
and acquisition errors separately. A backup is not a device image, a process dump
is not system memory, and a crash-consistent snapshot is not necessarily an
application-consistent copy. List unavailable pages, unreadable ranges, missing
sidecars, excluded profiles or mounts, and visibility lost before or after capture.
Do not fill those gaps with conclusions about absence.

Use a labeled benign artifact to confirm the parser reads the expected evidence
class. Isolate examination of untrusted artifacts from live credentials, network
access and writable originals. Record any conversion, its tool and output hash;
verify the original is unchanged and close temporary views. Preserve only the
minimum case data within the allowed custody boundary.

<a id="practice-derivatives"></a>

## Validate derived objects back to the source

For carved files, decompressed members, decoded streams or recovered records,
record the source range or object identity, schema/version and each transformation.
Distinguish referenced content from trailing bytes, current objects from residual
records, and complete reconstruction from candidate fragments. Compare with a
known-good object and a benign incomplete counterpart. Validate structure or
identity through an independent implementation or known reference, not two front
ends over the same parser. Missing data and version mismatch can mimic a malformed
artifact. A reconstructed object does not establish its original path, successful
transfer, load or execution without evidence for that claim.

<a id="practice-attribution"></a>

## Attribute a timeline with independent records

Identify which component writes each field and which event it actually records.
Align clocks, session identifiers, process start times and object lifetime before
joining host, client, service and network records. Compare configuration or cached
records against an independently attributed operation. Normal rotation, maintenance,
worker restart and sync can account for gaps or apparent duplicates; stale state,
identifier reuse, time conversion and selective collection can create false joins.
Keep present bytes, configured capability, observed execution, authorized action
and demonstrated impact separate. One alert or missing event is neither a verdict
nor evidence of deliberate suppression.

## Distinguish a connection from a transfer or session

Start with the approved audience, peer, operation and lifecycle. Reconcile process and listener ownership with both sides of each observed leg, including trusted intermediaries and the final service. Compare an approved administration or synchronization record with an incomplete record so the analyst can identify what missing resolver, proxy, terminal, guest or recipient telemetry would conceal. Match clocks and stable object or job identities before attributing direction, duration or transfer.

Record listening, connection attempts, authenticated session, terminal attachment, accepted data and durable receipt separately. One endpoint cannot establish the other endpoint's identity or effect; encryption does not establish peer authorization, and a cached registration need not mean a listener is active. A single port, alert, response code or anomalous flow is not a verdict.
