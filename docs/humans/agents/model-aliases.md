# Agent model aliases

Penny's agents reference their model by a **capability-tier alias** (`sol`, `terra`)
instead of a pinned version string. This removes the per-upgrade edit tax: on a model
upgrade you change **one** line in one file instead of editing every agent.

## Configure Pi’s active `models.json`

Merge these entries into `models.json` under Pi’s effective agent directory
(`~/.pi/agent` by default, or `PI_CODING_AGENT_DIR`). Keep unrelated providers, settings,
and model metadata. Skills require exact registered `sol` and `terra` display names,
not merely fuzzy matches for those strings. Do not put account credentials in the checkout.

```json
{
  "providers": {
    "anthropic": {
      "modelOverrides": {
        "claude-opus-4-8": { "name": "opus" },
        "claude-sonnet-5": { "name": "sonnet" },
        "claude-haiku-4-5": { "name": "haiku" }
      }
    },
    "openai": {
      "modelOverrides": {
        "gpt-6.2-astra": { "name": "astra", "contextWindow": 272000, "maxTokens": 128000 },
        "gpt-6.2-sol": { "name": "sol", "contextWindow": 272000, "maxTokens": 128000 },
        "gpt-6.1-terra": { "name": "terra", "contextWindow": 272000, "maxTokens": 128000 },
        "gpt-6-luna": { "name": "luna", "contextWindow": 272000, "maxTokens": 128000 }
      }
    }
  }
}
```

### Why the context/token overrides are there

The values explicitly keep every current OpenAI tier target at Pi's short-context defaults:
`contextWindow: 272000` with a `128000` maximum output. This prevents an alias-only config
from silently changing the fleet's context limit if the built-in catalog changes later.
Values are decimal, matching the catalog's convention.

`modelOverrides` entries are applied by model **id**, so each alias and its context/token
limits are bound together in one override.

- Built-in models (Anthropic `claude-*`, OpenAI `gpt-*`) are aliased via `modelOverrides`
  (they are not listed under `models`; they come from the provider's built-in catalog).
- For existing Ollama models defined under `providers.ollama.models`, set `name` on
  the matching entry. Do not replace the `models` array or add a second entry for
  the same ID. These aliases are optional and are not catalog-agent defaults:

| Alias            | Exact Ollama ID             |
| ---------------- | --------------------------- |
| `glm`            | `glm-5.3:cloud`             |
| `deepseek-flash` | `deepseek-v4.1-flash:cloud` |
| `qwen`           | `qwen3.8:latest`            |

`qwen` is the chat/coding model, not the separate knowledge-base reranker. Pi uses
one display name per entry; if the model was named `qwen-coder`, update callers of
that name to `ollama/qwen` or the concrete ID. Use `ollama/glm` to select the exact
alias within Ollama, or the full model ID in fuzzy-only callers.

### Current tier assignment

| Tier            | Agents                                                                    |
| --------------- | ------------------------------------------------------------------------- |
| `sol` (heavy)   | `annie`, `carren`, `demetri`, `echo`, `emma`, `piper`, `rhea`, `skribble` |
| `terra` (mid)   | `ida`, `synthia`, `tabitha`, `vera`                                       |
| `astra`, `luna` | — none                                                                    |

Tiers are chosen by the **reasoning demand of the capability contract**, never by
convenience or by which tier avoids a test failure. `demetri` is `sol` because selection
under competing objectives is the highest-stakes deliberative reasoning in the roster and a
wrong decision propagates into planning and everything downstream. `ida` is `terra` because
its hardest invariant — candidates must differ in _approach_, not phrasing — is
reasoning-hard rather than sampling-easy, and the characteristic light-tier failure is
exactly the banned defect.

Two standing opportunities, both currently unexercised:

- **`tabitha` → `luna`.** Taskification introduces no new judgment, which makes it the
  strongest light-tier candidate. It is a hypothesis and must be **measured** before it is
  applied — asserting it would be exactly the reasoning this table exists to prevent.
- **`synthia` `terra` → `sol`.** `VERIFY_EDGES` contains one edge, `research: synthia → vera`.
  Both endpoints are `terra`, so the system carries a dated same-model independence
  exception. Re-tiering either endpoint makes the edge cross-model and lets the exception be
  **retired rather than renewed**. Because it is a `sol`↔`terra` move the distinct model set
  is unchanged, so the roster hash does not move and no re-measurement is triggered.

> **Hard constraint: never put `vera` on `luna`.** Verification is the system's evidence
> backstop. If the same-model edge needs breaking, raise `synthia` rather than lower `vera`.

## How resolution works

The direct subagent runner passes a provider and a model selector to Pi. Pi can resolve
fuzzy names, so a successful direct call alone does not prove that an exact alias is
registered. Skill workers resolve the provider plus the exact model ID or display
name. Use an explicit `provider/model` for a one-off override. It takes precedence
over the catalog provider and does not change saved configuration. If the catalog
omits the provider, direct workers may infer it from configured model IDs or fall
back to a default; do not rely on inference for an alias.

## Move an installation from Codex to OpenAI

All catalog agents now pin `provider: openai`. Pi treats `openai` and `openai-codex`
as separate catalogs and authentication scopes. If the old provider is no longer used,
move its matching overrides to `providers.openai.modelOverrides`; remove only the old
copies of those entries. Update a saved `defaultProvider` that still points at Codex,
and verify its `defaultModel` exists under `openai`. Review optional named/default
skill profiles and environment overrides separately: use exact provider/model IDs,
not an automatic text replacement for an old model ID that may not exist.

Check login readiness without printing or refreshing credentials:

```sh
pi auth check --provider openai --no-refresh
```

Then open `/model` to refresh the interactive catalog and check the provider and
exact alias or ID. A ready credential and a catalog match do not prove a live call
will succeed. With approval, try a synthetic direct call with a concrete model ID,
then a catalog-default call, and separately verify the exact skill-worker route.
New direct invocations read the current agent definitions; in-flight workers are
unchanged. `astra` and `luna` do not change the agent lineup. Luna availability can
vary with the catalog and authentication method; do not assume it is a chat option.

## Thinking levels

The shipped agent definitions omit `thinking:` so ordinary workers use Pi’s
`defaultThinkingLevel`. Set that preference to `xhigh` if you want to keep the
previous catalog effort. An explicit workflow effort still takes precedence. To
pin effort for a particular agent, set `thinking:` to a supported level; omit the
field rather than writing `thinking: default`.

## Upgrading a model (the whole point)

To retarget the fleet's heavy tier, change the one `modelOverrides` key in
`~/.pi/agent/models.json` while preserving the alias and verified context limits. The
current entry is:

```json
"modelOverrides": { "gpt-6.2-sol": { "name": "sol", "contextWindow": 272000, "maxTokens": 128000 } }
```

On the next upgrade, replace only the concrete model key after verifying the target. The
agent frontmatter need not change. If Pi's `defaultModel` pins the old concrete ID, update it separately for new primary sessions. Ordinary skill workers create and refresh a model runtime when resolving the next invocation; changing `models.json` alone does not require `/reload` to retry a skill. In an existing interactive session, open `/model` to refresh the model list and select a different active model. A fuzzy match is not sufficient for a skill worker: the provider and either ID or display alias must match exactly.

**Caveat:** upgrading the concrete model behind an unchanged alias is intentionally
invisible to agent frontmatter. `check_tool_profiles.py` checks the catalog tool lists, not model aliases. Re-run relevant model
smokes and ablations when alias targets change; do not maintain a duplicate fleet hash in the
workflow engine.

## What is deliberately NOT aliased (do not "fix" these)

An earlier revision of this file listed the measurement-harness model literals as
"not yet aliased ... tracked as the remaining half of the capability-tier-alias work."
**That framing was wrong and is retracted (2026-08-01).** Those literals are pinned _on
purpose_, and aliasing them would be a regression, not a completion.

The rule: **agents use aliases; measurement harnesses pin concrete ids.** An alias makes
an agent upgrade-proof, which is what you want. The same alias makes a recorded
measurement _irreproducible_ — the model behind it can change without the artifact
showing it, so two runs stop being comparable. Pinning is the correct choice there.

| Literal                            | Location                                                           | Why pinned                                                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_DRIVER` / `DEFAULT_JUDGE` | `trajectory/run_trajectory.py`                                     | Trajectory artifacts must stay comparable across runs. Both are Ollama, not Anthropic. Override with `--driver-model` / `--judge-model`.                 |
| `anthropic/claude-haiku-4-5`       | `ablation/detectors.py`, `ablation/run_code_detection_ablation.py` | The cheap **model arm** of a manual ablation experiment; the arm must be a fixed, nameable model or the ablation means nothing. Override with `--model`. |

Component-specific runtime model overrides are separate from the agent-fleet aliases described here. Because the active component set changes independently, inspect the current component documentation and local configuration rather than treating an enumerated environment-variable list in this page as the capability catalog.
