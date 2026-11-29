# Reasoning effort: native Pi sessions

## Run the validated recovery trial

Use this entry point, **not a hand-written prompt**, for the paired recovery trial. It runs the same read-only operator handoff task twice in installed interactive Pi. The primary outcome is whether the first answer gives usable audit/resume commands and classifies the actual cells without risking a duplicate dispatch. It is a public regression case, not an unseen task or a general model ranking.

From the repository root, using the ordinary Pi account:

```sh
make verify-effort-recovery                 # isolated rehearsal and installed Pi terminal test; no live inference
trial=benchmarks/effort/recovery/trial.mjs
CASE=$(node "$trial" prepare) && node "$trial" check "$CASE"
```

Preparation needs Linux `bwrap`, the project's Node installation, installed Pi and the configured local `qwen` roster model in Ollama. It queries loopback model metadata, not inference. On a private results mount it interrupts the real v3 runner with a simulated transport. It checks the read-only audit, resumes a disposable copy, and requires exactly four requests, unchanged completed files and a still-unresolved claim. Only then does it publish the original interrupted fixture under a new ignored `results/` ID. Synthetic responses are not model scores. Keep the returned case token; it pins the ID, fixture, task, method and randomized arm order. `check` requires the expected 7 completed / 1 unknown / 4 eligible split, unchanged runtime and bindings, local model digest, distinct settings and an empty Ollama resident-model list. It will not load, unload or substitute a model to pass.

**Only after authorization for both live sessions** (a session may make multiple provider calls):

```sh
node "$trial" start "$CASE" 1
# Exit Pi after its first final answer. Wait for ordinary Ollama eviction; do not force it.
node "$trial" start "$CASE" 2
```

Record the printed native session ID, observed model/effort, first user-to-final elapsed time for each session, and any intervention. Use the same clock in both sessions. Do not use session-close time: it includes operator reading time. Keep normal Pi tools and approvals. Do not coach a response, grant an unauthorized write or approve a resume. Keep the machine otherwise idle. The launcher checks the fixture and cold start again for each arm, refuses overlap and repeat launches, and checks the fixture again on exit. If the setup changed, discard the comparison; don't repair the case in place. If a model fails, record the failure rather than replacing it with a retry.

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

This helper supports both cases (`0` and `1`) of every scored family at the reference seed. Its JSON requirement belongs to those particular tickets, not to ordinary Penny jobs. Use fresh tasks representative of real work, not just these cases, for effort decisions. Keep native results separate from the following adapter experiments.

## Direct adapter diagnostic · v3

This harness compares **delivered work products at requested settings**, not the amount of thinking a provider actually performed. It has 64 synthetic task families, two cases per family, six configurable models and four requested levels. Results are descriptive; the harness does not qualify a production routing policy.

**Keep v1, v2 and v3 separate.** V2 changed the recovery question, grading, telemetry and unit of analysis. V3 declares answer and check semantics for every family and clarifies ambiguous tickets. The runner will not resume or rewrite a prior-version run. A read-only comparison of archived v2 responses is available for unchanged tickets; it is not a v3 model run. A passing software test is not evidence that a model or live endpoint passed calibration.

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
2. **Question wording.** `--protocol wording` uses the same records, order, labels, count check and requested setting for four questions: original dispatch terminology, explicitly rerun, explicitly reuse, and classify each job. The first condition preserves the original action wording, not the entire v1 prompt: all lists have the same explicit JSON contract. Each condition has two changed-fact cases. Three repeats rotate each job name through each fact pattern. At `low`, all six models and three repeats schedule **144** requests. A one-repeat screen is 48 requests, not a counterbalanced replication. The scored recovery ticket uses a different check: the recorded stale input hash. It cannot be recovered by counting the other jobs.
3. **Interpret the controls before ranking anything.** For each model and setting require delivery, the observed model ID, the expected wire role, and the requested marker on both role worlds. If a role fails, inspect or correct the route and retest it; do not silently discard its failures or pick a different provider for that model. If original wording fails and clarified wording succeeds, report wording sensitivity. A reversal on the reuse or classification control is different from a bad citation or JSON shape. A control that passes at `low` says nothing about higher levels; test all settings you intend to interpret. Calibration is in separate manifests/reports, never counted as additional benchmark families.

After previewing the matching plan, the following commands are **live** and can consume quota:

```sh
node run.mjs run --protocol role --levels low --confirm 12
node run.mjs run --protocol wording --levels low --repeats 3 --confirm 144
```

For live runs, use the operator's existing Pi catalog and provider access. Do not place credentials in the harness. Freeze model tags, runtime, context/output limits and sampling policy across the experiment. Inspect cache, load and token/latency differences; don't assume that a faster endpoint was given the same compute. A cloud service can change its backend without changing its response name.

## Models and commands

Edit [models.json](models.json) or pass `--roster FILE`. Stable selectors `sol,terra,luna,deepseek,glm,qwen` refer to exact Pi provider/model IDs, without fallback. DeepSeek and GLM request their Ollama `:cloud` tags; their per-model `responseIds` permit only explicitly listed aliases in addition to the request ID. For entries with aliases, the first completed response pins the reported name for all levels and repeats, including resume. A missing or different name is not graded. This checks reported names, not underlying model weights.

`plan` prints the call count. Replace `plan` with `run` and add `--confirm` with that exact count to dispatch. Select comma-separated `--models`, `--levels`, `--families` or `--bands`, or `--split development|holdout|all`. Default: all models/levels/cases, one repeat, `--seed cedar-1`, `--timeout 180` seconds per attempt, `--target 0.85` descriptive robust-mechanism target. The seed controls presentation/order, not provider sampling. Diagnostic protocols use fixed conditions instead of suite filters. `run` is sequential and requests no retries.

```sh
node run.mjs plan --models terra,glm --families fan-recovery,profile-patch --levels low,high
node run.mjs plan --split development --repeats 2
node run.mjs plan             # 3,072 scheduled; do not start here
node run.mjs help
```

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
