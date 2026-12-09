# Route a finding to its defensive control owner

State the violated property, exact conditions and discriminating evidence before selecting remediation. A symptom or product name alone does not identify the failing control. For crossed boundaries, carry principal, object, artifact hash and interaction IDs between owners; do not claim later effects from earlier signals.

| Demonstrated decision                                       | Defensive owner                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Object, field, tenant, workflow or administrative scope     | [Authorization](authorization.md)                                                                      |
| Authentication, assurance, recovery or federation identity  | [Authentication](authentication.md)                                                                    |
| Issued credentials, expiry, rotation or logout              | [Session security](session-security.md) and [secrets](secrets.md)                                      |
| Query, command, expression or protocol grammar              | [Injection prevention](injection.md) and [input validation](input-validation.md)                       |
| Browser rendering, origin, messages or visible intent       | [XSS](xss.md), [browser security](browser-security.md) and [CSRF](csrf.md)                             |
| File admission, paths, transformation or publication        | [File handling](file-handling.md)                                                                      |
| Actual outbound connection or network confinement           | [SSRF and egress](ssrf-egress.md)                                                                      |
| Accepted work, cancellation or repeated logical attempts    | [Resource limits](resource-limits.md) and [anti-automation](anti-automation.md)                        |
| Code, worker, process or host capability                    | [Untrusted execution](untrusted-execution.md)                                                          |
| Signed tuple or verifier semantics                          | [Cryptography](cryptography.md) and the actual operation owner                                         |
| Runtime policy, package, update or release provenance       | [Configuration](configuration.md), [dependencies](dependencies.md) and [supply chain](supply-chain.md) |
| Audit observation, retained evidence or compromise recovery | [Logging](logging-monitoring.md) and [incident response](incident-response.md)                         |

[Authorized testing](authorized-testing.md#from-finding-to-fix) owns finding-to-fix coordination. Report remediation status; successful fix-retest and benign-regression evidence are required only for a fixed/closed claim. [Security verification](security-verification.md#evidence-states-and-reporting) owns evidence states. These routes neither authorize testing nor turn an unrun design into a finding.
