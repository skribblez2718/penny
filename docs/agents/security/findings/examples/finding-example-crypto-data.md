# Inert finding example: cryptography and data

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation, grants no testing authority, and makes no runtime-execution claim.

# Executive Summary

The fictional 11 December 2026 ledger-verifier review found that a record without a signature was accepted into the synthetic ledger. The implementation failed to require successful verification before committing a change; the review did not assess the strength of a cryptographic algorithm.

Only the isolated verifier, synthetic records, and test keys were covered. No real ledger, payment, key compromise, or cryptographic-strength claim is supported. All details and results in this example are fictional, not observations from an executed assessment.

Initial confirmed findings: Critical 0, High 1, Medium 0, Low 0; unscored 0. The single high finding (8.7 CVSS-B) was later closed only within the scope recorded below; these are initial-assessment counts, not current-open counts.

Changed records and records signed with the wrong test key were rejected. Those checks did not protect the missing-signature path.

Verifier Owner should prioritize requiring explicit successful verification before a commit; Data Release Owner owns activation and state reconciliation. The recorded fixture correction passed valid and invalid-input checks. Other protocols, key rotation, and real consumers require separate qualification.

# Findings

## Improper signature verification (unsigned record accepted into fixture ledger)

### Related CWEs:

- **Primary:** [CWE-347 — Improper Verification of Cryptographic Signature](https://cwe.mitre.org/data/definitions/347.html), Base. MITRE fields: `Usage: ALLOWED`; `Reason: Acceptable-Use`; rationale: preferred Base abstraction; comments require matching the exact name/description without forcing a lower mapping. `SRC-CRY-2` and `EV-CRY-5` show absent signatures treated as valid. Accessed 2026-12-11. Generic cryptographic categories were rejected because they are not vulnerability mappings.

### CVSSv4.0 Score: High CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N

**8.7 CVSS-B** — `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N).

- `AV:N` fixture submission interface is network-reachable; `AC:L` one ordinary unsigned record; `AT:N` no race; `PR:N` no prior privilege; `UI:N` no other person.
- `VC:N` no disclosure; `VI:H` accepted record can replace all synthetic ledger state; `VA:N` no service loss; `SC:N/SI:N/SA:N` no different system affected.

Verifier Owner assigned Base metrics; K. Reviewer approved 2026-12-11. Evidence is limited to `cry-a1`. FIRST sources/calculator accessed 2026-12-11; official result: 8.7.

### Application Issue

The verifier must require a signature, bind the canonical record representation and context, select the authorized key, and commit only after successful verification. Build `cry-a1` converted missing signature to a success result and committed the synthetic record. Valid signature succeeded; changed-record and wrong-key controls denied. The claim covers this fixture verifier and representation only, not cryptographic strength, key compromise, other protocols, privacy, finality, or real value.

### Steps to Reproduce

Documentary walkthrough only: fixture adapters, exact interactions, and retained artifacts are not distributed with this example. It cannot be used as a copy/paste runtime reproducer. A real report must supply those inputs or mark reproduction blocked.

Non-executing evidence procedure:

1. Verify authority, exact build/library/configuration, synthetic key/records, denied egress, healthy verifier/ledger observers, reset, and evidence root; otherwise `BLOCKED`.
2. Record key ID, canonicalization revision, pre-state digest, clocks, and observer health (`EV-CRY-1`–`2`).
3. Submit the correctly signed synthetic record; require verification and one expected commit (`EV-CRY-3`). Reset.
4. Submit changed-record and wrong-key controls; require denial and unchanged state (`EV-CRY-4`).
5. Submit the same bounded record with the signature field absent once (`EV-CRY-5`).
6. Compare exact bytes, parser result, key selection, verifier result, and ledger revision. Missing signature plus commit is `FAIL`; rejection is `PASS`; representation/observer disagreement is `INCONCLUSIVE`.
7. Reset ledger, destroy synthetic key, verify no queue/cache, preserve redacted evidence, and emit one terminal result. Historical result: `FAIL`; no verification is run here.

### Source Code Analysis

1. `SRC-CRY-1` canonicalizes the record; `SRC-CRY-2` maps an absent signature to a default success flag; `SRC-CRY-3` commits on that flag.
2. `BLD-CRY-1` binds source, crypto library, key ID, and configuration to `cry-a1`. Alternate representations, protocol wrappers, HSMs, replicas, and downstream consumers were not reviewed.

File paths, line numbers, and some symbols are not supplied with this fictional record. The `SRC-*` labels are evidence identifiers, not reproducible code locators. A real report must supply revision-bound `path:line-range` and symbol references for each step; this example does not establish a code-level walkthrough.

### Remediation

- **Root control:** `REM-CRY-1` records require-signature-and-context invariant, representation, key set, route, and build.
- **Prevent:** Verifier Owner rejects absent/unknown fields, canonicalizes once, verifies over context plus record bytes with the authorized key, and commits only on explicit success (`SRC-CRY-4`).
- **Contain:** verifier holds only synthetic public verification keys and can append only to the fixture staging ledger (`CFG-CRY-2`).
- **Detect:** redacted events record representation digest, key ID, algorithm, result, commit ID, and observer health (`OBS-CRY-2`).
- **Respond:** synthetic key, cached decisions, staged records, and derived indexes were destroyed or rebuilt (`RETIRE-CRY-1`).
- **Compatibility:** valid signature passes; missing, changed, wrong-key, duplicate-field, and alternate-encoding cases deny predictably (`COMP-CRY-1`).
- **Deploy:** Data Release Owner bound source `cry-b2`, artifact `ART-CRY-2`, library/config/key set, route, index rebuild, and rollback to `cry-r2` (`DEP-CRY-1`).
- **Verify:** `RET-CRY-1` covers original and benign cases, exact bytes, verifier result, committed state, rebuild, and cleanup as `exercised-no-violation`.
- **Residual risk:** key rotation, HSMs, other encodings/protocols, replicas, privacy/finality, and real consumers remain `COV-CRY-ALT`; no broader claim.

### References

- [CWE-347](https://cwe.mitre.org/data/definitions/347.html), accessed 2026-12-11.
- [FIRST CVSS sources](https://www.first.org/cvss/v4.0/specification-document) and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [Crypto/data workflow](../../testing/crypto-data/manual-assessment.md), [finding report](../finding-report.md), and [defensive remediation](../../remediation/defensive-remediation.md).

# Supporting Records

- **Report identity:** `RPT-EX-CRY`; **Synthetic signed-ledger assessment**; revision 1; author K. Assessor; reviewer K. Reviewer; created 2026-12-11; public training material; crypto/data and security audience; no predecessor.
- **Engagement authority:** Ledger Fixture Owner; `AUTH-EX-CRY`; verifier build `cry-a1`, synthetic keys/records, isolated process, 2026-12-11T09:00Z–10:00Z; bounded verification and reversible fixture commit; no real key, value, network, ledger, payment, or third party; stop on non-fixture key/data, observer loss, or external write; recovery owner Fixture Owner.
- **Environment and coverage:** offline verifier; synthetic signing key, wrong key, changed record, and missing-signature cases; verifier and committed-ledger observers; key rotation, HSMs, protocols, privacy observers, finality, and real consumers not run; ledger `COV-CRY-1`.
- **Finding identity:** `F-EX-CRY`; **Improper signature verification (unsigned record accepted into fixture ledger)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; build `cry-a1`; root `RG-CRY-SIG`; no duplicate/dependency.
- **Disposition:** Verifier Owner technical/remediation owner; Data Release Owner deployment owner; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk excludes other protocols, keys, and consumers.
- **Evidence custody:** synthetic redacted `EV-CRY-1`–`8`; acquired 2026-12-11T09:05Z–2026-12-11T09:30Z by K. Assessor; synthetic observer identities `obs-cry-verifier` and `obs-cry-ledger`; manifest `ATT-CRY-1`; one-day retention; access to Ledger Fixture Owner, Verifier Owner, Retest Owner, and Closure Authority; synthetic private key destroyed after closure.

## Attachments, lifecycle, retest, and closure

- **Attachments:** fictional `ATT-CRY-1` evidence, `ATT-CRY-2` build/deployment, `ATT-CRY-3` retest/retirement; no key, signature, or reusable record.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:30Z; K. Assessor under fixture authority; absent signature committed; `EV-CRY-1`–`6`; `cry-a1` route/representation; unresolved fix/key/index retirement/alternates; next triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:45Z; Finding Owner under triage policy; owner and priority P1 accepted; same evidence/scope; unresolved remediation/deploy/retest; next `REM-CRY-1`.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; Verifier Owner as Remediation Owner; explicit verification deployed and state rebuilt; `ART-CRY-2`, `DEP-CRY-1`, `RETIRE-CRY-1`; `cry-r2`; unresolved independent retest; next Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Retest Owner under fixture authority; unsigned/changed cases denied and valid signature passed; `RET-CRY-1`; claimed verifier/representation; unresolved alternate coverage; next closure.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under closure policy; deployment, key/state retirement, regression, and risk disposition complete; `DEP-CRY-1`, `RET-CRY-1`, `RISK-CRY-1`; claimed scope; unresolved `COV-CRY-ALT`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation`; absent, changed, wrong-key, duplicate, and alternate-encoding records denied without commit; valid signed record committed once; observers agreed; key/cache/index cleanup completed.
- **Closure:** closed only for `cry-r2` and the exercised representation. Reopen on unsigned acceptance, canonicalization/key-set drift, stale derived state, contradictory evidence, or scope expansion.
