# Subagent Extension

Delegate specialized work to fresh Pi subprocesses while preserving every complete output
as an immutable artifact.

## Modes

```typescript
// Single
subagent({ agent: "carren", task: "Review the design." });

// Parallel — each branch may receive its own multi-source inputs
subagent({
  tasks: [
    { agent: "annie", task: "Analyze A.", input_artifacts: ["art_<id>"] },
    { agent: "carren", task: "Critique B.", input_artifacts: ["art_<id>"] },
  ],
});

// Chain — previous output is automatic; extra exact IDs are optional
subagent({
  chain: [
    { agent: "echo", task: "Collect evidence." },
    { agent: "annie", task: "Analyze {previous}." },
    {
      agent: "synthia",
      task: "Integrate {previous} with the additional review.",
      input_artifacts: ["art_<review-id>"],
    },
  ],
});
```

`{previous}` is an instruction marker only. Payload bytes are never substituted into the
task. The next step receives the previous exact artifact ID automatically.

## Exact communication

`input_artifacts` is an arbitrary-size unique list of exact IDs from any run in the current
opaque project partition. Before spawn, the owner performs exact manifest lookup plus
digest/length verification. A missing or
corrupt ID fails before model usage. There is no same-run restriction, grant creation, or
artifact authorization environment.

Workers read needed IDs with `artifact_read` and repeat with `next_range` until complete.
They must not recover another agent's output by memory search, repository search, `/tmp`
search, or a name-only pointer.

Before a normal final response settles, the shared requested-read guard checks actual
`artifact_read` calls and returned byte intervals on the active Pi branch. Unfinished requested
ranges trigger same-session continuation; repeated settlement without relevant read progress
fails the worker. A post-print owner check prevents successful exit if the SDK hook is skipped.
The check survives compaction/reload, respects observed reader unavailability and cancellation,
and does not open unused inputs or widen completed subranges. It establishes delivery only,
not semantic review or task acceptance.

Every final assistant response—including a valid empty response—is persisted and re-read
before end-to-end success. Persistence failure is a typed communication failure, never a
best-effort warning, but it remains separate from the already sealed worker terminal outcome.
A worker may therefore be truthfully `completed` with `output_delivery=failed`; delivery failure
never rewrites completed process/model truth. The parent aggregate is nevertheless `failed` when
no branch has end-to-end success, or `partial_failure` when successful siblings remain. It can never
be `succeeded` beside a required output-delivery failure or Pi `isError`. Results print IDs in
model-visible text:

- single: one exact-output block;
- parallel: one labeled ID per branch beside the bounded preview;
- chain: every step ID in order.

`details.outputArtifactRefs` retains the schema-v2 refs for renderers and compaction.

## Terminal outcomes

Every started worker seals one structured `terminalOutcome` before artifact persistence:

- `completed (assistant_completed)` requires a structured assistant `message_end` with a
  successful stop reason plus observed process exit and stream close;
- `cancelled` distinguishes caller/scope cancellation from an assistant cancellation. Actual
  caller abort before spawn (including asynchronous browser acquisition) records
  `processState: cancelled_before_spawn`, with exit/close observations false and no synthetic
  output artifact. Unrequested admission/readiness refusal remains failed;
- `failed` distinguishes process lifecycle/setup, process exit, missing structured terminal,
  assistant error, and malformed terminal failures.

The historical `agent_end` event remains diagnostic and is not required for structured success.
Success-looking output text is never parsed as status. `details.outcome` separately counts execution
completion/failure, required artifact states, end-to-end success, and optional streaming callback
failure. Single, parallel, and chain model-visible output starts with the same aggregate status.
Streaming updates are best-effort: a throwing or closed update callback is recorded as
`streaming_update=failed` without changing completed worker truth or parent success. Required
artifact failure stops a chain; optional streaming failure does not. Late output after the process
close boundary is ignored. Browser retirement settles before sealing; `browserCleanupFailed`
forces a lifecycle failure rather than clean completion or cancellation.

## Tool authority

`.pi/agents/<agent>.md` YAML `tools:` is the exact model-visible surface.

- Missing, empty, duplicate, or unknown entries fail before model invocation.
- The runner passes the exact list through `--tools` with no additions, removals,
  trust-profile stripping, conditional `artifact_read`, or `--exclude-tools` override.
- Every provider extension is loaded so declared names can register. Missing optional
  backing services remain visible and return typed operational errors when called.
- Static catalog checks validate tool names and ceilings without adding to or altering the
  runtime list.

The runner force-loads Penny's extension modules independently of the worker cwd. Loading
extension code and activating a model tool are separate surfaces.

## Session-owned persistent browser join

When PRIMARY explicitly selects persistent browsing, the subagent extension requests its
host-only `BrowserDispatcher` over Pi's existing event bus, using the actual SDK session-manager
object. The event name/session label is not authentication. The owning closure enforces
retirement and resolves the freshly selected catalog file/tools to an already provisioned
own-role profile under PRIMARY's namespace and config origin. It never forwards PRIMARY's
profile, provisions a role or starts infrastructure. Authenticated tests resolve a separate
own-role `application-test` profile; ordinary/test PRIMARY bindings must also be paired.

All three modes pass that port to `runSingleAgent`. The parent owns preparation, controller
credentials, activation and revocation through child stream settlement. Descriptor 3 carries
only scoped worker bootstrap plus effective channel/output policy. It is not stdin, stdout,
argv, environment, prompt or workflow state. Pending/failed caller context surrounds real
resource loading, including Jiti-loaded Browser. A bounded ready/ack exchange connects the
child only after the parent's activation acknowledgement. Native Pi print mode is retained;
public host `Agent.prepareRequest` keeps the early active-set/cancellation gate, while
`Agent.streamFunction` checks both actual SDK active names and final provider declarations
from `getCurrentTools(context.messages)` after SDK loadout/context projection, before owner
activation and provider dispatch. Hidden or transformed declarations cannot pass on active
names alone. Deferred/callable tools and description loadouts retain their SDK semantics;
conversational declarations must still equal captured YAML. Native tool-less compaction and
branch summaries are distinguished by `session.isCompacting`; bug-report summaries use a
request-local scope around the public `summarizeForBugReport` entry point. These internal
requests retain active-set/cancellation checks but do not activate a browser lease. An empty
conversational projection is not exempt. Ordinary swallowed hook exceptions are not the gate. A direct scoped invocation is not transferable: reload/session replacement
retires it and later guards refuse rather than adopting a disposable browser.

An unavailable provisioned host leaves the YAML tools visible with typed call errors.
Missing/ambiguous/foreign bindings refuse. No opt-in, or explicit clean/disposable selection,
preserves disposable execution in separate processes. Completion/cancellation/crash retires
only the child's attachments; no mutation is replayed and the shared browser/profile survives.
The compiled `browser-dispatcher` and `browser-child-handshake` exports are the host API handoff;
registered `PiAgentClient` integration is implemented through the skill/service/model-client
join with registration-bound tool and policy checks. This describes source support, not live
qualification. Credential rotation, supported catalog-binding disposition and broader operator
lifecycle remain separately authorized work; no rebind/reset API is implied, and role-generation
refusal is unchanged.

## Discovery

The sole local catalog is `.pi/agents/*.md`. Discovery requires:

- a filename-matching `name`;
- a description;
- a non-empty, duplicate-free `tools:` list;
- optional model/provider/thinking settings.

Each tool call resolves names and captures definitions from fresh discovery. The name schema
is a non-empty string, not a frozen enum: prompt/model/thinking/tool edits, additions and removals
do not require `/reload`. Unknown names and unavailable YAML providers refuse before dispatch;
exact tool activation is still checked before the prompt. In-flight workers keep their captured
configuration. The provider-visible routing descriptions are a registration-time snapshot;
`/reload` refreshes them and is still needed after changing extension code. Orchestration's
registration-bound drift/recovery checks are separate and unchanged. Discovery never queries
durable memory or infers remote service presence.

## Prompt assembly

The worker receives the transformed Cognitive Frame, the selected role definition, the
canonical project index, and the task. Optional `skillContext` is caller-supplied task context,
not system authority; the runner places it with the task below the final system boundary.
Engine-backed skills bind their static canonical documents and phase guidance through their
registered prompt contract instead.

## Durable Pi sessions

Worker sessions remain Pi JSONL, but their `--session-dir` is now the current catalog-bound
`subagent-sessions/<agent>/` directory below Penny's state root. The runner no longer
deletes the session directory in `finally`; history and recovery can inspect completed
worker sessions after process exit. Prompt scratch files remain temporary and are deleted.

Each worker session records a path-free custom metadata entry with project ID, agent name,
parent-session ID, and invocation ID. Completed owner-controlled JSONL files use a 30-day,
500-file-per-agent retention policy. The runner never follows or removes symlinks, hard links,
foreign files, broadened-mode files, unrelated files, or sessions modified within the last day.
Before migration, invocation fails before spawn with a typed `STATE_UNINITIALIZED` preflight
instead of a generic agent failure.

## Isolation

Each worker has fresh model context and an exact tool allowlist, but runs with the invoking
user's OS permissions. Receipt/approval secrets and memory-write/logstream configuration
are stripped. This is not filesystem/process isolation; use an external container or VM
for untrusted or unattended work.

Each extension instance owns a bounded child-lifecycle scope. A child finalizer is fully constructed
before scope registration. Setup failure, admission/limit rejection, caller cancellation, process
exit, output-drain timeout, and session shutdown all converge on one idempotent bounded finalizer.
Rejected or partially set-up children receive a non-throwing fallback finalizer; shutdown races share
the same promise, attempt cleanup once, and do not replace a terminal outcome already sealed. The
scope becomes permanently closed as soon as finalization starts. Admissions during finalization and
all admissions after its promise resolves are rejected into their own bounded finalizer and cannot
reopen the scope.

## Limits and verification

- Maximum parallel tasks/concurrency: 25.
- Canonical output concatenates all final assistant `text` parts in order, with no inserted
  separator; reasoning/tool-call parts are excluded.

```bash
bun run --cwd .pi/extensions/subagent test:unit
bun run --cwd .pi/extensions/subagent test:integration
# Includes live-local child-process lifecycle coverage; no model or network call.
```

### Exact model IDs and portable aliases

Catalog `model:` defaults accept exact configured IDs or case-sensitive Pi registry names such as `sol` and `terra`. Omit `provider:` for provider-portable defaults; an explicit provider scopes lookup. The shared `@penny/orchestration` resolver matches exact ID first, then exact name, refusing missing or ambiguous matches without provider-order or fuzzy fallback. Pi owns the configured agent directory, including `PI_CODING_AGENT_DIR`; no hardcoded home config is used.

A bare invocation `model` override retains a catalog provider when present; `provider/model` replaces it (the first slash separates the provider). Skill profile rows use `agent provider model-id-or-alias`, with an explicit provider and whitespace-free selector. Publications retain aliases; executions bind concrete pairs for the interval. Existing profile precedence, mandatory phase model requirements and use-time availability checks still apply. A fresh eligible resume may re-resolve. See the [model profile guide](../../../docs/humans/skills/model-profiles.md).
