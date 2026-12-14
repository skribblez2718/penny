# Inert finding example: hardware and OT

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation only: no device was powered, connected, faulted, transmitted to, or operated, and no runtime or safety approval is claimed.

## Report envelope

- **Report identity:** `RPT-EX-HWO`; **Inert controller-image assessment**; revision 1; author H. Assessor; reviewer H. Reviewer; created 2026-12-11; public training material; hardware/OT and security audience; no predecessor.
- **Engagement authority:** Lab Documentation Sponsor; `AUTH-EX-HWO`; retained controller image `hwo-a1`, synthetic configuration, non-executing image parser, 2026-12-11T09:00Z–10:00Z; no power, attachment, radio, process, actuator, safety function, credential, extraction beyond supplied image, or live command; stop on active content or non-synthetic data; recovery owner Lab Custodian.
- **Environment and coverage:** offline artifact review of supplied image and vendor-described serial-management decision; exact image digest; configuration and signature records; no physical device, process, firmware execution, interface, calibration, hazard, or site behavior; ledger `COV-HWO-1`.
- **Finding identity:** `F-EX-HWO`; **Missing authentication (physical maintenance command accepted by documented policy)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; image `hwo-a1`; root `RG-HWO-AUTHN`; no duplicate/dependency.
- **Disposition:** Firmware Owner technical/remediation owner; Qualified Lab Authority owns any future device qualification; target 2026-12-11; documentary priority P2 by Risk Owner; no exception; residual risk excludes every active device/process claim.
- **Evidence custody:** inert supplied bytes and redacted policy/config records `EV-HWO-1`–`8`; acquired 2026-12-11T09:05Z–2026-12-11T09:30Z by H. Assessor; synthetic observer identities `obs-hwo-parser` and `obs-hwo-policy`; manifest `ATT-HWO-1`; one-day retention; access to Lab Custodian, Firmware Owner, Documentary Retest Owner, and Closure Authority; no command sequence or secret.

## 1. Related CWEs

**Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base. `Usage: ALLOWED`; `Reason: Acceptable-Use`; MITRE rationale prefers Base mappings and comments require matching the name/description. `CFG-HWO-1` and `SRC-HWO-1` show the maintenance dispatcher permits the synthetic write operation without identity. Accessed 2026-12-11. No claim is made that a physical interface is reachable.

## 2. CVSS v4.0 score, vector, metric evidence, and calculator

**5.2 CVSS-B** — `CVSS:4.0/AV:P/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:H/SC:N/SI:N/SA:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:P/AC:L/AT:N/PR:N/UI:N/VC:N/VI:H/VA:H/SC:N/SI:N/SA:N).

- `AV:P` scenario requires physical maintenance-port access; `AC:L` documented policy has no challenge; `AT:N` no race/on-path condition; `PR:N` no logical privilege; `UI:N` no other person after access.
- `VC:N` no read shown; `VI:H` policy permits full synthetic configuration replacement; `VA:H` configuration can stop the fictional controller service; `SC:N/SI:N/SA:N` no process or different system was demonstrated.

Firmware Owner assigned Base metrics from the documented synthetic scenario; H. Reviewer approved 2026-12-11. This is documentary scoring, not device verification. FIRST sources/calculator accessed 2026-12-11; official result: 5.2.

## 3. Weakness-based title

**Missing authentication (physical maintenance command accepted by documented policy)**

## 4. Application-specific description

The fictional maintenance dispatcher must authenticate a qualified maintainer and authorize the exact command before changing controller configuration. The supplied `hwo-a1` bytes and policy map route an unauthenticated maintenance frame to synthetic configuration replacement and service stop. No frame was sent and no device/process existed. The finding is limited to the reviewed image/policy correspondence; reachability, electrical behavior, process consequence, safety, and exploitability remain unverified.

## 5. Ordered reproduction or safe logging script

This is a non-executing evidence procedure and contains no wiring, command, or payload.

1. Verify authority, supplied image digest, synthetic data, inert parser, non-executable storage, and artifact/configuration correspondence; otherwise record `BLOCKED`.
2. Record image, parser version, policy map, signatures, custody, and redaction (`EV-HWO-1`–`2`).
3. Trace the documented authenticated maintenance case to the dispatcher and synthetic state decision (`EV-HWO-3`).
4. Trace the missing-identity representation without executing it (`EV-HWO-4`).
5. Compare parser output, branch, and policy state transition. An unauthenticated allow path is documentary `FAIL`; a fail-closed branch is `PASS`; uncertain correspondence is `INCONCLUSIVE`.
6. Preserve supplied originals and redacted derivations, quarantine active content, and emit one terminal result with the explicit no-device/no-process claim limit. Historical record: `FAIL`; no active retest is claimed.

## 6. Source-to-sink analysis, when applicable

`SRC-HWO-1` parses the supplied maintenance representation; `CFG-HWO-1` marks identity optional; `SRC-HWO-2` dispatches configuration replacement/service stop. `MAN-HWO-1` binds those bytes to image `hwo-a1`. Hardware decoding, boot selection, actual interface exposure, controller execution, actuator dispatch, and process effect were unavailable and are not inferred.

## 7. Application-specific remediation and secure configuration

- **Root control:** `REM-HWO-1` records authenticate-and-authorize-before-maintenance invariant, image, dispatcher, and no-process boundary.
- **Prevent:** Firmware Owner requires cryptographic maintainer identity, command authorization, freshness, and fail-closed verification before dispatch (`SRC-HWO-3`, documentary review `REV-HWO-1`).
- **Contain:** maintenance role and dispatcher are limited to synthetic staging configuration; process/actuator paths remain absent from this fixture (`CFG-HWO-2`).
- **Detect:** design record specifies redacted identity, command class, decision, firmware/config identity, sequence, and observer-health events (`OBS-HWO-2`); runtime evidence is `Unknown` pending qualified lab work owned by Qualified Lab Authority.
- **Respond:** old image `hwo-a1` is removed from the fictional release set and its synthetic registrations/keys are retired (`RETIRE-HWO-1`).
- **Compatibility:** supported service-tool/version, lockout, recovery, and hazard effects are `Unknown` pending authority-approved supplier/site review; owner and trigger are `COMP-HWO-1` and qualified lab entry.
- **Deploy:** signed successor image `hwo-b2` and release manifest are documented, but device activation/proof is `Unknown`; Firmware Owner owns release bytes and Qualified Lab Authority owns any activation evidence (`DEP-HWO-1`).
- **Verify:** inert source/config review and parser cases are `exercised-no-violation` in `RET-HWO-1`; powered-device, interface, recovery, and process retests are `blocked/not-run` because no authorization/fixture exists.
- **Residual risk:** every hardware, site, process, safety, calibration, interface, radio, and active-runtime question remains open in `COV-HWO-ALT`; no documentary closure waives it.

## 8. References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS sources](https://www.first.org/cvss/v4.0/specification-document) and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [Hardware/OT assessment](../../testing/hardware-ot/overview.md), [OT process safety](../../testing/hardware-ot/process-safety.md), and [defensive remediation](../../remediation/defensive-remediation.md).

## Attachments, lifecycle, retest, and closure

- **Attachments:** fictional inert `ATT-HWO-1` evidence, `ATT-HWO-2` release/retirement, `ATT-HWO-3` documentary retest; no active content, wiring, command, secret, or device data.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:30Z; H. Assessor under documentation authority; source/config allow path established; `EV-HWO-1`–`5`; image/policy only; unresolved active reachability/remediation; next triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:45Z; Finding Owner under triage policy; owner and documentary priority P2 accepted; same evidence/scope; unresolved correction/release review/retirement; next `REM-HWO-1`.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; Firmware Owner as Remediation Owner; successor bytes reviewed and `hwo-a1` retired from fictional release set; `REV-HWO-1`, `RETIRE-HWO-1`; documentary scope; unresolved inert retest and all active qualification; next Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Documentary Retest Owner; corrected source/config/parser paths fail closed; `RET-HWO-1`; `hwo-b2` bytes only; unresolved active/device/process evidence; next documentary closure.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under documentary closure policy; source/config correction, image retirement, inert regression, and limits accepted; `RET-HWO-1`, `RISK-HWO-1`; documentary image scope only; unresolved active work remains `blocked/not-run`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation` for inert source/config/parser cases; authenticated synthetic command reaches staging and missing/invalid identity denies. Active device/process retest is separately `blocked/not-run` and supports no claim.
- **Closure:** documentary closure only for reviewed `hwo-b2` bytes and retirement of `hwo-a1` from the fictional release set. Reopen on byte/config drift, old-image discovery, contradictory review, or any authorized active evidence; qualified lab/site approval remains mandatory before device or process claims.
