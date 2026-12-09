.PHONY: setup setup-install setup-dev setup-dependencies setup-browser check-browser doctor state-status memory-status verify-runtime preflight-js config-check install-py install-js build-orchestration build-observability clean test test-integration check-public check-agents-links check-doc-links check-tool-profiles check-tool-descriptions check-skill-structure check-capability-registry check-agent-roster lint typecheck verify-publication format

# ── Setup ───────────────────────────────────────────────────────────────────

.DEFAULT_GOAL := setup

# Setup modes are exported directly to child processes instead of interpolated
# into shell commands. This keeps caller-owned paths and values out of shell
# syntax while preserving explicit setup authority.
STATE_MODE ?= existing
MEMORY_MODE ?= hub
MEMORY_HUB_CONFIG ?=
export PENNY_SETUP_STATE_MODE := $(STATE_MODE)
export PENNY_SETUP_MEMORY_MODE := $(MEMORY_MODE)
export PENNY_SETUP_MEMORY_HUB_CONFIG := $(MEMORY_HUB_CONFIG)

# Always prefer the lockfile-installed Pi, including on a host without global Pi.
export PATH := $(CURDIR)/node_modules/.bin:$(PATH)

# One canonical install/build/readiness path. The conditional edges also apply
# to the default goal and compatibility aliases. Shared build targets keep one
# writer even with `make -j setup verify-runtime`; standalone readiness/build
# commands never acquire dependency downloads or fresh-state authority.
ifeq ($(strip $(MAKECMDGOALS)),)
SETUP_REQUESTED := 1
else ifneq ($(filter setup setup-install setup-dev,$(MAKECMDGOALS)),)
SETUP_REQUESTED := 1
endif
ifeq ($(SETUP_REQUESTED),1)
preflight-js: check-browser
build-orchestration: config-check
endif

setup: build-observability
	@PENNY_SETUP_DOCTOR_COMPONENT=all PENNY_SETUP_ALLOW_FRESH_INIT=$(if $(filter fresh,$(STATE_MODE)),1,0) node scripts/setup/doctor.mjs
	@echo "Complete dependencies, Chromium check, builds and binding readiness passed. Verify service activation and live access using SETUP.md."

# Legacy public names are aliases, never reduced dependency selections.
setup-install setup-dev: setup

# Internal dependency-only phase for bootstrap and state-independent CI gates.
# It installs the same complete package set and Chromium, but starts no services.
setup-dependencies: setup-browser

preflight-js:
	@node scripts/setup/preflight.mjs javascript

config-check: preflight-js
	@node scripts/setup/check-config.mjs

# uv creates .venv using an already installed interpreter, not the active venv.
install-py: install-js
	UV_PROJECT_ENVIRONMENT=.venv uv sync --locked --no-python-downloads --python 3.12 --all-extras

install-js:
	@node scripts/setup/preflight.mjs install-js
	bun install --frozen-lockfile

build-orchestration: preflight-js
	bun --no-env-file run build:orchestration

build-observability: build-orchestration
	bash scripts/setup/init-observability.sh

# Operator post-update gate, separate from state-independent test/publication gates.
# Share the build dependency so targets within one make invocation have one dist writer.
# Readiness never initializes, upgrades, or repairs retained state.
verify-runtime: build-orchestration
	@PENNY_SETUP_ALLOW_FRESH_INIT=0 PENNY_SETUP_DOCTOR_COMPONENT=runtime node scripts/setup/doctor.mjs

# Readiness-only entrypoint: never authorizes fresh state initialization.
doctor:
	@PENNY_SETUP_ALLOW_FRESH_INIT=0 PENNY_SETUP_DOCTOR_COMPONENT=all node scripts/setup/doctor.mjs

state-status:
	@PENNY_SETUP_ALLOW_FRESH_INIT=0 PENNY_SETUP_DOCTOR_COMPONENT=state node scripts/setup/doctor.mjs

memory-status:
	@PENNY_SETUP_ALLOW_FRESH_INIT=0 PENNY_SETUP_DOCTOR_COMPONENT=memory node scripts/setup/doctor.mjs

# Canonical setup includes Chromium, without OS packages or persistent profiles.
setup-browser: install-py
	bash scripts/setup/init-external-tools.sh

# Explicit disposable/headless engine check; no retained profiles or remote pages.
check-browser: $(if $(SETUP_REQUESTED),setup-dependencies)
	bash scripts/setup/init-external-tools.sh --check

# ── Development ─────────────────────────────────────────────────────────────

# Per-test timeout (pytest-timeout) so a hung or external test can't stall the
# whole suite. Override: make test PYTEST_TIMEOUT=120
PYTEST_TIMEOUT ?= 60
# Fast-lane marker deselection. Heavy/external tests are opt-in (see test-integration).
# Override to run everything: make test PYTEST_MARKERS=""
PYTEST_MARKERS ?= not e2e and not slow and not network and not integration

# Python tests run PER SKILL in isolated processes. This is required: every skill
# ships its own top-level modules (orchestrate.py, fsm.py, scripts/ package), so a
# single pytest process would collide on sys.modules. Per-skill isolation is the
# robust, permanent fix; each skill's tests/conftest.py puts its scripts/ on path.
test:
	bun run test:unit
	@echo ""
	@echo "==================== orchestration CI guards ===================="
	@.venv/bin/python scripts/system/checks/check_orchestration_guards.py
	@echo ""
	@echo "==================== public-boundary guard ===================="
	@.venv/bin/python scripts/system/checks/check_public_boundary.py
	@echo ""
	@echo "==================== AGENTS.md index guard ===================="
	@.venv/bin/python scripts/system/checks/check_agents_links.py
	@echo ""
	@echo "==================== local Markdown link guard ===================="
	@.venv/bin/python scripts/system/checks/check_markdown_links.py
	@echo "==================== provider-visible tool guidance guard ===================="
	@.venv/bin/python scripts/system/checks/check_tool_descriptions.py
	@echo ""
	@echo "==================== skill structure guard ===================="
	@.venv/bin/python scripts/system/checks/check_skill_structure.py
	@echo ""
	@bash -c 'set -uo pipefail; source .venv/bin/activate; \
	  export PYTEST_TIMEOUT=$(PYTEST_TIMEOUT); rc=0; \
	  for d in .pi/skills/*/tests scripts/system/tests scripts/system/*/tests apps/orchestration/tests; do \
	    [ -d "$$d" ] || continue; \
	    echo "==================== pytest $$d ===================="; \
	    python -m pytest "$$d" -p no:cacheprovider -m "$(PYTEST_MARKERS)" --tb=short -q || { \
	      pytest_status=$$?; [ "$$pytest_status" -eq 5 ] || rc=1; \
	    }; \
	  done; \
	  exit $$rc'

# Full suite including heavy/external tests (network, integration, slow, e2e).
# These auto-skip when their external dependency (for example network or Ollama)
# is absent, so this stays green on machines without those services.
test-integration:
	bun run test:integration
	@bash -c 'set -uo pipefail; source .venv/bin/activate; \
	  export PYTEST_TIMEOUT=$(PYTEST_TIMEOUT); rc=0; \
	  for d in .pi/skills/*/tests scripts/system/tests scripts/system/*/tests; do \
	    [ -d "$$d" ] || continue; \
	    echo "==================== pytest $$d ===================="; \
	    python -m pytest "$$d" -p no:cacheprovider --tb=short -q || { \
	      pytest_status=$$?; [ "$$pytest_status" -eq 5 ] || rc=1; \
	    }; \
	  done; \
	  exit $$rc'

# Public-boundary guard: fail if a tracked file reintroduces an operator-filesystem path
# (enforces the AGENTS.md "Public repository boundary" invariant; also runs inside `make test`).
check-public:
	@.venv/bin/python scripts/system/checks/check_public_boundary.py

# AGENTS.md grammar guard: the repository root uses the bounded bootstrap grammar; every
# other tracked AGENTS.md — anywhere in the repo, including docs/penny/ — must be a pure,
# complete, direct-child index. docs/humans/ may contain none. Tracked files only, so a
# configured private root is never scanned. See docs/agents/documentation/agents-md-standard.md.
check-agents-links:
	@.venv/bin/python scripts/system/checks/check_agents_links.py

# Local Markdown targets in the public documentation surface. This complements the
# AGENTS grammar check without traversing ignored/private content.
check-doc-links:
	@.venv/bin/python scripts/system/checks/check_markdown_links.py

# Tool authority: validate the explicit YAML maximum and enforce catalog ceilings.
check-tool-profiles:
	@.venv/bin/python scripts/system/checks/check_tool_profiles.py

# Provider-visible tool guidance: Penny's custom system prompt omits Pi's
# promptGuidelines, so runtime source must keep required guidance in descriptions,
# parameter schemas, or SYSTEM.md.
check-tool-descriptions:
	@.venv/bin/python scripts/system/checks/check_tool_descriptions.py

# Skill manifests: validate frontmatter routing descriptions, required sections,
# engine markers, prompt resources, and flow descriptors.
check-skill-structure:
	@.venv/bin/python scripts/system/checks/check_skill_structure.py

# Agent catalog: validate supported runtime fields and the routing description budget.
check-capability-registry:
	@.venv/bin/python scripts/system/checks/check_capability_registry.py

# Generated roster regions: every roster table in the docs is emitted from the registry.
# Hand-maintained roster tables are prohibited — they demonstrably drift.
check-agent-roster:
	@.venv/bin/python scripts/system/generate_agent_roster.py --check

lint:
	bun run lint
	bun run format:check
	.venv/bin/flake8 . --config .flake8
	.venv/bin/black . --check --config pyproject.toml
	.venv/bin/python scripts/system/checks/check_tool_profiles.py
	.venv/bin/python scripts/system/checks/check_tool_descriptions.py
	.venv/bin/python scripts/system/checks/check_capability_registry.py
	.venv/bin/python scripts/system/checks/check_skill_structure.py
	.venv/bin/python scripts/system/checks/check_agents_links.py
	.venv/bin/python scripts/system/checks/check_markdown_links.py
	.venv/bin/python scripts/system/generate_agent_roster.py --check

typecheck:
	bun run typecheck

# Opt-in Linux integration check. Native interactive Pi, synthetic fixture, no provider network.
.PHONY: verify-routing-terminal
verify-routing-terminal:
	node --test benchmarks/roster.test.mjs benchmarks/graphrag/cohort.test.mjs
	bash benchmarks/graphrag/test-terminal-pair.sh --cohort

.PHONY: verify-effort-terminal
verify-effort-terminal:
	node --test benchmarks/roster.test.mjs benchmarks/effort/coordinator.test.mjs
	bash benchmarks/effort/test-terminal.sh

.PHONY: verify-effort-packet
verify-effort-packet:
	node --test benchmarks/effort/packet.test.mjs benchmarks/effort/coordinator.test.mjs
	bash benchmarks/effort/recovery/test-terminal.sh --packet-only

.PHONY: verify-effort-recovery
verify-effort-recovery:
	node --test benchmarks/effort/recovery.test.mjs
	bash benchmarks/effort/recovery/test-terminal.sh

.PHONY: verify-graphrag-release
verify-graphrag-release:
	cd .pi/extensions/knowledge-base && PENNY_KB_RELEASE_ACCEPTANCE=1 bun --no-env-file run test:unit

# Provider-free publication gate. Dependencies may be downloaded; it never
# stages, commits, contacts a Git remote, or enables the live-model cohort.
verify-publication: setup-dependencies
	bun --no-env-file run build:observability
	$(MAKE) verify-graphrag-release
	bun run format:check
	bun run lint
	bun run typecheck
	bun run typescript:inventory
	bun run typescript:architecture
	bun run typescript:guard-tests
	bun run test:typescript
	bun run test:all
	$(MAKE) lint
	$(MAKE) test
	$(MAKE) test-integration
	$(MAKE) check-public
	bun run security:secrets:staged

format:
	bun run format
	.venv/bin/black . --config pyproject.toml

# ── Cleanup ─────────────────────────────────────────────────────────────────

clean:
	rm -rf .venv node_modules
	@echo "Cleaned code dependencies; memory data was preserved. See SETUP.md to reinstall dependencies and rebuild."
