# GraphRAG versus document routing in the Pi terminal

Run the installed `pi`, not a second implementation of its agent loop. Let the user select the model and give Pi the question as usual. The launcher does not build a system prompt, serialize provider requests, retry or reject model output, impose a turn budget, or prescribe which guides the model must find.

## Start an arm

From the normal trusted Penny checkout, as the normal user, with Linux `bwrap` and your usual terminal, settings, credentials and approvals:

```sh
q='What should a documentation editor do after renaming an indexed guide?'
benchmarks/graphrag/terminal-pair.sh document "$q"
# Exit the first session, then ask the identical question in the other arm:
benchmarks/graphrag/terminal-pair.sh graph "$q"
```

With a quoted public question, Pi submits it immediately to the selected model and stays interactive after the answer. The example is a startup check, not a held-out benchmark case. With no question, Pi waits at its input box: select the desired model if necessary, type the question, and press Enter. Do not pass secrets or private text on the command line.

Supply **both** reviewed files, `AGENTS.document.md` and `AGENTS.graph.md`, alongside the existing `AGENTS.md`. Inside each process a private mount exposes the selected bytes as the real `AGENTS.md`; the two alternate filenames contain no text. The launcher never swaps files on disk. Both sessions keep the same cwd, Git worktree, normal terminal and native session store. Do not pipe or redirect the command: Pi would otherwise select a different interface. The launcher prints a fresh native session ID and the selected input digest. Exit Pi normally when the case is done.

- **Document:** Pi excludes `knowledge_base_*`. The project's KB extension directory is empty only within this session, so project discovery (including in local child processes) cannot re-register its tools or commands. This is not `--tools read`: the other ordinary tools remain available.
- **Graph:** normal project extension and tool selection, including ordinary file reads. Do not mandate search or disable fallback to improve the score. Use read-only benchmark tasks and do not approve maintenance, enrichment or other changes as part of a measured run.

On a normal `/home/USER` installation, `native-view.sh` verifies the host `/home` is owned by root with mode 0755 and the account home is canonical and owned. It constructs a read-only private `/home` parent and mounts the **actual account home** at the same path (other users’ home directories are not exposed). This lets the installed pack reader check the original home and pack inodes in a rootless user namespace without trusting the kernel’s unmapped UID. The launcher does not create a pack or change host permissions.

This is a private filesystem **view**, not a cloned install, security sandbox or guarantee about detached services. Processes still have normal host access. A shell, external worker, recall of an earlier answer, or another service could contaminate a case. Keep keys and earlier answers outside the model's context, use fresh held-out questions, and flag observed cross-arm access rather than counting it as a valid result. If an adversarially isolated no-graph environment is required, provision an independently authorized isolated service/worktree and qualify it separately; tool exclusion alone cannot establish that property.

## Qualify before measuring

Run `make verify-routing-terminal` for the offline native-TUI fixture. It launches the installed CLI in a pseudoterminal with a disposable home, project, and simulated provider, with networking disabled. It checks the selected root occurs once, the ordinary tools match except for KB, and an unsuccessful file read can be corrected on a later turn and yield a final answer. It does not test production credentials, live models or Neo4j.

Next, in an **unscored**, authorized terminal session for each actual provider/model and arm, verify the physical model/route you intend to test, an ordinary public file read and a subsequent final answer. Verify the graph arm can obtain a current source through its installed tool, not merely that a tool name appears. Check ordinary sessions retain the expected non-KB tools and native approvals. A startup, model-selection, transport or tool failure blocks qualification for that condition, not an answer-quality zero. Retain Pi's diagnostic and session ID; don't collect credentials, hidden reasoning, or a raw private transcript as a workaround. A catalog label alone may not establish a remote weight revision. If necessary report the narrower claim, or leave exact-revision qualification pending. Do not mix setup/repair runs with measured attempts.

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

Keep the initial pins for the whole cohort; reject a pair that differs from those pins even if its own before and after match. Confirm every required path in the held-out key has a byte length and digest *before* testing. These checks detect observed drift; they do not lock the checkout. If concurrent editing cannot be paused, use a separately qualified stable installation rather than silently refreshing the live graph mid-cohort.

Record one row per **model, question and arm**, including first attempts that don't finish. Record the session ID, requested and observed model, thinking setting, root digest, graph identity, and native outcome. Distinguish no response, tool error followed by recovery, output cutoff, infrastructure failure, abstention and delivered final answer. Grade answer quality separately from delivery rate and observed source reads. Keep unknown metrics unknown: a tool returning bytes is not proof the subsequent provider request carried them. Compare matched attempts within model, alternate which arm goes first, and don't pool these results with the historical controlled-host run.
