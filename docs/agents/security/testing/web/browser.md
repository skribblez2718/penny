# Browser and Client-Side Surface

This supporting lookup routes older family names to the primary assessment designs. Apply the [shared method](../method/method.md); the linked owner supplies hypotheses, controls, safe escalation and claim limits. These entries are not a second assessment standard or authorization. Remediation remains with the defensive control owners linked there.

## Family sections

### Cross-site scripting surfaces: iframes and CSP, XSSI, reverse tab nabbing, postMessage iframe relocation, WASM linear-memory template overwrite, JS hoisting, DOM invader

**Primary assessment:** [Decision design](browser-execution.md#prove-interpretation-at-the-final-consumer). Reflection is influence, not execution; observe the final realm. **JS hoisting/binding phases:** [Runtime order](browser-runtime.md#follow-grammar-numeric-and-host-transitions). **DOM-Invader instrumentation:** [Observer validity](browser-execution.md#keep-tools-from-manufacturing-the-finding); tool traces do not replace final execution evidence. **XSSI:** [Observation channels](browser-observation.md#cross-context-observation-channels). **postMessage:** [Message guards](browser-origins.md#message-authentication-and-composed-sinks) and [recipient lifetime](browser-origins.md#message-recipients-and-document-lifetime). **Reverse tab nabbing/navigation:** [Navigation and opener](browser-origins.md#navigation-destinations-opener-and-url-observers).

### Browser extension surface: clickjacking, host permissions, extension XSS, content-script isolation

**Primary assessment:** [Decision design](platform-supply.md#extension-callers-and-privileged-dispatch). Runtime caller/operation admission is separate from installation admission.

### Dangling markup and scriptless exfiltration (form/URL capture, XS-Leaks, XS-Search)

**Primary assessment:** [Decision design](browser-execution.md#assess-presentation-and-non-script-effects). **Form/URL capture** stays with the scriptless design. **XS-Leaks/XS-Search:** [Observation channels](browser-observation.md#cross-context-observation-channels), not platform supply or presentation.

### Service workers and offline caching

**Primary assessment:** [Decision design](browser-execution.md#separate-lifecycle-persistence-and-state-channels). Record worker control and later behavior, not merely registration.

### Decentralized applications and wallet-connected front ends

**Primary assessment:** [Decision design](platform-supply.md#wallet-and-ledger-workflows). Consent, submission and final state require separate evidence.

### Network-side leakage from the browser: port scanning, NTLM challenge-response disclosure

**Primary assessment:** [Decision design](egress-destinations.md#schemes-relays-and-client-ownership). Use owned receivers and synthetic credentials; request emission is not a read.

### Same-origin policy with iframes, iframe traps, postMessage relocation

**Primary assessment:** [Current-document access and retained references](browser-comparisons.md#current-document-access-and-retained-references) owns DOM/method access. **When sending a message:** [Recipient lifetime](browser-origins.md#message-recipients-and-document-lifetime) owns delivery to the current document.

### Manifest permission scope (host permissions, `activeTab`, optional permissions, content-script matches)

**Primary assessment:** [Decision design](platform-supply.md#effective-extension-grants-and-packages). Compare effective grants and API outcomes across lifecycle changes.

### Message-passing trust (content script to background, `postMessage` and runtime channels, sender validation)

**Primary assessment:** [Decision design](platform-supply.md#extension-callers-and-privileged-dispatch). Record caller, operation and reply recipient through reconnects.

### Native messaging and host bridging (host manifests, allowed extensions, argument handling)

**Primary assessment:** [Decision design](platform-supply.md#extension-callers-and-privileged-dispatch). A host stub separates caller validation, argument handling and host effect.

### Extension provenance and update integrity (store signing, unpacked or developer-mode loading, version diffing)

**Primary assessment:** [Decision design](browser-execution.md#test-extension-admission-and-capability-boundaries). Installation/activation is the primary boundary here. Signing or store presence alone is not behavioral review evidence.

### Content-script isolation and page reachability (isolated world, injected objects, DOM exposure)

**Primary assessment:** [Decision design](platform-supply.md#extension-callers-and-privileged-dispatch). Record world/frame and actual exposed capability, not assumed isolation.
