# Set up Penny with a Pi agent

Give your Pi agent this file and the path to your Penny clone. Start it with an already working model, outside the clone if the Penny extensions are not ready. If you have no Pi yet, install the host tools and run the internal bootstrap phase `make setup-dependencies` yourself; it installs the complete locked package set and Chromium, including the exact Pi CLI, without requiring a binding. Launch `$PROJECT_ROOT/node_modules/.bin/pi` from a neutral directory to authenticate and start the setup conversation before trusting the Penny checkout.

> Set up this checkout for the account that will run Penny. Include the supervised MemPalace hub. Use the checks below to verify each component. Stop at failures or approval boundaries and give me the decision; don't silently substitute a reduced profile or change retained data.

Installing dependencies, validating the binding, and running a working Penny session are separate milestones. Use the checks below for both new installations and upgrades, except where marked fresh-only.

## Authority and failure handling

- Ask whether this is a fresh installation or an existing one. For an existing installation, confirm the intended state root and hub binding. A fresh Git clone does **not** imply the machine's Penny state is fresh.
- Get the operator's choices for paths, provider, ports and service supervision where they are not already established. Ask before privilege changes, account-wide toolchain changes, external downloads beyond the approved dependencies, new services or resources, live provider smokes, or any migration, repair, deletion or trust-policy change.
- If a command fails, report the step, exit status, safe diagnostic, what may already exist, and the smallest next decision. Prefer a read-only check to resolve uncertainty. Retry only after something relevant changes. Don't disable safety checks, rotate credentials, erase state, switch providers, or change a trust mode to turn a failed check green.
- Treat `.env` as data, never `source` it. Do not print or paste credentials, raw service logs, provider auth files, or private corpus contents. Report safe status and component names. Read only the applicable linked runbooks; use the checked-in manifests and scripts for current pins and contracts.

## Install code and create the binding

Run from the checkout root (`$PROJECT_ROOT`), as the account that will run Pi.

- Use a native Linux host for the full setup, with Git, Bash, Make, util-linux `flock` at `/usr/bin/flock`, Node from [`.nvmrc`](.nvmrc), Bun at the pin in the [TypeScript CI workflow](.github/workflows/typescript-ci.yml), and uv. Check Node and its bundled SQLite in the **launch shell** with `node scripts/setup/preflight.mjs node`. If Bun is checkout-local, keep its bin directory on `PATH` in that shell for install, build, and launch. Python 3.12 must be available to uv; `uv python find 3.12` checks discovery. If missing, ask before using `uv python install 3.12` or the host's package manager.
- `make setup` is the canonical install/build/verify command, after the binding steps below. It installs every Bun workspace from `bun.lock`, syncs `.venv` from `uv.lock` with **all Python extras**, and provisions lockfile-matched Chromium. There is no reduced runtime/development dependency profile; disabling memory or another capability does not omit its packages. `setup-install` and `setup-dev` are compatibility aliases for this same full command, including readiness checks.
- Only when dependencies are needed **before** binding (for example to authenticate the local Pi or prepare a fresh memory hub), use the internal phase `make setup-dependencies`, then finish with `make setup` below. It installs the identical complete dependency set and Chromium but does not build, validate a binding, initialize Penny state, or start services. Component helpers `install-js`, `install-py` and `setup-browser` exist for maintenance, not alternate installation profiles; every Python sync selects all extras. Re-running setup consumes the same locks, without refreshing them or downloading Python.
- Put Penny's `node_modules/.bin` first on `PATH` so subprocesses find the same `pi`. In the launch shell, record the versions and check the JavaScript prerequisites:

  ```bash
  export PATH="$PWD/node_modules/.bin:$PATH"
  export PI_PACKAGE_DIR="$PWD/node_modules/@earendil-works/pi-coding-agent"
  node --version
  bun --version
  pi --version
  node scripts/setup/preflight.mjs javascript
  ```

  Compare Bun with the CI pin even if preflight passes. If using an approved, matching global Pi instead, set `PI_PACKAGE_DIR` to its actual package path when different from the checkout-local default.

- Use the ignored root **`.env`**, not a file named `env`. For a fresh binding only, create it with `(umask 077; set -C; cat .env.example > .env)`. Verify it is ignored, operator-owned, a regular single-link file, and mode `0600`. For an existing binding, use [`.env.example`](.env.example) to reconcile **names**, not to replace the file. Preserve destination credentials, state and palace identities, and approved policy. Leave commented settings absent unless needed. Nonempty process overrides can take precedence; check for stale overrides without displaying their values. Restart Pi after configuration changes rather than relying on `/reload`.
- Confirm the resolved `PENNY_STATE_ROOT` before setup, including process overrides. If unset, the default is `penny` under Pi's effective agent directory. `PI_CODING_AGENT_DIR` is a launch-shell setting; it also changes where Pi finds settings and credentials. For an isolated test, choose a separate private state root and Pi agent directory or `HOME`. Do not treat an empty-looking directory as safe to replace.
- If observability is enabled, configure its loopback `PI_OBSERVABILITY_REST_URL` and a destination-local `PI_OBSERVABILITY_API_KEY` matching the server. An empty key disables the server's authentication check. If starting the server manually, align its bind host, port, and state root with the client binding. Do not copy credentials from another installation.

## Update Pi

From the checkout root, with the global `pi` on `PATH`, run `bun run pi:update`. Close Pi sessions and workers using this checkout first: the compatibility checks rebuild orchestration. The command compares the published release with the actual global CLI and the checkout pins. If only the global CLI is behind, it validates the frozen checkout once and updates the CLI without rewriting manifests or the lockfile. If local pins need to change, it checks the existing and proposed dependency graphs before accepting the change. It does not call `pi update --self` when the global CLI is already at the target.

`BASELINE_FAILED` means the current checkout failed before the updater changed any pins or the global CLI. The lockfile freezes **dependencies**, not source: uncommitted and untracked TypeScript are checked too. Fix the first failed command shown; reinstalling Pi won't fix a checkout compiler error.

After a successful update, start a **new** `pi` process, not `/reload`. Use the launch-shell exports above to keep `pi` and its package directory tied to the same checkout. Selecting a local CLI on `PATH` while leaving `PI_PACKAGE_DIR` pointed at a different install can make even `pi --version` report the other install's version.

## Update the Node runtime pin

From a clean checkout on Linux with Bun, nvm, and Python 3.12 or newer available as `python3`, select an exact newer Node release:

```bash
bun run node:update --target 24.22.3
```

The command uses your existing nvm installation to install the target alongside the old runtime if needed. It runs the Node and bundled SQLite preflight, a frozen Bun install, and the TypeScript and Pi compatibility checks in a temporary checkout with no live `.env` or Pi settings. The relay test uses Python's standard library and does not need a `.venv`. The command updates `.nvmrc` only after all checks pass and the temporary checkout is removed. If validation or cleanup fails, the updater leaves the pin unchanged and may leave the candidate installed under nvm. If cleanup fails, the command reports the remaining workspace path. The minimum supported versions and dependency lockfile are unchanged; SQLite comes with Node and is not installed separately.

The command does not switch the calling shell, replace an existing nvm default alias, restart services, or migrate retained state. To use the approved pin locally, stop processes using the build outputs, run `nvm use`, make sure the checkout-local Pi is first on `PATH`, and run `make verify-runtime STATE_MODE=existing` before restarting. If a service is supervised separately, verify that it launches the intended Node binary. Keep the previous Node version installed for rollback.

## Prepare and verify MemPalace

For a new installation, agree on a new absolute memory root outside the checkout under an existing owner-only directory, a palace ID, and a free loopback port. Substitute those values and run:

```bash
bash scripts/setup/init-memory.sh prepare-fresh --root "$MEMORY_ROOT" --palace-id "$PALACE_ID" --port "$MEMORY_PORT"
```

This creates a new empty MemPalace collection, private hub config and token file, but starts nothing. It does not mine files or add a drawer. It refuses an existing root; on partial failure preserve what it created. For an existing installation use the original hub configuration and service, not this command. Set `MEMORY_HUB_CONFIG` below to the approved absolute path to `hub.json`, **not** the token.

Set the returned endpoint, palace ID and token-file **path** in `.env`. Use exactly one nonempty token source. Fill in the actual owner, principal, data-root and trust identifiers and references to real backup, migration and retention policies, even for a read-only primary. A reference does not create a backup, schedule a purge, or grant permission to migrate. Keep writes and advisory streaming disabled unless separately qualified and authorized. See [Memory integration](docs/humans/memory/integration.md) and the [write/cutover runbook](scripts/system/memory/MEM-05-MEM-06-RUNBOOK.md).

Start the hub in a separate supervised session using the approved account and config, for example in a dedicated terminal:

```bash
bash scripts/setup/init-memory.sh foreground --config "$MEMORY_HUB_CONFIG"
```

This foreground session must stay up. Choose a persistent supervisor with the operator if needed; the [systemd unit template](scripts/setup/mempalace-hub@.service.in) is an example, not an automatically installed service. From the setup shell run:

```bash
make memory-status MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Require the `memory` component to report `ready` and a zero exit. This checks supervised, authenticated status, not a primary-client read. An open port alone does not establish either. An operator-approved no-memory installation requires both `PENNY_MEMORY_MODE=disabled` in the runtime binding and `MEMORY_MODE=disabled` on the Make commands (omit `MEMORY_HUB_CONFIG`); report it as degraded, never automatic fallback.

## Install, build and verify Penny

With the confirmed memory binding and the verified toolchain on `PATH`, run:

```bash
make config-check MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Require success. This validates the setup inputs and memory binding; it **does not initialize state** or prove that any service is running. Confirm the resolved state path and stop callers using the existing `dist` outputs before rebuilding. Run **one** of these commands:

```bash
# Only for an approved, genuinely fresh state target:
make setup STATE_MODE=fresh MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
# Otherwise use existing-only mode (explicit to override any exported STATE_MODE):
make setup STATE_MODE=existing MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Setup first installs the complete locked JavaScript/Python dependencies and Chromium, then runs the disposable headless browser check and validates configuration. It builds orchestration and observability in order, then checks canonical state, checkpoints, artifacts, receipt authority, authenticated memory status and provider-free extension loading. A failed phase stops dependent phases, including under `make -j`; already installed packages or browser cache files may remain. It does not change account-home permissions, install OS libraries, create credentials, enable services, or repair/migrate retained state. A missing browser host library blocks setup: report the diagnostic and ask for an approved host-package action; do not bypass the check. The state and memory controls select safe binding behavior, not dependency sets. If Node fails preflight, correct Node/SQLite in the launch shell before installing. An older Bun can pass the minimum check and install the lockfile yet fail to emit `artifact-worker.meta.json` during the orchestration build. Use the CI-tested Bun and rerun the build. Do not hand-create generated files or install unrelated packages to fix extension imports from `dist`.

For `ORCHESTRATION_BUILD_STALE` or a previously interrupted orchestration build, stop Pi and
workers and run `bun run build:orchestration` from the checkout root. The builder handles a
recorded interrupted publication before rebuilding. If a live builder holds the lease, wait
for it to exit; do not remove the lease file. If the builder refuses ambiguous recovery,
preserve the named files and follow the [build recovery guide](apps/orchestration/README.md#failure-safe-builds).
Start a fresh Pi process after a successful rebuild. This recovery does not initialize or
migrate state.

After setup succeeds, verify in existing mode:

```bash
make state-status STATE_MODE=existing
make doctor STATE_MODE=existing MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"
```

Require zero exits and `ready` for canonical state, checkpoints, artifacts and receipt authority. `make doctor` exercises a disposable observability database and does not leave the configured server running. Its extension check uses a temporary Pi agent directory and explicitly loads the project entrypoints; it does not see account extension conflicts. `make verify-runtime` is a post-update build and readiness check, not initialization or repair; stop callers using `dist` before running it. For incompatible or damaged state, follow the [schema and recovery runbook](docs/humans/state-management/state-management.md#readiness-and-schema-upgrade-runbook). Never switch to `fresh` to fix retained state.

## Activate services and verify live capabilities

### Verify extensions in the operator's Pi scope

After the operator's normal Pi project trust decision, launch the checkout-local `pi` from `$PROJECT_ROOT` with the ordinary account settings and intended launch options. Review startup diagnostics and compare the resolved extensions with the expected entrypoints under [`.pi/extensions/`](.pi/extensions/). Record this result separately from the project-only doctor result.

Check `pi list` for packages, the account and project extension directories, both scopes' explicit settings, and command-line extensions (`--extension` / `-e`). Check what each extension registers, including tools and flags; different package names can still register the same names. For example, Penny expects [the project search extension](.pi/extensions/search/README.md) to own both `web_search` and `web_fetch`.

If registrations conflict, stop. Show the registration and both owners, identify which owner Penny expects, and ask which to keep. Do not remove or disable one silently. Prefer a project-scoped exclusion if the other extension is needed elsewhere (`pi config --local` starts in project scope). After an approved change, restart with the same account and intended launch options and recheck the owner and load diagnostics. If the operator keeps a different owner, report the deviation.

### Enable the compact primary tool loadout

In a trusted checkout running Pi 1.7.0, merge this entry into the local `.pi/settings.json` and start a fresh `pi` session:

```json
{
  "defaultTools": ["read", "bash", "edit", "write", "grep", "tool_search"]
}
```

Keep the built-in `builtin:tool-search` extension enabled. Penny adds its six direct startup tools (`artifact_read`, `questionnaire`, `web_search`, `web_fetch`, `skill`, and `subagent`); other Penny capabilities load through search or their own loader. Use `defaultTools`, not a plain `--tools` list: the latter filters the registry that `tool_search` can see. Catalog workers keep their own exact tool lists.

### Verify the live binding

- **Memory:** Verify that the hub is running under the configured supervisor. If boot-time startup was requested, verify that it is enabled. Require `make memory-status MEMORY_HUB_CONFIG="$MEMORY_HUB_CONFIG"` to return `ready` and an authenticated `memory_get_taxonomy` call from the configured **primary** Pi session to succeed. An empty palace can pass without mining files or adding a drawer. Report writes and advisory streaming as disabled when that is the policy.
- **Observability:** If disabled by policy, record that instead of starting it. Otherwise restart Pi from the checkout after editing `.env` to exercise auto-start, or use the approved manual start if auto-start is off. Test the configured loopback origin, not the disposable doctor server:
  1. `GET /health` must return HTTP `200`, `ok: true`, and `service: penny-observability`. Repeat the check after the starter returns.
  2. When a key is configured, `GET /logs?limit=1` without credentials must return `401`; discard the body. Use the configured `observability_query_logs` tool with a unique synthetic component filter to verify that the authenticated query succeeds.
  3. For an approved write/read smoke, use a local HTTP client that can supply the bearer key without exposing it in arguments or logs. Send `POST /logs` with a JSON body such as `{"level":"INFO","component":"penny-setup-<unique-id>","event":"synthetic smoke"}`. Substitute a new ID, expect `201`, then query the exact component and confirm the returned row ID. Do not print the key or real log bodies.

  If startup exits at `lstat` of the observability directory, it failed before opening the database or listening. Check the state binding and provisioning receipt; do not create an empty directory or SQLite file to work around this. See the [service guide](apps/observability/README.md).

- **Catalog routing:** Use Pi's supported sign-in or credential mechanism. Merge the [catalog model aliases](docs/humans/agents/model-aliases.md) into `models.json` in the effective Pi agent directory without replacing unrelated entries. Check the required provider and exact IDs or display names against the active catalog, including `sol` and `terra` for the default agent roster. `pi --list-models` can help locate candidates; a substring match, listing, or populated credential does not prove routing or provider access. For an approved live check, run a needed catalog agent with a synthetic prompt and confirm the intended provider/model was used.

### Capability dependency coverage and activation boundaries

The canonical setup installs all project-owned packages, not every external service or authorization:

- **Documents:** Word and PowerPoint generation dependencies (including `docx`, `pptxgenjs`, `sharp` and `fontkit`) belong to the locked Bun workspaces. No Python document stack or LibreOffice is required for generation. Viewer rendering and proprietary font availability are separate checks.
- **Memory:** MemPalace, ChromaDB and operations/check/development dependencies are in the complete locked Python sync. Preparing a fresh collection, credentials, service supervision and write qualification remain explicit operations above.
- **Search and YouTube:** client code and caption dependencies are installed with the workspaces. Cloud search requires the operator's Ollama API key; caption availability and network access require separate live verification. Setup makes no paid/provider calls.
- **Graph retrieval:** the project packages are installed. The experimental [Neo4j deployment](apps/knowledge-base/OPERATIONS.md) still requires an approved Docker host, exact pinned image, dedicated volume and private binding. Canonical setup does not pull images, create resources, change privileges or start the service. The [retrieval models](apps/knowledge-base/MODEL.md) and reviewed dense pack require separate approval/provisioning; setup never downloads weights, embeds a corpus, publishes an index or enables semantic processing. Report these as blocked/unverified until qualified, not installed-and-running capabilities.
- **Host and security tooling:** host runtimes, browser OS libraries and optional LibreOffice need operator-approved host installation when absent. The [pinned Gitleaks provisioner](scripts/security/provision-gitleaks.sh) remains an explicit security gate; it installs an account-wide executable, not a project package, and is not run by setup.

### Verify live capabilities

- **Browser:** `make setup` downloads lockfile-matched Chromium using Playwright resolved from the Browser workspace; it does not depend on a root-level CLI shim. Supported AMD64/ARM64 hosts use native upstream selection. Playwright 1.60.0 on Ubuntu 26.04 AMD64/ARM64 uses a warned, installer-only Ubuntu 24.04 fallback matching the native architecture; other SDK/platform combinations receive no automatic override. It deliberately does not install OS libraries. Setup runs a disposable headless check of synthetic page content and the actual browser version after provisioning; `make check-browser` repeats that engine-only check without downloading. Neither establishes extension or retained-profile qualification. See the [Browser guide](.pi/extensions/browser/README.md#amd64-and-arm64-provisioning) for dry-run, fallback limits, and persistent-profile restrictions. Stop if host packages or a different trust/proxy configuration need approval. For ordinary extension use without a graphical session, set `BROWSER_HEADLESS=true` before starting Pi. In the intended Pi scope, launch Chromium, navigate to a local synthetic test page permitted by the Browser policy, verify the expected text with `browser_snapshot`, then close the test page or browser.
- **Web search/fetch and YouTube:** Consult the [search](.pi/extensions/search/README.md) and [YouTube](.pi/extensions/youtube/README.md) requirements. An extension import is provider-free. For an approved live call use only public or synthetic input; report cloud search/fetch and caption retrieval separately.
- **Document exports:** Use [Word](.pi/extensions/word/README.md) and [PowerPoint](.pi/extensions/powerpoint/README.md) to generate a small synthetic `.docx` and `.pptx` for the requested formats. Check the generated files, not just extension imports. LibreOffice rendering checks are separate from generation.

## Handoff

Report what is **running**, what was **functionally tested**, what is **disabled by policy**, and what is **still unverified**. For each incomplete check give the first actionable blocker or decision. Name each supervisor and what must be restarted after a configuration change or reboot. A detached service started by Pi is not an enabled systemd unit and does not establish boot-time startup. Do not report a working installation based on package installation, a configuration check, or project-only readiness alone.
