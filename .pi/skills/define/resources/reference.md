# Define contract reference

**Activation note:** New starts use Frame, EvidenceAdmission, and keyed SpecificationDraft. The host seals canonical Specification and projects DefinitionTrace before either review. Vera and Carren submit validity and quality judgments in that order. The host mints trace-bound ReviewReceipt artifacts for accepted judgments; host integrity/envelope V2 and the completion predicate replay the latest exact product, trace, support, and reports. Stored artifacts are unchanged. New starts cannot silently fall back to an older draft transport or positive admission without the trace.

## Readable output

The [Markdown handoff](../README.md#markdown-handoff) is the deterministic implementation
view of the canonical product: a short author orientation and every structured item. Its
companion audit view holds traceability, provenance and canonical IDs. Use the documented CLI
or package renderer first for Markdown export; the embedded author report alone is only the
orientation. Terminal selection,
canonical composition inputs, receipts and review truth remain unchanged.

## Request and composition

New starts accept only `DefineInvocation`: `{schema_version:2, request:<DefinitionRequestConstraints>, specification_assurance:"reviewed_definition"|"semantic_only"}`. The host rejects unwrapped constraints and missing or invalid assurance. Create forbids a prior specification and records `not_applicable`; revise requires one. With a prior specification, `semantic_only` checks exact canonical bytes without certifying its producer; `reviewed_definition` verifies its committed, trace-capable Define producer, current review/completion graph and immediate-parent revision closure before consumer run or model creation. Missing/pruned proof, unsupported historical producers, substituted evidence and invalid closure refuse strictly, never retry as semantic-only. Both modes bind a consumer-specific `CompositionAssurance` ref to review/completion; neither certifies full ancestry or ongoing external-source availability. The assurance is not a replacement for Specification. Single, parallel, chain/resume and supported child-native invocation preserve the same explicit policy; `{previous}` remains the exact core ID.

`DefinitionRequestConstraints` is the closed native request shape: mode; optional requested profile; desired outcomes; audiences; included and excluded scope; declared handoff; run constraints; hard constraints; non-goals; assumptions; caller- or evidence-owned uncertainties; prior decisions; and standards hints. The host combines the admitted goal with sorted exact input IDs and derives a stable request ID.

Typed ports admit at most one prior `Specification`, `GroundedSynthesis`, `Decision`, and `EvidenceContext`. Create mode forbids a prior specification; revise mode requires exactly one. Composition validates exact manifest refs, schema identity/version, artifact kind, registered validator, and canonical bytes.

A prior specification keeps its original `sealing_specification` phase and version. Admission preserves its exact ID in the request, and every revision worker receives it as `prior-specification`. The owning run—not the phase name or highest version across runs—distinguishes imported evidence from the current run's drafts and products. A prior run's higher-version specification must never become this run's latest product. Recovery restores admitted inputs from the exact request artifact's upstream refs.

## Conduct and declared handoff

Both requests require `handoff` (`consumer`, `fitness_target`, `clarification_tolerance`)
and `run_constraints`, including an empty array when there are no run-only rules.
The host copies handoff unchanged into the product. Handoff describes the document's
consumer, not the product's audiences. Reviews judge fitness for that declared target;
`implementation_ready` needs concrete starting decisions and scenarios, while a valid
blocked or exploratory product is not required to be implementation-ready.

Blocking is calibrated to the handoff. A material choice with a defensible default that
satisfies every binding source becomes a proposed design decision with a basis and a
change trigger, not a blocker. Safety, containment and durability choices take the
conservative reading and name the conditions they exclude. Blocking is reserved for
binding conflicts, choices no default can satisfy, and unresolved material frame
questions, so framing asks only caller questions that have no such default. A mechanism
that a stated requirement needs is proposed with that basis; it is not an invented
obligation. The readable report describes the product, not its revision or review history
or the run's conduct.

Run constraints reach every phase as conduct, never product obligations. Explicitly
run-scoped free text, including the goal, must not leak into product items either.
Protected hard constraints and binding effects are not silently reclassified: preserve
them verbatim and flag possible misclassification nonblockingly. Carry consequential
attributed facts forward with their qualifications or explain deliberate exclusions
in the Overview's excluded input facts list. Provider-free checks establish contract
behavior and guidance presence, not measured fact retention or live handoff quality.

## Exact source namespace

`DefinitionSourceManifest` is host-derived from the admitted request before framing. It binds the complete request ref, request SHA-256, source count (1–128), and an ordered entry for every ordinal with kind, stable source ID, and canonical value SHA-256. The request—not the manifest—contains full values. Framing, Echo when used, authorship/correction, Vera and Carren receive the same exact request and manifest. A restart adopts the exact manifest; it does not reconstruct a new worker-authored inventory.

Coverage diagnostics distinguish missing ordinals and kinds, duplicate ordinals, and out-of-range indexes. Links remain model-authored on items; the host never fills absent rows. Structural completeness does not prove semantic attribution; reviewers compare each source with the request.

Each `run_constraint` manifest source requires `conduct_only` coverage and no product
link. No other source may use that disposition. Hard constraints remain exact linked
constraints; excluded scope and non-goals retain their protection. A prior decision's
verbatim `binding_effect` may be an incorporated source-linked `requirement`,
`constraint`, or `non_goal`; the chosen kind must preserve its meaning.

## Profiles and readiness

The static registry contains `generic@1`, `software@1`, `business_process@1`, and `research@1`. Every profile is immutable, versioned, digest-bound, and data-only. Profiles require consideration of semantic categories but cannot introduce schemas, prompts, code, tools, paths, destinations, or approvals. For each required requirement category, supply requirements in that category XOR one `category_applicability` entry `{category,status:"not_applicable",rationale}` with a substantive rationale. Neither missing coverage nor both forms are accepted. Standards retain their separate `not_applicable` status.

Piper framing selects a profile and one route. On new starts the host seals `DefinitionFrame` with stable question IDs for request uncertainties and discovered questions (up to 64 active). On the evidence route, Piper names the one chosen external acquisition target first in `evidence_questions`; other entries remain open questions, not additional assignments. Follow the host's `HOST_DEFINITION_ACQUISITION:` binding to the exact current frame, admission, and question. When this one question concerns a standard, Piper may set `evidence_standard_category` to its exact requested or profile-required category. The same report can then support that standard claim after review; this does not authorize a second lookup. Admission `allowed_uses` do not authorize more retrieval. If the assignment does not identify one target, do not retrieve. Echo never decides caller intent.

## Clarification replies

On the clarification route, pending caller-owned questions trigger a durable `await_user` directive in `awaiting_clarification` (run status `awaiting_user`). This is a pause, not an `incomplete` terminal. A reply resumes framing. If framing bypasses a pending material caller question, the host can instead end the run `incomplete`. The challenge carries at most 16 question IDs. The host records one `DefinitionClarificationResponse` row per challenged question, bound to the exact challenge, request, and question ID:

| Mapped reply for a challenged question ID | Recorded disposition | Effect                                                                                                                                                                                         |
| ----------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nonempty answer text                      | `answered`           | The text is retained; it is not proof the question was resolved.                                                                                                                               |
| JSON `null`                               | `declined`           | The unchanged question is not asked again. A material decline remains a blocker, but the run can author and review an honestly blocked specification once no material caller reply is pending. |
| ID omitted                                | `not_answered`       | A material question stays pending. It may be asked again; bypassing it can end the run incomplete.                                                                                             |

Only a one-question challenge accepts a bare string. A multi-question challenge needs the question-ID map. On reframing, an unchanged question retains its exact response; changed meaning, owner, or materiality gets a new ID. Historical gates are not upgraded to the V2 challenge protocol.

**How to decline in the public `skill` interface:** Use the existing paused run, not a new invocation. Tell Penny explicitly which question you decline. Penny must relay the actual caller's choice as JSON `null` for that exact ID in `constraints.user_response`, using the paused result's resume invocation: keep the same `session_id`, goal, original invocation constraints, and any supplied inputs or model override. For two example IDs, `{"question-a":"Use the existing audience.","question-b":null}` answers the first and declines the second; omitting `question-b` leaves it pending. The skill adapter submits the map to the pending gate.

The standard Define questionnaire has no per-question decline control or automatic null mapping. Blank input, cancellation, and typing `null` or “I decline” into a text field are not themselves a mapped decline. Penny may relay an unambiguous caller instruction to leave the choice open, but must not infer it from silence, a cancelled form, or text from the model. A decline never authorizes guessing or action.

## Draft and canonical product

Rhea normally returns ordinary prose followed by one `SPECIFICATION_CORE:<single-line JSON>` footer and one final SUMMARY. New starts put the closed wire object in the footer: `{schema_version:3, specification:<keyed semantic core>, support_claims:[...]}`. The report is the preceding prose, never a `specification_report` field in the footer. Retired draft formats are not execution inputs. Every semantic row has a bounded draft-local key. Requirements refer to objective keys, acceptance criteria refer to requirement keys, standard support claims refer to standard keys, and supersession replacements use `{kind,draft_key}`. These keys are correction-stable authoring identities; the host still derives canonical Specification IDs from semantic content. Only immutable request-source relationships continue to use manifest ordinals. Report prose may contain triple-backtick fences. BOM, NUL and CR remain forbidden everywhere. Exactly one line-start `SPECIFICATION_CORE:` and one line-start `SUMMARY:` are required, even inside a fence; duplicate marker-prefixed lines are ambiguous and rejected. Strict UTF-8 and final-line framing are enforced. The report, core line, and total authored draft have no Define-specific byte ceiling; structured fields and the fixed SUMMARY record retain their own bounds. Replay of previously sealed bytes preserves the old interpretation of a redundant footer report (only the preceding prose was used). `EvidenceAdmission` inventories exact `caller_response`, `native_evidence`, or `imported_evidence` refs with allowed uses for request uncertainty ordinals, discovered question IDs, or standard categories.

Each question support claim carries `status` and `rationale`; its target is a request uncertainty ordinal or discovered question ID. A standard support claim targets the draft `standard_key` and has `claim` and `support`, but no `status` or `rationale`. Every draft standard row requires `evidence_artifact_slots: []`, even for `satisfied_with_evidence`. A `satisfied_with_evidence` standard gets evidence only from its target-specific `support_claims[].support`; any descriptive claim for another standard has `support: []`. A support selector names an exact admitted slot and a locator (JSON pointer or bounded UTF-8 byte range). An admitted slot or category is permission to cite captured bytes, not proof that the claim is true; a contextual EvidenceContext is not automatically support.

The semantic validator enforces profile-required requirement and standards categories, exact source coverage, requirement-to-criterion coverage, status-bound standards evidence, disposition consistency, canonical ordering, unique projected stable IDs across all semantic collections, including decisions and references, deterministic planning handoff, and false planning/taskification/execution flags. Active diagnostics name stable keyed paths such as `/specification/requirements/by-key/<key>/acceptance_coverage`, include bounded statement context where useful, and retain exact source ordinals. Optional requirement `title` (single line, up to 96 bytes) and `topic` (single line, up to 64 bytes) are presentation only: they are excluded from the requirement's stable ID, need no supersession when they change, and drive the handoff headings and grouping. Item-side `source_item_indexes` are the sole model-authored source-to-product relation. Rhea emits one disposition/rationale row per request source; the host derives the sealed reciprocal `product_item_ids` index from the item-side links. Missing or duplicate rows, unknown draft keys, out-of-range item links, an incorporated source without any item link, or an excluded/unresolved source with an item link remains a semantic failure.

Lineage has two carriers. `Specification.source_lineage` contains the request and draft artifact IDs, draft digest, imported input IDs, optional prior specification identity, and lineage digest. The exact host frame reference is an `upstream_refs` entry in the specification artifact metadata, not a new field in `source_lineage`. After both reviews, the host integrity and envelope artifacts retain `frame_ref`. New starts also project `DefinitionTrace` after the canonical product and before review: it binds that product and keyed draft to the request, manifest, frame, admission, source coverage, selected support refs/locators, protected mappings, and readiness. Trace is deterministic host projection, not independent evidence or approval. A crash between product and trace writes adopts exact bytes before review. A changed product or support graph requires new reviews. Completion independently replays sealing and trace/support checks against the exact frame and latest graph.

A revise draft is a complete replacement. Unchanged semantic items keep their stable IDs. Every changed or removed prior item must appear in explicit supersession; the product also names the prior specification and binds its exact artifact in source lineage.

## Design decisions and references

The optional `design_decisions` and `references` collections preserve material choices
and attributable reference points without turning every proposal into a requirement.
Each draft decision has `draft_key`, `statement`, `decision_status`, `evidence_status`,
`basis`, `reference_keys`, `requirement_keys`, `change_trigger`, and optional
`source_item_indexes`. Canonical rows replace keys/indexes with host-assigned `item_id`,
`reference_ids`, `requirement_ids`, and `source_item_ids`.

- `decision_status` is `proposed`, `caller_selected`, or `open`, independently of evidence
  status. `caller_selected` requires a request `prior_decision` or `in_scope` source
  whose meaning selects the choice, not merely a related source. Proposed/open decisions
  may omit source links. An open choice is not a binding selection.
- Supported decision `evidence_status` values are `none` and `source_reported`.
  `source_reported` needs at least one linked reference attributed to a request or
  imported-input source. Structural linkage alone does not prove attribution or truth.
- `admitted_evidence` is recognized but unsupported for decisions: validation returns
  `UNSUPPORTED_DECISION_EVIDENCE_STATUS` before product persistence. Positive admitted
  decision support is deferred; there is no new decision support claim or allowed use.
  Existing question/standard evidence admission and target isolation are unchanged.
- Every reference has `draft_key`, `label`, `locator`, optional `note`, and nonempty
  `source_item_indexes` pointing to the request/import that actually reports it.
  Canonical references have `item_id` and nonempty `source_item_ids`. Preserve reported
  versions, revisions, URLs and qualifications; do not invent attribution or use a
  conduct source. References are not fetched by rendering.
- Decisions never override requirements or constraints. Reviewers check conflicts,
  honest statuses and semantic selection/attribution. Dangling links, conduct-source
  links, projected-ID collisions and incomplete revision supersession are refused.

The deterministic view includes `D` decision labels with both statuses, `REF` reference
labels, linked requirements/references, category applicability and separate conduct-only
coverage. Labels follow reading order (request order; requirements grouped by category
in profile order; acceptance criteria and design decisions after their first requirement);
the appendix maps them to canonical IDs.

## Reviews and completion

A new review subject binds the exact request, Piper framing output, host V2 frame and admission, currently selected Echo evidence if any, imported products, current complete keyed draft, latest sealed specification, and its product-bound trace. An older Echo report remains history unless its binding to the current frame and admission is established. It cannot support a claim just because it was supplied or is the last report. Independently admitted imported or caller support remains eligible for its exact allowed targets.

Use the supplied `latest-specification` as the current subject. The latest Vera and Carren reports can refer to different revisions; an older report is a regression lead, not a requirement to retrieve the earlier product and not evidence or approval of the current product. For a current Vera PASS, the host mints a validity receipt; for Carren APPROVE, it mints a dependent quality receipt. A revision needs fresh judgments.

Vera reports a required missing input as `missing_input:` and still emits one valid final `UNVERIFIABLE/verification_incomplete/none` SUMMARY with findings, evidence, and `specification_delta`. The result is durable `incomplete/met:false`, retaining the current product and report without repair, a validity receipt, or positive admission. This is distinct from a verifiable useful blocked specification. Unknown effects alone establish neither a defect nor verification incapability. Carren has no incapacity verdict; if unable to judge, report the limitation without inventing approval or a revision judgment. An optional refinement alone does not warrant a rewrite. A `NEEDS_REVISION` with only minor findings stops as `quality_judgment_inconsistent`: the exact report is retained, no quality receipt is issued, and no author repair is charged. An explicit `APPROVE` with minor suggestions remains valid. Both review phases bind `preserve_source_summary_v1`: routing-only repair preserves the complete source SUMMARY, including confidence and ordered details, or stops without inventing a judgment.

On a negative result, read any exact feedback report IDs supplied by the owner as feedback, separately from seal diagnostics and best partials. Use only refs surfaced for that result; if a report ID is not exposed, say so rather than searching history or inferring the cause from the partial. Do not forward feedback in a product slot or present a partial as an accepted specification.

Immediately before either review, the host replays native canonical, lineage, selected-ref/byte custody, evidence-admission execution, and existing DefinitionTrace projection/support validators. Only afterward does it append canonical `HOST_MECHANICAL_CHECKS:{schema_version:1,product_ref,source_refs,checks:[...],scope:"host_mechanical_only_not_semantic_or_effect_absence"}` to the signed task. This is inline mechanical evidence, not another artifact store, semantic approval or proof of absent effects. Host-check failure terminalizes incomplete, never author repair. Recovery rechecks the same graph and preserves the exact task; authors never supply post-review integrity/envelope artifacts.

The registration binds `exact_fingerprint_v1`. Before another semantic review repair is charged, the host fingerprints the parsed keyed semantic candidate, support claims and admitted evidence, plus failed structured judgment fields. Report framing, ref/revision identities and specification_delta strategy prose do not count as candidate progress. Exact recurrence for the same review phase yields `incomplete_reason:repair_stalled`, retaining the latest product and reports. Changed candidates may continue through resealing and fresh Vera-before-Carren review under actual operator policy. This is exact comparison, not prose classification or paraphrase detection; no numeric or time cap is introduced.

Completion requires the exact latest product, frame, trace, support bytes, V2 reports/receipts, integrity artifact, envelope, and signed worker execution evidence on new starts. A material unresolved/declined/unsupported question cannot become `ready`; a valid `blocked` specification can complete honestly, while nonblocking questions may remain open in a ready product. Missing, stale, substituted, unrepaired, exhausted, or stalled work cannot complete positively. New starts refuse protected content that cannot fit Specification before run/model creation (`DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE`): preserve hard constraints, non-goals, excluded scope, and binding prior-decision effects exactly rather than truncate or dilute them. An excluded-scope entry has a 2,048-byte product limit; the distinct union of exclusions and non-goals has a 32-item product limit.

Seal corrections follow actual operator policy; the registration has no fixed numeric correction cap when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. If a corrective draft repeats the rejected digest or produces the same complete diagnostic set, sealing stalls before spending the next correction. When the host selects narrow repair for a complete diagnostic containing only `UNCOVERED_REQUIREMENT`, Rhea emits `SPECIFICATION_REPAIR:<json>` instead of the full `SPECIFICATION_CORE` form. The repair copies `base_draft_ref`, `base_draft_sha256`, and `diagnostic_ref` verbatim; these bindings are not authored in a full draft. Its narrow operations may add criteria for diagnosed keys or append diagnosed keys to an otherwise unchanged criterion. The host rejects removals, deleted links, unrelated links, and incomplete issue coverage; verifies custody; applies the operations deterministically; persists a new immutable complete keyed draft revision with the base, repair, and diagnostic in lineage; and sends that result through ordinary full validation. All other defects require a complete replacement draft. The negative terminal's `seal_diagnostics` identifies the final rejected draft and diagnostic, distinct from `repair_diagnostics` and any accepted best partial. A rejected draft is never an accepted specification.

## Consequence boundary

Define produces a specification and planning-input projection only. It does not plan, taskify, approve action, mutate external state, or execute the specification. A `planning_ready` value is a semantic handoff status, not proof that planning or execution began.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->

## Worker contract names

Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.

- [`framing_definition`](../assets/prompts/piper-framing_definition.md) · piper · `penny.define.orientation-summary.v1` (version 1): `clarification_questions`, `evidence_questions`, `evidence_standard_category`, `findings`, `gap_kind`, `orientation_complete`, `profile_selection_basis`, `repair_owner`, `route`, `route_reason`, `selected_profile_id`, `specification_delta`.
- [`gathering_definition_evidence`](../assets/prompts/echo-gathering_definition_evidence.md) · echo · `penny.define.evidence-summary.v1` (version 1): `evidence_complete`, `findings`, `unresolved`.
- [`authoring_specification`](../assets/prompts/rhea-authoring_specification.md) · rhea · `penny.define.specification-summary.v1` (version 1): `complete`.
- [`verifying_specification`](../assets/prompts/vera-verifying_specification.md) · vera · `penny.define.verification-summary.v1` (version 1): `evidence`, `findings`, `gap_kind`, `repair_owner`, `specification_delta`, `verdict`.
- [`critiquing_specification`](../assets/prompts/carren-critiquing_specification.md) · carren · `penny.define.critique-summary.v1` (version 1): `evidence`, `findings`, `gap_kind`, `repair_owner`, `specification_delta`, `verdict`.

<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->
