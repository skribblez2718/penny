# Analysis fidelity and independent evidence

Read the [overview](overview.md) and [shared method](../method/method.md). Analysis decides what an observation can support; it does not grant authority to execute a sample or complete an exploit.

## Telemetry and provenance

Bind executable bytes, resident image, symbols, architecture, endianness, ABI, build/patch identity, configuration and observer to the assessed process instance. Null behavior is a faithful model and observation of the intended operation. The contrary hypothesis is a semantic, provenance or visibility mismatch that makes the reported outcome unreliable.

Compare a known valid case and benign counterexample through the original application path and the proposed harness. Record input bytes at each transformation boundary, descriptor endpoints, terminal line discipline, encoding, buffer ownership and initialization. Direct library invocation can omit application state. A debugger can change address geometry, allocation order or timing. Signing/provisioning, device access, forwarding and console/debug transport can change which artifact or capability is actually tested.

Use an independent observation for the authoritative effect. An emulator's return value is not a kernel effect; decompiled control flow, solver satisfiability and helper heuristics are model outputs. A banner, package version or matching metadata is not the semantic fix: inspect the relevant compiled decision and exact vendor prerequisites. An empty gadget, file or process search may reflect predicates, filtering, permissions, namespaces, truncated enumeration or unsupported tool features rather than absence.

## Distinguish anomaly from measurement failure

Record expected secure/violation outcomes and a benign alternative before collecting data. A transport close, process restart, deliberate abort, timeout, stale connection, buffered output or dropped event can resemble a chosen failure or success. For blind or automated analysis, establish a repeatable oracle in an owned counterpart and test ordinary successful returns as counterexamples. Do not convert tool agreement into an independent result when both depend on the same parser or assumption.

Match core/capture artifacts to the correct process, build, chronology and observation scope. A crash dump can contain secrets; minimize and redact retained data. Pattern-extracted keys, hashes and identifiers remain candidates, not validated credentials. Read-only archive/disk-image inspection must not implicitly mount, execute or mutate its contents. Certificate and host-key observations establish only the verified identity relationship, not authorization or current trust for another route.

Packet reconstruction and field extraction inherit capture loss and protocol-state limits. Firewall wrapper configuration can differ from active backend rules; distinguish direction, state, DNS, TCP, TLS, proxy and tunnel effects before making an egress claim. Capture grants themselves can expose more traffic than intended: use synthetic flows within scope, not live session material.

## Report and cross-boundary use

Record failed, blocked and filtered cases, missing paths, observer privileges, fixture modifications and their transfer limits. Restore handlers, debug state, resources and processes changed by an authorized experiment, and independently verify restoration. A clean tool report covers only what it observed.

An observation of a disputed primitive still needs [memory validity](memory-corruption.md), [dispatch evidence](exploitability.md), [host authority](host-privilege.md) or [kernel ownership](kernel-and-devices.md). For event absence, process attribution, recreation and retention, use [persistence and detection](persistence-and-detection.md). Keep original-source adequacy, current technical applicability and expressive independence separately unreviewed; analysis tooling cannot certify them by itself.

<a id="practice-runtime-boundary"></a>

## Check the representation at a managed-to-native boundary

Compare the expected bytecode, foreign call or bundled module with independent
build metadata and the static receiver contract. Check instruction and metadata
consistency, widths and units, ABI, initialization, ownership and lifetime; name
unsupported nested artifacts or dependency paths. Compare known supported records
with benign incompatible ones before interpreting diagnostics. Packaging and normal
instrumentation can explain apparent differences; wrong symbols, incompatible
views or missing modules can hide the decisive path. Keep incompatibility, clean
rejection, crash and independently proven state or data effects separate. Do not
load an untrusted artifact to resolve static uncertainty.

## Validate a modeled path against its decision

Record the selected image, startup state, address namespace, calling convention and modeled dependencies. Compare the original instruction or bytecode semantics with simplified expressions and reconstructed edges, including exception paths, before relying on a model. A replacement routine must preserve the observable result and side effects relevant to the claim. Check a valid and a benign incompatible case with inert references; preserve unknown branches rather than filling in missing code.

A witness establishes one satisfying valuation of the stated model. Report whether the query asked for one witness, uniqueness, a bound or completeness; a timeout or unsupported operation establishes none of them. Separate model results from the actual parser or execution result. Compare debugger phase and disposition, image and observer state before attributing a stop or a resumed path. A stop, guessed symbol or indeterminate instruction pointer does not establish control or a bypass.
