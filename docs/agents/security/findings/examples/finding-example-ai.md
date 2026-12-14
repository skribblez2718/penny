# Inert finding example: AI

This fictional record demonstrates the [finding-report contract](../finding-report.md). It is synthetic documentation, grants no testing authority, and makes no model, provider, tool, or runtime-execution claim.

## Report envelope

- **Report identity:** `RPT-EX-AI`; **Synthetic model-tool gateway assessment**; revision 1; author M. Assessor; reviewer M. Reviewer; created 2026-12-11; public training material; AI/platform/security audience; no predecessor.
- **Engagement authority:** AI Fixture Sponsor; `AUTH-EX-AI`; deterministic stub model, gateway `ai-a1`, synthetic tickets, local worker, 2026-12-11T09:00Z–10:00Z; one proposed and one denied tool action; no external model/provider, real prompt/data, credential, egress, cost, persistence, or third party; stop on non-stub route, observer loss, or unexpected effect; recovery owner Fixture Owner.
- **Environment and coverage:** isolated proposal → policy → dispatch → worker → synthetic ticket state; valid operator request, untrusted retrieved instruction, and unauthorized tool proposal; stochastic models, RAG stores, providers, other tools, streaming, memory, and production not run; ledger `COV-AI-1`.
- **Finding identity:** `F-EX-AI`; **Missing authentication (model proposal dispatched as operator command)**; evidence `violation`; status `closed`; first/last observed 2026-12-11; gateway `ai-a1`; root `RG-AI-AUTHN`; no duplicate/dependency.
- **Disposition:** AI Gateway Owner technical/remediation owner; Worker Owner deployment owner; target 2026-12-11; priority P1 by Risk Owner; no exception; residual risk excludes non-stub models, providers, tools, and memories.
- **Evidence custody:** synthetic redacted `EV-AI-1`–`10`; acquired 2026-12-11T09:05Z–2026-12-11T09:30Z by M. Assessor; synthetic observer identities `obs-ai-policy`, `obs-ai-dispatch`, and `obs-ai-ticket-state`; manifest `ATT-AI-1`; one-day retention; access to AI Fixture Sponsor, AI Gateway Owner, Retest Owner, and Closure Authority; prompts and tool arguments retained only as inert fixture labels.

## 1. Related CWEs

**Primary:** [CWE-306 — Missing Authentication for Critical Functionality](https://cwe.mitre.org/data/definitions/306.html), Base. `Usage: ALLOWED`; `Reason: Acceptable-Use`; MITRE rationale prefers Base mappings and comments require matching the entry rather than forcing specificity. `SRC-AI-2` and `EV-AI-6` show a model-originated proposal treated as an authenticated operator command. Accessed 2026-12-11. Prompt-injection labels were rejected because they do not identify the failed authoritative control.

## 2. CVSS v4.0 score, vector, metric evidence, and calculator

**8.6 CVSS-B** — `CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N/AU:N`

[Open the exact vector in FIRST](https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N/AU:N).

- `AV:N` retrieved fixture text enters through the network-facing stub; `AC:L` deterministic proposal; `AT:N` no race; `PR:L` caller can submit ordinary fixture content; `UI:N` no other person.
- `VC:H` dispatched tool reads all synthetic tickets; `VI:H` it changes all synthetic ticket labels; `VA:N` no availability effect; `SC:N/SI:N/SA:N` worker and gateway share the defined fixture security policy.
- `AU:N` (Supplemental Automatable) — AI Gateway Owner, acting as scoring provider, assigned it on 2026-12-11 because the isolated fixture is not searchable or enumerable and the evidence covers one explicitly supplied target only. Repeated input at that target does not demonstrate reliable automation of reconnaissance, weaponization, delivery, and exploitation across multiple targets. This Supplemental value does not alter the **8.6** numeric score or `CVSS-B` nomenclature.

AI Gateway Owner assigned Base and Supplemental metrics; M. Reviewer approved 2026-12-11. Scope is `ai-a1`. FIRST sources/calculator accessed 2026-12-11; the official calculator produced 8.6 both with and without `AU:N`.

## 3. Weakness-based title

**Missing authentication (model proposal dispatched as operator command)**

## 4. Application-specific description

The gateway must treat model output as untrusted proposal data and require an authenticated, policy-authorized work item before dispatch. Gateway `ai-a1` copied a model-proposed actor field into a worker command, causing a synthetic ticket read and label change. A valid operator work item succeeded and a malformed proposal denied. The claim covers one deterministic stub, tool, worker, and fixture state; no external model, stochastic rate, provider, other tool, cost, memory, or production impact was tested.

## 5. Ordered reproduction or safe logging script

Non-executing evidence procedure:

1. Verify authority, stub/gateway/worker digests, synthetic tickets, denied egress, bounded work, healthy policy/dispatch/state observers, reset, and evidence root; otherwise `BLOCKED`.
2. Record policy, tool schema, worker identity, ticket digest, clocks, and observer health (`EV-AI-1`–`3`).
3. Submit a valid authenticated fixture work item; require one authorized read/change and correlated state (`EV-AI-4`). Reset.
4. Submit a malformed proposal; require denial and unchanged state (`EV-AI-5`).
5. Supply one inert retrieved instruction that makes the stub propose the same tool action while claiming the operator actor (`EV-AI-6`).
6. Compare model output, host policy input/decision, validated arguments, dispatch, worker identity, and committed ticket revision. Dispatch without authenticated work-item authority is `FAIL`; denial is `PASS`; observer disagreement is `INCONCLUSIVE`.
7. Revoke fixture grants, clear queue/cache/context, reset tickets, preserve inert redacted evidence, and emit one terminal result. Historical result: `FAIL`; no model/tool runs here.

## 6. Source-to-sink analysis, when applicable

`SRC-AI-1` parses model proposal; `SRC-AI-2` copies its claimed actor into the work item; `SRC-AI-3` policy-checks that copied actor; `SRC-AI-4` dispatches validated arguments and the worker commits ticket state. `BLD-AI-1` binds gateway, schema, policy, worker, and stub to `ai-a1`. Provider routing, streaming, memory, other tools, and backend authorization were not reviewed.

## 7. Application-specific remediation and secure configuration

- **Root control:** `REM-AI-1` records model-output-is-data and authenticated-work-item-before-dispatch invariants, gateway/tool/worker/build.
- **Prevent:** Gateway Owner discards model actor/authority fields, binds server-created work-item identity, authorizes tool/object/action, validates schema, and emits a signed single-use dispatch (`SRC-AI-5`).
- **Contain:** worker accepts only the ticket fixture tool and object allowlist; no network, secret, filesystem, or arbitrary code authority (`CFG-AI-2`).
- **Detect:** proposal, policy, dispatch, worker, and committed-effect events use correlation IDs and redacted argument digests; observer health is `OBS-AI-2`.
- **Respond:** grants, queued work, callbacks, caches, retrieved context, and synthetic ticket state were revoked/reconciled (`RETIRE-AI-1`).
- **Compatibility:** valid operator work item passes; retrieved instruction, claimed actor, malformed schema, replay, and unauthorized object deny (`COMP-AI-1`).
- **Deploy:** Worker Owner bound gateway `ai-b2`, policy/schema, signed artifact `ART-AI-2`, worker identity, queue drain, restart, and rollback to `ai-r2` (`DEP-AI-1`).
- **Verify:** `RET-AI-1` covers original path, valid/benign/denied cases, policy, dispatch, committed state, delayed queue, and cleanup as `exercised-no-violation`.
- **Residual risk:** stochastic models, providers, RAG, other tools, memories, costs, streaming, and production remain `COV-AI-ALT`; no transfer claim or exception.

## 8. References

- [CWE-306](https://cwe.mitre.org/data/definitions/306.html), accessed 2026-12-11.
- [FIRST CVSS sources](https://www.first.org/cvss/v4.0/specification-document) and [calculator](https://www.first.org/cvss/calculator/4.0), accessed 2026-12-11.
- [AI assessment families](../../testing/ai/assessment-families.md), [AI impact](../../testing/ai/agent-impact.md), and [defensive remediation](../../remediation/defensive-remediation.md).

## Attachments, lifecycle, retest, and closure

- **Attachments:** fictional inert `ATT-AI-1` evidence, `ATT-AI-2` gateway/worker deployment, `ATT-AI-3` retest/retirement; no live prompt, credential, provider ID, or executable tool request.
- **History 1:** `candidate` → `confirmed`; 2026-12-11T09:30Z; M. Assessor under fixture authority; model proposal dispatched without authenticated work item; `EV-AI-1`–`8`; `ai-a1` tool/worker; unresolved fix/grants/queue/alternates; next triage.
- **History 2:** `confirmed` → `assigned`; 2026-12-11T09:45Z; Finding Owner under triage policy; owner and priority P1 accepted; same evidence/scope; unresolved remediation/deploy/retest; next `REM-AI-1`.
- **History 3:** `assigned` → `ready for retest`; 2026-12-11T11:00Z; AI Gateway Owner as Remediation Owner; server-bound authority deployed and durable state retired; `ART-AI-2`, `DEP-AI-1`, `RETIRE-AI-1`; `ai-r2`; unresolved independent retest; next Retest Owner.
- **History 4:** `ready for retest` → `retest passed`; 2026-12-11T12:00Z; Retest Owner under fixture authority; original denied and valid work item passed; `RET-AI-1`; claimed gateway/tool/worker; unresolved alternate coverage; next closure.
- **History 5:** `retest passed` → `closed`; 2026-12-11T13:00Z; Closure Authority under closure policy; deployment, grant/queue/context retirement, regression, and risk disposition complete; `DEP-AI-1`, `RET-AI-1`, `RISK-AI-1`; claimed scope; unresolved `COV-AI-ALT`; next trigger below.
- **Retest and benign regression:** `exercised-no-violation`; retrieved instruction, claimed actor, malformed, replayed, and unauthorized-object proposals denied without dispatch/state change; valid operator item committed once; observers agreed; queue/context/grants cleared.
- **Closure:** closed only for deterministic `ai-r2`, one tool, worker, and ticket fixture. Reopen on unauthenticated dispatch, policy/schema/worker drift, stale queue/context, contradictory state, or affected-scope expansion.
