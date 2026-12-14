# Inert complete finding examples

These fictional examples demonstrate the [finding-report contract](../finding-report.md) with isolated fixtures and synthetic data. They are records, not testing authority. Dates and identities are illustrative.

## Example A — source available: isolated web API

### Report envelope

- **Report identity:** `RPT-EX-A`; report title **Isolated Notes API assessment**; revision 2; author A. Assessor; reviewer R. Reviewer; created 2026-12-11; public training material; audience: engineering and security; supersedes revision 1.
- **Engagement authority:** sponsor Fixture Owner; authorization `AUTH-EX-A`; only `notes-fixture` build `a1f0`, synthetic users Alice and Bob, local observer, 2026-12-10 10:00–12:00Z; permitted read-only requests; no production, external network, real identity, mutation, persistence, or secret collection; stop on non-loopback resolution, redirect, observer loss, or fixture drift; recovery owner Fixture Owner.
- **Environment and coverage:** isolated loopback container; route `GET /api/profile`; source/configuration revision `a1f0`; one anonymous baseline, one authenticated control, one changed anonymous request; alternate routes and deployments not run; coverage row `COV-EX-A`.
- **Finding identity:** `F-EX-A`; canonical title **Missing authentication (anonymous profile export)**; evidence `violation`; status `closed`; first/last observed 2026-12-10; fixture build `a1f0`; root group `RG-AUTHN-1`; no duplicate, dependency, or related finding.
- **Disposition:** API owner and remediation owner Service Team; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk accepted as bounded to untested alternate routes after separate coverage assignment.
- **Evidence custody:** redacted records `EV-A1`–`EV-A7`; acquired 2026-12-10T10:05Z–2026-12-10T10:35Z by A. Assessor; synthetic observer identities `obs-a-http`, `obs-a-audit`, and `obs-a-state`; SHA-256 manifest `ATT-A1`; synthetic values only; retained 30 days; access: Service Team and Closure Authority; no production PoC.

### 1. Related CWEs

**Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base, Vulnerability Mapping `ALLOWED`. Mapping Notes: `Usage: ALLOWED`, `Reason: Acceptable-Use`; Base is preferred, but the comments require checking the name/description and forbid forcing a lower mapping. Reviewed 2026-12-11. `EV-A4` and `SRC-A1:18-31` show export without identity. CWE-862 was rejected because authorization between identified actors is not reached.

### 2. CVSS v4.0 score, vector, metric evidence, and calculator

**6.9 CVSS-B** — `CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N`

[Open this exact vector in the FIRST calculator](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N).

- `AV:L` — only a process on the fixture host can reach the loopback-only listener (`EV-A2`); traversing the host network stack does not make it remotely reachable.
- `AC:L` — no security-enhancing condition or target-specific secret is circumvented; the request repeats (`EV-A4`).
- `AT:N` — no race, on-path position, or deployment condition is required (`EV-A3`–`EV-A4`).
- `PR:N` — the request has no session or credential (`EV-A4`).
- `UI:N` — no other person participates (`EV-A4`).
- `VC:H` — the final outcome discloses the complete protected fixture profile, including its synthetic recovery value (`EV-A5`).
- `VI:N` — only a read was exercised; no modification is supported.
- `VA:N` — service operation and availability were unchanged (`EV-A6`).
- `SC:N` — no different security-policy system receives confidentiality impact.
- `SI:N` — no different security-policy system receives integrity impact.
- `SA:N` — no different security-policy system receives availability impact.

Service Team, acting as application maintainer/scoring provider, assigned Base metrics; R. Reviewer approved them on 2026-12-11. No Threat, Environmental, or Supplemental metric was assigned. Evidence is limited to build `a1f0` and this route. FIRST specification, user guide, and calculator accessed 2026-12-11. The score is technical severity, not the recorded priority.

### 3. Weakness-based title

**Missing authentication (anonymous profile export)**

### 4. Application-specific description

The Notes API must establish identity before exporting the server-selected protected profile. In build `a1f0`, anonymous `GET /api/profile` returned the complete synthetic profile. The authenticated control returned the same object; an invalid route returned `404`, excluding constant replay. No mutation, other route, production, real data, or Subsequent System effect was tested. The claim is limited to this fixture route and build.

### 5. Ordered reproduction or safe logging script

This is a **non-executing evidence procedure**; it deliberately contains no runnable target command.

1. **Prerequisites:** verify authorization `AUTH-EX-A`, build digest `a1f0`, loopback-only fixture identity, synthetic dataset manifest, healthy observer, empty non-symlink evidence directory, and no redirects. If any check fails, emit one `BLOCKED` result and stop before a request.
2. **Setup:** reset the fixture; load Alice's synthetic profile; record build/configuration and observer health as `EV-A1`–`EV-A2`.
3. **Baseline:** request a nonexistent local route. Require the expected `404` and no profile event; otherwise emit one non-success `INCONCLUSIVE` result.
4. **Control:** request the profile with Alice's synthetic session. Record redacted response shape and authoritative access event as `EV-A3`.
5. **Changed case:** omit all credentials and request the same route once. Record the redacted response shape as `EV-A4`; never retain the synthetic recovery value itself.
6. **Observation:** compare the response hash to the seeded object and inspect the authoritative event. Matching protected fields plus an anonymous principal is `FAIL` with evidence state `violation`; expected denial with no read event is `PASS`; transport/observer disagreement is `INCONCLUSIVE`.
7. **Cleanup:** revoke the synthetic session, delete the fixture dataset, verify zero retained state, and preserve only redacted `EV-A1`–`EV-A7` plus hashes.
8. **Terminal result:** emit exactly one result with evidence locator and claim limit. `BLOCKED` and `INCONCLUSIVE` are non-success. Stop on redirect, non-loopback peer, real data, observer loss, unexpected mutation, or cleanup failure.

Recorded result for build `a1f0`: `FAIL — violation; EV-A4/EV-A5; claim limited to the exercised fixture route`.

### 6. Source-to-sink analysis, when applicable

`SRC-A1:18-31` binds the network request to `profileExport`; the router applies parsing but no authentication middleware. `SRC-A2:44-58` loads the server-selected profile and serializes all profile fields to the HTTP response sink. The exercised build manifest binds both files to `a1f0`. The failed control is the absent identity requirement before the load. Generated router code and alternate export handlers were not reviewed; no native boundary, queue, callback, or delayed sink is present on this route.

### 7. Application-specific remediation and secure configuration

- **Root control:** Service Team recorded the violated identity-before-export invariant and the absent middleware on build `a1f0` in `REM-A1`.
- **Prevent:** Service Team attached the maintained authentication middleware before `profileExport`, required a valid subject, and kept profile selection server-side (`SRC-A3`, `TST-A1`).
- **Contain:** the response projection excludes recovery material and the isolated service account has read access only to fixture profiles (`CFG-A2`).
- **Detect:** anonymous denials and successful exports produce redacted audit events with request IDs; observer health is checked by `OBS-A2`.
- **Respond:** all synthetic sessions were revoked and the fixture dataset was reset; no real authority existed (`EV-A7`).
- **Compatibility:** the supported authenticated client passed; anonymous clients now receive the documented denial; no migration was required (`TST-A2`).
- **Deploy:** Deployment Owner bound source `b204`, artifact `ART-A2`, effective middleware map, and route inventory to isolated release `rel-a2`; rollback condition was authenticated-client failure (`DEP-A1`).
- **Verify:** `RET-A1` records the original case, valid baseline, malformed session, benign authenticated export, invalid route, observer agreement, and cleanup as `exercised-no-violation`.
- **Residual risk:** alternate routes remain separate item `COV-A-ALT`, owned by API Owner; Risk Owner accepted only that bounded untested coverage on 2026-12-11. No claim covers production.

### 8. References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS v4.0 Specification](https://www.first.org/cvss/v4.0/specification-document) and [User Guide](https://www.first.org/cvss/v4.0/user-guide), accessed 2026-12-11.
- [Authentication](../../coding/authentication.md), [defensive remediation](../../remediation/defensive-remediation.md), and [secure lifecycle](../../governance/secure-lifecycle.md).

### Attachments, status, retest, and closure

- **Attachments:** `ATT-A1` redacted evidence manifest; `ATT-A2` source/build manifest; `ATT-A3` deployment and retest record. No credential, live endpoint, or raw profile is attached.
- **History 1:** `candidate` → `confirmed`; 2026-12-10T10:35Z; A. Assessor acting under `AUTH-EX-A`; reason: anonymous export demonstrated; evidence `EV-A1`–`EV-A5`; scope: build `a1f0`, `GET /api/profile`; unresolved: remediation and alternate routes; next trigger: Finding Owner triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-10T11:00Z; Finding Owner under triage policy; reason: root and owner accepted; evidence `SRC-A1`, `EV-A4`; same affected scope; unresolved: correction, deployment, retest, alternate routes; next trigger: `REM-A1` ready.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T16:00Z; Service Team as Remediation Owner; reason: `b204` correction deployed to `rel-a2`; evidence `SRC-A3`, `TST-A1`, `DEP-A1`, `ART-A2`; scope: corrected fixture route; unresolved: independent retest and alternate routes; next trigger: Retest Owner acceptance.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T09:30Z; Retest Owner under `AUTH-EX-A`; reason: original case denied and benign behavior preserved; evidence `RET-A1`, `EV-A7`; scope: `rel-a2`, exercised route and cases; unresolved: `COV-A-ALT`; next trigger: residual-risk decision.
- **History 5:** `retest passed` → `closed`; 2026-12-11T11:00Z; Closure Authority under closure policy; reason: deployment, retest, regression, cleanup, and residual disposition complete; evidence `DEP-A1`, `RET-A1`, `RISK-A1`; scope: `rel-a2` exercised route; unresolved: separate `COV-A-ALT`; next trigger: any reopen condition below.
- **Retest/benign regression:** `RET-A1` is `exercised-no-violation`: anonymous and malformed sessions were denied with no read; Alice's session returned only the allowed projection; invalid route remained `404`; observer evidence agreed; cleanup completed.
- **Residual item:** Risk Owner, the policy-authorized residual-risk authority, accepted `COV-A-ALT` on 2026-12-11 in `RISK-A1`, limited to untested alternate fixture routes and excluding production. API Owner owns the remaining coverage. Reopen that item on route inventory change or anonymous export evidence.
- **Closure:** Closure Authority closed only the exercised `rel-a2` route. Reopen this finding on middleware-map drift, anonymous export on the claimed route, contradictory evidence, or affected-version expansion.

## Example B — source unavailable: isolated management appliance

The complete second example moved to [Source-unavailable finding example](finding-example-source-unavailable.md). This heading and the concise subsection stubs below preserve the stable example anchors.

### Report envelope

See the [source-unavailable report envelope](finding-example-source-unavailable.md#report-envelope).

### 1. Related CWEs

See the [source-unavailable CWE mapping](finding-example-source-unavailable.md#1-related-cwes).

### 2. CVSS v4.0 score, vector, metric evidence, and calculator

See the [source-unavailable CVSS record](finding-example-source-unavailable.md#2-cvss-v40-score-vector-metric-evidence-and-calculator).

### 3. Weakness-based title

See the [source-unavailable title](finding-example-source-unavailable.md#3-weakness-based-title).

### 4. Application-specific description

See the [source-unavailable description](finding-example-source-unavailable.md#4-application-specific-description).

### 5. Ordered reproduction or safe logging script

See the [source-unavailable reproduction procedure](finding-example-source-unavailable.md#5-ordered-reproduction-or-safe-logging-script).

### 6. Source-to-sink analysis, when applicable

See the [source-unavailable source-to-sink analysis](finding-example-source-unavailable.md#6-source-to-sink-analysis-when-applicable).

### 7. Application-specific remediation and secure configuration

See the [source-unavailable remediation](finding-example-source-unavailable.md#7-application-specific-remediation-and-secure-configuration).

### 8. References

See the [source-unavailable references](finding-example-source-unavailable.md#8-references).

### Attachments, status, retest, and closure

See the [source-unavailable lifecycle record](finding-example-source-unavailable.md#attachments-status-retest-and-closure).
