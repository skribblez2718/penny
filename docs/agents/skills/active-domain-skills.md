# Active Domain Skill Interfaces

Use the runtime registration and contract source as execution authority. The package references below explain the domain-specific semantics without duplicating executable schemas.

## Define

`define` creates or fully revises one canonical `Specification` before planning. It uses one cross-domain schema with immutable data-only profiles (`generic`, `software`, `business_process`, and `research`). The host derives an ordered `DefinitionSourceManifest` from the request; new starts use Frame question IDs, per-question challenge/response, ordered EvidenceAdmission support slots, and a keyed footer with target-specific support claims. The projected wire schema excludes `specification_report`: the reader-facing report appears only as preceding prose. Active authored content has no Define-specific report, core-line, or total draft byte ceiling; structured field and routing limits still apply. It seals the canonical product before projecting its exact `DefinitionTrace`, then binds both and current Vera/Carren reviews into admission. Exact hard constraints, non-goals, exclusions and binding decision effects are protected; unrepresentable new requests refuse before run/model creation rather than truncating caller intent. Caller-owned questions cannot be decided by Echo. Unresolved material questions keep readiness blocked, though a useful blocked specification may complete. Planning, taskification, and execution flags stay false.

Read `$PROJECT_ROOT/.pi/skills/define/README.md` and `$PROJECT_ROOT/.pi/skills/define/resources/reference.md` when changing or consuming this interface.

## Plan

`plan` actively emits `Strategy`. It optionally consumes one exact `Specification` in addition to GroundedSynthesis, Decision, and EvidenceContext. All new Define and Plan starts require the closed V2 wrapper `{schema_version:2, request:<native constraints>, specification_assurance:...}`. Explicitly select `reviewed_definition` (verified owner completion, trace, reviews, and immediate-parent closure) or `semantic_only` (canonical input bytes only). With no Specification input the host records `not_applicable`; callers must still choose a policy. Strict refusal never falls back to semantic-only. The assurance artifact is consumer-bound, not a second semantic output or full-ancestry/external-source guarantee. A specification-informed strategy gives every required source item one disposition and maps every outcome back to source items or an explicit derived-need rationale. It cannot silently revise the specification, taskify, approve, mutate, or execute. Retired strategy formats are not admitted.

Read `$PROJECT_ROOT/.pi/skills/plan/README.md` and `$PROJECT_ROOT/.pi/skills/plan/resources/reference.md` when changing or consuming this interface.
