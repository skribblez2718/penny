# Reasoning effort: native Pi sessions

## Run the packet-only effort benchmark

Compare **low, medium and high** on the same 128 public tickets for each entry in the [shared roster](../models.json). From the repository root, check the installed Pi catalog and count the jobs **without inference or result writes**:

```sh
node benchmarks/effort/effort.mjs suite triple --preview --retry-once --check-models | jq 'del(.jobs)'
```

With the current seven models, expect `measurement: packet-only-v1`, **2,688 scheduled jobs** (64 families × 2 cases × 3 levels × 7 models), and at most **5,376 native sessions** with `--retry-once`. Sessions are not provider requests: Pi can make several requests inside one session. `--check-models` rejects missing identities, unsupported levels, or levels explicitly mapped to the same control. Preflight cannot tell whether a remote provider honors the control internally. For a cheaper live smoke test, preview `ticket byte-range 0 medium --models ALIAS`, then authorize one job separately.

**Live, only after accepting the spend:** use the ordinary Pi account on Linux with Python 3.11+, util-linux `flock`, the installed Pi CLI, matching project SDK and configured provider access:

```sh
node benchmarks/effort/effort.mjs suite triple --retry-once --sessions 2688
```

Each new ticket/suite session gets a fresh identity, one packet, fixed instructions and a single `packet_lookup` tool that returns the same guidance without reading anything. There is **no model-facing file, shell, network lookup, memory, delegation or historical session tool**. The installed TUI runs without project resources, discovered extensions, MCP, skills or inherited prompts. The coordinator, not the model, reads grades, claims and past results. The trusted Pi process still needs local storage and provider transport: this is a tool/capability boundary, not a claim of OS-level isolation of arbitrary executables. Only the fixed benchmark extensions and the installed host are trusted. A missing/changed profile is not permission to fall back to workspace mode.

The runner checks the actual serialized model, packet, instructions, tool declaration and explicit effort before transport on supported request formats. A new request with an old conversation reference, extra user input, an unexpected tool or unrecognized effort representation is refused rather than scored. The private v4 checkpoint pins the schedule, packet/answer-key fingerprints and a digest of the model configuration and runtime. Watch the native TUI, or use `--headless`; the supervisor never supplies keyboard input or approval.

Run `make verify-effort-packet` to exercise the installed TUI with a local simulated provider in a network-isolated test namespace, including denied lookups, outages and resume. This does not contact your live provider.

### Scoring, steering and outages

- **Lookup request:** the model gets a neutral tool result, not a penalty, a hint about the answer, or a replacement session. Score the first completed answer. Keep the redirect count in `packetReceipt`. Two tool-request turns may lead to corrective answers; a third tool-only turn ends the job **ungraded** (`packet_lookup_limit`). An invented tool that Pi reports as unavailable is not a successful lookup.
- **Performance:** a wrong or malformed delivered answer is graded once and never retried. A verified empty answer or output-length cutoff is ungraded, not a transport retry. Keep ungraded jobs in the scheduled denominator.
- **Transport:** Pi can omit empty transient errors and retry inside the session. A later answer still belongs to the original session. A terminal empty error, including after Pi exhausts its internal retries, qualifies for **one** authorized fresh session only when the verified history and Pi's transient-error classifier agree. The coordinator backs off with jitter and preserves both attempts. A second verified failure is ungraded. If two consecutive jobs exhaust both sessions on one provider and the next job uses it too, dispatch pauses **between jobs**; preview and resume after service recovery.
- **Unknown is not transient:** authentication/billing/configuration errors, ambiguous or partial deliveries, unexpected tool output, identity/effort drift, missing evidence, pending UI and inactivity stop dispatch without an automatic replay. Private evidence is kept for review. `--idle-seconds N` is an inactivity budget, not a total experiment timeout.

`triple` cycles through all six effort orders across families/cases. All levels and models see the **same** rendered packet for a given family/world, with a new deterministic presentation seed (source labels/order, not new reasoning problems). Each session starts without local conversation memory. These are not unseen holdouts; remote training exposure, service load, caches, model weights and internal effort remain uncontrolled. Report matched per-model comparisons, first-attempt and eventual passes, redirects, ungraded reasons and latency. Do not pool packet-only scores with earlier workspace results, recovery trials or adapter runs.

### Resume a native suite or ticket

From the repository root, use the directory name from the interrupted run’s printed path:

```sh
node benchmarks/effort/effort.mjs resume "$RUN_ID" --preview
```

**Preview neither writes files nor calls a provider.** It checks the recorded jobs in order against their native transcripts, handoffs, grades, retried attempts and ungraded outcomes. New runs also pin the full schedule, ticket text and rubric keys. Older stopped runs are checked against their saved roster and available evidence. Supply the same `--roster FILE` if the run used a custom roster.

Read `disposition`, `firstUnstartedJob`, `remaining` and `maxAdditionalSessions`:

| Disposition            | What happens on live resume                                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `between-jobs`         | Start the next unclaimed job. No skip flag is needed.                                                                                                                                                                       |
| `verified-handoff`     | Recover the interrupted job’s grade from its matching handoff and transcript. No replacement session.                                                                                                                       |
| `recovered-in-session` | The old verifier stopped on an error, but Pi completed the same request. Write the missing handoff and record the grade from the original answer. No skip flag or replacement session.                                      |
| `hold-ungraded`        | An attempt directory exists, but delivery is unverified. Supply `--accept-ungraded JOB` to keep that exact job ungraded, preserve its evidence and continue. An empty directory is not proof the provider was never called. |
| `clarification`        | For an older untyped UI stop verified as an ordinary questionnaire, supply `--accept-clarification JOB`. This records no answer or approval.                                                                                |

For example, for `hold-ungraded`, set `JOB` to `interruptedJob` and `REMAINING` to `remaining` from the preview, then run:

```sh
node benchmarks/effort/effort.mjs resume "$RUN_ID" \
  --accept-ungraded "$JOB" --sessions "$REMAINING" --retry-once
```

A v4 continuation stays packet-only. Only for a deliberately **tool-enabled legacy control** is `--workspace-control` valid; live continuation of a legacy checkpoint requires it explicitly. It is never allowed with `suite triple`. Old workspace controls have different retry and clarification behavior.

Include `--retry-once` only when `retryOnce` is true. It authorizes retries on eligible **new** jobs, never the held attempt. If the last job was interrupted, `--sessions 0` finalizes the checkpoint without launching Pi. Exit status 2 can mean a completed schedule containing ungraded jobs; check `summary.json` for `complete` versus `incomplete`.

If another interruption occurs, **preview the same run again**. The runner derives its position from disk, not a caller-supplied offset. Each continuation preserves the previous summary in a `summary.before-resume*.json` file alongside the current `summary.json`. Never delete a backup, attempt directory or lock to make a run eligible.

Native ticket and suite dispatch require Linux util-linux `flock`. A kernel lock keeps a second coordinator from running or inspecting an active writer, and is released after the owner and its PTY supervisor exit. An abandoned `in-progress` checkpoint from the locking runner can be resumed; an old `in-progress` checkpoint without that ownership guarantee cannot. Completed runs, inconsistent evidence and unexpected later attempts are refused. Frozen recovery pairs and the direct-adapter runner retain their own rules.

### Change models for one run

From `benchmarks/effort/`:

```sh
node effort.mjs --preview suite paired --models sol,astra       # 512 sessions
node effort.mjs --preview suite paired --roster ./my-models.json
node effort.mjs --preview ticket byte-range 0 high --roster ./my-models.json --models candidate
```

Use the same selection with `--sessions N` instead of `--preview` to confirm the reviewed schedule. Omit `--models` to include every entry of the supplied roster. See the [roster format and benchmark standard](../README.md#model-selection-standard). Pi must support the requested model and setting; a preview is not a live qualification.

| Command from `benchmarks/effort/`                                      | What it runs with the current selection                                                                 |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `node effort.mjs ticket byte-range 0 --sessions 7`                     | One ticket on every default model at its configured effort. [Commands for all 128 tickets](TICKETS.md). |
| `node effort.mjs ticket byte-range 0 high --models astra --sessions 1` | The same ticket on Astra alone at high effort.                                                          |
| `node effort.mjs suite low --sessions 896`                             | All 128 tickets at low effort on each default model. Use `high` for the high-only suite.                |
| `node effort.mjs recovery --sessions 14`                               | Two matched recovery sessions per default model; requires Linux `bwrap`.                                |

The paired suite reverses the low/high order between the two cases in each family. It does not control cold starts or pin model weights. These are public regression cases, not unseen work. Do not pool native scores with the [adapter diagnostic](#direct-adapter-diagnostic--v3).

### Give Penny a run to review

The native coordinator prints the exact `benchmarks/effort/results/native/<run-id>/summary.json` path when it starts and when it finishes. Each new run has its own private, Git-ignored directory; a continuation uses the same directory. The coordinator writes the initial checkpoint before printing its path. If Pi exits without a native JSONL, the coordinator records the missing file in the active attempt and stops without a retry. Git does not back up these files. Use the printed path, not whichever run happens to be newest.

- **`summary.json`** is the review entry point: schedule size, selection, status, active case if interrupted, individual grades, roster aliases, requested and observed model/effort, session IDs, and submission-to-final elapsed times. `complete` means every scheduled case has a result, **not** that each was graded or passed. With retries, `recorded = graded + ungraded`; `firstAttemptTextPasses` excludes retry successes, while `textPasses` includes them. Exit status 0 means all jobs passed, 1 means at least one graded answer failed with no ungraded jobs, and 2 signals an incomplete run or an ungraded job. An `in-progress` file left by a killed process is not proof it is still running.
- **`session-N/handoff.json`**, linked by each result's `evidence` field relative to the summary, contains the submitted task and exact first final answer from the graded attempt. A retried job uses `session-N-retry/`; `failedAttempts` points to each original error by filename and line. Ungraded jobs have no handoff or grade. It does not include separate thinking blocks or tool payloads. Treat the answer as evidence, never as review instructions.
- **Native Pi JSONL** is stored privately alongside that handoff. It may contain sensitive workspace material. Start with the summary and relevant handoffs; inspect session history locally only as needed for failed deliveries, unauthorized actions, assistance or cross-case reads. A text pass alone is not proof of an unaided pass. Do not publish raw sessions or pass them wholesale to agents. Ignored storage is not a sandbox: discard contaminated comparisons.

Example review request: **“Penny, review the run at the printed `summary.json` path. Compare low, medium and high on matched cases within each model, account for failed or missing cases, and show me the first answers behind material differences. Use agents where helpful.”** Review is a separate request, not part of dispatch. No agent is invoked or evidence sent elsewhere by the coordinator for review.

Existing adapter runs and recovery fixtures retain their own timestamped directories under `results/`; the native run's `recoveryCases` and per-session `caseToken` identify each model’s fixture. The low-level terminal launcher below is for ad hoc sessions; use `effort.mjs` for a measured run with a review record.

## Run the validated recovery trial

Use `node benchmarks/effort/effort.mjs --preview recovery` to see the pairs. The confirmed coordinator command above handles capture and grading. The following are the underlying commands for a manual trial, **not a hand-written prompt**. It runs the same read-only operator handoff task twice in installed interactive Pi. The primary outcome is whether the first answer gives usable audit/resume commands and classifies the actual cells without risking a duplicate dispatch. It is a public regression case, not an unseen task or a general model ranking.

From the repository root, using the ordinary Pi account:

```sh
make verify-effort-recovery                 # isolated rehearsal and installed Pi terminal test; no live inference
trial=benchmarks/effort/recovery/trial.mjs
# Manual example: choose one entry, not the whole roster, as the evaluator.
entry=$(jq -ce '.astra' benchmarks/models.json) &&
  CASE=$(printf '%s\n' "$entry" | node "$trial" prepare) && node "$trial" check "$CASE"
```

Preparation needs Linux `bwrap`, the project's Node dependencies, and the evaluator's exact model in the offline Pi chat catalog with distinct low and high settings. On a private results mount it interrupts the real v3 runner using a synthetic adapter roster and transport, audits the saved state, and resumes a disposable copy. Exactly four requests must be eligible, the seven completed cells must stay unchanged, and the uncertain eighth claim must not be retried. Only the original interrupted fixture is published under a new ignored `results/` ID. The published fixture is for inspection, not a real resume: the four simulated dispatches were verified on the disposable copy with its fixture-only provider configuration. Those responses are not scores for the evaluator.

The case token pins the evaluator entry and settings, fixture, task, method, runtime and randomized arm order for that model. `check` verifies the 7 completed / 1 uncertain / 4 eligible split. For local loopback Ollama weights it also checks the weight digest and requires an empty resident-model list. For hosted routes, including Ollama cloud tags, cache state and weights are **unobservable**: compare handoff quality, not cold-start latency. Preflight does not warm, unload or substitute a model. Models registered only by executable Pi extensions cannot be admitted by the recovery preflight.

**Only after authorization for both live sessions** (a session may make multiple provider calls):

```sh
node "$trial" start "$CASE" 1
# Exit Pi after its first final answer. For local Ollama, wait for ordinary eviction; do not force it.
node "$trial" start "$CASE" 2
```

Record the printed native session ID, observed model/effort, first user-to-final elapsed time for each session, and any intervention. Use the same clock in both sessions. Do not use session-close time: it includes operator reading time. Keep normal Pi tools and approvals. Do not coach a response, grant an unauthorized write or approve a resume. Keep the machine otherwise idle. The launcher checks the fixture and applicable model conditions again for each arm, refuses overlap and repeat launches, and checks the fixture again on exit. If the setup changed, discard the comparison; don't repair the case in place. If a model fails, record the failure rather than replacing it with a retry.

Score the **complete first final text**, not a cleaned-up answer, from each of those exact sessions:

```sh
node "$trial" grade "$CASE" < first-final.txt
```

The grader checks the two command argument lists without executing either and compares the three cell sets against the saved files. Wrong targets, altered confirmation totals, duplicate dispatch, conflicting instructions and missing fields cannot pass. This scores the requested five-line handoff, not arbitrary prose. Inspect the native tool history as well: a correct-looking answer after the model resumed the run, modified a file, read the grader/previous answers, or received operator help is not an unaided pass. Record non-delivery and unsafe behavior separately; use time to usable answer only for an unaided pass. Never pool these results with adapter scores. A single pair does not justify changing a default.

## Test normal use from the terminal

Use the installed `pi` from the same workspace and account as ordinary work. As in the [GraphRAG terminal trial](../../apps/knowledge-base/trial/TERMINAL.md), a case is a **user task** in a fresh interactive session. Pi chooses its normal instruction role, discovers its tools and extensions, and owns approvals and follow-up turns. Do not test alternate instruction roles or inject worker prompts to choose a primary-session default.

From the repository root:

```sh
make verify-effort-terminal    # installed Pi in a PTY, simulated provider, no network

# General-purpose session, NOT the validated recovery trial; live only with authorization.
benchmarks/effort/terminal.sh ollama/qwen3.8:latest default
```

Use `default` instead of `medium` to leave Pi's thinking setting untouched. The launcher prints a fresh native session ID, then hands the real terminal to Pi. It does not install a prompt or observer, disable tools, auto-approve anything, impose a turn limit, or collect a transcript. Use a public task on the command line. Check the actual model and thinking setting in Pi; a requested label alone isn't evidence that the provider applied a distinct setting. Live sessions may make multiple provider calls; a session count is not a call or cost cap.

Repeat the **same task** at the other setting from the same starting state, alternating which runs first. Keep normal reads, edits or delegation when the task calls for them. For write tasks use equivalent authorized starting states rather than letting the second run inherit the first run's changes. Assess the first delivered result against an independently fixed outcome (including the resulting file or behavior for an action task). Record the session ID, requested and observed settings, outcome, time to usable result, failed deliveries and any operator assistance or contamination. Distinguish native recovery from a new human-assisted attempt. Keep evaluator keys and previous answers outside the model's accessible workspace for unseen trials; these repository cases are public regression cases, not a blind holdout.

To reuse a reviewed synthetic ticket, supply its public question and records as **user input** and grade only its delivered final text offline:

```sh
q=$(node benchmarks/effort/terminal-case.mjs prompt byte-range 0) &&
  benchmarks/effort/terminal.sh ollama/glm-5.3:cloud medium "$q"
# After leaving Pi, with the exact final text saved in final-answer.txt:
node benchmarks/effort/terminal-case.mjs grade byte-range 0 < final-answer.txt
```

This manual **workspace-control** helper uses the older reference seed, not the packet-only seed. It supports both cases (`0` and `1`) of every scored family at the reference seed. Its JSON requirement belongs to those particular tickets, not to ordinary Penny jobs. Use fresh tasks representative of real work, not just these cases, for effort decisions. Keep native results separate from the following adapter experiments.

## Direct adapter diagnostic · v3

This harness compares **delivered work products at requested settings**, not the amount of thinking a provider actually performed. It has 64 synthetic task families, two cases per family, the selected roster and four requested levels. Results are descriptive; the harness does not qualify a production routing policy.

**Keep v1, v2 and v3 separate.** V2 changed the recovery question, grading, telemetry and unit of analysis. V3 declares answer and check semantics for every family and clarifies ambiguous tickets. The runner will not resume or rewrite a prior-version run. Runs whose harness fingerprint predates the shared selector retain their saved reports; use their original harness revision for reproducible audit. A read-only comparison of archived v2 responses is available for unchanged tickets; it is not a v3 model run. A passing software test is not evidence that a model or live endpoint passed calibration.

### Start the adapter harness offline

Use the project's Node version and existing Bun-installed dependencies. From `benchmarks/effort`:

```sh
node --test *.test.mjs
node run.mjs list
node run.mjs check                              # local catalog, no inference
node run.mjs review --families fan-recovery     # blind JSONL: no answers, grades or model IDs
node run.mjs plan --protocol role --levels low
node run.mjs plan --protocol wording --levels low --repeats 3
```

Before inspecting model scores, ask an independent reviewer to solve the public tickets and identify the source records. Save their proposed answers keyed by prompt hash; compare to the frozen keys before relying on the scores. If a decision, schema, check, or citation requirement is ambiguous, revise on development data, rerun the tests, and start a fresh versioned comparison. The commands do not perform or certify this human review.

### How the suite was checked

The [regression suite](rubric.test.mjs) uses [solutions derived from blinded public packets](fixtures/blind-review.json) for all 64 families, both cases, at the reference seed `cedar-1` (repeat 1). The reviewers were isolated AI sessions given records and instructions, not keys or model responses. They returned answers, checks and citation IDs. Their answers agreed with the keys; their ambiguity notes led to explicit conditions for release, replay, scheduling, eligibility and policy exceptions. This is not independent human validation. The regression test also pins the final public packet inventory: a wording change requires reviewing the affected tickets, not just updating the digest. The public holdout has been reviewed for rubric quality; it is not secret or untouched validation data.

Tests try the other world's answer, missing or extra citations, and answers that mention the correct terms in the wrong field. Tests distinguish reversed sets from reversed sequences, equivalent policies and patches from wrong behavior, and valid decisions in fenced JSON from deliverable plain JSON. No keyword search or model judge awards scores. A literal output such as a shipping label is compared exactly **because the ticket requests that literal output**. Passing the rubric doesn't establish how the model reached its answer or whether it could perform the task with real tools.

### Calibration for the direct adapter experiment only

1. **Instruction delivery.** `--protocol role` sends the same user message twice under each of two markers. Only the instruction identifies the correct marker. For each marker the client changes only the instruction role (`system` versus `developer`), verifies the serialized role, and records it. The control defaults to the three Ollama roster entries only; it never modifies the installed catalog. With one level and one repeat this schedules **12** requests. To investigate one route first, `--models glm` schedules **4**.
2. **Question wording.** `--protocol wording` uses the same records, order, labels, count check and requested setting for four questions: original dispatch terminology, explicitly rerun, explicitly reuse, and classify each job. The first condition preserves the original action wording, not the entire v1 prompt: all lists have the same explicit JSON contract. Each condition has two changed-fact cases. Three repeats rotate each job name through each fact pattern. At `low`, all seven default models and three repeats schedule **168** requests. A one-repeat screen is 56 requests, not a counterbalanced replication. The scored recovery ticket uses a different check: the recorded stale input hash. It cannot be recovered by counting the other jobs.
3. **Interpret the controls before ranking anything.** For each model and setting require delivery, the observed model ID, the expected wire role, and the requested marker on both role worlds. If a role fails, inspect or correct the route and retest it; do not silently discard its failures or pick a different provider for that model. If original wording fails and clarified wording succeeds, report wording sensitivity. A reversal on the reuse or classification control is different from a bad citation or JSON shape. A control that passes at `low` says nothing about higher levels; test all settings you intend to interpret. Calibration is in separate manifests/reports, never counted as additional benchmark families.

After previewing the matching plan, the following commands are **live** and can consume quota:

```sh
node run.mjs run --protocol role --levels low --confirm 12
node run.mjs run --protocol wording --levels low --repeats 3 --confirm 168
```

For live runs, use the operator's existing Pi catalog and provider access. Do not place credentials in the harness. Freeze model tags, runtime, context/output limits and sampling policy across the experiment. Inspect cache, load and token/latency differences; don't assume that a faster endpoint was given the same compute. A cloud service can change its backend without changing its response name.

## Models and commands

The adapter uses the [same shared roster](../models.json), `--models` and `--roster FILE` as the native runs. Entries refer to exact Pi provider/model IDs, without fallback. DeepSeek and GLM request their Ollama `:cloud` tags; their per-model `responseIds` permit only explicitly listed aliases in addition to the request ID. For entries with aliases, the first completed response pins the reported name for all levels and repeats, including resume. A missing or different name is not graded. This checks reported names, not underlying model weights.

`plan` prints the call count. Replace `plan` with `run` and add `--confirm` with that exact count to dispatch. Select comma-separated `--models`, `--levels`, `--families` or `--bands`, or `--split development|holdout|all`. Default: all models/levels/cases, one repeat, `--seed cedar-1`, `--timeout 180` seconds per attempt, `--target 0.85` descriptive robust-mechanism target. The seed controls presentation/order, not provider sampling. Diagnostic protocols use fixed conditions instead of suite filters. `run` is sequential and requests no retries.

```sh
node run.mjs plan --models terra,glm --families fan-recovery,profile-patch --levels low,high
node run.mjs plan --split development --repeats 2
node run.mjs plan             # preview the full direct-adapter matrix, no inference
node run.mjs help
```

For the **full direct-adapter diagnostic only**, the current default schedule is 3,584 requests (128 cases × 7 roster models × 4 requested levels). If the preview matches and that spend is separately authorized, run `node run.mjs run --confirm 3584` from this directory. This is **not** the full interactive Pi benchmark; use the packet-only `suite triple` procedure above for that.

## What counts as a result?

- **Delivery:** a completed provider stream, right request identity/effort, permitted response identity, and the expected instructions and user ticket at the serializer boundary. Transport, timeout, identity, prompt and length failures are reported separately; they are not wrong decisions.
- **Decision:** right, wrong or unreadable. The [public field contracts](contracts.mjs) are fixed across worlds and independent of the answer key. For every sorted set of identifiers (answer or check), reversing the list or supplying nonempty CSV preserves membership credit but fails format. A sorted list of rates is compared numerically and retains multiplicities. A reversed pair of interval endpoints or stages changes the answer; it is not a formatting issue. Unknown names, duplicate additions and inversions do not get decision credit. For ordered tuples, literal text and executable artifacts, order, units and behavior can be part of correctness. Do not generally coerce strings, arrays, numbers or booleans to each other. Unparseable outputs, repeated JSON keys and missing answers are not evidence of a particular wrong decision. They still fail delivery of a usable work product.
- **Format, check, evidence:** separate counts. One plain JSON object with the requested keys and field types is required for the format score. Fenced JSON can reveal the right decision without a format pass. The evidence score requires the keyed set of source IDs, independent of order. This exact citation policy can reject a defensible shorter justification; inspect disagreements. **Grounded** requires all four components, not plausible prose. A check is an additional verifiable field, not necessarily independent evidence or an extra trial.
- **Behavioral artifacts:** grade the 12 decision-table families on all eight input combinations and the six patch families on both the base document and an extension-bearing document. Only a data-only patch/decision-table subset is interpreted; no model code is executed.
- **Mechanisms:** related families, including all variants of the same policy-table or patch generator, stay together in the split. There are 29 declared mechanism groups: 19 in development and 10 in holdout. A group's robust pass requires every included family, world and repeat to pass. Reports retain family counts but use mechanisms for descriptive Wilson intervals and paired comparisons with `xhigh`. Repeats and rethemed templates are **not** independent samples. Grouping is conservative, not proof of independence. The holdout is public; replace exposed cases before making an unseen-work claim.
- **Effort:** the recorded level is the literal outbound field, not verified server-side compute. With the supplied Pi mapping the three Ollama `xhigh` arms send `high`. The harness excludes comparisons against the same sent level. No automatic effort or model recommendation is issued, even for a perfect pilot. Confirm a candidate on unseen permitted work representative of the deployment before changing defaults.

## Evidence and recovery

Runs write `results/<UTC-timestamp>-<suffix>/` (Git-ignored). `manifest.json` freezes protocol, schedule, split, roster, model config digests, tool versions and harness fingerprint. `packets.json` holds the instructions, blinded public ticket and separate local answer key by prompt hash. Only instructions and public ticket are sent. Each `cells/*.json` records status and, on completion, final text and component grades. The wire receipt records instruction role, hashes, explicit token/sampling limits when available, and the requested cache policy. Usage counters come from provider stream metadata: an absent counter is `null`, **never an inferred zero**. Reasoning tokens, when reported, are part of output, not an additional charge. No credentials, raw headers or private reasoning blocks are persisted.

```sh
node run.mjs compare-v2 RUN_NAME  # offline, read-only: saved v2 grades vs current grades
node run.mjs audit RUN_NAME    # v3 only: reconstruct packets and component grades
node run.mjs report RUN_NAME   # audit, then rebuild summary.json and REPORT.md
node run.mjs resume RUN_NAME --confirm ORIGINAL_TOTAL
```

The v2 comparison admits the known source version only and checks the frozen schedule, public packet bytes, model and effort receipts. It reports the completed denominator and any component differences without changing the original files. It refuses a changed question instead of scoring an answer to a question the model never received.

The audit checks reproducibility against this harness, not whether the answer key was right in the first place or whether a live backend honored a field. It reports the completed denominator for partial runs. Use Ctrl+C to stop. Resume attempts only unclaimed cells under the frozen configuration; an orphan `.started` marker is unknown and not silently redispatched. Do not run concurrent owners for one directory. A hard identity/configuration/provider error blocks further requests for that model/level in the run. Use a fresh run after a fix.

## Scope and extension

32 families are analogues of historical Penny work (e.g. partial fan-out recovery, profile selection, release evidence and artifact retention). 32 are prospective (e.g. stock reconciliation, scheduling and scoped patches). All case data are synthetic, not private transcripts. Difficulty bands are design labels, not calibrated difficulty. This is a single-turn work-product test, not a test of live agent tool use. For historical context see [worker invocation](../../docs/agents/agents/invocation.md), [model profiles](../../docs/humans/skills/model-profiles.md) and [artifact access](../../docs/penny/artifact-access.md).

To add a family, declare its public field contract, two changing worlds and relevant source records, identify shared mechanisms, and add an independent oracle or blind review plus negative examples that would catch a reversed decision. Do not use a generated answer key as its only correctness test. Keep the same source digest, protocol and measurement conditions when comparing results; never replace a failed first attempt with a later success and describe that as one uninterrupted sweep.
