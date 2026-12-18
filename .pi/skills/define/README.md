# Define

`define` is a registered universal orchestration workflow that creates or fully revises one canonical `Specification` before planning or implementation. After request admission, the host persists a deterministic `DefinitionSourceManifest` with the exact request ref/digest/count and ordered source ordinals, kinds, IDs, and value digests; the request remains the authority for full values.

```text
intake → framing_definition (Piper) → definition_readiness_gate (host)
       → [caller gap] awaiting_clarification → framing_definition
       → [evidence gap] gathering_definition_evidence (Echo)
       → authoring_specification (Rhea) → sealing_specification (host)
       → verifying_specification (Vera) → critiquing_specification (Carren)
       → admitting_specification (host) → complete
```

## Markdown handoff

Use the deterministic rendered view as the default Markdown handoff, not the author's
`specification_report` alone. The handoff view shows the author's short orientation and then
every structured item once, with display labels and detail fields. It reads by topic: constraints
and non-goals come first, and each requirement is followed by its acceptance criteria and the
design decisions it governs (an item linked to several requirements appears under the first and
is linked from the rest). Statement-only items render as compact anchored lists. A companion audit view
holds source coverage, item sources, planning-handoff detail, provenance and the canonical-ID
appendix; implementers do not need it, reviewers and auditors do.
The terminal's `output_artifact_ref` still selects canonical JSON; there is no derived
Markdown companion artifact. Check terminal success before treating it as accepted;
rendering a sealed partial does not approve it or establish readiness.

Save the complete exact canonical product bytes to a caller-selected JSON file. From
`$PROJECT_ROOT`, after `bun run build:orchestration`, run:

```bash
bun run --cwd apps/orchestration render:markdown specification "$PRODUCT_JSON"
bun run --cwd apps/orchestration render:markdown specification-audit "$PRODUCT_JSON"
```

The command writes complete Markdown to stdout; choose the output destination yourself.
Invalid arguments or noncanonical/invalid product JSON exit nonzero without Markdown.
No artifact discovery, model call, receipt change or execution occurs.

Package consumers can import `renderSpecificationMarkdown` and
`renderSpecificationAuditMarkdown` from `@penny/orchestration/skill-contracts/render-markdown`
and pass a validated canonical `Specification`. The pure renderers perform no I/O or mutation.
Labels follow reading order and are presentation only; use canonical IDs for identity. Items follow the request order of their earliest source; requirements are grouped under their author `topic` (in the order of each topic's first requirement), or under category headings in profile order when no topic is given; a requirement heading shows its `title`; acceptance criteria and design decisions follow their first requirement.
Context lists in-scope entries and only those excluded entries that no non-goal states verbatim; the audit view keeps the complete scope.
Report headings are nested under Overview. In the audit view, request sources use `SRC`
labels by manifest ordinal and each appears once, in full; Provenance keeps the remaining
request fields.
The author’s Overview is preserved Markdown, not sanitized HTML; any viewer
converting Markdown to HTML must sanitize that conversion. Structured data fields are
escaped and locators are displayed as text, not fetched or activated. Inline code spans and
complete fenced blocks in item text are kept verbatim, so authors write exact literals as code;
Markdown does not interpret HTML inside code. An unclosed fence stays escaped prose.

## Writing a good request

- Put run-only rules in `request.run_constraints`, not the goal or product constraints. They govern this run and never become product requirements, constraints, non-goals, or outcomes.
- Use `request.hard_constraints` for product obligations. Hard constraints and prior decisions' binding effects stay verbatim-protected even if they sound like run conduct; a possible misclassification is flagged as a nonblocking question rather than silently reinterpreted.
- Declare `request.handoff`: name the `consumer`, choose `fitness_target` (`implementation_ready`, `planning_input`, `decision_support`, or `exploratory`), and state `clarification_tolerance`. Choose the target the consumer actually needs; a useful blocked or exploratory assessment need not be implementation-ready.
- List desired outcomes at the outcome level you care about. Do not rely on their count to shape the plan's phases or sequence.
- Supply candidate facts as provisional, attributed facts with their qualifications (for example a candidate version and its source), not as "defer to verification" instructions that hide the starting point. Distinguish proposals from binding choices.

## Structured handoff content

The Specification copies the request's declared handoff unchanged. It can include
optional design decisions and reference points, plus required `category_applicability`.
Decisions distinguish `proposed`, `caller_selected`, and `open` from the independent
evidence statuses `none` and `source_reported`. Caller-selected choices need a selecting
request source; every reference needs attribution. Decisions cannot override obligations.
`admitted_evidence` decisions receive the typed `UNSUPPORTED_DECISION_EVIDENCE_STATUS`
refusal before persistence; positive admitted decision support remains deferred.

Required requirement categories are satisfied by requirements OR a substantive
`not_applicable` rationale, never both. Run sources use `conduct_only` coverage with no
product links; prior binding effects may be exact linked requirements, constraints or
non-goals. The rendered view includes `D` decisions, `REF` references, applicability and
separate conduct-only coverage as well as requirements and acceptance criteria.
See [the contract reference](resources/reference.md#design-decisions-and-references)
for fields, attribution and evidence limits. Contract tests do not establish live-model
conduct compliance, benchmark fact retention or measured handoff quality.

## Activation boundary

New starts accept only the closed `DefineInvocation` wrapper shown in the generated invocation: `{schema_version:2, request:<DefinitionRequestConstraints>, specification_assurance:"reviewed_definition"|"semantic_only"}`. Unwrapped constraints and omitted assurance are rejected. Create accepts no prior specification, so its durable assurance is `not_applicable`; revise requires one and strict review checks the completed Define producer and its immediate parent before a new run is created. The assurance record is provenance, not a new semantic specification. Unknown fields or versions refuse without a weaker retry.

New starts use `DefinitionFrame`, ordered `EvidenceAdmission` support slots, and keyed `SpecificationDraft`. Stable draft-local keys replace mutable objective, requirement, standard, and supersession indexes; immutable source-manifest ordinals remain indexes. Before a sealed product is written, the host validates exact target/locator claims and preflights `DefinitionTrace`; it persists that product-bound trace before any review dispatch. An interrupted product/trace write is adopted only at the same immutable coordinates. Vera and Carren consume that exact trace and the latest product in order. The host mints V2 review receipts for their accepted judgments, binding the frame, request, admission, draft, support-bearing trace, and reports. The quality receipt also binds the validity receipt. V2 integrity and envelope artifacts seal the reviewed graph. Positive completion re-reads and reprojects current trace/support and product lineage, checks exact signed review evidence, and refuses missing or stale refs. A valid blocked specification may complete with planning readiness false. Prompt sources are digest-bound. A completed run replays its stored terminal. An interrupted run with an incompatible registration refuses continuation rather than adopting new guidance silently. A new strict consumer cannot treat an older unbound lookup as reviewed under the current contract: if the producer binding cannot be verified, admission refuses without falling back to semantic-only.

## Frozen boundaries

- One cross-domain schema serves the `generic`, `software`, `business_process`, and `research` profiles. Profiles are immutable, versioned, digest-bound semantic overlays and cannot add tools, code, schemas, destinations, or authority.
- On the clarification route, the host pauses at a durable `await_user` gate in `awaiting_clarification`. That wait is not terminal `incomplete`; bypassing a pending material caller question can end the run `incomplete`. External acquisition is bounded to the one target Piper chooses for Echo; other open questions and allowed support uses do not expand the assignment. Evidence never decides caller intent.
- `create` forbids a prior specification. `revise` requires exactly one canonical prior Specification and returns a standalone full replacement with explicit item and product supersession.
- The exact optional composition surface is prior Specification, GroundedSynthesis, Decision, and EvidenceContext, each 0–1.
- New-contract intake refuses protected caller content that cannot fit `Specification` before creating a run/model (`DEFINITION_PROTECTED_CONTENT_UNREPRESENTABLE`), rather than silently truncating excluded scope or merging distinct non-goals. Host sealing assigns stable IDs and lineage, rejects projected-ID seed collisions before product persistence, verifies exact source coverage and profile semantics, derives the reciprocal source-to-product index from authoritative item-side source links, and forces planning, taskification, and execution flags false. Missing/duplicate/out-of-range ordinals are diagnosed without padding.
- Frame binds request and discovered questions by stable IDs. A durable challenge/response records per-question answered, declined or not-answered status. Omission leaves a material reply pending; explicit decline can allow a blocked product without resolving the question. See [clarification replies](resources/reference.md#clarification-replies) for the public resume path and its questionnaire limitation.
- Vera owns validity; Carren owns quality approval; CompletionGate v2 admits only the latest exact reviewed graph. The latest report from either reviewer can be historical if it concerns a different product. Vera `UNVERIFIABLE/verification_incomplete/none` ends incomplete with the exact product/report, not reauthoring. A valid blocked specification can PASS and receive quality APPROVE without being planning-ready. Optional-only critique does not justify revision. Both reviewers preserve the complete source SUMMARY during routing repair.
- Before review, the host replays current canonical/lineage/custody/admission/DefinitionTrace checks and supplies signed-task-bound inline `HOST_MECHANICAL_CHECKS`, scoped to mechanics only. Host failure ends incomplete; post-review integrity/envelope artifacts are never author deliverables. Exact repeated semantic candidate/evidence plus failed structured judgment stalls as `repair_stalled`; changed candidates may reseal and repeat Vera-before-Carren. No paraphrase detection or invented repair cap is claimed.
- Seal corrections follow actual operator policy, with no fixed allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. Complete typed diagnostics identify stable keyed paths and bounded context. A diagnostic containing only uncovered requirements may use a closed `SpecificationDraftRepair`; the host verifies its exact base/digest/diagnostic binding, applies only criteria that cover diagnosed keys (or key-appending replacements that preserve the existing criterion), rejects removals and unrelated edits, persists a new immutable draft revision, and revalidates the whole result. Other defects still require one complete replacement. An identical rejected digest or unchanged complete diagnostic set stalls before another correction is spent. Seal product and diagnostic refs remain separate draft-addressed version-1 operations. Every rejected draft has its own exact diagnostic, including the final rejection; `seal_diagnostics` is separate from semantic `repair_diagnostics`, and a negative rejected draft is never an accepted specification.
- No path plans, taskifies, approves action, mutates, or executes. Provider-free checks do not establish live-model completion reliability; a repeated authorized live cohort has not been run for this seven-skill fix.

## Flow diagram

`resources/flow.html` is the strict-JSON visual mirror of `DEFINE_FLOW`.
