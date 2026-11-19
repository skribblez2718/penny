# Rebase preserved scanner recipes from JSA to WSA

The local scanner bundles moved from `.pi/skills/jsa/resources/` to `.pi/skills/wsa/resources/`. The READMEs inside the bundles still show the old paths. Use the substitutions below when copying a command into an approved local session; **do not edit the bundled READMEs or regenerate their checksums**. This guide changes paths only. It does not provision tools, authorize scanner execution, or qualify a scanner baseline.

## Before using a recipe

- Start in `$PROJECT_ROOT`, the Penny repository root. The two secret-rule recipes use that variable; the Semgrep path replacements below are relative to the repository root.
- Both bundles are ignored and absent from a fresh clone. Use only a locally provisioned bundle and the recipe's approved tooling and isolation. If an input or prerequisite is missing, stop; do not fetch a substitute, relax containment, or run against a real target.
- Replace only the `.pi/skills/jsa/` prefix in the affected command or assignment. Keep all suffixes, flags, and inputs unchanged, including the profile filename `betterleaks-jsa-selected.toml`. The preserved inventories and validation records keep their old path strings as provenance, not as configuration or instructions to rewrite on disk.

## Secret rules

Recipe paths in this table are relative to `resources/`.

| Preserved recipe | Replace the old assignment with |
| --- | --- |
| `secret-rules/tests/comparison/README.md` — **Reproduce locally** | `T="$PROJECT_ROOT/.pi/skills/wsa/resources/secret-rules/tests/comparison"` |
| `secret-rules/tests/js-hex-credentials/README.md` — **Reproduce** | `C="$PROJECT_ROOT/.pi/skills/wsa/resources/secret-rules"` |

For **comparison**, `T` locates `prepare_runtime.py` and `experiment.py`. Keep the recipe's caller-selected `EXECUTION`, `EVIDENCE`, and other local prerequisites separate from the collection. Use a fresh private evidence directory; `--scan` requests a fresh run, while omitting it analyzes retained `measure-*` runs.

For **JS hex credentials**, keep `T="$C/tests/js-hex-credentials"`, both import paths under `$C/tests/comparison`, and `--collection "$C"`. Set `APPROVED_EXISTING_EXECUTION` to the approved read-only execution root. `"$APPROVED_SCRATCH/fresh-replay"`, `"$APPROVED_SCRATCH/fresh-pytest"`, and the scratch caches are output destinations, not inputs to recover from the bundle. Keep scratch disjoint from the collection and the old execution root.

## Semgrep rules

| Preserved recipe (relative to `resources/`) | Exact replacements from `$PROJECT_ROOT` |
| --- | --- |
| `semgrep-rules/tests/combined-credentials/README.md` — **Focused checks** | For the single-suite checks, use `T=.pi/skills/wsa/resources/semgrep-rules/tests/combined-credentials`. For both the joint checks and the separate native CLI examples, use `T=.pi/skills/wsa/resources/semgrep-rules/tests` in each block. The earlier **Run** example is relative to the collection root: that working directory is now `.pi/skills/wsa/resources/semgrep-rules/`; its command is unchanged. |
| `semgrep-rules/tests/constant-template-credentials/README.md` — **Qualification and reproduction** | Use `T=.pi/skills/wsa/resources/semgrep-rules/tests/constant-template-credentials`. Also replace the standalone YAML operand in the Prettier command with `.pi/skills/wsa/resources/semgrep-rules/rules/penny/constant-template-credentials.yaml`. |
| `semgrep-rules/tests/credential-literals/README.md` — **Run offline** | Use `T=.pi/skills/wsa/resources/semgrep-rules/tests/credential-literals` for both unittest discovery and the `run.py` command. |
| `semgrep-rules/tests/secret-regressions/README.md` — **Run** | The rebased command is `python3 .pi/skills/wsa/resources/semgrep-rules/tests/secret-regressions/run.py --semgrep "$SEMGREP"`. Keep `SEMGREP` pointed at the already-approved local executable. |
| `semgrep-rules/tests/static-credential-values/README.md` — **Run the two explicit local rules** | Use `C=.pi/skills/wsa/resources/semgrep-rules`. This rebases the shared `$C/tests/credential-literals` suite and runner, the `--config "$C/rules/penny/js-static-credential-values.yaml"` input, and the `--manifest "$C/tests/static-credential-values/manifest.json"` input. |

Generated fixtures and reports belong in the recipe's private scratch or evidence location, not in the collection or in Git. Do not treat absent fresh reports as missing inputs, or use retained reports as proof of a fresh run. See the [scanner resource overview](README.md) for provisioning and distribution limits.
