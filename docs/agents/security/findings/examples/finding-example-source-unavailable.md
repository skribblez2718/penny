# Source-unavailable finding example: isolated management appliance

# Executive Summary

The fictional 11 December 2026 appliance assessment found that management export and configuration change completed without administrator credentials. This exposed the full synthetic configuration and allowed changes that could disable fixture management until reset. Comparable deployed exposure would put configuration confidentiality and service control at risk.

Scope was one isolated virtual image, two management operations, and synthetic settings. Source was unavailable; firmware extraction, physical devices, other models, and external systems were excluded. All details and results in this example are fictional, not observations from an executed assessment.

Initial confirmed findings: Critical 1, High 0, Medium 0, Low 0; unscored 0. The single critical finding (9.3 CVSS-B) was later closed only within the scope recorded below; these are initial-assessment counts, not current-open counts.

Authenticated operations worked and invalid operations were denied; these checks did not enforce identity on the affected management operations.

Appliance Owner should prioritize a supplier-supported correction at the shared management boundary. Deployment Owner must verify the replacement and retire the affected image. The recorded replacement passed both original cases and benign checks; other images and models remain outside that closure.

# Findings

## Missing authentication (anonymous management operation)

### Related CWEs:

- **Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base, Vulnerability Mapping `ALLOWED`. Mapping Notes: `Usage: ALLOWED`, `Reason: Acceptable-Use`; Base is preferred, but comments require checking the name/description and forbid forcing a lower mapping. Reviewed 2026-12-11. `EV-B4`–`EV-B7` directly discriminate missing identity despite unavailable source. CWE-862 was rejected because no established actor reaches permission evaluation. The implementation root remains unverified.

### CVSSv4.0 Score: Critical CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N

**9.3 CVSS-B** — `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N`

[Open this exact vector in the FIRST calculator](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N).

- `AV:N` — the isolated service is reached through its network protocol stack (`EV-B2`).
- `AC:L` — the operation repeats without bypassing a security-enhancing condition (`EV-B4`, `EV-B6`).
- `AT:N` — no race, on-path position, or uncontrolled deployment condition is required.
- `PR:N` — changed requests contain no credential or session (`EV-B4`, `EV-B6`).
- `UI:N` — no other person participates after setup.
- `VC:H` — export returns the complete protected synthetic management configuration (`EV-B5`).
- `VI:H` — anonymous action changes the security policy controlling the full fixture (`EV-B7`).
- `VA:H` — the final outcome can disable fixture management until reset (`EV-B8`); only the reversible synthetic control was used.
- `SC:N` — no distinct system receives confidentiality impact.
- `SI:N` — no distinct system receives integrity impact.
- `SA:N` — no distinct system receives availability impact.

Appliance Owner, acting for the product supplier/scoring provider, assigned Base metrics; S. Reviewer approved them on 2026-12-11. No other metric group was assigned. Only image `img-b7` is covered; source and other deployments are unavailable. FIRST sources and calculator accessed 2026-12-11. Priority is separate.

### Application Issue

The appliance must establish administrator identity before export or management changes. On isolated image `img-b7`, both completed without a credential. The observer recorded an anonymous principal and committed synthetic state; authenticated control and invalid-operation baseline excluded a public endpoint or replay. No firmware extraction, source review, external system, or destructive setting was used. The claim covers only these operations and image; implementation and other versions/routes remain unknown.

Source-review limitation: Source code, symbols, and configuration internals were unavailable and firmware extraction was outside authorization. The observed source is an unauthenticated management request; the response and committed-setting observers establish the export and policy-change sinks. Exact parser binding, middleware, credential store, branch, and internal principal propagation are **Unknown**. Behavioral evidence supports the narrower missing-authentication finding but not a code-level mechanism, alternate channel, or more specific CWE.

### Steps to Reproduce

Documentary walkthrough only: the fixture and evidence bundle are not distributed. The numbered steps illustrate the record, not a complete runtime reproducer; do not infer execution from this page.

This is a **non-executing evidence procedure** with no addresses, protocol payloads, or reusable commands.

1. Verify `AUTH-EX-B`, exact image digest, isolated network with denied egress, synthetic configuration, reversible setting, healthy independent state observer, and tested reset. A mismatch produces one `BLOCKED` result before interaction.
2. Reset and snapshot the synthetic state; record service and observer health (`EV-B1`–`EV-B2`).
3. Send one invalid management operation and require the documented denial with unchanged state; otherwise return non-success `INCONCLUSIVE`.
4. Perform the allowed export and reversible setting change with the synthetic administrator; record redacted response classes and state (`EV-B3`).
5. Reset, omit all credentials, and perform each authorized operation once. Stop on egress, unexpected data, instability, observer loss, or effects beyond the reversible fixture.
6. Compare the export hash to the seeded synthetic configuration and inspect committed setting state and audit principal (`EV-B4`–`EV-B8`). Violation evidence is `FAIL`; expected denial with unchanged state is `PASS`; disagreement is `INCONCLUSIVE`.
7. Reset, verify original state and service health, and preserve only redacted hashes/events. Cleanup failure is a non-success result and triggers the recovery owner.
8. Emit exactly one terminal result and claim limit. Recorded result: `FAIL — violation; EV-B4–EV-B8; image and operations bounded as above`.

### Remediation

- **Root control:** Supplier record `REM-B1` requires validated administrator identity and authorization at the common management boundary before either operation.
- **Prevent:** exact middleware/API, configuration key, and source location are `Unknown`; Appliance Owner owns obtaining supplier evidence. `REM-B1` requires fail-closed coverage for every management transport.
- **Contain:** corrected image `img-b8` runs the management service with only synthetic configuration authority in the fixture (`CFG-B2`).
- **Detect:** redacted allow/deny events, principal, request ID, and observer-health evidence are in `OBS-B2`.
- **Respond:** deployment inventory removed `img-b7`, invalidated its synthetic administrator state, and reset the fixture (`RETIRE-B7`).
- **Compatibility:** supported client and upgrade-path details were `Unknown` until supplier record `COMP-B1`; its documented client passed on `img-b8`.
- **Deploy:** Deployment Owner verified supplier signature, `img-b8` digest, effective policy, both documented transports, rollout, and rollback evidence (`DEP-B1`).
- **Verify:** `RET-B1` records both original cases, administrator controls, invalid operation, restart, alternate transport, state observer, and cleanup as `exercised-no-violation`.
- **Residual risk:** other models, images, routes, physical devices, and supplier internals remain outside the closure scope; no exception converts them to fixed (`RISK-B1`).

### References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS v4.0 Specification](https://www.first.org/cvss/v4.0/specification-document), [User Guide](https://www.first.org/cvss/v4.0/user-guide), and [Consumer Implementation Guide](https://www.first.org/cvss/v4.0/implementation-guide), accessed 2026-12-11.
- [Defensive remediation](../../remediation/defensive-remediation.md), [authorized testing](../../governance/authorized-testing.md), and [secure lifecycle](../../governance/secure-lifecycle.md).

# Supporting Records

- **Report identity:** `RPT-EX-B`; report title **Isolated appliance management assessment**; revision 1; author B. Assessor; reviewer S. Reviewer; created 2026-12-11; public training material; audience: appliance owner and security.
- **Engagement authority:** sponsor Lab Owner; authorization `AUTH-EX-B`; one vendor-supplied virtual appliance image `img-b7`, isolated network, synthetic configuration, 2026-12-11 09:00–11:00Z; one bounded read and one reversible synthetic setting change; no firmware extraction, reverse engineering, external egress, persistence, real credentials, or third-party systems; stop on egress, non-synthetic data, unstable service, observer loss, or failed reset; recovery owner Lab Owner.
- **Environment and coverage:** offline lab; management route `/manage/export`; image digest `img-b7`; baseline denial, authenticated control, anonymous read, reversible anonymous setting change, restart/reset observation; other models, firmware, routes, and physical devices not run; coverage row `COV-EX-B`.
- **Finding identity:** `F-EX-B`; canonical title **Missing authentication (anonymous management operation)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; root group `RG-AUTHN-B`; no duplicates or dependencies.
- **Disposition:** Appliance Owner technical/remediation owner; target 2026-12-11; P0 by Risk Owner; no exception; unsupported images remain excluded and unqualified.
- **Evidence custody:** redacted records `EV-B1`–`EV-B9`; acquired 2026-12-11T09:05Z–2026-12-11T09:45Z by B. Assessor; synthetic observer identities `obs-b-service` and `obs-b-state`; synthetic configuration only; hashes in `ATT-B1`; 30-day retention; access limited to Lab Owner, Appliance Owner, Retest Owner, and Closure Authority; no binary/source collection or production PoC.

## Attachments, lifecycle, retest, and closure

- **Attachments:** `ATT-B1` evidence hash/redaction manifest; `ATT-B2` supplier correction and signed-image provenance; `ATT-B3` deployment/retest record. No firmware, secret, address, or reusable request is attached.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:45Z; B. Assessor under `AUTH-EX-B`; reason: anonymous read and change demonstrated; evidence `EV-B1`–`EV-B8`; scope: `img-b7`, two operations; unresolved: root internals, remediation, vulnerable-image disposition; next trigger: triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T10:15Z; Finding Owner under triage policy; reason: bounded finding and Appliance Owner accepted; evidence `EV-B4`–`EV-B8`; same scope; unresolved: supplier correction, retirement, retest; next trigger: signed correction.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T12:00Z; Appliance Owner as Remediation Owner; reason: signed `img-b8` deployed and `img-b7` removed; evidence `REM-B1`, `DEP-B1`, `RETIRE-B7`; scope: `img-b8` replacement plus retirement of `img-b7`; unresolved: independent retest; next trigger: Retest Owner acceptance.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T13:00Z; Retest Owner under `AUTH-EX-B`; reason: original cases denied and administrator behavior preserved; evidence `RET-B1`; scope: `img-b8`, both documented transports; unresolved: closure review and excluded versions; next trigger: Closure Authority review.
- **History 5:** `retest passed` → `closed`; 2026-12-11T14:00Z; Closure Authority under closure policy; reason: deployment, vulnerable-image retirement, retest, regression, cleanup, and residual disposition complete; evidence `DEP-B1`, `RETIRE-B7`, `RET-B1`, `RISK-B1`; scope: retired `img-b7` and qualified `img-b8`; unresolved: unassessed other images/models remain outside scope; next trigger: any reopen condition below.
- **Vulnerable-version disposition:** `RETIRE-B7` records that Deployment Owner removed `img-b7` from the only authorized fixture on 2026-12-11, verified inventory absence, destroyed its synthetic state, and prohibited redeployment. Closure does not assert that any unassessed copy is corrected; discovery or redeployment of `img-b7` reopens the finding.
- **Deployment/retest:** `RET-B1` is `exercised-no-violation`: signed `img-b8` and effective policy were verified; both anonymous operations denied with unchanged state; valid administrator cases succeeded; invalid operation remained denied; restart and the second transport preserved policy; cleanup completed.
- **Closure:** Closure Authority closed the retired `img-b7` fixture scope and qualified `img-b8` scope. Reopen on `img-b7` discovery, policy drift, unsigned/different image, anonymous management evidence, new transport, supplier semantic change, or contradiction.
