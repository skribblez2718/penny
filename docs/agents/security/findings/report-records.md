# Report supporting records

Keep administrative and audit detail in an appendix or linked engagement/finding records, not a front-loaded report section. Put scope and material confidence limits in the executive summary; affected context in Application Issue; owners and priorities in Remediation. Preserve the following records without duplicating them in every section. Keep consequential unknowns explicit.

- **Report identity:** report ID, **report title**, revision, author/reviewer, creation date, handling classification, intended audience, and superseded revision. The report title names the engagement or assessment and may contain several findings; it is not a finding title.
- **Engagement authority:** sponsor and authorization reference; in-scope targets, identities, data, actions, destinations, time window, effect classes, limits, exclusions, stop conditions, and recovery owner.
- **Environment and coverage:** application/service, environment, route, artifact/build/configuration versions, assessment dates, methods used, operations and variants exercised, blocked/not-run areas, and discovery limits. Link the [coverage ledger](../assurance/coverage/coverage-and-freshness.md).
- **Finding identity:** stable ID, canonical **weakness-based finding title** from its heading, evidence state, status, first/last observed dates, affected assets/routes/versions, root-cause group, duplicates, dependencies, and related findings. The evidence state must be one exact canonical token owned by [Security verification](../assurance/security-verification.md#evidence-states-and-reporting); lifecycle values such as `confirmed` belong only in status. A multi-finding report repeats this identity per finding without changing the report title.
- **Disposition:** technical owner, remediation owner, target date or policy basis, prioritization decision, exception authority/rationale/expiry, and current residual risk.
- **Evidence custody:** evidence references, acquisition times, observer identities, hashes where useful, redactions, retention/access limits, and the separate production-safe PoC record.

## Status and lifecycle around the body

Use a controlled status vocabulary such as `candidate`, `confirmed`, `assigned`, `remediation in progress`, `ready for retest`, `exception`, `closed`, or `reopened`. Record who changed status, when, why, and on what evidence.

After the body, maintain an append-only disposition history containing triage decisions, root-cause/duplicate changes, ownership and target-date changes, exception approvals/expiry, remediation revisions, deployment evidence, retest attempts, revocation or cleanup actions, residual-risk acceptance, closure authority/evidence, reassessment triggers, and reopen events. Follow the [secure lifecycle](../governance/secure-lifecycle.md).

A finding can be closed only when the authorized closer has the required deployed-route evidence, successful discriminating retest, benign-regression evidence, required retirement of exposed authority/state, and explicit residual-risk disposition. Preserve inconclusive or blocked retests as such.

## Pending items

Keep lead/weakness/gadget records and incomplete chains in a visible pending appendix, separate from confirmed findings and severity counts. Apply [classification and proof](../testing/method/classification-and-proof.md). Record **Needs human testing** when sufficient safe proof is unavailable: current classification and claim limit, exact missing evidence, why safe methods are insufficient, smallest next discriminating check, required authority/fixture/observer, responsible reviewer role, and review trigger. This disposition is not a confirmed vulnerability, a false-positive verdict, an evidence-state token, or permission to escalate. An independently confirmed narrow violation can coexist with an unproved extension.
