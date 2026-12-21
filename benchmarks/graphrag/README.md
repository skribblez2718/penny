# GraphRAG versus document routing in the Pi terminal

> Historical experiment. Penny's installed extension no longer registers the graph reader.
> The graph arm on this checkout cannot provide the original treatment. Use an
> isolated historical checkout with a verified reader for reproduction. A successful
> launcher fixture test alone does not establish that a real session had graph access.

Run the installed `pi`, not a second implementation of its agent loop. Use the shared benchmark roster to run matched pairs, or start one arm and select the model yourself. The launchers do not build a system prompt, serialize provider requests, score or retry a case, impose a turn budget, or prescribe which guides the model must find.

## Run a model cohort

Preview from any directory that can locate the script. Preview only reads the validated roster and prints the model count, session count and ordered jobs with their provider and model IDs. It does not start Pi, access the graph or resolve credentials. The optional question appears in the plan only as a SHA-256 digest of the supplied text.

```sh
# From the Penny worktree root; use a public question for this startup example.
q='What should a documentation editor do after renaming an indexed guide?'
node benchmarks/graphrag/cohort.mjs --preview -- "$q"

# Set alias to a roster alias shown in the preview; this plans two sessions.
node benchmarks/graphrag/cohort.mjs --preview --models "$alias" -- "$q"

# Use a reviewed replacement roster. Relative paths resolve from the invoking directory.
node benchmarks/graphrag/cohort.mjs --preview --roster "$roster_file" -- "$q"
```

Omit `--models` to select every entry in the shared roster. Pass a comma-separated list of aliases for a subset; add `--graph-first` to reverse the arm order in every pair. A replacement roster is a JSON object keyed by alias, with `provider` and `id` for each entry. Use the same options, question and unchanged roster for preview and launch. Check the model IDs and exact count, and [qualify each model and arm](#qualify-before-measuring) before any measured run.

From the trusted worktree root in a real terminal, pass the count you reviewed as `--sessions`. For example, an approved one-model subset needs `--sessions 2`:

```sh
node benchmarks/graphrag/cohort.mjs --models "$alias" --sessions 2 -- "$q"
# Or run every model in a replacement roster: set count to the previewed count.
node benchmarks/graphrag/cohort.mjs --roster "$roster_file" --sessions "$count" -- "$q"
# Omit --roster to use the shared default.
```

The launcher prints the plan before the first dispatch and starts one fresh Pi session at a time with the explicit `provider/id` and the same question. Exit each session normally to start the next. A nonzero launcher exit stops the cohort; it does not resubmit the case. A normal Pi exit does **not** establish that a final answer arrived or that the requested model answered. Record actual outcomes separately and do not switch models, ask follow-ups, or retry under the original attempt ID. The session count is not a provider request or cost limit. The runner does not change Pi settings: for first-attempt measurements, qualify a setup with Pi's `retry.enabled` off and `retry.provider.maxRetries` set to `0`. Record provider-side retry behavior separately if known.

The cohort supports the same optional document snapshot layer as the manual launcher. It does not fan out measured observer variables or reuse a receipt destination. For measured observer runs, use `terminal-pair.sh` once per planned row with the existing `PENNY_BENCH_MODEL`, `PENNY_BENCH_OBSERVER`, `PENNY_BENCH_RECEIPT` and digest inputs, and a separate receipt for each session.

## Start an arm manually

From the normal trusted Penny checkout, as the normal user, with Linux `bwrap` and your usual terminal, settings, credentials and approvals:

```sh
q='What should a documentation editor do after renaming an indexed guide?'
benchmarks/graphrag/terminal-pair.sh document "$q"
# Exit the first session, then ask the identical question in the other arm:
benchmarks/graphrag/terminal-pair.sh graph "$q"
```

With a quoted public question, Pi submits it immediately to the selected model and stays interactive after the answer. The example is a startup check, not a held-out benchmark case. With no question, Pi waits at its input box: select the desired model if necessary, type the question, and press Enter. For one explicitly selected arm without an observer, use `terminal-pair.sh --model "$provider_and_id" document "$q"`, where `provider_and_id` is the full `provider/id`. Do not pass secrets or private text on the command line.

Supply **both** reviewed files, `AGENTS.document.md` and `AGENTS.graph.md`, alongside the existing `AGENTS.md`. Inside each process a private mount exposes the selected bytes as the real `AGENTS.md`; the two alternate filenames contain no text. The launcher never swaps files on disk. Both sessions keep the same cwd, Git worktree, normal terminal and native session store. Do not pipe or redirect the command: Pi would otherwise select a different interface. The launcher prints a fresh native session ID and the selected input digest. Exit Pi normally when the case is done.

- **Document:** Pi excludes `knowledge_base_*`. The project's KB extension directory is empty only within this session, so project discovery (including in local child processes) cannot re-register its tools or commands. This is not `--tools read`: the other ordinary tools remain available.
- **Graph:** normal project extension and tool selection, including ordinary file reads. Do not mandate search or disable fallback to improve the score. Use read-only benchmark tasks and do not approve maintenance, enrichment or other changes as part of a measured run.

On a normal `/home/USER` installation, `native-view.sh` verifies the host `/home` is owned by root with mode 0755 and the account home is canonical and owned. It constructs a read-only private `/home` parent and mounts the **actual account home** at the same path (other users’ home directories are not exposed). This lets the installed pack reader check the original home and pack inodes in a rootless user namespace without trusting the kernel’s unmapped UID. The launcher does not create a pack or change host permissions.

This is a private filesystem **view**, not a cloned install, security sandbox or guarantee about detached services. Processes still have normal host access. A shell, external worker, recall of an earlier answer, or another service could contaminate a case. Keep keys and earlier answers outside the model's context, use fresh held-out questions, and flag observed cross-arm access rather than counting it as a valid result. If an adversarially isolated no-graph environment is required, provision an independently authorized isolated service/worktree and qualify it separately; tool exclusion alone cannot establish that property.

## Qualify before measuring

Run the offline checks from the Penny worktree root:

```sh
make verify-routing-terminal  # Roster, manual pair, snapshot layer, cohort and observer
```

The terminal fixture launches installed Pi in a pseudoterminal with a disposable home, project, and simulated providers, with networking disabled. It checks that the selected root occurs once, the ordinary tools match except for KB, and an unsuccessful file read can be corrected on a later turn and yield a final answer. With `--cohort`, it also checks the measured observer path, matching questions and model IDs across four fresh sessions from a replacement roster, and stopping after a launcher failure. These checks do not qualify production credentials, live models or Neo4j.

Next, in an **unscored**, authorized terminal session for each actual provider/model and arm, verify the physical model/route you intend to test, an ordinary public file read and a subsequent final answer. A roster entry is a requested ID, not an entitlement or an exact match guarantee: Pi may resolve a model pattern to a different ID, and a provider may route it to different weights. Do not include a mismatched model as a valid pair. Verify the graph arm can obtain a current source through its installed tool, not merely that a tool name appears. Check ordinary sessions retain the expected non-KB tools and native approvals. A startup, model-selection, transport or tool failure blocks qualification for that condition, not an answer-quality zero. Retain Pi's diagnostic and session ID; don't collect credentials, hidden reasoning, or a raw private transcript as a workaround. A catalog label alone may not establish a remote weight revision. If necessary report the narrower claim, or leave exact-revision qualification pending. Do not mix setup/repair runs with measured attempts.

## Use saved originals without replacing the Pi installation

The optional `PENNY_BENCH_DOCS_LAYER` is a read-only source view for both arms. Prepare one canonical, owner-only (`0700`) directory **outside** the checkout, containing only the `docs/agents/` Markdown tree from the selected snapshot. Keep the same directory for graph preparation and both sessions. The launcher rejects extra content, symlinks, multiply linked files, and entries writable by other users. It overlays the whole worktree so corpus capture still sees one mount; a bind mount placed directly over `docs/agents/` would fail corpus admission. The working tree on disk is not changed.

Verify the **effective** membership and digests in the merged view before and after the pair. An overlay replaces matching paths but does not hide lower-layer documents absent from the snapshot. Check installed Pi package names, versions and bytes separately. Do not include the answer key, scoring notes, credentials or application code in the overlay. The installed Pi, usual account home, project extensions, settings, session store, model selection, and approvals remain in use.

Prepare the isolated graph against the same effective view and require a verified current receipt in that view. Use only the isolated graph binding, not the production endpoint or volume. Do not score on a missing, stale, or different graph head. A successful native startup, an adapter smoke, or verified pinned file bytes alone is not a scored benchmark. Once the setup and exact model use are approved, run the same unscored startup checks and then the measured pair through `terminal-pair.sh`.

## Keep the comparison reproducible

Use `/tmp` (mode 0700) for coordinator evidence, **not** as the measured checkout. A copy has a different worktree identity and does not inherit the current graph, project trust or model authorization. Keep the authorized checkout stable. Before and after each pair, record the read-only graph status and the same manifest of current document hashes and UTF-8 lengths. For example, from the coordinator in the intended checkout with the already authorized graph configuration:

```sh
out=$(mktemp -d)
bun --no-env-file apps/knowledge-base/trial/run.ts terminal-inputs "$PWD" > "$out/before.inputs" &&
  bun apps/knowledge-base/src/cli.ts status > "$out/before.graph"
# Only proceed on success and kind=current. Run both native sessions.
bun --no-env-file apps/knowledge-base/trial/run.ts terminal-inputs "$PWD" > "$out/after.inputs" &&
  bun apps/knowledge-base/src/cli.ts status > "$out/after.graph" &&
  cmp "$out/before.inputs" "$out/after.inputs" && cmp "$out/before.graph" "$out/after.graph"
```

A current graph receipt covers admitted Penny Markdown under `docs/agents/` and `docs/penny/`. It does not cover installed Pi package documentation. If the benchmark includes those packages, verify access to the same complete pinned originals in both arms and record which sources the graph actually indexes. Do not count a filesystem read as graph coverage.

Keep the initial pins for the whole cohort; reject a pair that differs from those pins even if its own before and after match. Confirm every required path in the held-out key has a byte length and digest _before_ testing. These checks detect observed drift; they do not lock the checkout. If concurrent editing cannot be paused, use a separately qualified stable installation rather than silently refreshing the live graph mid-cohort.

Record one row per **model, question and arm**, including first attempts that don't finish. Record the session ID, requested and observed model, thinking setting, root digest, graph identity, and native outcome. Distinguish no response, tool error followed by recovery, output cutoff, infrastructure failure, abstention and delivered final answer. Grade answer quality separately from delivery rate and observed source reads. Keep unknown metrics unknown: a tool returning bytes is not proof the subsequent provider request carried them. Compare matched attempts within model, alternate which arm goes first, and don't pool these results with the historical controlled-host run.
