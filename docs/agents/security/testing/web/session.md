# Sessions, Tokens and Request Identity

This supporting lookup routes older family names to the primary assessment designs. Apply the [shared method](../method/method.md); the linked owner supplies hypotheses, controls, safe escalation and claim limits. These entries are not a second assessment standard or authorization. Remediation remains with the defensive control owners linked there.

## Family sections

### Cookie handling: tossing, bombing, size and scope confusion, onerror leakage

**Primary assessment:** [Decision design](browser-origins.md#cookie-scope-identity-and-parser-agreement). Storage, wire delivery and backend identity selection need separate evidence. **Pressure/size:** [Cookie resource effects](browser-origins.md#cookie-resource-effects-and-observable-state) owns eviction and request-size confusion.

### JWT handling: signature, algorithm, claim binding, key confusion

**Primary assessment:** [Decision design](identity-workflows.md#token-integrity-key-selection-and-context). Pin key/algorithm/context and observe the protected operation.

### Multi-factor and 2FA bypass (enrolment, recovery, fallback, race)

**Primary assessment:** [Decision design](identity-workflows.md#authentication-completion-and-step-up). Compare each assurance and fallback transition with owned identities. **Proof redemption:** [One-time proofs](identity-workflows.md#one-time-proof-binding-and-redemption). **Races/atomic consumption:** [Atomic transitions](access-control.md#atomic-consumption-snapshots-and-idempotency).

### ASP.NET ViewState: signed and encrypted state, machine keys

**Primary assessment:** [Decision design](object-reconstruction.md#disentangle-authenticity-context-and-semantic-authority). Separate protection, context and restored authority; no production key extraction.

### SOAP and JAX-WS thread-local identity

**Primary assessment:** [Decision design](access-control.md#workflow-batch-and-worker-context-isolation). Compare request identity ordering and worker reuse, not concurrency alone.

### Federated assertion wrapping and signature exclusion (XML signature wrapping, signature-less assertions, duplicate IDs)

**Primary assessment:** [Decision design](identity-workflows.md#saml-verified-meaning-and-usable-identity). Prove the consumed claims are the verified claims.

### Assertion binding (audience, recipient, `InResponseTo`, `NotOnOrAfter`, one-time use)

**Primary assessment:** [Decision design](identity-workflows.md#saml-verified-meaning-and-usable-identity). Audience, recipient, correlation, expiry and reuse are independent bindings.

### Validation-versus-consumption parser disagreement (round-trip rewriting, length oracles, attribute overread)

**Primary assessment:** [Decision design](representation-parsers.md#structured-members-and-parameter-collisions). Retain raw bytes and semantic snapshots at validation and use. **Verified versus consumed SAML meaning:** [SAML binding](identity-workflows.md#saml-verified-meaning-and-usable-identity). **Pre-verification length, resource and memory safety:** [Pre-verification parser](identity-workflows.md#pre-verification-parsing-and-incident-evidence). Generic member collisions remain with the linked parser owner.

### Fail-open verification paths (unconfigured handlers, error branches returning an authenticated principal)

**Primary assessment:** [Decision design](access-control.md#independent-exposure-and-fail-open-paths). Induced fixture failures need independent principal/state observations.
