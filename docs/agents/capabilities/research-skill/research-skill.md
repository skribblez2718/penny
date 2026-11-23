# Research Skill — Grounded synthesis product

## What

A TypeScript multi-agent workflow that decomposes a question, gathers cited evidence, produces a typed semantic draft, deterministically projects and seals one canonical `GroundedSynthesis` semantic core, verifies that core with Vera, optionally critiques report quality with Carren, and deterministically renders compatibility files.

## Current rules

1. Use research for complex or multi-source questions, not simple lookups or implementation when evidence is already sufficient.
2. [Invocation](../../agents/invocation.md) owns exact communication/capture; owner artifacts carry stage content and `SUMMARY` carries routing data only.
3. Caller mode wins; otherwise Piper declares it. No keyword detector selects mode.
4. Echo gathers evidence under actual operator policy, finite decomposition bounds and trusted-activity renewable inactivity leases, not a total elapsed-work ceiling.
5. Synthia emits a closed `ResearchSemanticDraft` containing semantic content and local indexes only.
6. Host projection/sealing assigns stable IDs, verifies exact excerpt containment/hashes and claim/evidence/source links, and derives active Echo provenance from the draft's cited history slots (deduplicated, at most 64) before sealing canonical bytes. Considered history is not the active-provenance list.
7. Vera reviews every core revision before optional report Carren; a Carren defect must return through Vera.
8. Host rendering is deterministic, idempotent, path-bounded, atomic, and crash-recoverable.
9. Research returns information products, not authorization to execute recommendations.
10. The [binding runtime rule](../../agents/discovery-and-tools.md#binding-runtime-rule) owns catalog tool selection; profiles lint static maxima. Context never expands tool authority, and recovery does not depend on memory.

## Request, budgets, and context

Owner code canonicalizes `ResearchRequest` before run mutation and persists exact admitted-request bytes. Use `verification_model_override`, `total_research_rounds`, `max_evaluator_attempts_per_loop`, and `caller_input` context for output shape. `validate_model`, `max_research_rounds`, `max_iterations`, and `report_format` survive only as internal runtime/checkpoint fields; caller admission rejects those spellings. Admission also rejects `rigor_escalation`, unknown fields, duplicate refs/bindings, and caller host ceilings.

Quick and Standard default to no critique; Deep defaults to plan and report critique. The request can explicitly set `critique_passes`. No mode supplies a finite research-round, evaluator, semantic-repair, or correction count. The playbook applies the projected `total_research_rounds` when present and bounds decomposition to `min(max_sub_queries, max_fan_width)`; registered engine repair routes honor the actual iteration limit and reserved attempts. Do not turn an absent limit into a default count.

Worker admission and recovery use the shared `LivenessController` policy, admission, snapshot, and phase-attempt projections, not a separate Research budget payload. The registered `penny.research-budget-policy.v1` label identifies that binding; it is not the liveness wire version. New runs use V3 renewable inactivity leases, not total elapsed-work or per-run call quotas. Host states consume no model turns/tools. Research inference effort comes from the durable liveness preset: bootstrap `high`, Quick `low`, Standard `high`, Deep `xhigh`. Unknown Research presets fail closed; non-Research inference defaults are unchanged.

New owner-resolved bindings write metadata-only `penny.context-source-ref.v2` envelopes. Versioned documents bind an exact revision for a declared role and scope; an approved-KB binding names an exact pre-resolved result and stays advisory; fixed `caller_input` supplies output-shape guidance only to Synthia, report Carren, and Vera. It does not require external approval. Neither `evidence_context` nor `legacy_context` is a resolver envelope.

External bindings require bounded pre-resolved admission snapshots and async trusted in-process adapters. V1 envelopes are read only for already persisted selections: resume checks the exact original bytes and manifest identity without rewriting them. Both versions require current resolver-v2 checks before model use. A historical selection cannot authorize a wider scope or disposition; admit a new binding. After restart, fixed caller context must recover the same bytes, verified by digest and length.

External re-resolution runs under a host-owned renewable inactivity boundary and `AbortSignal`. Cancellation, inactivity, provider failure or non-settlement, stale metadata, drift, and revocation fail closed before the model. Only trusted observed progress renews the lease. Invocation is deferred so cancellation can win before start; JavaScript cannot preempt CPU-infinite synchronous code after an adapter starts. Run untrusted adapters behind an interruptible worker or process boundary. Research does not query, ingest, promote, approve, or write to the KB. Private KB bodies stay out of checkpoints, generic artifacts, semantic cores, receipts, renders, envelopes, and telemetry. Context never changes YAML tools.

## Bounded considered history and cited active provenance

Research retains every exact collected Echo artifact, including earlier revisions, in append-only checkpoint history. The synthesis slot table maps stable zero-based history indexes to exact IDs; later evidence appends slots without renumbering earlier ones. Synthia, Vera, and optional report Carren receive the complete exact history, admitted request/scope, and latest core/draft/review context. No lossy summary or last-64 window substitutes for those artifacts.

The host derives **cited active provenance** from the distinct history slots named by `ResearchSemanticDraft.evidence`, ordered by history index. Repeated citations count once. Core `provenance.evidence_artifacts` and its direct Echo upstream refs contain only those cited artifacts; the exact Synthia artifact's upstreams retain all considered history. Every excerpt must still occur verbatim in its addressed artifact, and every claim/evidence/source relation must resolve.

The existing core bound stays **64 distinct cited artifacts**. The existing catalog handoff stays **256 total input refs**, including request, context, drafts, core, and review refs; the existing **32,768-character directive task bound** can refuse earlier. Slot schema indexes are 0–255, but only actually supplied slots resolve. If the complete history/context cannot fit transport, or a draft actually cites more than 64 distinct artifacts, Research returns explicit `incomplete/met:false`, retaining history, the draft, and any earlier accepted core. Capacity is not a semantic-correction loop. This is one bounded core, not unlimited partitioning.

Preserving history is not automatic proof of semantic coverage. Synthia must preserve material scope obligations and counterevidence; Vera and Carren must compare the core against the complete supplied history and reject consequential omissions or conflicts, including uncited ones. Deterministic containment and relation checks cannot in general detect an omitted natural-language contradiction. Fixture-oracle tests demonstrate that the real review route can reject such an omission; they do not establish live-model reliability.

## Typed ports and product graph

- `prior_grounded_synthesis` is a semantic product import: exact canonical `semantic-core` bytes matching the GroundedSynthesis validator.
- `evidence_context` is a typed `penny.evidence-context.v1` packet read via `artifact_read`. It supplies evidence context and source references; it is not a native Research request, product, approval, or proof.
- `legacy_context` is an active non-semantic port despite its name. It accepts exact `agent-output` refs labeled `penny.research-legacy-agent-output.v1` v1. Untyped `agent-output` is rejected.

The sole active output port is `grounded_synthesis`. The latest semantic-core ID is returned and chain-forwarded unchanged. `legacy_report_artifact` remains recognized compatibility schema only.

```text
semantic core
  ├─ Vera grounding receipt
  ├─ optional Carren quality receipt
  ├─ host deterministic-validation receipt
  ├─ report render
  ├─ sources render
  └─ README render
        ↓
research product envelope
```

The research product envelope is graph evidence, not output-port authority and not the separate W7 completion-admission envelope.

## P3 topology

- **Quick:** intake → researching → Synthia typed draft → host projection/core sealing → Vera → rendering.
- **Standard:** intake → planning → researching → Synthia typed draft → host projection/core sealing → Vera → rendering.
- **Deep:** intake → planning → plan Carren → researching → Synthia typed draft → host projection/core sealing → Vera → report Carren → rendering.

Vera evidence gaps route to Echo; synthesis/core defects route to Synthia. Report Carren quality defects route to Synthia, deterministic projection/sealing, Vera, then Carren again. No changed core reaches Carren, rendering, or completion directly.

## Deterministic rendering and terminal truth

Renderer `penny.research.compat-markdown.v1` consumes only immutable validated core bytes/ref. A durable intent freezes core binding, exact target bytes/digests, operation identity, and host receipt time. Render artifacts precede no-follow file materialization with exact temporary names, file fsync, atomic rename, directory fsync, matching-file adoption, and full-set verification.

Positive completion requires latest canonical core and lineage, no unsupported/blocking work, same-core Vera PASS, same-core Carren PASS when enabled, no exhausted required budget, exactly three matching renders/files, host deterministic-product PASS, exact envelope graph, semantic-core terminal output, and central admission from `rendering` with zero blockers. Disclosed non-blocking uncertainty may set `qualified:true`; it waives nothing.

Non-positive outcomes preserve best exact partial refs and create no complete product envelope. Decoder-only `rigor_escalated:false` stays absent from new public results.

## Qualification scope

See [Research Reference — Qualification evidence](../../../../.pi/skills/research/resources/reference.md#qualification-evidence) for the historical result and evidence limits; it is not fresh or current qualification. Deterministic PG3 and offline test conformance do not establish live-model reliability or golden-template certification. Child-workflow Gate 2 remains `not_run`.
