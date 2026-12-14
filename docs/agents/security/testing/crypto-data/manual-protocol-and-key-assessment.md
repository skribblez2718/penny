# Manual Protocol and Key Assessment

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The context-binding case is a **harmless synthetic interaction** only after its issuer, verifier, consumer, and cleanup adapters are supplied. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

Use this domain companion with the [shared manual assessment workflow](manual-assessment.md). Its authorization, applicability, fixture, oracle, custody, remediation, retest, and primary-source requirements remain mandatory.

## Representation, protocol, and key lifecycle workflow

At each boundary, record both the logical value and the exact bytes. Distinguish encoding, compression, serialization, encryption, authentication, signature, hashing, and authorization. Compare canonical and non-canonical but permitted forms only when the governing specification and consumer version define their meaning. A successful decode does not establish integrity; verifier success does not establish purpose, freshness, authorization, or safe use.

For protocol state, record peer roles, negotiated version and features, authenticated identities, transcript or context binding, route and termination points, replay/freshness state, and the exact application decision that follows. Keep advertised capability, completed negotiation, verifier acceptance, and downstream protection separate. Verify concrete protocol and library behavior from current primary sources for the deployed versions; do not carry historical defaults or cipher lists into the record.

For every test key or credential-like object, trace:

- provenance and generation authority;
- purpose, subject, tenant, audience, object, and environment binding;
- representation and import validation;
- storage, access, use, exportability, backup, and recovery authority;
- activation, rotation, overlap, expiry, revocation, compromise response, destruction, and migration;
- which component actually used the key, under which configuration, and for which operation;
- negative evidence that revoked, expired, wrong-purpose, wrong-peer, or superseded authority ceased to be effective.

An inventory entry does not prove use, and deletion from one store does not prove revocation or destruction elsewhere. Route cryptographic design corrections to [Cryptography](../../coding/cryptography.md), custody corrections to [Secrets](../../coding/secrets.md), and the complete correction handoff to [Defensive remediation](../../remediation/defensive-remediation.md).

## Domain evidence matrix

Use one row per material decision and keep variants separate when role, route, representation, backend, key state, observer, settlement state, or version could change meaning.

| Domain decision          | Valid/control/changed comparison                                                            | Independent evidence                                                      | Common confounders                                                       | Maximum claim                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Construction and framing | Distinct synthetic tuples; uniquely framed valid reference; one field/order/encoding change | Reference bytes and actual consumer result                                | Hidden normalization, byte/character units, parser repair                | Framing or interpretation for exercised forms                    |
| Verifier or differential | Valid, ordinary rejection, unrelated fault, changed case under matched conditions           | Prelabeled test-key validity and committed/consumer outcome               | Caches, load, admission stage, downstream errors, observer noise         | Measured differential or verifier behavior, not recovery/forgery |
| Protocol and certificate | Intended peer, wrong peer/purpose, supported negotiation state                              | Handshake record, independent endpoint identity, later authority decision | Intermediaries, trust-store drift, route/backend variation               | Negotiation and identity result for exact conditions             |
| Key lifecycle            | Active, wrong-purpose, expired/revoked/superseded synthetic key                             | Key-use trace plus authoritative negative decision                        | Stale caches, overlap windows, duplicate stores, inventory-only evidence | Effective use or cessation for observed operation                |

## Safe synthetic examples

These are record shapes, not algorithms, configuration recommendations, or copy/paste probes.

**Context-binding example.** Create two independently labeled test identities and two inert objects. Issue fixture-only protected records through the normal test issuer for `(identity A, object A, purpose view)` and `(identity A, object B, purpose view)`. Before testing, derive expected acceptance from the fixture policy, not from the verifier output. Present each unchanged record to its intended operation, then present one authentic record to the wrong synthetic object or purpose. Observe parsing, verification, authorization, and committed state separately. Destroy or revoke fixture keys and records. This can show context enforcement for the exercised build; it cannot establish algorithm strength or production key safety.
