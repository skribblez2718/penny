# Synthetic integrated GraphRAG smoke

From the repository root, run only when one external Terra inference on the three synthetic custody passages and one local Qwen batch for the fixed paraphrase are approved:

```sh
env -i HOME="$HOME" PATH="$PATH" PENNY_KB_TERRA_LIVE=1 PENNY_KB_QWEN_LIVE=1 \
  bun --no-env-file apps/knowledge-base/smoke/integrated-graphrag-live.ts
```

This uses Pi's existing catalog and configured `openai` authentication. If the authorized Pi profile needs `PI_CODING_AGENT_DIR`, pass it explicitly into the clean environment. Qwen must already be available on local Ollama; the smoke does not start or pull anything. Without both exact `1` flags, it reports `NOT RUN` without creating a fixture or initializing the model SDK. With both flags, missing models, a denied grant, or unverified evidence make the command exit nonzero.

## Fixed acceptance checks

- The only model input is the reviewed synthetic fixture: three exact Markdown originals from a fresh temporary Git worktree, plus the fixed paraphrase for Qwen only. Each operation gets its own expiring one-shot grant bound to the exact selection, operation, and recipient. Terra uses one Codex Responses POST; Qwen uses three fixed loopback `/api/generate` pairs. The temporary fixture is removed on exit.
- The real enrichment, refresh, and projection code must publish a checked generation with the exact Terra model identity. The publisher is test-only memory storage; it accepts one write to one worktree. It does not synthesize edges or bypass the production evidence checks.
- The real route must put Calendar first lexically and Register first after Qwen, retaining all three eligible candidate IDs with the exact Qwen model diagnostic and positive-pair coverage. The same generation must expose the inferred **Intake → Register** lead supported by `Custody Register` at both endpoints, an exact mention of that entity, no inferred Calendar edge, and complete byte-identical source reads for all three originals.

## Recorded result — 2026-11-21

One live run passed with the command above. Terra made one POST and the in-memory refresh stored five checked proposals (zero rejected or ignored) in about 6.9 s. Qwen evaluated all three candidates in about 2.2 s: lexical first was Calendar; semantic order was Register, Calendar, Intake, with two positive pairs. The search was `partial` because of the per-hit relationship limit, not candidate loss. The trial completed the needed section reads and verified the directional link, entity mention, and all three current originals in generation `8426dcea-c2ea-47ac-87fa-9fbbddd08eff`.

A later rerun on the same fixture admitted six proposals (zero rejected or ignored). The fixed assertions still passed: Qwen retained all three candidates and ranked Register first, the supported Intake → Register link and entity mention were present, and the reader returned all three originals. The exact proposal count is an observation, not the acceptance criterion.

A pass checks integration on one reused synthetic fixture. It does not qualify model quality or stability, production consent/egress, provider retention or infrastructure, local model weights, or Neo4j durability and deployed publication. It does not run the frozen 37-case trial.
