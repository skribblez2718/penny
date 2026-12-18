# Instrumented and Modified Client Evidence

## Applies when

Use this page when an owned mobile, desktop, extension, or embedded client must be observed or modified to expose runtime arguments, return values, cryptographic decisions, IPC, network behavior, local gates, dynamically loaded code, or early initialization.

Instrumentation is a legitimate assessment method in an authorized fixture. It is not evidence that an unmodified production client permits the same modification.

## Record the changed environment

Before interpreting results, record:

- original and modified artifact digests and signing identities;
- device ownership, OS/build, architecture, root/jailbreak/debug state, emulator or hardware status;
- injected runtime, debugger, hook, repackaging, loader, proxy trust, and changed permissions;
- spawn versus attach timing and whether early initialization was observed;
- modified files, manifests, entitlements, libraries, environment, or network policy;
- app/backend account and synthetic data used;
- restoration method.

If the modification bypasses package integrity, anti-debugging, certificate pinning, a screenshot restriction, local authentication, or another client-only check, report that bypass as the observation. Do not infer that an ordinary user or remote attacker has the same precondition.

## Falsifiable experiment

**Property.** The component that actually makes the tested decision enforces it at the intended boundary (local platform or IPC decision, protected resource use, or service decision, as applicable), and runtime observation does not reveal an unaccounted privileged path.

**Null hypothesis.** Under the recorded fixture modification, the actual authoritative component preserves the intended decision and rejects unauthorized protected use or operations. For a local platform or IPC boundary, verify the local decision and protected resource use; where a service is authoritative, verify its independent authorization decision.

**Violation hypothesis.** Changing one runtime argument, return value, message sender, certificate result, or local state causes an unauthorized protected fixture effect across the named authoritative boundary: local platform or IPC acceptance, protected resource use, or service acceptance, as applicable. A service need not exist for a local-boundary violation; service acceptance is a separate variant, not a universal oracle.

**Benign alternatives.** The modified build may be signed as a different app, use a debug backend, lose hardware-backed state, reset storage, or follow a test-only branch.

**Measurement failures.** A hook may target the wrong overload or process, run too late, alter timing, miss native code, or log a value that another component later replaces.

Compare an unmodified owned build when available, a modified build with observation-only hooks, and the smallest behavior-changing hook needed to discriminate the property. Name the actual decision-making component before the comparison. Verify the final effect independently in its local platform/IPC decision and protected resource state, or in the authoritative service state where applicable, not from hook output alone.

## Safe uses

Appropriate fixture uses include:

- observing inputs and outputs at a suspected boundary;
- replacing a local decision with a fixed benign value to determine whether a service rechecks it;
- recording IPC sender and structured message fields;
- observing dynamic code or class loading;
- comparing certificate-validation paths without transmitting third-party data;
- disabling a display restriction only to capture synthetic fixture content for evidence;
- instrumenting an owned build to locate a parser, key use, or data-retention path.

Do not distribute a modified package, conceal instrumentation from another owner, extract real user content, bypass a service-side entitlement, retain keys or tokens, or use stealth/evasion changes merely to make the tool attach.

## Claim boundaries and PoC

The PoC includes both artifact digests, every fixture modification, hook timing, observed arguments/returns, authoritative pre/post state, benign control, and restoration result.

- A successful hook proves runtime control on the modified fixture.
- A changed local screen or return value proves local influence, not server acceptance.
- Server acceptance proves the exercised operation and synthetic account; it does not prove a remote path to install the instrumentation.
- A failed hook does not establish the decision is safe; the hook may have missed the active implementation.

Route remediation to the client permission, privileged integration, update, authentication, authorization, or untrusted-execution owner after stating the modified-fixture limits.

## Decision and evidence

- [Modified fixtures and runtime intervention](modified-fixtures.md) — the intervention, observed boundary and limits on stock-client transfer.
- [Artifact and observation validity](observation-validity.md) — artifact identity, observation completeness and independently corroborated interpretation.
- [Parser and native capability evidence](parser-and-capability.md) — reachable input, root cause, bounded capability and effective identity.

Treat version-sensitive behavior as unverified until exact-build primary documentation or authorized controlled evidence establishes it. Keep local influence, execution, platform authority and backend effects separately evidenced.
