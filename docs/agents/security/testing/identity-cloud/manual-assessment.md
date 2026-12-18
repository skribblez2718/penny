# Manual identity, Windows and cloud assessment

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The workflow and companion matrices are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

Use this procedure only after the [shared method](../method/method.md) records authorization, effect classes, hypotheses, limits and recovery ownership. It turns the decision pages in this directory into a manual workflow; it does not grant authority, prescribe offensive tooling or make a provider-version claim.

Apply the [Windows, directory and relay companion](manual-windows-and-relay-assessment.md) when the assessment exercises those decision families. Apply the [cloud transition companion](manual-cloud-transition-assessment.md) for every exercised cloud or workload-identity service. Both companions inherit this workflow's safety, evidence, restoration, classification, remediation and retest requirements.

## Safety and fixtures

Use an isolated, owner-approved lab with synthetic principals and services such as `LAB\id-user-a`, `LAB\id-user-denied`, `LAB\svc-web-a`, `host-a.lab.invalid`, `tenant-a`, `project-a` and `fixture-object-a`. Give every mutation a pre-state, exact inverse or rebuild path, expiry and owner. Permit one harmless, uniquely attributable operation at a time. Do not recover real secrets, coerce real users or hosts, query unrelated directory data, alter shared policy or trust, or cross an unlisted tenant, account, project, cluster, organization or service.

Prefer read-only configuration, policy simulation and retained evidence. A command or console is only an adapter: record its version, selected scope and transformations, then confirm the decision through provider/platform primary documentation and an independent authoritative observer. Stop on ambiguous identity, route, source authority, target, observer health, unexpected data, unbounded propagation or failed restoration.

## Workflow and evidence gates

Start with a candidate/confirmed inventory row for each domain/forest, tenant/account/project/cluster, identity provider, token issuer, policy store, workload, service route, replica/consumer, observer, and delayed worker. Record provenance, exact version/configuration, candidate versus confirmed reachability, authoritative decision, fixture adapter, and unresolved source or observer gaps. An inventory label is not accepted coverage.

| Gate              | Manual action                                                                                                                                                             | Required evidence before continuing                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1. Bound          | Record sponsor, exact targets, synthetic identities/data, time, rate, mutations, exclusions, stop triggers and recovery owner.                                            | Authorization reference and effect classes cover every planned read, authentication and write.                        |
| 2. Identify       | Record OS/build or provider/service/API version, domain/forest functional context, tenant/project/account/cluster, feature state, route and authoritative decision point. | Primary-source section and access date match the exercised version; deployment identity is independently established. |
| 3. Baseline       | Exercise one intended allow and one known deny/no-observation control against the same decision.                                                                          | Fresh effective policy, principal/object identity, observer-health proof and authoritative pre-state.                 |
| 4. Vary           | Change one decision variable; for a chain, test each hop separately. Keep retries, lifetime, fan-out and propagation waits within the declared bound.                     | Actual emitted request/state, correlation and receiver/parser/authorizer records.                                     |
| 5. Observe        | Separate issuance, acceptance, effective principal, authorization, commit, propagation and downstream effect.                                                             | Independent state read or consumer observation; client success and tool labels are not oracles.                       |
| 6. Restore        | Revert exact fixture entries, revoke issued authority, close sessions, drain delayed work and wait through documented convergence/expiry where required.                  | Authoritative restored state, rejection of retired authority and healthy valid baseline.                              |
| 7. Classify       | Use the coverage states from [coverage and freshness](../../assurance/acceptance/coverage-and-freshness.md). State capability stage and maximum claim.                    | Evidence bundle, confounders, untested variants and next discriminating check.                                        |
| 8. Correct/retest | Route the violated decision to its defensive owner; deploy, revoke and repeat the original changed case plus valid and denied cases.                                      | Corrected version/config identity, deployment proof, independent effect evidence and residual-risk disposition.       |

## Evidence, remediation and retest companion

Each case bundle follows [evidence capture](../evidence/evidence-capture.md): authorization, exact version/configuration, pre-state, valid and denied controls, emitted interaction, receiver/authorizer/effective-principal records, independent committed state, observer health, restoration, redaction and retention. Record source authority and access date without copying tokens, tickets, passwords, keys or unrelated directory content.

| Finding concern         | Required companion and closure evidence                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root / prevent          | Name the violated invariant and authoritative boundary; correct effective policy, binding, mapping, custody or lifetime rather than a tool signature.                                                               |
| Contain / detect        | Minimize principals, destinations, resources and duration; identify authoritative audit classes, correlation, observer health, owner and redaction.                                                                 |
| Respond / compatibility | Revoke tickets, tokens, sessions, keys, certificates, grants and delayed work; preserve legitimate protocols, clients and migration paths without reopening authority.                                              |
| Deploy / verify         | Prove the corrected configuration/version is active on every claimed route. Repeat the original changed case, valid baseline, known deny and relevant alternate route; inspect the protected outcome independently. |
| Residual risk           | List unsupported versions, untested replicas/consumers/tenants, propagation windows, exceptions, owner, expiry and reassessment trigger. Close only through the authorized lifecycle owner.                         |

A negative result covers only the recorded principal, object, operation, route, state, version and observer. Preserve `inconclusive`, `blocked/not-run` and `unknown-policy/reachability` rather than converting missing evidence into safety.
