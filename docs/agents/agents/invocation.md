# Agent Invocation — Dispatch, exact IDs, and mandatory capture

## Assembly

1. For direct/parallel/chain subagents, capture the current catalog once per tool invocation
   and resolve every requested name against it. Registered orchestration phases retain their
   separate registration-bound checks; catalog freshness does not authorize phase drift.
2. Inject optional static Domain Guidance before `<agent_boundary>`.
3. Add Project Index and current task context.
4. Strip approval/receipt secrets and memory-write configuration.
5. Preflight every YAML tool provider and every supplied artifact ID.
6. For direct/parallel/chain dispatch, pass exact YAML tools unchanged and verify active
   equality before the model prompt. For registered TypeScript phase selection or changes
   to tool activation, apply the full [binding runtime rule](discovery-and-tools.md#binding-runtime-rule),
   before session creation.

## Task contract

For workflow task construction or field changes, use [Invocation Context fields](../prompts/invocation-context-standards.md#required-workflow-context).
IDs may come from any agent, branch, run, or session. Before model use, owner code verifies
every supplied `input_artifacts` ID by exact manifest lookup and digest/length; missing or
corrupt inputs fail explicitly.
Do not put predecessor payload bytes, memory pointers, or name-only references in task
text.

Workers read needed IDs with `artifact_read` using explicit UTF-8 byte ranges and repeat
`next_range` until complete (`truncated: false`). Reads and continuation do not expire. If a
required ID/path is absent, they return `missing_input:` rather than searching memory,
`/tmp`, the repository, or historical sessions.

For substantial assignments, [Bounded Work](bounded-work.md) owns outcome boundaries,
context fit, task readiness, and semantic handoff. One fresh invocation receives one coherent
assignment; multiple tool calls and local correction may serve that outcome. Required
predecessor products must be available before dispatch.

## Completion

The execution owner automatically persists the canonical final assistant text (all `text`
parts of the final assistant message in content-array order, no inserted separator) and
immediately reads it back. A successful result is impossible if persistence or re-read fails. The exact ID is printed in result
text and retained in structured details. Thinking/reasoning and tool-call parts are excluded;
a final message with no text is canonically empty, never replaced by an earlier turn.

Before catalog workflow and direct workers settle, the shared requested-read guard replays
paired `artifact_read` calls and validated results from the active Pi session branch. Successful
text reads create obligations for their requested byte intervals, not every attached artifact.
A normal final answer with undelivered requested bytes receives exact continuation feedback
in the same session before capture. Verdict prose does not control the check. Repeated settlement
without new coverage of the previously missing bytes fails explicitly; activity alone cannot
renew it. Owner-side checks also refuse incomplete capture if a boundary hook was skipped.
Cancellation and provider errors are not continued. Observed reader unavailability permits an
honest incomplete report; malformed arguments or source-embedded markers do not excuse reads.

The guard does not infer needed inputs from prose, open untouched inputs, widen completed
subranges to EOF, or prove understanding. The full-read task obligation remains broader than
this mechanical delivery check. Raw branch evidence survives native compaction and reload;
no separate workflow ledger or change to accepted historical verdicts is introduced.

Process/model completion and exact response delivery are not semantic task acceptance.
A substantial handoff identifies the assignment, acceptance conditions met and unmet,
actual outputs/changes and revisions, checks/results, decisions to preserve, and incomplete
work. Penny checks appropriate evidence before accepting the task or dispatching work
that depends on its acceptance. Follow registered output formats; do not invent SUMMARY
fields or treat a transport-success chain as a task-acceptance gate.

For engine workflows, owner persistence/re-read occurs before the final closed `SUMMARY`
line is parsed into routing state. An explicitly opted-in phase may instead bind a versioned
registration-owned pure projection from the exact captured core to confidence and complete phase
details. This narrow [domain-standard exception](../prompts/role-and-domain-standards.md#domain-guidance)
preserves source bytes and signed provenance; it supplies no new judgment, tools or admission
authority. Unopted and host-private transports are unchanged. Append that routing-only line only when Domain Guidance
defines it; it does not replace complete output. No absent-from-selected-surface submission
tool is injected.

### Direct worker outcomes

Report execution, required artifact delivery and optional progress updates separately.
A worker can finish successfully even if its output cannot be persisted or read back.
That delivery failure blocks parent success. A failed progress callback alone does
not change execution or block success.

For the parent summary, apply [worker outcome classification](../../../.pi/extensions/subagent/worker-outcome.ts)
in this order:

- No results give `empty`. Any running worker or pending output delivery gives
  `running`, even if another branch has failed. Neither status establishes success.
- After settlement, use `succeeded` when all branches succeed. A mix of success
  and cancellation, execution failure or delivery failure gives `partial_failure`.
- With no successes, cancellation alone gives `cancelled`. Any execution or
  delivery failure gives `failed`.

Only `partial_failure`, `cancelled` and `failed` set the summary error flag.
Check both the classifier and the affected parent response, including a pending
delivery after completed execution.

For child diagnostics, [sanitize stderr](../../../.pi/extensions/subagent/child-stderr.ts)
before publishing an excerpt. Redact configured values across terminal formatting.
Discard empty normalized matches so a control-only value cannot corrupt ordinary
text. Count the truncation notice inside the character limit.

## Modes

- **Single:** arbitrary exact inputs → one persisted result ID → Penny.
- **Parallel:** branch-specific arbitrary inputs; each branch persists independently and
  returns a labeled ID. A branch persistence failure is a communication failure.
- **Chain:** previous step ID is automatic; each step may add explicit multi-source IDs;
  every step persists before the next starts; result text lists all step IDs.
- **Fan-in:** outputs from different runs/agents can be passed together to one consumer.

### Direct chain slots

[Direct chain input](../../../.pi/extensions/subagent/chain-artifacts.ts) puts the
automatic predecessor first, then explicit inputs in caller order. Keep one slot
per exact artifact ID in first-seen order. The predecessor occupies
`previous-step-output`. Number additional inputs by their one-based position
in the deduplicated list, padded to four digits. With predecessor A and extras
A, B, B, C, the extra slots are `additional-input-0002` and
`additional-input-0003`. Without a predecessor, numbering starts at 0001.
Preserve the full ordered upstream refs in output metadata.

## Recovery and compaction

Checkpoints retain compact refs, never payloads. Retry, clarification, restart, and partial
fan recovery reuse selected exact refs rather than reconstructing or searching for payloads.
Compaction preserves only code-proven
current-session subagent/skill refs, explicitly reused input IDs, and prior exact resume
index records in `[RESUME-REFS v2]`. Prose remains the primary orientation after compaction.
Large sets become one immutable handoff-index artifact; there is no global
artifact or memory scan.

## Verification

- [ ] Inputs are verified before model usage; needed reads continue through every range.
- [ ] Direct/parallel/chain dispatch asserts exact YAML equality; registered phase selection
      or tool-activation changes pass [runtime-rule verification](discovery-and-tools.md#verification).
- [ ] Complete output persistence and byte-for-byte re-read precede success/SUMMARY routing.
- [ ] Single, parallel, chain, cross-run fan-in, restart, and failure injection cover missing
      inputs, read/persistence failures, and exact final-text concatenation.
