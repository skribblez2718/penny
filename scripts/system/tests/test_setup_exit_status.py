from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).parents[3]
MASTER_SETUP = PROJECT_ROOT / "scripts" / "setup" / "setup.sh"
BROWSER_SETUP = PROJECT_ROOT / "scripts" / "setup" / "init-external-tools.sh"
MEMORY_SETUP = PROJECT_ROOT / "scripts" / "setup" / "init-memory.sh"
DOCTOR = PROJECT_ROOT / "scripts" / "setup" / "doctor.mjs"
CONFIG_CHECK = PROJECT_ROOT / "scripts" / "setup" / "check-config.mjs"
PREFLIGHT = PROJECT_ROOT / "scripts" / "setup" / "preflight.mjs"
MAKEFILE = PROJECT_ROOT / "Makefile"
NODE = shutil.which("node")


def _copy_setup_script(tmp_path: Path, source: Path) -> Path:
    setup_dir = tmp_path / "scripts" / "setup"
    setup_dir.mkdir(parents=True, exist_ok=True)
    target = setup_dir / source.name
    shutil.copy2(source, target)
    return target


def _write_executable(path: Path, content: str) -> None:
    path.write_text(content, encoding="utf-8")
    path.chmod(0o755)


def _last_json(stdout: str) -> dict[str, object]:
    lines = [line for line in stdout.splitlines() if line.strip()]
    assert lines
    value = json.loads(lines[-1])
    assert isinstance(value, dict)
    return value


def test_master_setup_delegates_to_explicit_make_graph_without_discovery(tmp_path: Path) -> None:
    script = _copy_setup_script(tmp_path, MASTER_SETUP)
    unexpected = script.parent / "init-unexpected.sh"
    marker = tmp_path / "unexpected-called"
    _write_executable(unexpected, f"#!/bin/sh\ntouch {shlex.quote(str(marker))}\n")

    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    make_args = tmp_path / "make-args.json"
    fake_make = bin_dir / "make"
    _write_executable(
        fake_make,
        "#!/usr/bin/env python3\n"
        "import json, os, sys\n"
        f"open({str(make_args)!r}, 'w', encoding='utf-8').write(json.dumps(sys.argv[1:]))\n",
    )
    environment = os.environ.copy()
    environment["PATH"] = f"{bin_dir}:/usr/bin:/bin"

    completed = subprocess.run(
        ["bash", str(script), "STATE_MODE=existing"],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 0
    assert json.loads(make_args.read_text(encoding="utf-8")) == [
        "-C",
        str(tmp_path),
        "setup",
        "STATE_MODE=existing",
    ]
    assert not marker.exists()


def test_memory_setup_no_args_is_non_destructive_action_required(tmp_path: Path) -> None:
    script = _copy_setup_script(tmp_path, MEMORY_SETUP)

    completed = subprocess.run(
        ["bash", str(script)],
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 1
    assert "ACTION_REQUIRED" in completed.stderr
    assert not (tmp_path / ".mempalace").exists()


def test_memory_setup_delegates_only_to_supervised_hub_command(tmp_path: Path) -> None:
    script = _copy_setup_script(tmp_path, MEMORY_SETUP)
    python = tmp_path / ".venv" / "bin" / "python"
    python.parent.mkdir(parents=True)
    marker = tmp_path / "python-args.txt"
    _write_executable(
        python,
        "#!/usr/bin/env bash\nprintf '%s\\n' \"$@\" > " + shlex.quote(str(marker)) + "\n",
    )
    config = tmp_path / "hub.json"
    config.write_text("{}", encoding="utf-8")

    completed = subprocess.run(
        ["bash", str(script), "status", "--config", str(config)],
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 0
    assert marker.read_text(encoding="utf-8").splitlines() == [
        "-m",
        "scripts.system.memory.hub_service",
        "status",
        "--config",
        str(config),
    ]
    assert not (tmp_path / ".mempalace").exists()


def _hub_env() -> str:
    return "\n".join(
        [
            "PENNY_MEMORY_MODE=hub",
            "PENNY_MEMORY_WRITE_MODE=disabled",
            "PENNY_MEMORY_MCP_ENDPOINT=http://127.0.0.1:8766/mcp",
            "PENNY_MEMORY_PALACE_ID=penny",
            "PENNY_MEMORY_DATA_ROOT_ID=penny-data",
            "PENNY_MEMORY_PRINCIPAL_ID=penny-primary",
            "PENNY_MEMORY_TRUST_MODE=isolated",
            "PENNY_MEMORY_ISOLATION_BOUNDARY_ID=penny-local",
            "PENNY_MEMORY_OWNER_ID=operator",
            "PENNY_MEMORY_BACKUP_POLICY_REF=backup-v1",
            "PENNY_MEMORY_MIGRATION_POLICY_REF=migration-v1",
            "PENNY_MEMORY_RETENTION_POLICY_REF=retention-v1",
            "PENNY_MEMORY_UNINSTALL_DISPOSITION=preserve",
            "PENNY_MEMORY_MCP_TOKEN_ENV=PENNY_TEST_MEMORY_TOKEN",
            "",
        ]
    )


def test_config_check_defaults_to_hub_and_requires_private_config(tmp_path: Path) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    script = _copy_setup_script(tmp_path, CONFIG_CHECK)
    environment = os.environ.copy()
    environment["PENNY_SETUP_MEMORY_MODE"] = "hub"
    environment["PENNY_SETUP_STATE_MODE"] = "existing"
    environment.pop("PENNY_SETUP_MEMORY_HUB_CONFIG", None)
    environment.pop("PENNY_MEMORY_MODE", None)

    completed = subprocess.run(
        [NODE, str(script)],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 1
    result = _last_json(completed.stdout)
    assert result["status"] == "action_required"
    assert result["memory_mode"] == "hub"
    assert result["error"] == {
        "code": "MEMORY_HUB_CONFIG_REQUIRED",
        "message": (
            "hub memory is enabled by default; supply MEMORY_HUB_CONFIG as an absolute "
            "caller-owned path"
        ),
    }


def test_config_check_accepts_aligned_hub_configuration(tmp_path: Path) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    script = _copy_setup_script(tmp_path, CONFIG_CHECK)
    (tmp_path / ".env").write_text(_hub_env(), encoding="utf-8")
    config = tmp_path / "hub.json"
    config.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "endpoint": "http://127.0.0.1:8766",
                "palace_id": "penny",
            }
        ),
        encoding="utf-8",
    )
    config.chmod(0o600)
    environment = {
        key: value for key, value in os.environ.items() if not key.startswith("PENNY_MEMORY_")
    }
    environment["PENNY_SETUP_MEMORY_MODE"] = "hub"
    environment["PENNY_SETUP_STATE_MODE"] = "existing"
    environment["PENNY_SETUP_MEMORY_HUB_CONFIG"] = str(config)
    environment["PENNY_TEST_MEMORY_TOKEN"] = "synthetic-test-token-at-least-32-bytes"

    completed = subprocess.run(
        [NODE, str(script)],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 0, completed.stderr
    assert "synthetic-test-token-at-least-32-bytes" not in completed.stdout
    assert "synthetic-test-token-at-least-32-bytes" not in completed.stderr
    result = _last_json(completed.stdout)
    assert result["status"] == "ready"
    assert result["memory_mode"] == "hub"
    assert "environment" not in result


def test_config_check_rejects_runtime_setup_memory_mode_mismatch(tmp_path: Path) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    script = _copy_setup_script(tmp_path, CONFIG_CHECK)
    (tmp_path / ".env").write_text("PENNY_MEMORY_MODE=disabled\n", encoding="utf-8")
    environment = os.environ.copy()
    environment["PENNY_SETUP_MEMORY_MODE"] = "hub"
    environment["PENNY_SETUP_STATE_MODE"] = "existing"
    environment.pop("PENNY_MEMORY_MODE", None)

    completed = subprocess.run(
        [NODE, str(script)],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 1
    assert _last_json(completed.stdout)["error"] == {
        "code": "MEMORY_MODE_MISMATCH",
        "message": (
            "setup memory mode must match PENNY_MEMORY_MODE in .env or the exported environment"
        ),
    }


def test_preflight_checks_supported_versions_without_installing(tmp_path: Path) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    script = _copy_setup_script(tmp_path, PREFLIGHT)
    (tmp_path / "package.json").write_text(
        json.dumps(
            {
                "devDependencies": {"@earendil-works/pi-coding-agent": "0.85.1"},
                "engines": {"node": ">=22.19.0"},
            }
        ),
        encoding="utf-8",
    )
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    versions = {
        "bun": "1.2.0",
        "pi": "0.85.1",
        "python3": "Python 3.12.1",
        "uv": "uv 0.8.0",
    }
    for name, version in versions.items():
        _write_executable(bin_dir / name, f"#!/bin/sh\nprintf '%s\\n' {shlex.quote(version)}\n")
    environment = os.environ.copy()
    environment["PATH"] = str(bin_dir)

    completed = subprocess.run(
        [NODE, str(script), "core"],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 0, completed.stderr
    result = _last_json(completed.stdout)
    assert result["status"] == "ready"
    checks = result["checks"]
    assert isinstance(checks, list)
    components: list[str] = []
    for item in checks:
        assert isinstance(item, dict)
        component = item["component"]
        assert isinstance(component, str)
        components.append(component)
    assert components == ["node", "sqlite", "bun", "flock", "pi", "python", "uv"]


def test_javascript_install_preflight_does_not_require_global_pi(tmp_path: Path) -> None:
    assert NODE is not None
    script = _copy_setup_script(tmp_path, PREFLIGHT)
    shutil.copy2(PROJECT_ROOT / "package.json", tmp_path / "package.json")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    _write_executable(bin_dir / "bun", "#!/bin/sh\nprintf '1.3.13\\n'\n")
    completed = subprocess.run(
        [NODE, str(script), "install-js"],
        env={"PATH": str(bin_dir)},
        text=True,
        capture_output=True,
        check=False,
        timeout=30,
    )
    assert completed.returncode == 0, completed.stdout + completed.stderr
    assert [check["component"] for check in _last_json(completed.stdout)["checks"]] == [
        "node",
        "sqlite",
        "bun",
    ]


def test_preflight_rejects_pi_sdk_version_skew(tmp_path: Path) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    script = _copy_setup_script(tmp_path, PREFLIGHT)
    (tmp_path / "package.json").write_text(
        json.dumps(
            {
                "devDependencies": {"@earendil-works/pi-coding-agent": "0.85.1"},
                "engines": {"node": ">=22.19.0"},
            }
        ),
        encoding="utf-8",
    )
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    _write_executable(bin_dir / "bun", "#!/bin/sh\nprintf '1.3.0\\n'\n")
    _write_executable(bin_dir / "pi", "#!/bin/sh\nprintf '0.85.0\\n'\n")
    environment = os.environ.copy()
    environment["PATH"] = str(bin_dir)

    completed = subprocess.run(
        [NODE, str(script), "javascript"],
        env=environment,
        text=True,
        capture_output=True,
        check=False,
    )

    assert completed.returncode == 1
    result = _last_json(completed.stdout)
    assert result["status"] == "failed"
    assert result["error"] == {
        "code": "PREREQUISITE_INVALID",
        "message": "Pi 0.85.1 is required; found 0.85.0",
    }


def test_browser_setup_uses_only_repository_local_playwright(tmp_path: Path) -> None:
    script = _copy_setup_script(tmp_path, BROWSER_SETUP)
    shutil.copy2(BROWSER_SETUP.with_name("browser-setup.mjs"), script.parent / "browser-setup.mjs")
    package = tmp_path / ".pi" / "extensions" / "browser" / "node_modules" / "playwright"
    package.mkdir(parents=True)
    (package / "package.json").write_text(
        json.dumps({"name": "playwright", "version": "1.60.0", "bin": {"playwright": "cli.js"}}),
        encoding="utf-8",
    )
    marker = tmp_path / "playwright-args.json"
    (package / "cli.js").write_text(
        "require('fs').writeFileSync("
        + json.dumps(str(marker))
        + ", JSON.stringify(process.argv.slice(2)));\n",
        encoding="utf-8",
    )
    completed = subprocess.run(
        ["bash", str(script)], text=True, capture_output=True, check=False, timeout=30
    )

    assert completed.returncode == 0, completed.stderr
    assert json.loads(marker.read_text(encoding="utf-8")) == ["install", "chromium"]
    assert "runtime verification has NOT RUN" in completed.stdout
    source = BROWSER_SETUP.read_text(encoding="utf-8")
    assert "bunx playwright" not in source
    assert "install-deps" in source


def test_browser_setup_node_regressions() -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    completed = subprocess.run(
        [NODE, "--test", str(BROWSER_SETUP.with_name("browser-setup.test.mjs"))],
        text=True,
        capture_output=True,
        check=False,
        timeout=30,
    )
    assert completed.returncode == 0, completed.stdout + completed.stderr


def _dry_make(*targets: str) -> str:
    completed = subprocess.run(
        ["make", "-n", "-j4", *targets],
        cwd=PROJECT_ROOT,
        text=True,
        capture_output=True,
        check=False,
        timeout=30,
    )
    assert completed.returncode == 0, completed.stderr
    return completed.stdout


def test_fresh_setup_installs_complete_dependencies_before_readiness() -> None:
    setup = _dry_make("setup", "STATE_MODE=fresh")
    for target in ("setup", "setup-install", "setup-dev"):
        plan = _dry_make(target, "STATE_MODE=fresh")
        assert "bun install --frozen-lockfile" in plan
        assert "uv sync --locked --no-python-downloads --python 3.12 --all-extras" in plan
        assert plan.count("run build:orchestration") == 1
        assert not any(name in plan for name in ("penny-home.mjs", "neo4j-local.py", "docker"))
    template = (PROJECT_ROOT / ".env.example").read_text(encoding="utf-8")
    assert not any(line.startswith("PENNY_KB_") for line in template.splitlines())
    assert setup.index("bun install") < setup.index("preflight.mjs javascript")
    assert setup.index("uv sync") < setup.index("init-external-tools.sh")
    assert setup.index("init-external-tools.sh --check") < setup.index("check-config.mjs")
    assert setup.index("run build:orchestration") < setup.index("init-observability.sh")
    assert setup.index("init-observability.sh") < setup.index("scripts/setup/doctor.mjs")
    assert "PENNY_SETUP_DOCTOR_COMPONENT=all PENNY_SETUP_ALLOW_FRESH_INIT=1" in setup
    assert "PENNY_SETUP_ALLOW_FRESH_INIT=0" in _dry_make("setup", "MEMORY_MODE=disabled")


@pytest.mark.parametrize(("build_exit", "readiness_exit"), [(0, 0), (8, 0), (0, 1)])
def test_verify_runtime_checks_retained_state_only_after_successful_build(
    tmp_path: Path, build_exit: int, readiness_exit: int
) -> None:
    if NODE is None:
        raise AssertionError("Node is required by Penny setup tests")
    project = tmp_path / "project with spaces and 'quotes'"
    for script in (DOCTOR, PREFLIGHT, CONFIG_CHECK):
        _copy_setup_script(project, script)
    shutil.copy2(MAKEFILE, project / "Makefile")
    shutil.copy2(PROJECT_ROOT / "package.json", project / "package.json")
    version = json.loads((project / "package.json").read_text())["devDependencies"][
        "@earendil-works/pi-coding-agent"
    ]
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "node").symlink_to(NODE)
    _write_executable(bin_dir / "pi", f"#!/bin/sh\nprintf '%s\\n' {shlex.quote(version)}\n")
    state_cli = project / "apps/orchestration/dist/state-cli.js"
    calls_file = project / "calls.jsonl"
    fixture = """import { appendFileSync } from 'node:fs';
appendFileSync('calls.jsonl', 'readiness\\n');
if (process.argv[2] !== 'readiness' || process.env.PENNY_STATE_ROOT !== process.cwd() + '/state') {
  throw new Error('Wrong command or state binding');
}
"""
    fixture += (
        "console.error(JSON.stringify({message:'STATE_SCHEMA_INCOMPATIBLE'})); process.exit(1);"
        if readiness_exit
        else "console.log(JSON.stringify({schema_version:1,action:'readiness',project_id:'fixture'}));"
    )
    _write_executable(
        bin_dir / "bun",
        "#!/usr/bin/env python3\n"
        "import sys\nfrom pathlib import Path\n"
        "if sys.argv[1:] == ['--version']:\n    print('1.3.13')\n    sys.exit(0)\n"
        "assert sys.argv[1:] == ['--no-env-file', 'run', 'build:orchestration']\n"
        f"with open({str(calls_file)!r}, 'a') as log: log.write('build\\n')\n"
        f"if {build_exit} == 0:\n"
        f"    cli = Path({str(state_cli)!r})\n    cli.parent.mkdir(parents=True)\n"
        f"    cli.write_text({fixture!r})\n"
        f"sys.exit({build_exit})\n",
    )
    (project / ".env").write_text("PENNY_STATE_ROOT=${PWD}/state\n", encoding="utf-8")
    environment = {"PATH": f"{bin_dir}:/usr/bin:/bin", "HOME": str(tmp_path)}
    completed = subprocess.run(
        ["make", "-j4", "verify-runtime"],
        cwd=project,
        env=environment,
        text=True,
        capture_output=True,
        check=False,
        timeout=30,
    )

    assert calls_file.read_text().splitlines() == (
        ["build"] if build_exit else ["build", "readiness"]
    )
    assert (completed.returncode == 0) == (build_exit == readiness_exit == 0)
    assert not (project / "state").exists()
    if readiness_exit:
        assert "STATE_SCHEMA_INCOMPATIBLE" in completed.stdout


def test_verify_runtime_and_setup_share_one_parallel_build() -> None:
    plan = _dry_make("setup", "verify-runtime", "MEMORY_MODE=disabled")
    assert plan.count("run build:orchestration") == 1
    assert plan.count("PENNY_SETUP_DOCTOR_COMPONENT=runtime") == 1
    assert plan.index("run build:orchestration") < plan.index(
        "PENNY_SETUP_DOCTOR_COMPONENT=runtime"
    )


def test_websocket_runtime_peer_has_no_unused_direct_type_package() -> None:
    manifest = json.loads((PROJECT_ROOT / "package.json").read_text(encoding="utf-8"))
    assert manifest["devDependencies"]["ws"].startswith("^8.18")
    assert "@types/ws" not in manifest["devDependencies"]
    assert '"openai"' in (PROJECT_ROOT / "bun.lock").read_text(encoding="utf-8")
    assert '"ws": "^8.18.0"' in (PROJECT_ROOT / "bun.lock").read_text(encoding="utf-8")


def test_clean_target_preserves_memory_data() -> None:
    source = MAKEFILE.read_text(encoding="utf-8")
    clean = source.split("\nclean:\n", maxsplit=1)[1].split("\n\n", maxsplit=1)[0]
    assert ".mempalace" not in clean
    assert "memory data was preserved" in clean
