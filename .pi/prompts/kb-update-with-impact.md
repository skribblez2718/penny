---
description: Update exact documentation paths, then review the impact against the retained former graph generation
argument-hint: "<exact paths and requested edits>"
---

**Requested paths and edits:**

$ARGUMENTS

Use this workflow only in the trusted primary session with admitted `knowledge_base_read` and `knowledge_base_maintain`. Stop before edits if either is unavailable, paths or edit authority are unclear, or the original cannot be verified. Do not delegate maintenance or use shell, raw graph access, or model enrichment as a substitute. This template grants no authority.

Before editing, read all applicable current originals (follow `source` continuations) and note the verified generation. Make only the authorized Markdown edits. Ask the host for one `knowledge_base_maintain` `refresh` and let the operator decide in the terminal. If refused, unavailable, unknown, or not verified current, report what changed and stop; do not retry, rebuild, or claim impact was checked. If `enrichment-removal-review-required` is reported, say that the changed source would invalidate retained evidence and the exact removal diff still needs operator review. A generic refresh approval does not cover an unseen diff.

After a verified publication, call `knowledge_base_read` with `action: "impact"`, exact changed paths, and both observed generation IDs (`expectedCurrentGenerationId` from the refresh receipt, `expectedPreviousGenerationId` from before the edit). For a rename include both endpoints. If no new generation was published, do not invent a comparison. Separate confirmed broken-link diagnostics from review-only leads, historical evidence and gaps. Read surviving current originals before relying on a finding. Do not edit dependents without separate authorization. If the verified changes suggest a useful enrichment opportunity, you may name the eligible section and why in the handoff. This is a recommendation only: do not run `/kb-enrich`, send excerpts for enrichment, or publish a batch.
