# Set up Penny with a Pi agent

Give your Pi agent this file and the path to your Penny clone. Start it with an already working model, outside the clone if the Penny extensions are not ready. If you have no Pi yet, install the host tools and run `make install-js` yourself; the lockfile installs the exact Pi CLI. Launch `$PROJECT_ROOT/node_modules/.bin/pi` from a neutral directory to authenticate and start the setup conversation before trusting the Penny checkout.

> Set up this checkout for the account that will run Penny. Include the supervised MemPalace hub. Use the checks below to verify each component. Stop at failures or approval boundaries and give me the decision; don't silently substitute a reduced profile or change retained data.

## Authority and failure handling

- Ask whether this is a fresh installation or an existing one. For an existing installation, confirm the intended state root and hub binding. A fresh Git clone does **not** imply the machine's Penny state is fresh.
- Get the operator's choices for paths, provider, ports and service supervision where they are not already established. Ask before privilege changes, external downloads beyond the approved dependencies, new service/resource creation, model calls with user data, or any migration, repair, deletion or trust-policy change.
- If a command fails, report the step, exit status, safe diagnostic, what may already exist, and the smallest next decision. Prefer a read-only check to resolve uncertainty. Retry only after something relevant changes. Don't disable safety checks, rotate credentials, erase state, switch providers, or change a trust mode to turn a failed check green.
- Treat `.env` as data, never `source` it. Do not print or paste credentials, raw service logs, provider auth files, or private corpus contents. Report safe status and component names. Read only the applicable linked runbooks; use the checked-in manifests and scripts for current pins and contracts.

## Install code and create the binding

Run from the checkout root (`$PROJECT_ROOT`), as the account that will run Pi.

- Use a native Linux host for the full setup. Have Git, Bash, Make, Node from [`.nvmrc`](.nvmrc), and Bun and uv available. The [TypeScript CI workflow](.github/workflows/typescript-ci.yml) records the tested Bun pin. Check Node and its bundled SQLite with `node scripts/setup/preflight.mjs node`. Python 3.12 must be available to uv; `uv python find 3.12` checks discovery. If missing, ask before using `uv python install 3.12` or the host's package manager.
- Run `make setup-install` (locked package downloads are allowed at this step). Bun installs `node_modules` from `bun.lock`; uv creates or syncs `.venv` using `uv.lock`, without downloading an interpreter. This does not start services, initialize Penny state, or change global Pi. `make install-js` and `make install-py` are the separate entrypoints. `make setup-dev` installs the additional Python development/check/operations extras instead; a later runtime-only sync may remove those extras.
- Put Penny's `node_modules/.bin` first on `PATH` in the **launch shell** (`export PATH="$PWD/node_modules/.bin:$PATH"` from the checkout root), so subprocesses find the same `pi`. Check the pin with `node scripts/setup/preflight.mjs javascript` in that shell. If using a matching global Pi, set `PI_PACKAGE_DIR` to that actual package path when different from the default checkout-local package path.
- For a fresh binding only, create `.env` with `(umask 077; set -C; cat .env.example > .env)`. Verify it is ignored, operator-owned, single-link and mode `0600`. Do not overwrite an existing binding. Fill only selected settings. Nonempty process overrides can take precedence over `.env`; check for stale overrides without displaying their values. Restart Pi after configuration changes rather than relying on `/reload`.
- The state root defaults to the Penny directory under Pi's agent directory. To isolate installations or test in `/tmp`, use an explicitly selected private `PENNY_STATE_ROOT` and a separate `PI_CODING_AGENT_DIR` or `HOME`. Do not call an existing empty-looking directory safe to replace. Verify the full root identity and use `STATE_MODE=fresh` only with the operator's approval for a genuinely fresh target.

## Prepare and verify MemPalace

For a new installation, agree on a new absolute memory root outside the checkout under an existing owner-only directory, a palace ID, and a free loopback port. Substitute those values and run:

```bash
bash scripts/setup/init-memory.sh prepare-fresh --root "$MEMORY_ROOT" --palace-id "$PALACE_ID" --port "$MEMORY_PORT"
```

This creates a new empty MemPalace collection, private hub config and token file, but starts nothing. It does not mine files or add a drawer. It refuses an existing root; on partial failure preserve what it created. For an existing installation use the original hub configuration and service, not this command. `MEMORY_HUB_CONFIG` below is the absolute config **path**, not the token.

Set the returned endpoint, palace ID and token-file **path** in `.env`. Use only one token source. Confirm the template's custody and isolation identifiers and policy references describe the operator's actual choices, rather than treating the example labels as a backup policy. Keep memory writes and advisory log streaming disabled unless separately qualified and authorized. See [Memory integration](docs/humans/memory/integration.md) and the [write/cutover runbook](scripts/system/memory/MEM-05-MEM-06-RUNBOOK.md).

Start the hub in a separate supervised session using the approved account and config, for example in a dedicated terminal:

```bash
bash scripts/setup/init-memory.sh foreground --config "$MEMORY_HUB_CONFIG"
```

This foreground session must stay up. Choose a persistent supervisor with the operator if needed; the [systemd unit template](scripts/setup/mempalace-hub@.service.in) is an example, not an automatically installed service. From the setup shell run:

```bash
make memory-status MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Require the `memory` component to report `ready` and a zero exit. This checks supervised, authenticated status, not a real recall. An open port alone does not establish either. An operator-approved no-memory installation requires both `PENNY_MEMORY_MODE=disabled` in the runtime binding and `MEMORY_MODE=disabled` on Make; report it as degraded, never automatic fallback.

## Build and verify core Penny

With the confirmed memory profile and `pi` available on `PATH`, use one of:

```bash
# Only for an approved, genuinely fresh state target:
make setup STATE_MODE=fresh MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
# Otherwise use the existing-only default:
make setup MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Setup builds orchestration and observability, then checks canonical state, checkpoints, artifacts, receipt authority, authenticated memory and provider-free extension loading. It exercises observability against disposable state; it does not leave a background observability process. Setup installs no packages and does not change account-home permissions. `make doctor` (with the same memory settings) checks without authorizing fresh state. `make state-status` checks persistence independently. `make verify-runtime` rebuilds and checks invocation state using the same checkout binding; stop callers using the existing `dist` first. For an incompatible or corrupt state, use the [schema and recovery runbook](docs/humans/state-management/state-management.md#readiness-and-schema-upgrade-runbook), not `STATE_MODE=fresh`.

## Launch Pi and check requested extras

Launch `pi` from `$PROJECT_ROOT` with the selected provider credentials and matching `PATH`. The operator reviews Pi's project trust decision. Use Pi's supported sign-in or credential mechanism and merge the [catalog model aliases](docs/humans/agents/model-aliases.md) into the operator's model config without replacing unrelated entries. Listing an alias is not evidence that it can make a call. For an authorized live smoke, use a harmless synthetic prompt and check one needed catalog agent and a memory taxonomy read. Never use private records as smoke data.

- **Browser:** `make setup-browser` downloads lockfile-matched Chromium using the installed Playwright CLI. It deliberately does not install OS libraries; use the [Browser guide](.pi/extensions/browser/README.md) and stop if host packages or a different trust/proxy configuration need approval.
- **Web search/fetch, YouTube:** consult the [search](.pi/extensions/search/README.md) and [YouTube](.pi/extensions/youtube/README.md) requirements.
- **Document exports:** [Word](.pi/extensions/word/README.md) and [PowerPoint](.pi/extensions/powerpoint/README.md) use the workspace packages. LibreOffice checks are separate from generation.
- **Operator-backed runtimes:** the [imagegen](.pi/skills/imagegen/README.md) and [videogen](.pi/skills/videogen/resources/private-runtime.md) manifests are not deployed by core setup.

Hand back the observed status of core, memory, provider access, and any requested extras. Mark unrun checks as unverified, give the first actionable blocker and decision for each incomplete component, and name any services left running. Do not claim the machine is fully set up from a build, a static test, or a partial readiness receipt.
