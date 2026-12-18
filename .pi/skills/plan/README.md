# Plan

`plan` is a source-defined, registered universal orchestration workflow. It is model-visible through native discovery and Penny's model-facing catalog; explicit `skill` invocation is routed through the sole executable playbook registry and its bound contract. Model visibility grants no authority to bypass host consequence boundaries.

```text
intake → orienting_strategy (Piper) → strategy_evidence_gate (host)
       → [typed gap only] gathering_strategy_evidence (Echo) → strategizing (Piper)
       → sealing_strategy (host) → verifying_strategy (Vera)
       → critiquing_strategy (Carren) → admitting_strategy (host) → complete
```

Reviewer evidence and analysis gaps use engine-owned routes back through Piper orientation and the explicit evidence gate; product gaps return to Piper strategy authorship. Every revised product is resealed and re-verified before Carren. Exhausted or stalled work terminates as `incomplete` with the exact typed reason and without resetting the state counter; cancellation is `cancelled`. Typed engine faults remain out-of-band `error` results and are not Plan flow states.

## Markdown handoff

Use the deterministic rendered view as the default Markdown handoff, not the author's
`strategy_report` alone. The handoff view shows the author's short orientation and the
structured strategy; a companion audit view holds traceability and provenance.
The terminal's `output_artifact_ref` still selects canonical JSON; there is no derived
Markdown companion artifact. Check terminal success before treating it as accepted;
rendering a sealed partial does not approve it or establish readiness.

Save the complete exact canonical product bytes to a caller-selected JSON file. From
`$PROJECT_ROOT`, after `bun run build:orchestration`, run:

```bash
bun run --cwd apps/orchestration render:markdown strategy "$PRODUCT_JSON"
# Optionally supply the exact Specification JSON for its display labels:
bun run --cwd apps/orchestration render:markdown strategy "$PRODUCT_JSON" "$SPECIFICATION_JSON"
# If the Strategy binds more than one artifact, name the Specification's exact artifact ID:
bun run --cwd apps/orchestration render:markdown strategy "$PRODUCT_JSON" "$SPECIFICATION_JSON" "$SPECIFICATION_ARTIFACT_ID"
# The companion audit view takes the same arguments:
bun run --cwd apps/orchestration render:markdown strategy-audit "$PRODUCT_JSON" "$SPECIFICATION_JSON"
```

The command writes complete Markdown to stdout; choose the output destination yourself.
Invalid arguments or noncanonical/invalid product JSON exit nonzero without Markdown.
A supplied Specification must match the Strategy source coverage. Artifact IDs come from run
identity, not product bytes, so the renderer uses the one Specification artifact the Strategy
binds unless you name it.
No artifact discovery, model call, receipt change or execution occurs.

Package consumers can import `renderStrategyMarkdown` and `renderStrategyAuditMarkdown` from
`@penny/orchestration/skill-contracts/render-markdown` and pass a validated canonical
`Strategy` and optional matching `Specification`. The pure renderers perform no I/O or mutation.
The handoff view shows the author's short orientation, then `SO` outcomes, `P` phases with
exit gates and dependencies, `SK` risks and `CT` contingencies; these are strategy-level
structures, not executor tasks. Canonical arrays are sorted by content-derived ID, so the
renderer orders phases by dependency and outcomes, risks and contingencies by first mention.
Following spec-driven development, the Specification is the single source of truth for what is built: each phase cites the Specification items it implements through `addresses_source_item_ids`, shown by their handoff labels, and states only what the strategy adds (order, approach, gates). The audit view holds Specification
traceability, request coverage, provenance and the canonical-ID appendix. A Strategy
report's leading H1 becomes the document title.
The author’s Overview is preserved Markdown, not sanitized HTML; any viewer
converting Markdown to HTML must sanitize that conversion. Structured data fields are
escaped and locators are displayed as text, not fetched or activated.

## Writing a good request

- Put run-only rules in `request.run_constraints`, not the goal or product constraints. They govern this run and never become product requirements, constraints, non-goals, or outcomes.
- Use `request.hard_constraints` for product obligations. Hard constraints and prior decisions' binding effects stay verbatim-protected even if they sound like run conduct; a possible misclassification is flagged as a nonblocking question rather than silently reinterpreted.
- Declare `request.handoff`: name the `consumer`, choose `fitness_target` (`implementation_ready`, `planning_input`, `decision_support`, or `exploratory`), and state `clarification_tolerance`. Choose the target the consumer actually needs; a useful blocked or exploratory assessment need not be implementation-ready.
- List desired outcomes at the outcome level you care about. Do not rely on their count to shape the plan's phases or sequence.
- Supply candidate facts as provisional, attributed facts with their qualifications (for example a candidate version and its source), not as "defer to verification" instructions that hide the starting point. Distinguish proposals from binding choices.

## Structured strategy and Specification coverage

The host copies the Plan request's handoff unchanged. Plan may narrow the Specification's
target but must explicitly state any widening in its request. Reviews judge that target,
not universal implementation readiness. Outcomes may outnumber desired outcomes (up to
the existing 24-outcome bound): each links at least one desired outcome, and a ready
strategy covers every desired outcome at least once. Blocked outcomes are linked or
listed as blocked, never both.

A ready strategy has phases covering every outcome, with acyclic dependencies,
observable exit gates and risk retirement. Risks identify affected outcomes;
contingencies pair triggers with responses and linked risks. Blocked strategies may
phase unblocked outcomes; not-applicable strategies have no such structure. These are
not executor tasks, assignees, file-level steps or durations.

The exact Specification source index includes design decisions and references.
`caller_selected` decisions require coverage; proposed/open decisions and references are
optional, with honest dispositions when covered. Plan does not silently change statuses
or treat `source_reported` as verified. Define currently refuses `admitted_evidence`
decisions with a typed diagnostic; positive admitted decision support remains deferred.
For `ready` and `blocked`, run constraints have complete conduct request coverage,
never product outcomes. For `not_applicable`, all `request_coverage` arrays are empty,
including run-constraint coverage; conduct rules still bind the run.
See [the contract reference](resources/reference.md#exact-specification-source-index).
Provider-free checks do not establish live-model compliance or measured handoff quality.

## Frozen boundaries

New starts accept only the closed `PlanInvocation` wrapper shown in the generated invocation: `{schema_version:2, request:<PlanRequestConstraints>, specification_assurance:"reviewed_definition"|"semantic_only"}`. Strict review requires a completed, trace-bound Define producer and refuses before Plan run creation if its exact graph cannot be verified. Unwrapped constraints and omitted assurance are rejected. With no Specification input the durable assurance is `not_applicable`, regardless of the requested policy. Assurance is a separate provenance claim, not a replacement for Specification or any other Plan input. Unknown fields and versions refuse.

- Piper first produces a distinct orientation; the host validates and persists the typed evidence admission; only Echo may acquire narrowly targeted read-only local/web evidence for the exact admitted gap when caller constraints permit; Piper then authors the complete replacement strategy draft. Echo records source locators and reports unresolved evidence honestly. Vera verifies validity. Carren alone approves quality. The host seals, mints receipts/envelopes, and performs final completion admission.
- `gathering_strategy_evidence` uses the registered `ECHO_WORKFLOW_TOOLS` subset of Echo’s catalog YAML tools. Other Plan worker phases omit `allowed_tools` and inherit the assigned agent’s YAML tool list, subject to caller and phase boundaries. `artifact_read` is mandatory for exact workflow predecessors and no other channel may substitute for missing refs. Other YAML tools are usable only when materially relevant and allowed by caller/task and phase consequence boundaries. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. This is not OS/process sandboxing and does not isolate provider extension code.
- The exact optional composition surface is 0–1 each canonical `Specification`, `GroundedSynthesis`, `Decision`, and `EvidenceContext`; Plan accepts no caller-composed prior Strategy port.
- Exact-byte composition rejects envelope-for-core, wrong kind/version, stale or substituted refs, ambiguous bindings, corrupt or incompatible semantic products, and missing validators before run creation.
- `Strategy` is the active canonical product. With Specification, it preserves mandatory requirements, acceptance conditions, hard constraints, non-goals, binding standards, assumptions, risks, and profile semantics; every required source item has one explicit disposition and every strategy outcome traces backward to source items or a derived-need rationale. Without Specification, source-item traceability is empty and standalone Plan validity remains unchanged. Retired strategy formats are not admitted.
- Host-derived validity and quality receipts bind the exact latest product and admitted upstream graph, including the evidence-admission artifact. Quality depends on validity; exact one-to-one worker execution evidence is reconstructed, and stale or duplicate evidence cannot complete a revised product.
- `complete/met:true` requires Carren APPROVE over the current Vera-passed product. Valid `ready`, `blocked`, and `not_applicable` planning assessments may complete. `blocked` is assessment completion, not execution readiness. Missing exact material is `incomplete` with a typed reason; it creates no internal clarification state.
- No Decide dependency, Tabitha, executor task decomposition, task graph, action, approval, mutation, execution state, false sandbox claim, native registration, promotion, or enablement authority exists. Targeted Echo evidence retrieval is read-only and never expands that consequence boundary.

Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. The host persists an exact `SealDiagnostic` for every rejected draft, including a final rejection on actual policy exhaustion. Only same-run feedback after the last checkpoint-selected sealed product enters the next corrective author invocation. A reviewer-driven replacement starts a new epoch; its product must again pass Vera then Carren with fresh receipts. When `incomplete_reason` is `seal_repair_exhausted` and the host selects a current seal diagnostic, `seal_diagnostics` names that diagnostic and the rejected draft separately from semantic `repair_diagnostics`. On that path, `output_artifact_ref` points to the rejected draft. Other negative paths can return a best partial, including a sealed Strategy that did not earn completion. Historical seal-feedback artifacts remain readable but never grant new corrections.

## Review and repair

Vera FAIL and Carren NEEDS_REVISION expose only one closed `gap_kind` with its owner, never a target state. Carren cannot approve a major or critical finding. Each review task has one `PLAN_REVIEW_SOURCES:` line with a JSON array of `{source_slot, artifact_id}` pairs for current citable native sources only. For a blocking finding (major or critical for Carren), copy the canonical slot, such as `latest-strategy`, read its exact artifact, and supply exactly one anchor: a verbatim substring that occurs once in its stored UTF-8 text, or `locator:{kind:"json_pointer",pointer:"/phases"}` resolving to an existing location in that exact application/json artifact. Non-JSON sources cannot use locators. Explain the material impact. Do not search other slots for a match. Prior reviews, nonbinding context, and host evidence are not citable. See [review source mapping](resources/reference.md#review-source-mapping-and-blockers) for compatibility and recovery rules.

Unsupported rejection ends `incomplete` with `incomplete_reason: "review_blocker_unsubstantiated"` and a safe `review_blocker_reason`, without author repair or approval. Product repair returns to Piper strategy authorship, then host sealing and Vera. Analysis or evidence repair returns to Piper orientation; only Piper's newly accepted typed gap may reopen bounded Echo, which then hands directly to strategy authorship.

Vera may instead return `UNVERIFIABLE/verification_incomplete/none` with nonempty findings and evidence limitations. This terminates durably as `incomplete`, retaining the partial Strategy and review report; it dispatches neither author repair nor Carren and mints no positive validity receipt or completion admission. A valid blocked strategy remains a distinct, reviewable product disposition.

Both review phases use `preserve_source_summary_v1`: the existing complete SUMMARY is the structured source judgment. Routing-only correction must preserve every field, ordered array, and confidence; missing or invalid original judgment cannot acquire PASS or APPROVE. No second review-core wire is required.

Before Vera, native host validators recheck exact bytes, schema, coverage and lineage. Only successful checks produce the canonical inline `HOST_MECHANICAL_CHECKS` statement in the verifier task; the signed task hash binds its exact product/source refs. Plan binds the raw draft digest and rechecks specification source coverage, source index and assurance when applicable. Recovery requires exactly one complete matching evidence line in the frozen task, even when contextual instructions follow it; duplicate, missing or altered evidence refuses without rewriting the task. Host failure terminates incomplete rather than asking an author to repair host evidence. These checks prove neither semantic correctness nor absence of effects. Integrity/envelope artifacts are post-review, not author deliverables.

`exact_fingerprint_v1` compares a cited blocker (closed check, defect type, source slot and exact excerpt or JSON pointer with its resolved-value digest) together with the parsed strategy and current admitted analysis/evidence. Rewording the reviewer’s explanation, changing artifact IDs, or repackaging Vera’s PASS cannot buy another repair. Carren still requires the exact latest validity receipt. After a repair, a repeated measurement—including A/B/A across recovery—ends as `repair_stalled`, retaining the latest partial and feedback. Changed blocker or upstream content may permit repair; a changed fingerprint is not proof of progress. An unavailable measurement is not a stall. The comparison does not infer equivalence between rewritten upstream reports or differently cited blockers.

## Flow diagram

`resources/flow.html` is the strict-JSON visual mirror of `PLAN_FLOW`.
Validate it with `tests/plan-flow.test.ts`, the shared drift test, and
`bun .pi/extensions/browser/scripts/validate-flow-html.ts --skill plan`.
The diagram documents omitted uniform incomplete/cancelled seams and preserves
the no-approval/no-execution boundary.
