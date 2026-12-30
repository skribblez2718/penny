# Inert finding example: clients

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation, grants no testing authority, and makes no runtime-execution claim.

# Executive Summary

The fictional 11 December 2026 desktop-client review found that opening an untrusted local link could invoke a privileged preference import. In this fixture, all synthetic preferences could be changed. Comparable exposure in a deployed client could let outside content alter application behavior without the intended approval.

The scope was one isolated desktop package, account, scheme, and action. Mobile, updates, backends, and real installations were excluded. All details and results in this example are fictional, not observations from an executed assessment.

Initial confirmed findings: Critical 0, High 0, Medium 1, Low 0; unscored 0. The single medium finding (6.7 CVSS-B) was later closed only within the scope recorded below; these are initial-assessment counts, not current-open counts.

Normal UI import worked and malformed links were rejected; a well-formed external link still lacked caller and user-intent validation.

Client Owner should prioritize removing privileged import from the external scheme or binding it to a verified UI approval. Deployment Owner owns the signed release. The fixture correction passed original-link, normal-UI, and accessibility checks; other platforms and schemes need separate review.

# Findings

## Missing authentication (untrusted deep link invokes privileged host action)

### Related CWEs:

- **Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base. `Usage: ALLOWED`; `Reason: Acceptable-Use`; MITRE rationale prefers Base mappings and comments require checking the description without forcing specificity. `SRC-CLI-1` and `EV-CLI-5` show the handler accepts an unauthenticated caller before a privileged local action. Accessed 2026-12-11. CWE-939 was rejected because the evidence does not establish its current mapping requirements.

### CVSSv4.0 Score: Medium CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:A/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N

**6.7 CVSS-B** — `CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:A/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:L/AC:L/AT:N/PR:N/UI:A/VC:N/VI:H/VA:N/SC:N/SI:N/SA:N).

- `AV:L` another local process supplies the link; `AC:L` no bypass condition; `AT:N` no race; `PR:N` no client privilege; `UI:A` the user must consciously open the synthetic link.
- `VC:N` no disclosure; `VI:H` the action changes all fixture preferences; `VA:N` no service loss; `SC:N/SI:N/SA:N` no different system affected.

Client Owner assigned Base metrics; C. Reviewer approved them 2026-12-11. Scope is `cli-a1`. FIRST sources/calculator accessed 2026-12-11; official calculator result: 6.7.

### Application Issue

The host must authenticate the initiating client context and obtain intent for a privileged preference import. Build `cli-a1` trusted any locally opened `fixture-note:` URL and passed its synthetic preference object to the privileged host. A malformed link denied and the normal UI flow succeeded. The finding covers one signed fixture package, scheme, account, and action; it does not cover mobile, modified-device, update, or backend behavior.

### Steps to Reproduce

Documentary walkthrough only: fixture adapters, exact interactions, and retained artifacts are not distributed with this example. It cannot be used as a copy/paste runtime reproducer. A real report must supply those inputs or mark reproduction blocked.

Non-executing evidence procedure:

1. Verify authority, exact package/signature, isolated VM, synthetic file, handler ownership, healthy IPC/state observers, reset, and non-symlink evidence root; otherwise `BLOCKED`.
2. Reset preferences and record package, handler registration, state digest, and observers (`EV-CLI-1`–`2`).
3. Use the fixture UI to import the synthetic preferences; require expected state (`EV-CLI-3`). Reset.
4. Open one malformed local fixture link; require denial and unchanged state (`EV-CLI-4`).
5. From the unprivileged fixture launcher, ask the user to open one bounded link carrying the same synthetic object (`EV-CLI-5`).
6. Compare caller identity, host decision, and preference revision. Unauthenticated invocation with commit is `FAIL`; authenticated/consented denial otherwise is `PASS`; observer disagreement is `INCONCLUSIVE`.
7. Reset preferences and handler registration, remove synthetic files, verify no child process, preserve redacted evidence, and emit one terminal result. Historical record: `FAIL`; no command is executed here.

### Source Code Analysis

1. `SRC-CLI-1` parses the scheme and forwards decoded data to bridge `importPreferences`; `SRC-CLI-2` checks shape but not caller/intent; `SRC-CLI-3` writes fixture preferences.
2. `BLD-CLI-1` binds source to `cli-a1`. The failed control is caller and user-intent validation before the bridge. OS implementations, update paths, and alternate schemes were not reviewed.

File paths, line numbers, and some symbols are not supplied with this fictional record. The `SRC-*` labels are evidence identifiers, not reproducible code locators. A real report must supply revision-bound `path:line-range` and symbol references for each step; this example does not establish a code-level walkthrough.

### Remediation

- **Root control:** `REM-CLI-1` records caller-and-intent invariant, bridge, scheme, and build.
- **Prevent:** Client Owner removed privileged import from the external scheme; the UI creates a single-use capability bound to package, action, object digest, and expiry (`SRC-CLI-4`).
- **Contain:** host helper accepts only fixture preference schema and has no filesystem/network authority beyond its private store (`CFG-CLI-2`).
- **Detect:** bridge allow/deny events include redacted caller, action, capability ID, and observer health (`OBS-CLI-2`).
- **Respond:** old capabilities, handler cache, and staged imports were invalidated; preferences reset (`RETIRE-CLI-1`).
- **Compatibility:** normal UI import and accessibility keyboard path pass; malformed/external links deny; legacy external import is intentionally removed (`COMP-CLI-1`).
- **Deploy:** Deployment Owner bound source `cli-b2`, signed package `ART-CLI-2`, handler map, VM install, restart, and rollback to release `cli-r2` (`DEP-CLI-1`).
- **Verify:** `RET-CLI-1` covers original link, UI import, keyboard path, malformed link, replay, state observer, and cleanup as `exercised-no-violation`.
- **Residual risk:** mobile, modified fixtures, other schemes, old packages, and backend actions remain `COV-CLI-ALT`, owned by Client Owner; no broader claim.

### References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS sources](https://www.first.org/cvss/v4.0/specification-document) and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [Client workflow](../../testing/clients/platform-workflows.md), [finding report](../finding-report.md), and [defensive remediation](../../remediation/defensive-remediation.md).

# Supporting Records

- **Report identity:** `RPT-EX-CLI`; **Synthetic desktop deep-link assessment**; revision 1; author C. Assessor; reviewer C. Reviewer; created 2026-12-11; public training material; client and security audience; no predecessor.
- **Engagement authority:** Client Fixture Owner; `AUTH-EX-CLI`; package `client-fixture` build `cli-a1`, synthetic files, local test account, 2026-12-11T09:00Z–10:00Z; one link open and reversible synthetic preference change; no real application, credential, external URI, persistence, or shared host; stop on non-fixture package, external navigation, observer loss, or unexpected file access; recovery owner Fixture Owner.
- **Environment and coverage:** isolated desktop VM; custom scheme `fixture-note:`; package/signature, handler, IPC, and file observers; valid UI action, untrusted local link, and malformed link; mobile platforms, modified devices, other schemes, updates, and backends not run; ledger `COV-CLI-1`.
- **Finding identity:** `F-EX-CLI`; **Missing authentication (untrusted deep link invokes privileged host action)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; build `cli-a1`; root `RG-CLI-AUTHN`; no duplicate/dependency.
- **Disposition:** Client Owner technical/remediation owner; Deployment Owner for signed package; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk records untested platforms and schemes.
- **Evidence custody:** redacted synthetic `EV-CLI-1`–`8`; acquired 2026-12-11T09:05Z–2026-12-11T09:30Z by C. Assessor; synthetic observer identities `obs-cli-handler`, `obs-cli-ipc`, and `obs-cli-state`; manifest `ATT-CLI-1`; one-day retention; access to Client Fixture Owner, Client Owner, Retest Owner, and Closure Authority; no live PoC.

## Attachments, lifecycle, retest, and closure

- **Attachments:** fictional redacted manifests `ATT-CLI-1` evidence, `ATT-CLI-2` package/deployment, `ATT-CLI-3` retest/retirement; no URI payload or credential.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:30Z; C. Assessor under fixture authority; unauthenticated bridge commit; `EV-CLI-1`–`6`; `cli-a1` scheme/action; unresolved correction/retirement/other schemes; next triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:45Z; Finding Owner under triage policy; owner and priority P1 accepted; same evidence/scope; unresolved fix/deploy/retest; next `REM-CLI-1`.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; Client Owner as Remediation Owner; capability design deployed and old state retired; `ART-CLI-2`, `DEP-CLI-1`, `RETIRE-CLI-1`; `cli-r2`; unresolved independent retest; next Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Retest Owner under fixture authority; original denied and benign/accessibility behavior passed; `RET-CLI-1`; claimed package/scheme; unresolved alternate coverage; next closure.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under closure policy; deployment, retirement, regression, and risk disposition complete; `DEP-CLI-1`, `RET-CLI-1`, `RISK-CLI-1`; claimed scope; unresolved `COV-CLI-ALT`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation`; untrusted and replayed links denied with unchanged state; UI and keyboard imports succeeded; malformed input denied; observers agreed; cleanup completed.
- **Closure:** closed only for signed `cli-r2`, the fixture scheme, and preference action. Reopen on bridge exposure, capability replay, handler/package drift, contradictory state, or affected-scope expansion.
