# Penny benchmarks

- [Reasoning effort](effort/README.md): compare low, medium and high on matched packet-only tickets, run one ticket, or compare recovery advice. Review native runs at the printed `effort/results/native/<run-id>/summary.json` path. The runbook also covers the separate direct-adapter diagnostic.
- [GraphRAG versus document routing](graphrag/README.md): ask the same question in two fresh Pi sessions per model, one per router.

## Model selection standard

Every model benchmark, including new ones, uses **all entries in the [shared roster](models.json) by default**, unless the benchmark explicitly specifies a narrower scope. The current selectors are `sol`, `terra`, `luna`, `astra`, `deepseek`, `glm`, and `qwen`. `deepseek` and `glm` request the Ollama cloud tags; `qwen` requests the local model. The file, not a list in a launcher or grader, owns their exact provider and model IDs.

Use `--models sol,astra` to select a subset. To test future models without editing Penny, pass `--roster FILE` with the same JSON format. The path is relative to the directory where you run the command. Omitting `--models` selects **all entries in that file**, not a union with the default. For example, a one-entry roster looks like this; replace the example strings with the exact physical ID and provider from your Pi catalog:

```json
{ "candidate": { "provider": "my-provider", "id": "my-model" } }
```

Optional `responseIds` lists additional model IDs the provider is known to report for that request. It does not authorize dispatch to those IDs. Do not include credentials, URLs or account settings in a roster. Qualify the selected models, tool support and requested effort levels before using live results; preview does not establish provider access.

For a new benchmark, use the [shared selector](roster.mjs), offer the same two flags, and derive the schedule and confirmation count from the selection. Preview offline; freeze the selected identities for the run. Compare matched cases **within model**, distinguish the requested ID from observed replies, and record missing, unsupported or mismatched attempts instead of substituting another model. If a benchmark is expressly model- or route-specific, name the exception and its reason in the runbook and preview. A simulated test fixture, single-arm launcher, or user-selected subset does not change the default cohort.
