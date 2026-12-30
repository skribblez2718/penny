# Inert finding example: identity and cloud

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation, grants no testing authority, and makes no runtime-execution claim.

# Executive Summary

The fictional 11 December 2026 workload-identity assessment found that the emulator issued a token without workload proof. The resulting token allowed reads and label replacement in the synthetic tenant. A comparable deployed failure could expose tenant data and permit unauthorized changes.

The assessment covered one isolated emulator, exchange route, workload, and synthetic object. No real cloud account, production service, or federation path was tested. All details and results in this example are fictional, not observations from an executed assessment.

Initial confirmed findings: Critical 0, High 1, Medium 0, Low 0; unscored 0. The single high finding (8.6 CVSS-B) was later closed only within the scope recorded below; these are initial-assessment counts, not current-open counts.

A wrong-audience token was denied, but the token issuer still failed to establish workload identity.

Identity Owner and Cloud Team should prioritize requiring workload proof and binding tenant, audience, and scope before issuance. Deployment Owner owns release activation and retirement of earlier authority. The fixture retest passed; federation, replicas, and real-provider coverage remain separate work.

# Findings

## Missing authentication (anonymous workload-token exchange)

### Related CWEs:

- **Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base. MITRE fields: `Usage: ALLOWED`; `Reason: Acceptable-Use`; rationale: preferred Base abstraction; comments: check name/description and do not force a lower mapping. `EV-IDC-4` and `SRC-IDC-1` show token issuance without identity. Accessed 2026-12-11. CWE-862 was rejected because no identified principal reaches authorization.

### CVSSv4.0 Score: High CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N

**8.6 CVSS-B** — `CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N).

- `AV:N` remote fixture protocol; `AC:L` repeatable without bypass condition; `AT:N` no race or deployment prerequisite; `PR:L` caller needs ordinary fixture workload access; `UI:N` no other person.
- `VC:H` issued token reads all synthetic objects; `VI:H` token can replace all fixture labels; `VA:N` no availability effect; `SC:N/SI:N/SA:N` no different security-policy system is affected.

Identity Owner assigned Base metrics and I. Reviewer approved them on 2026-12-11. Evidence is limited to `idc-a1`. FIRST specification, user guide, and calculator were accessed 2026-12-11; the official calculator reproduced 8.6.

### Application Issue

The emulator must authenticate the calling workload and bind issuer, subject, audience, tenant, and requested scope before minting a token. On `idc-a1`, an exchange with no workload proof returned a token accepted for `tenant-fixture` reads and label replacement. Wrong-audience control failed, excluding a universally permissive consumer. The claim covers only this synthetic route/build; provider federation, propagation, other tenants, and real cloud services were not tested.

### Steps to Reproduce

Documentary walkthrough only: the fixture and evidence bundle are not distributed. The numbered steps illustrate the record, not a complete runtime reproducer; do not infer execution from this page.

This is a non-executing evidence procedure.

1. Verify `AUTH-EX-IDC`, emulator digest, synthetic tenant/object, denied egress, healthy issuer/policy/data observers, reset, and an empty non-symlink evidence root; otherwise record `BLOCKED` and stop.
2. Reset state; record build, policy revision, object digest, clocks, and observer health (`EV-IDC-1`–`2`).
3. Run the valid workload exchange and read control; record redacted claims and policy event (`EV-IDC-3`).
4. Run the wrong-audience case; require denial and unchanged object or record `INCONCLUSIVE`.
5. Omit workload proof, request the same scope once, then use only the returned synthetic token for one read and reversible label replacement (`EV-IDC-4`–`6`).
6. Compare issuer event, policy principal, and object revision. Token acceptance without workload identity is `FAIL`; denial with no state change is `PASS`; observer disagreement is `INCONCLUSIVE`.
7. Revoke tokens, reset labels, verify no queued propagation, preserve only redacted evidence, and emit one terminal result with locator and claim limit. Recorded historical result: `FAIL`; this page does not execute it.

### Source Code Analysis

1. `SRC-IDC-1` parses exchange input and substitutes a default fixture subject when proof is absent; `SRC-IDC-2` signs claims; `SRC-IDC-3` accepts the token and commits labels. Manifest `BLD-IDC-1` binds those sources to `idc-a1`. The failed control is identity proof before issuance. Federation adapters and replica consumers were not reviewed.

File paths, line numbers, and some symbols are not supplied with this fictional record. The `SRC-*` labels are evidence identifiers, not reproducible code locators. A real report must supply revision-bound `path:line-range` and symbol references for each step; this example does not establish a code-level walkthrough.

### Remediation

- **Root control:** Identity Owner recorded proof-and-binding invariant and affected route/build in `REM-IDC-1`.
- **Prevent:** Cloud Team made proof mandatory and bound issuer, subject, audience, tenant, and allowlisted scope before signing (`SRC-IDC-4`, `TST-IDC-1`).
- **Contain:** signer can mint only fixture-tenant scopes; data role cannot administer identity (`CFG-IDC-2`).
- **Detect:** issuer and policy events carry redacted subject/audience/scope/correlation IDs; `OBS-IDC-2` proves observer health.
- **Respond:** all `idc-a1` tokens and cached decisions were revoked; queued work was empty (`RETIRE-IDC-1`).
- **Compatibility:** valid `job-reader` succeeds; wrong audience and missing proof deny; no schema migration (`COMP-IDC-1`).
- **Deploy:** Deployment Owner bound source `idc-b2`, artifact `ART-IDC-2`, policy `pol-2`, route, and restart to fixture release `idc-r2` (`DEP-IDC-1`).
- **Verify:** `RET-IDC-1` covers original case, valid workload, wrong audience, alternate scope, object state, revocation, and cleanup as `exercised-no-violation`.
- **Residual risk:** federation, replicas, propagation delay, and real providers remain `COV-IDC-ALT`, owned by Identity Owner; no production claim or exception.

### References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS v4.0 Specification](https://www.first.org/cvss/v4.0/specification-document), [User Guide](https://www.first.org/cvss/v4.0/user-guide), and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [Finding report](../finding-report.md), [defensive remediation](../../remediation/defensive-remediation.md), and [identity/cloud assessment](../../testing/identity-cloud/manual-assessment.md).

# Supporting Records

- **Report identity:** `RPT-EX-IDC`; **Synthetic workload-token assessment**; revision 1; author I. Assessor; reviewer I. Reviewer; created 2026-12-11; public training material; audience: identity, cloud, and security owners; no superseded revision.
- **Engagement authority:** Fixture Sponsor; `AUTH-EX-IDC`; only tenant `tenant-fixture`, workload `job-reader`, synthetic objects, 2026-12-11T09:00Z–10:00Z; one read and one denied control; no real provider, credential, account, egress, mutation, persistence, or third party; stop on fixture drift, real identity, observer loss, or unexpected write; recovery owner Fixture Owner.
- **Environment and coverage:** isolated identity emulator build `idc-a1`; token-exchange route and synthetic object `alpha`; service and policy observers; one valid workload, one wrong-audience token, and one anonymous exchange; federation, replicas, production, other routes, and propagation not run; ledger `COV-IDC-1`.
- **Finding identity:** `F-EX-IDC`; **Missing authentication (anonymous workload-token exchange)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; affected build `idc-a1`; root group `RG-IDC-AUTHN`; no duplicate or dependency.
- **Disposition:** Identity Owner technical owner; Cloud Team remediation owner; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk limited to explicitly untested federation and replica paths.
- **Evidence custody:** redacted synthetic records `EV-IDC-1`–`EV-IDC-8`; acquired 2026-12-11T09:05Z–2026-12-11T09:20Z by I. Assessor; synthetic observer identities `obs-idc-issuer`, `obs-idc-policy`, and `obs-idc-data`; manifest `ATT-IDC-1`; one-day retention; access to Fixture Owner, Identity Owner, Retest Owner, and Closure Authority; no production-safe PoC because no production target exists.

## Attachments, lifecycle, retest, and closure

- **Attachments:** `ATT-IDC-1` evidence manifest; `ATT-IDC-2` build/deployment manifest; `ATT-IDC-3` retest and retirement record. All are fictional locators; no token or endpoint is attached.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:20Z; I. Assessor under sponsor authority; anonymous issuance demonstrated; `EV-IDC-1`–`6`; scope `idc-a1` route; unresolved fix/revocation/alternates; next trigger triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:30Z; Finding Owner under triage policy; owner and priority P1 accepted; same evidence/scope; unresolved remediation/deployment/retest; next trigger `REM-IDC-1` ready.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; Cloud Team as Remediation Owner; correction deployed and tokens retired; `ART-IDC-2`, `DEP-IDC-1`, `RETIRE-IDC-1`; scope `idc-r2`; unresolved independent retest; next trigger Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Retest Owner under fixture authority; original denied and benign cases passed; `RET-IDC-1`; scope claimed route; unresolved alternate coverage; next trigger closure review.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under closure policy; deployment, revocation, regression, and residual disposition complete; `DEP-IDC-1`, `RET-IDC-1`, `RISK-IDC-1`; claimed route only; unresolved `COV-IDC-ALT`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation`; missing proof and wrong audience denied with unchanged state; valid workload read succeeded; alternate scope denied; observers agreed; tokens and fixture state were cleared.
- **Closure:** closed only for `idc-r2` and the exercised route. Reopen on anonymous issuance, binding/policy drift, token survival, contradictory evidence, or affected-scope expansion.
