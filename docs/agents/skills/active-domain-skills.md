# Active Domain Skill Interfaces

Use the runtime registration and contract source as execution authority. The package references below explain the domain-specific semantics without duplicating executable schemas.

## Define

`define` creates or fully revises one canonical `Specification` before planning. It uses one cross-domain schema with immutable data-only profiles (`generic`, `software`, `business_process`, and `research`). The host derives an ordered `DefinitionSourceManifest` from the request; new starts use Frame question IDs, per-question challenge/response, ordered EvidenceAdmission support slots, and a keyed footer with target-specific support claims. The projected wire schema excludes `specification_report`: the reader-facing report appears only as preceding prose. Active authored content has no Define-specific report, core-line, or total draft byte ceiling; structured field and routing limits still apply. It seals the canonical product before projecting its exact `DefinitionTrace`, then binds both and current Vera/Carren reviews into admission. Both requests require `run_constraints` and a declared `handoff` (`consumer`, `fitness_target`, `clarification_tolerance`), copied unchanged into their products. Run constraints bind every phase as conduct-only: Define requires `conduct_only` source coverage and forbids product links; explicit run-scoped free text must not leak into products either. Exact hard constraints, non-goals, exclusions and binding decision effects remain protected product content; a binding effect may be an exact source-linked requirement, constraint or non-goal. Suspected conduct misclassification in protected text is preserved and flagged nonblockingly, not silently reinterpreted; unrepresentable new requests refuse before run/model creation rather than truncating caller intent. Caller-owned questions cannot be decided by Echo. Unresolved material questions keep readiness blocked, though a useful blocked specification may complete. Planning, taskification, and execution flags stay false.

Read `$PROJECT_ROOT/.pi/skills/define/README.md` and `$PROJECT_ROOT/.pi/skills/define/resources/reference.md` when changing or consuming this interface.

Optional Specification `design_decisions` separate `decision_status` (`proposed`,
`caller_selected`, `open`) from `evidence_status` (`none`, `source_reported`). A selected
choice needs a selecting request prior-decision or in-scope source; every `references`
row needs nonempty attribution to the request/import that reports it. Source-reported
choices need a linked attributed reference, not an inference of verified truth.
`admitted_evidence` decisions receive `UNSUPPORTED_DECISION_EVIDENCE_STATUS` before
persistence; positive admitted decision support is deferred, with question/standard
allowed-use isolation unchanged. Decisions cannot override requirements or constraints.
Required requirement categories use requirements XOR a substantive
`category_applicability` not-applicable rationale, avoiding filler obligations.

The default readable Define/Plan handoff is the deterministic Markdown handoff renderer
through the documented local CLI or package entrypoint: a short author orientation plus every
structured item once. A companion audit renderer holds traceability, provenance and canonical
IDs. Terminal refs and composition
still select canonical JSON, not an emitted companion Markdown artifact. Overview prose
alone is not the handoff; display labels are presentation, not canonical IDs.
Contract fixtures verify mechanics and guidance presence, not live compliance, measured
fact retention or comparative handoff quality.

## Plan

`plan` actively emits `Strategy`. It optionally consumes one exact `Specification` in addition to GroundedSynthesis, Decision, and EvidenceContext. All new Define and Plan starts require the closed V2 wrapper `{schema_version:2, request:<native constraints>, specification_assurance:...}`. Explicitly select `reviewed_definition` (verified owner completion, trace, reviews, and immediate-parent closure) or `semantic_only` (canonical input bytes only). With no Specification input the host records `not_applicable`; callers must still choose a policy. Strict refusal never falls back to semantic-only. The assurance artifact is consumer-bound, not a second semantic output or full-ancestry/external-source guarantee. A specification-informed strategy gives every required source item one disposition and maps every outcome back to source items or an explicit derived-need rationale. It cannot silently revise the specification, taskify, approve, mutate, or execute. Retired strategy formats are not admitted.

Read `$PROJECT_ROOT/.pi/skills/plan/README.md` and `$PROJECT_ROOT/.pi/skills/plan/resources/reference.md` when changing or consuming this interface.

Plan source-index coverage includes required caller-selected decisions and optional
proposed/open decisions and references. Covered optional rows need honest dispositions;
rejecting a proposal requires `not_applicable` or `deferred` with a rationale. Plan cannot
silently change statuses. Outcomes may outnumber desired outcomes; ready products cover
all desired outcomes and have acyclic strategy-level phases covering every outcome,
with observable exit gates, risk retirement and trigger/response contingencies. Blocked
products may phase unblocked outcomes; not-applicable products have no phases, risks or
contingencies. Conduct request coverage uses `run_constraint_indexes` (canonical
`run_constraint_ids`), never product outcomes. Plan may narrow the Specification handoff;
any widening must be explicit in the request. Vera checks consistency and Carren judges
fitness for the declared target. Review blockers choose a unique excerpt XOR an existing
JSON-pointer locator into the exact mapped JSON source; omission findings can cite the
missing input's source or the product location where it belongs.
