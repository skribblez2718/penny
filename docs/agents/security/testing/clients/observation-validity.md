# Artifact and observation validity

## Decision

Determine whether evidence identifies the intended artifact and state, reconstructs them faithfully, and observes the relevant behavior without creating it. Acquisition, reconstruction and runtime observation have different oracles; none by itself proves a vulnerability. Read the [overview](overview.md) and [shared method](../method/method.md).

## Acquisition identity and completeness

Record provenance, artifact digest, installed/running build, architecture/ABI, acquisition authority, boot/unlock state and acquisition time. Enumerate the components needed for the claim: package splits, nested bundles, extension processes, caches/subcaches, external assemblies, resources, metadata and live database companions. Distinguish original bytes from extracted, normalized, rebuilt or re-signed output.

Use an independently known synthetic fixture with expected components as the positive control and an intentionally omitted component as the completeness counterexample. Compare acquisition output with the declared component inventory and independent running-state evidence. Missing expected material contradicts completeness, not target security. Packing, delayed download or a different deployment can legitimately explain a mismatch; unsupported extraction, missing permissions or parser error can be measurement failures. Do not treat tool failure as absence.

Memory, logs, database snapshots, backup and device-service exports cover different time ranges and permissions. Preserve committed/recent state, snapshot stability, extended attributes, resource forks, compressed data and overlays when they affect interpretation. Indexed/searchable scope is not all-file scope. Encrypted records, metadata and readable plaintext are separate acquisitions; use synthetic values rather than collecting actual secrets. A privileged collector does not prove ordinary-app access.

## Reconstruction fidelity

Establish the exact input container layer before decrypting, decompressing, carving or translating owned fixture artifacts. Preserve method/index/address mappings and every transformation. Compare reconstructed branches, constants, signatures and interfaces with independently known bytecode, binary structures or labeled runtime behavior; readability is not the oracle.

Use a known transform/input/output and a benign counterexample to check a recovered transform. Predict exact correspondence before running it. A match supports only the exercised transform and representation. Alternate class loaders, runtime variants or legitimate optimization can explain differences. Wrong offsets, ABI, endianness, object lifetime or extractor normalization can instead be reconstruction errors. Reconstructed names, model-generated labels and suspicious configuration are leads, not proof of reachable unauthorized functionality.

Include architecture slices, imports/fixups, authenticated pointers, runtime metadata, appended overlays and non-disk-loaded stages where material. A loader image list may omit reflective code. Repacking can lose split content, change dependencies, identity or early initialization; preserve those limits with [modified fixtures](modified-fixtures.md). Exact-build facts need primary support or controlled observations.

## Runtime observation coverage

Independently establish a known event that should be visible and a benign event that should not be classified as the suspected behavior. Compare observation-only tooling with the normal baseline where available. Record actual process, module/class/method, overload, signature, runtime representation, startup/attach timing, filters and observer authority. Confirm the intended input reaches that point before interpreting a quiet trace.

A verified event missed by the observer contradicts observation coverage; it does not prove target resistance. A legitimately different code path or lifecycle can explain silence. Late hooks, optimization, wrong object instances, unsupported managed/AOT bridges, dropped events or filter settings are measurement failures. A hook's argument display does not establish that later consumers used it. Instrumentation bookkeeping is not executed target-block coverage.

Observe independently attributable committed effects for authorization claims. Controller RPC, replay or direct method invocation must preserve caller, state and complex argument types; an in-process call does not establish external ingress. Host-assisted synchronous mutation can alter timing and semantics. Use [caller authority](caller-authority.md), [navigation](navigation-and-bridges.md) or [parser capability](parser-and-capability.md) for the security decision rather than treating a trace as acceptance.

## Telemetry, absence and attribution

Compare sensor configuration, collection, notification, detection, prevention and remediation separately. A missing notification need not mean collection stopped. A symbolizable unwind chain does not prove the represented calls happened. A log label, policy registration or static entitlement does not establish current effective authority. Attribute diagnostics to the actual build, policy, launch domain and process.

Use synthetic labeled fixtures to test false positive and false negative explanations. Missing diagnostic artifacts can mean incomplete acquisition, filtering, delayed state, tampering or unsupported tools. Do not convert an absent historical component, an unavailable app or an unresolved source conflict into an exercised negative. Preserve failed/blocked checks separately from valid negative observations.

For network interception, distinguish routing, observer arrival, upstream destination, trust acceptance, pinning and actual operation. For privacy observations, distinguish the application's read from one induced by the monitoring tool. For memory/secret lifetime, establish that collection did not create the exposure being measured. Automated or model-assisted analysis must retain source identity, session/pagination scope, isolation and disclosure limits; its own verdict is not an independent oracle.

## Scope, cleanup and maximum claim

Acquisition supports only the objects, state and time actually collected. Reconstruction supports the corroborated representation. Runtime evidence supports the observed path and independently attributed effect. Simulator, emulator, debug-image and modified-device results do not automatically transfer to hardware or production identity.

Stop on third-party data, reusable credentials, uncontrolled collection, unknown tool-induced writes or lost artifact identity. Restrict capture to synthetic cases; remove agents and restore proxy/trust/logging/policy changes. Check delayed/reboot state only as authorized and verify the normal baseline. Keep minimized original evidence and transformation lineage, not unnecessary memory dumps or live secrets. Unavailable exact bodies, tools, builds and independent channels remain explicit blockers to stronger conclusions.

<a id="practice-metadata-inference"></a>

## Corroborate inference from metadata

Use synthetic or already authorized labeled records. Separate protocol events,
user-visible events and inferred behavior. Compare records from the same and
different fixture identities under independently known connection and device
states; keep ambiguous matches visible. Check whether batching, reconnect, shared
infrastructure, address rotation, clock drift or missed observations would produce
the same signal. Evaluate on held-out sessions and state which conditions were
not represented. Identifiable metadata does not establish the content exchanged,
physical location, a person's identity or an underlying action. Decline the inference
when a plausible alternative cannot be separated with allowed evidence.
