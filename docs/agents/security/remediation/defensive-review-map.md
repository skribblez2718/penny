# Route a finding to its defensive control owner

State the violated property, exact conditions and discriminating evidence before selecting remediation. A symptom or product name alone does not identify the failing control. For crossed boundaries, carry principal, object, artifact hash and interaction IDs between owners; do not claim later effects from earlier signals.

| Demonstrated decision                                       | Defensive owner                                                                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Object, field, tenant, workflow or administrative scope     | [Authorization](../coding/authorization.md)                                                                                          |
| Authentication, assurance, recovery or federation identity  | [Authentication](../coding/authentication.md)                                                                                        |
| Issued credentials, expiry, rotation or logout              | [Session security](../coding/session-security.md) and [secrets](../coding/secrets.md)                                                |
| Query, command, expression or protocol grammar              | [Injection prevention](../coding/injection.md) and [input validation](../coding/input-validation.md)                                 |
| Browser rendering, origin, messages or visible intent       | [XSS](../coding/xss.md), [browser security](../coding/browser-security.md) and [CSRF](../coding/csrf.md)                             |
| File admission, paths, transformation or publication        | [File handling](../coding/file-handling.md)                                                                                          |
| Actual outbound connection or network confinement           | [SSRF and egress](../coding/ssrf-egress.md)                                                                                          |
| Accepted work, cancellation or repeated logical attempts    | [Resource limits](../coding/resource-limits.md) and [anti-automation](../coding/anti-automation.md)                                  |
| Code, worker, process or host capability                    | [Untrusted execution](../coding/untrusted-execution.md)                                                                              |
| Signed tuple or verifier semantics                          | [Cryptography](../coding/cryptography.md) and the actual operation owner                                                             |
| Runtime policy, package, update or release provenance       | [Configuration](../coding/configuration.md), [dependencies](../coding/dependencies.md) and [supply chain](../coding/supply-chain.md) |
| Audit observation, retained evidence or compromise recovery | [Logging](../coding/logging-monitoring.md) and [incident response](../governance/incident-response.md)                               |

[Authorized testing](../governance/authorized-testing.md#from-finding-to-fix) owns finding-to-fix coordination; [defensive remediation](defensive-remediation.md) owns the shared prevention-through-retest contract. Report remediation status; successful fix-retest and benign-regression evidence are required only for a fixed/closed claim. [Security verification](../assurance/security-verification.md#evidence-states-and-reporting) owns evidence states. These routes neither authorize testing nor turn an unrun design into a finding.
