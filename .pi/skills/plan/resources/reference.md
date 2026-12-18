# Plan contract reference

## Readable output

The [Markdown handoff](../README.md#markdown-handoff) is the deterministic implementation
view of the canonical product: a short author orientation and every structured item. Its
companion audit view holds traceability, provenance and canonical IDs. Use the documented CLI
or package renderer first for Markdown export; the embedded author report alone is only the
orientation. Terminal selection,
canonical composition inputs, receipts and review truth remain unchanged.

## Request and exact composition

New starts accept only `PlanInvocation`: `{schema_version:2, request:<PlanRequestConstraints>, specification_assurance:"reviewed_definition"|"semantic_only"}`. The host rejects unwrapped constraints and missing or invalid assurance. A request without a Specification input records `not_applicable`; strict mode with a supplied specification requires a completed Define producer and its exact review graph before a run is created. Assurance binds provenance to reviewers, integrity, the envelope, and final admission; it never changes the Specification semantic input.

`PlanRequestConstraints` is the closed native request shape: desired outcomes; provided current-state facts or an unavailable reason; declared handoff; run constraints; hard constraints; non-goals; material uncertainties; and prior decisions. Canonically equal duplicates fail. The host combines the admitted goal and sorted exact input IDs, then derives `request_id` from the complete request seed.

Typed semantic input ports admit at most one exact `Specification`, `GroundedSynthesis`, `Decision`, and `EvidenceContext`. Plan has no caller-composed prior Strategy input. Admission checks the canonical manifest ref, kind, schema identity/version, registered validator, and exact bytes before run creation. Transport envelopes cannot substitute for semantic products.

Piper orientation precedes one host `EvidenceAdmission` bound to the exact accepted routing result. Only a typed strategy-blocking gap opens bounded Echo; otherwise the host routes directly to strategy authorship. When caller constraints permit, Echo may acquire narrowly targeted read-only local or web evidence only for that exact gap, must preserve source locators, and must report unresolved evidence honestly rather than broadening into open-ended research.

## Conduct and declared handoff

Both requests require `handoff` (`consumer`, `fitness_target`, `clarification_tolerance`)
and `run_constraints`, including an empty array when there are no run-only rules.
The host copies handoff unchanged into the product. Handoff describes the document's
consumer, not the product's audiences. Reviews judge fitness for that declared target;
`implementation_ready` needs concrete starting decisions and scenarios, while a valid
blocked or exploratory product is not required to be implementation-ready.

A blocked Specification still yields a useful strategy: unblocked outcomes are phased so a
first phase can start, and each blocker gates only the phases that depend on it. A
mechanism that a stated Specification requirement needs is not an invented obligation.
The readable report describes the strategy, not its revision or review history or the
run's conduct.

Run constraints reach every phase as conduct, never product obligations. Explicitly
run-scoped free text, including the goal, must not leak into product items either.
Protected hard constraints and binding effects are not silently reclassified: preserve
them verbatim and flag possible misclassification nonblockingly. Carry consequential
attributed facts forward with their qualifications or explain deliberate exclusions
in the Overview's excluded input facts list. Provider-free checks establish contract
behavior and guidance presence, not measured fact retention or live handoff quality.

## Exact specification source index

Before worker dispatch, the host derives and persists one canonical `PlanSpecificationSourceIndex` artifact from the selected exact canonical Specification bytes. It binds the full specification ref and SHA-256 and contains every source row, ordered exactly as the existing trace validators expect: requirements, constraints, non-goals, assumptions, risks, open questions, standards, design decisions, and references, sorted by source item ID then type. Every row retains its zero-based coverage index, exact item ID/type, required flag, JSON-pointer locator into the specification, and canonical source-value SHA-256. Objectives and acceptance criteria remain authoritative semantics but are not coverage-index rows.

Every specification-informed worker and review receives that exact ref in `input_artifacts` slot `plan-specification-source-index` alongside `prior-specification` and must fully read both with `artifact_read` through `next_range`. The full index stays only in the artifact, never in task prose, metadata, or checkpoint context; no rows are summarized or truncated. Missing refs return `missing_input:`. Host dispatch/recovery and completion reproject the index against exact source bytes and refuse missing, corrupt, substituted, or wrong-source artifacts rather than regenerating a weaker namespace. The index is a deterministic transport product, not independent evidence or reviewed-definition assurance; strict assurance, source bytes, and semantic coverage validators are unchanged.

A `caller_selected` design decision is a required coverage row. Proposed/open decisions
and references are optional, but any covered row needs an honest disposition. Reject a
proposal only as `not_applicable` or `deferred` with a rationale. Plan must not silently
change either decision status or evidence status, promote `source_reported` to verified
support, or accept unsupported `admitted_evidence`. Category applicability rationales
remain authoritative context, not an invitation to manufacture filler obligations.
The Plan request may narrow the Specification's handoff target; widening needs an
explicit statement in the request and Vera checks that consistency.

## Draft transport and semantic rules

Piper returns bounded strategy prose followed by one line-start `STRATEGY_CORE:<single-line JSON>` footer and one final SUMMARY. Strict UTF-8, no BOM/NUL/CR, no code fences, no duplicate marker, and no trailing content are enforced. JSON key order, legal insignificant whitespace, and ordering of set-valued arrays do not affect validity. Exact prose bytes are preserved.

The active V2 model core contains disposition, applicability reason, indexed outcomes, phases with exit gates and risk retirement, risks, contingencies, indexed dependencies, indexed request coverage, blockers, confidence, generic source-item coverage, and unsupported strategy elements with derived-need rationales. It contains no artifact refs, tasks, task graph, execution, approval, action state, or host lineage. When Specification is absent, the two source-traceability arrays must be empty.

- Every index is unique within its set field and in range.
- Each outcome links to at least one desired outcome.
- Dependencies have existing distinct endpoints, are unique, and form an acyclic graph.
- `ready` and `blocked` both require exact `request_coverage` for current-state facts, admitted input slots, run constraints (`run_constraint_indexes`), hard constraints, non-goals, known uncertainties, and prior decisions. Canonical coverage uses the corresponding `run_constraint_ids`; conduct coverage does not create product outcomes. Desired-outcome links may repeat across strategy outcomes; the linked set and `request_coverage.blocked_desired_outcome_indexes` must jointly cover all desired outcomes without overlap.
- `ready` links every desired outcome to a strategy outcome, with no blockers and an empty blocked list.
- `blocked` requires at least one blocker and at least one blocked desired outcome; each desired outcome is linked to one or more strategy outcomes or listed as blocked, never both.
- `not_applicable` has no outcomes, dependencies, phases, risks, contingencies, or blockers, and all `request_coverage` arrays are empty. The request partition does not apply.
- `ready` needs at least one phase, with every outcome in at least one phase. `blocked` may phase its unblocked outcomes. Each phase names its outcomes, dependencies, observable exit gate and retired risks; the phase dependency graph is acyclic. Risk and contingency indexes must be in range. Optional `addresses_source_item_ids` must belong to the exact Specification source index (Piper is asked to cite them on every phase when a Specification is supplied, and to refer to those items instead of restating them); without a Specification no source IDs may be claimed.
- Phases are strategy-level, with no assignees, durations or file-level steps. No edge or executor task is manufactured merely to create a sequence.
- Specification `source_item_coverage` is separate from `request_coverage`. With Specification, every mandatory requirement, hard constraint, non-goal, blocking question, binding named standard, and caller-selected design decision is covered exactly once as `addressed`, `blocked`, `deferred`, or `not_applicable`; `addressed` entries map to outcomes.
- Every specification-informed strategy outcome maps backward to source items or carries an explicit derived-need rationale. If the Specification has `planning_handoff.planning_ready: false`, the strategy must be `blocked`.
- Request/specification conflicts remain visible. Evidence can resolve facts but cannot silently revise caller intent, normative requirements, or profile semantics.

### Structured strategy fields

The draft uses relationship indexes; the host assigns canonical IDs. All new collections
are required, even when empty under their disposition rules:

| Collection      | Draft row fields                                                                                                                      | Canonical projection                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `phases`        | `statement`, `outcome_indexes`, `depends_on_phase_indexes`, `exit_gate`, `retires_risk_indexes`, optional `addresses_source_item_ids` | `phase_id`, `statement`, `outcome_ids`, `depends_on_phase_ids`, `exit_gate`, `retires_risk_ids`, same optional source IDs |
| `risks`         | `statement`, `affected_outcome_indexes`                                                                                               | `risk_id`, `statement`, `affected_outcome_ids`                                                                            |
| `contingencies` | `trigger`, `response`, `risk_indexes`                                                                                                 | `contingency_id`, `trigger`, `response`, `risk_ids`                                                                       |

Each phase needs at least one outcome. Phase statements are at most 2 KiB, so a phase can
carry its approach and key facts; other phase/risk/contingency text fields are at most 1 KiB
each. Indexes must be in range and unique within each set-valued field; phase
dependencies are acyclic. Exact or normalized projected-ID collisions are diagnosed
before sealing rather than merged. The handoff renderer shows `SO` outcomes, `P` phases, `SK`
risks and `CT` contingencies with gates; the audit renderer adds traceability and canonical-ID
mappings. Supplying the exact Specification adds its display labels without changing identity.

## Stable host projection and lineage

`stable_id(namespace,value)` is `namespace + "-" + sha256(canonicalJson(value))`. Fixed namespaces cover the request, request-item families, outcomes, phases, risks, contingencies, and strategy. Request-item IDs hash values rather than positions. Outcome, risk and contingency IDs hash their projected content without their IDs. Phase IDs hash their projected content and dependency IDs recursively over the acyclic graph. Reordering draft rows with consistently remapped indexes preserves those identities. `strategy_id` binds the semantic product, request digest, and exact report digest while excluding run-specific artifact IDs.

Set-valued IDs, dependencies, blockers, outcomes, phases, risks, contingencies, source coverage, and unsupported-element records are canonically sorted in active `Strategy`. The product embeds the exact report, complete request and digest, exact request/draft/input lineage and digest, raw draft digest, exact Specification source artifact identity when supplied, and `execution_started:false`. Retired strategy formats are not admitted. Plan does not accept a prior strategy as input.

Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. The host persists an exact `SealDiagnostic` for every rejected draft, including a final rejection on actual policy exhaustion. Only same-run feedback after the last checkpoint-selected sealed product enters the next corrective author invocation. A reviewer-driven replacement starts a new epoch; its product must again pass Vera then Carren with fresh receipts. When `incomplete_reason` is `seal_repair_exhausted` and the host selects a current seal diagnostic, `seal_diagnostics` names that diagnostic and the rejected draft separately from semantic `repair_diagnostics`. On that path, `output_artifact_ref` points to the rejected draft. Other negative paths can return a best partial, including a sealed Strategy that did not earn completion. Historical seal-feedback artifacts remain readable but never grant new corrections.

## Review receipts and terminal truth

A review subject binds the exact request, distinct Piper orientation, host evidence admission, optional Echo evidence, imported products, Piper draft, latest sealed strategy, product digest, and admitted-upstream digest. Vera PASS produces a host validity receipt only for that subject. Carren receives the exact Vera-passed subject and host validity receipt; Carren APPROVE produces the dependent quality receipt.

Any product revision changes the review subject, invalidates prior receipt substitution, reseals the product, and requires Vera then Carren again. A deterministic integrity artifact and envelope bind the latest product, both reports, both host receipts, and signed worker execution evidence. Completion rejects stale or substituted refs and receipts.

## Recovery and consequence boundary

Host feedback, sealing, receipts, integrity, and envelope persistence are deterministic and idempotent across recovery. Closed evidence, analysis, and product gaps use engine-owned routes under actual operator policy. Exhausted or stalled work is `incomplete` with an exact typed reason and the latest exact partial; cancellation is `cancelled`. Missing exact material is typed `incomplete`, with no internal clarification state. Engine faults remain out-of-band `error` results rather than Plan states.

Planning completion means the planning assessment is complete, not that the underlying goal has been achieved or execution is ready. This is especially explicit for `blocked`. `gathering_strategy_evidence` uses the registered `ECHO_WORKFLOW_TOOLS` subset of Echo’s catalog YAML tools. Other Plan worker phases omit `allowed_tools` and inherit the assigned agent’s YAML tool list, subject to caller and phase boundaries. `artifact_read` is mandatory for every needed exact workflow predecessor and no other channel may substitute for a missing ref. Other YAML tools may be used only when materially relevant, permitted by caller/task, and within the phase consequence boundary; only the host-admitted Echo gap permits targeted local/web evidence acquisition. Ordinary permitted work has no invented model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; actual operator limits still apply; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. No path executes, mutates, taskifies, introduces Tabitha, enters an approval state/directive/gate, changes executable registration or model discovery.

## Verification uncertainty and repair progress

Vera's closed negative verification outcome is `UNVERIFIABLE/verification_incomplete/none`, with nonempty `findings` and `evidence` describing the limitations. `strategy_delta` remains required but does not authorize author repair. The terminal exposes `verification_findings`, `evidence_limitations`, exact `feedback_report_refs`, and a best partial. It is durable incomplete, not a positive receipt/admission, and never advances to Carren. Valid blocked products still follow ordinary validity and quality review.

Both Vera and Carren opt into `routing_repair_policy:preserve_source_summary_v1`. The complete final SUMMARY is already structured judgment: routing correction preserves every detail and confidence exactly, including ordered arrays. Absent, malformed or schema-invalid original judgment refuses rather than becoming a new review verdict. Review prose is not mined for substitute judgment; no extra core/footer is introduced.

The verifier task alone carries canonical `HOST_MECHANICAL_CHECKS` after exact-ref/digest, native request/draft/product schema, coverage, admitted-evidence binding and lineage validators succeed. It contains schema version 1, exact `product_ref`, `source_refs`, named successful `checks`, the domain-specific draft digest, and scope `host_mechanical_only_not_semantic_or_effect_absence`. The lineage digest is SHA-256 of raw Piper draft bytes; specification coverage, exact source-index projection and selected assurance are independently rechecked. The ordinary signed task hash binds this statement without a new receipt kind. Recovery recomputes it against selected exact operands and requires exactly one complete matching evidence line in the frozen task, wherever contextual enrichment places it. Missing, altered or duplicate evidence refuses without rewriting the task; validator failure is `host_mechanical_validation_failed`, never author repair. Later integrity/envelope artifacts cannot be demanded as missing pre-review author evidence.

## Review source mapping and blockers

The host adds exactly one `PLAN_REVIEW_SOURCES:` line to each Vera and Carren task. Its value is a JSON array of objects with exactly `source_slot` and `artifact_id`. It lists only current citable native sources: the Plan request, orientation, strategy draft, sealed Strategy, admitted Echo evidence if present, and admitted native planning imports. This is a citation map, not a list of all `input_artifacts` and not a public invocation field. Historical and current review reports, nonbinding context, and host artifacts such as the source index, evidence admission, assurance, and receipts are not blocker sources. Neither the inline `HOST_MECHANICAL_CHECKS` statement nor a reference inside an artifact supplies a citable slot.

For `FAIL` or `NEEDS_REVISION`, identify the blocking finding by zero-based `finding_index` (major or critical for Carren), classify the closed `check` and `defect`, and copy the canonical `source_slot` from the map. Read the paired exact `artifact_id` with `artifact_read` through `next_range` until complete. When using `excerpt`, it must be a verbatim substring that occurs exactly once in that artifact's stored UTF-8 text, not in a rendered or reserialized view. Locator-backed findings need no excerpt. The host verifies the exact ref, bytes, digest, and quote in the named slot only. It does not search other slots, follow embedded refs, or substitute another artifact. Alternatively supply `locator:{kind:"json_pointer",pointer:"/phases"}` for an existing location in that exact application/json artifact. Exactly one of `excerpt` or `locator` is required; non-JSON sources and unresolved pointers are refused. Empty collections and the document root are valid locations, missing properties are not. `handoff_fitness` and `phases` are accepted review checks. Explain relevance and `material_impact`, and supply supporting `evidence` and a `strategy_delta`; a matching quote alone is not a material finding.

Use `latest-strategy` for the sealed Strategy. For compatibility, the host accepts the spelling `product` only in an incoming review's `blocker.source_slot`. It normalizes that value to `latest-strategy` only for source lookup and fingerprinting. It is not emitted in the map and reviewers must not use it in new output. The original review bytes and complete SUMMARY remain unchanged, including during routing-only correction.

An unsupported rejection with a valid SUMMARY ends `incomplete/met:false` with `incomplete_reason: "review_blocker_unsubstantiated"` and a safe host-derived `review_blocker_reason` that does not echo source or review text. The result retains exact feedback and the best partial without author repair or approval. A missing or invalid original SUMMARY remains a separate failure; routing-only correction cannot turn it into a new judgment.

Recovery of a pending review requires exactly one matching map in the frozen task and exact corresponding `input_artifacts` bindings for the current citable sources. A missing, duplicate, altered, or divergent map or binding refuses continuation without rewriting the task or rebinding sources. Active runs bound to an incompatible registration are not upgraded. Stored terminals remain replayable as recorded; replay does not promote an old terminal to current-contract acceptance.

### Repair recurrence

The registration uses the engine’s `exact_fingerprint_v1` history with a versioned Plan measurement: the source-bound check, defect, canonical slot and excerpt or locator plus resolved-value digest; the parsed draft (including strategy prose and its confidence assessment); validated current orientation and gathered evidence content; and admission classification. The host verifies exact bytes and accepted execution bindings. For Carren it also verifies the current product’s Vera PASS, without hashing the PASS report itself. Reviewer wording, feedback array order, transport identities, receipt fields and historical feedback are not recurrence operands. Same measured content at the same reviewer and branch—including A/B/A after restart—ends `repair_stalled` without an additional repair charge. A changed upstream report or source anchor can change the measurement even if semantically equivalent; this is not a paraphrase-equivalence test. Missing or unverifiable measurements return `null`, not a stall. No new repair limit is imposed.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`orienting_strategy`](../assets/prompts/piper-orienting_strategy.md) · piper · `penny.plan.orientation-summary.v1` (version 1): `findings`, `gap_kind`, `orientation_complete`, `repair_owner`, `strategy_delta`.
- [`gathering_strategy_evidence`](../assets/prompts/echo-gathering_strategy_evidence.md) · echo · `penny.plan.evidence-summary.v1` (version 1): `evidence_complete`, `findings`, `unresolved`.
- [`strategizing`](../assets/prompts/piper-strategizing.md) · piper · `penny.plan.strategy-summary.v1` (version 1): `complete`.
- [`verifying_strategy`](../assets/prompts/vera-verifying_strategy.md) · vera · `penny.plan.verification-summary.v3` (version 1): `blocker`, `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.
- [`critiquing_strategy`](../assets/prompts/carren-critiquing_strategy.md) · carren · `penny.plan.critique-summary.v3` (version 1): `blocker`, `evidence`, `findings`, `gap_kind`, `repair_owner`, `strategy_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
