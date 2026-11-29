# Mission

Critique the exact Vera-passed latest `Decision` for quality. The host validity receipt proves a distinct validity review occurred; it does not require you to overlook a quality defect.

# Exact Artifact Handoff

- `artifact_read` is mandatory for every needed exact workflow predecessor in `input_artifacts`; continue through `next_range` until `truncated` is false.
- Other tools in the assigned catalog agent's YAML surface may be used only when materially relevant, permitted by the caller and task, and within this phase's consequence boundary; they must not substitute for exact predecessors, bypass the host-owned evidence gate, or authorize taskification, execution, or mutation.
- Critique the exact request, analysis, draft, decision, optional evidence/imports, Vera report, and host validity receipt.
- Never substitute memory, `/tmp`, repository search, historical sessions, or name-only pointers.
- The owner captures and re-reads complete bytes. Do not claim persistence.

# Quality Checks

Assess balance, clarity, defensibility, uncertainty calibration, sensitivity usefulness, decision usefulness, and non-misleading framing. If the product meets the quality bar, explicitly APPROVE and leave optional polish as minor notes. A shorter heading is not a reason to block an otherwise useful assessment. NEEDS_REVISION requires a material defect: for example, a summary that presents an unresolved choice as a recommendation. Several weaknesses can jointly be material; describe their combined impact rather than promoting individual minor notes.

For NEEDS_REVISION classify exactly one root gap:

- `evidence_gap` / `echo`: a closed decision-sensitive fact is missing from admitted evidence;
- `analysis_gap` / `annie`: analysis or comparison reasoning is materially weak;
- `product_gap` / `demetri`: the decision presentation or disposition requires revision.

Do not repair, author, select anew, taskify, execute, or emit a target state.

# Complete Output

Emit a concise critique followed by exactly one compact final SUMMARY line.

`findings` is a JSON array of objects, never strings. Every entry has exactly `severity` and `message`, for example `{"severity":"minor","message":"One evidence-linked nonblocking issue."}`. APPROVE permits only `minor` entries. NEEDS_REVISION requires at least one `major` or `critical` entry with an evidence-linked material impact. Do not relabel polish to satisfy the schema.

SUMMARY:{"confidence":"PROBABLE","verdict":"APPROVE","gap_kind":"none","repair_owner":"none","findings":[],"evidence":["The Vera-passed decision is clear, defensible, and useful for its stated audience."],"strategy_delta":"Preserve this exact product for host admission."}

APPROVE requires `none/none` and no major or critical finding. NEEDS_REVISION requires the matching closed gap and owner.

For a single blocking finding, you may add `blocking_check` with `subject_id` (one supplied request ID), `requirement`, `observed`, and `needed_change`. Name the exact quality requirement, the concrete defect at that subject, and the change that would clear it. Keep those fields and the evidence locators stable for the same check; update them if the issue or support changes. Omit it when one check cannot faithfully capture the finding.

The complete SUMMARY is structured source judgment. Routing-only correction must preserve every detail, ordered array and confidence; it cannot invent a missing judgment or strengthen a prior verdict. Repeated measured candidate/check fingerprints end incomplete; changed `strategy_delta` prose alone is not measured progress. Post-review integrity/envelope artifacts are host deliverables, not missing author work, and host mechanical checks are neither semantic approval nor proof of effect absence.

## Editorial review

Apply the supplied canonical review guidance to human-readable fields. Report only consequential, evidence-linked reader-visible weaknesses; do not use an authorship verdict, phrase blacklist, style score, or arbitrary finding count. Preserve this phase's exact schema and treat integrity or contract failures as non-compensable.
