# Inert finding example: native and Linux

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation, grants no testing authority, and makes no runtime-execution claim.

# Executive Summary

The fictional 11 December 2026 Linux parser assessment found that encoded output could exceed its allocated buffer. The instrumented fixture recorded an invalid write and stopped. The demonstrated consequence was fixture availability loss, not code execution or access to data.

Only an isolated instrumented parser and synthetic records were covered. Shipped reachability, privilege, other architectures, and production impact were not established. All details and results in this example are fictional, not observations from an executed assessment.

Initial confirmed findings: Critical 0, High 0, Medium 1, Low 0; unscored 0. The single medium finding (6.8 CVSS-B) was later closed only within the scope recorded below; these are initial-assessment counts, not current-open counts.

Valid and exact-boundary records completed successfully, providing comparison cases; they did not protect the larger encoded representation.

Parser Owner should prioritize checked encoded-size calculation and bounded writes. Linux Release Owner owns artifact qualification. The corrected instrumented fixture passed the original and benign cases; the shipped build and other platforms need separate assessment before a wider closure claim.

# Findings

## Out-of-bounds write (encoded record exceeds destination buffer)

### Related CWEs:

- **Primary:** [CWE-787 — Out-of-bounds Write](https://cwe.mitre.org/data/definitions/787.html), Base. MITRE fields are recorded separately: `Usage: ALLOWED`; `Reason: Allowed-with-Review`; rationale: Base mapping requires closer examination; comments: review more-specific children and preceding root errors. `EV-NAT-4` and `SRC-NAT-2` establish a heap destination overrun caused by encoded expansion. Accessed 2026-12-11. CWE-122 was rejected because allocator placement is not the root distinction established by the source.

### CVSSv4.0 Score: Medium CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N

**6.8 CVSS-B** — `CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:N/VI:N/VA:H/SC:N/SI:N/SA:N).

- `AV:L` fixture input requires local access; `AC:L` deterministic record; `AT:N` no race; `PR:L` ordinary local parser use; `UI:N` no other person.
- `VC:N/VI:N` only an abort was established; `VA:H` parser service becomes unavailable until restart; `SC:N/SI:N/SA:N` no different system affected.

Parser Owner assigned Base metrics; N. Reviewer approved 2026-12-11. No execution, control-flow, confidentiality, integrity, privilege, or deployment impact is claimed. FIRST sources/calculator accessed 2026-12-11; official result: 6.8.

### Application Issue

The parser must size the destination from validated encoded length and reject arithmetic overflow before writing. In instrumented `nat-a1`, a synthetic record whose escaped form exceeded the allocation produced a sanitizer-confirmed write past the destination and process abort. Valid and exact-boundary controls completed. The claim is an invalid write and fixture availability loss only; shipped reachability, code execution, data access, privilege change, and other platforms are untested.

### Steps to Reproduce

Documentary walkthrough only: the fixture and evidence bundle are not distributed. The numbered steps illustrate the record, not a complete runtime reproducer; do not infer execution from this page.

This is a non-executing evidence procedure, not a runnable payload.

1. Verify `AUTH-EX-NAT`, VM/namespace, exact ELF/symbol/compiler/sanitizer identities, inert corpus digests, resource limits, healthy sanitizer/output observers, reset, and evidence root; otherwise `BLOCKED`.
2. Record mappings, mitigations, options, process identity, valid output digest, and observer health (`EV-NAT-1`–`2`).
3. Replay the valid and exact-boundary records; require normal completion and expected output (`EV-NAT-3`).
4. Replay the one authorized expansion record once under existing limits (`EV-NAT-4`).
5. Correlate first sanitizer diagnostic, source operation, allocation extent, thread, input digest, exit, and unchanged external state. Confirmed out-of-range write is `FAIL`; safe rejection is `PASS`; mismatch is `INCONCLUSIVE`.
6. Remove process/namespace and corpus copy, verify no core or child, preserve inert redacted evidence, and emit one terminal result. Historical result: `FAIL`; this page performs no replay.

### Source Code Analysis

1. `SRC-NAT-1` validates raw length; `SRC-NAT-2` allocates from that length before escaping; the loop writes the larger encoded representation.
2. `BLD-NAT-1` binds source, compiler, options, ELF, symbols, and sanitizer runtime to `nat-a1`. No wrapper, FFI, shipped service, loader injection, kernel, or device path was established.

File paths, line numbers, and some symbols are not supplied with this fictional record. The `SRC-*` labels are evidence identifiers, not reproducible code locators. A real report must supply revision-bound `path:line-range` and symbol references for each step; this example does not establish a code-level walkthrough.

### Remediation

- **Root control:** `REM-NAT-1` records encoded-length-before-allocation invariant, arithmetic types, parser route, and build.
- **Prevent:** Parser Owner uses checked size arithmetic, computes encoded length first, caps it, allocates exact space, and bounds every write (`SRC-NAT-3`, `TST-NAT-1`).
- **Contain:** parser stays unprivileged, namespaced, resource-limited, and without network/device/write authority outside output buffer (`CFG-NAT-2`).
- **Detect:** sanitizer CI and production-safe abort telemetry identify build/input class without retaining content; observer health is `OBS-NAT-2`.
- **Respond:** fixture inputs, cores, staged outputs, and processes were inventoried and removed; no durable authority existed (`RETIRE-NAT-1`).
- **Compatibility:** valid, boundary, escaped, empty, maximum, and rejected-oversize records have explicit outcomes (`COMP-NAT-1`).
- **Deploy:** Linux Release Owner bound source `nat-b2`, instrumented artifact `ART-NAT-2`, options, ELF, namespace config, restart, and rollback to `nat-r2` (`DEP-NAT-1`).
- **Verify:** `RET-NAT-1` covers original record, controls, arithmetic boundaries, output oracle, observer, and cleanup as `exercised-no-violation`.
- **Residual risk:** shipped build, other ABIs/architectures/compilers/kernels/services and exploitability remain `COV-NAT-ALT`; no transfer claim or exception.

### References

- [CWE-787](https://cwe.mitre.org/data/definitions/787.html), accessed 2026-12-11.
- [FIRST CVSS sources](https://www.first.org/cvss/v4.0/specification-document) and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [Native overview](../../testing/native/overview.md), [tool-to-claim workflows](../../testing/native/tool-to-claim-workflows.md), and [defensive remediation](../../remediation/defensive-remediation.md).

# Supporting Records

- **Report identity:** `RPT-EX-NAT`; **Synthetic Linux parser assessment**; revision 1; author N. Assessor; reviewer N. Reviewer; created 2026-12-11; public training material; native/Linux and security audience; no predecessor.
- **Engagement authority:** Native Fixture Owner; `AUTH-EX-NAT`; unprivileged parser build `nat-a1`, synthetic input corpus, isolated namespace, 2026-12-11T09:00Z–10:00Z; existing sanitizer artifact and one bounded replay only; no production binary, privilege, kernel/device action, persistence, or availability claim; stop on namespace escape, observer loss, or non-fixture path; recovery owner Fixture Owner.
- **Environment and coverage:** offline Linux VM; exact ELF/debug-symbol/compiler/runtime identity; valid record, boundary record, and one expansion record; sanitizer and output-state observers; shipped build, other architectures, loaders, kernels, and services not run; ledger `COV-NAT-1`.
- **Finding identity:** `F-EX-NAT`; **Out-of-bounds write (encoded record exceeds destination buffer)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; build `nat-a1`; root `RG-NAT-BOUNDS`; no duplicate/dependency.
- **Disposition:** Parser Owner technical/remediation owner; Linux Release Owner deployment owner; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk excludes shipped and alternate-platform claims.
- **Evidence custody:** inert synthetic input and redacted diagnostic `EV-NAT-1`–`8`; acquired 2026-12-11T09:05Z–2026-12-11T09:30Z by N. Assessor; synthetic observer identities `obs-nat-sanitizer` and `obs-nat-output`; manifest `ATT-NAT-1`; one-day retention; access to Native Fixture Owner, Parser Owner, Retest Owner, and Closure Authority; active artifacts stored non-executable.

## Attachments, lifecycle, retest, and closure

- **Attachments:** fictional inert `ATT-NAT-1` evidence manifest, `ATT-NAT-2` build/deployment lineage, `ATT-NAT-3` retest/cleanup; no executable or reusable payload.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:30Z; N. Assessor under fixture authority; sanitizer/source evidence confirmed invalid write; `EV-NAT-1`–`5`; instrumented `nat-a1`; unresolved correction/deploy/platform transfer; next triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:45Z; Finding Owner under triage policy; owner and priority P1 accepted; same evidence/scope; unresolved fix/retest; next `REM-NAT-1`.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; Parser Owner as Remediation Owner; checked sizing deployed and fixture cleaned; `ART-NAT-2`, `DEP-NAT-1`, `RETIRE-NAT-1`; `nat-r2`; unresolved independent retest; next Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Retest Owner under fixture authority; original safely rejected and benign records passed; `RET-NAT-1`; instrumented claimed build; unresolved alternate platforms; next closure.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under closure policy; deployment, cleanup, regression, and risk disposition complete; `DEP-NAT-1`, `RET-NAT-1`, `RISK-NAT-1`; `nat-r2` only; unresolved `COV-NAT-ALT`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation`; expansion record rejected before allocation/write; valid/boundary/escaped records produced expected output; sanitizer and output observers agreed; no core/child remained.
- **Closure:** closed only for instrumented `nat-r2`. Reopen on sanitizer evidence, arithmetic/source drift, artifact/config mismatch, contradictory output, or affected-scope expansion.
