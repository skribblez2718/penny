from __future__ import annotations

import json
import os
import socket
import stat
import subprocess
import time
from pathlib import Path

from memory.admin_client import MemoryAdminClient

PROJECT_ROOT = Path(__file__).resolve().parents[3]
SCRIPT = PROJECT_ROOT / "scripts/setup/init-memory.sh"


def prepare(root: Path, port: str = "8766") -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            "bash",
            str(SCRIPT),
            "prepare-fresh",
            "--root",
            str(root),
            "--palace-id",
            "setup-test",
            "--port",
            port,
        ],
        text=True,
        capture_output=True,
        check=False,
        timeout=15,
    )


def test_prepares_empty_private_root_and_refuses_to_replace_it(tmp_path: Path) -> None:
    tmp_path.chmod(0o700)
    root = tmp_path / "palace with spaces"
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    result = prepare(root, str(port))
    assert result.returncode == 0, result.stderr
    receipt = json.loads(result.stdout)
    assert receipt["status"] == "prepared_not_started"
    assert receipt["PENNY_MEMORY_MCP_ENDPOINT"] == f"http://127.0.0.1:{port}/mcp"
    assert receipt["PENNY_MEMORY_PALACE_ID"] == "setup-test"
    assert stat.S_IMODE(root.stat().st_mode) == 0o700
    config = Path(receipt["hub_config"])
    assert stat.S_IMODE(config.stat().st_mode) == 0o600
    assert (root / "palace" / "chroma.sqlite3").is_file()
    data = json.loads(config.read_text())
    token = Path(receipt["PENNY_MEMORY_MCP_TOKEN_FILE"])
    assert data["token_file"] == str(token)
    assert stat.S_IMODE(token.stat().st_mode) == 0o600
    previous = token.read_text()
    assert len(previous.strip()) == 64 and previous.strip() not in result.stdout + result.stderr
    assert prepare(root).returncode != 0
    assert token.read_text() == previous

    # /statusz can pass for an uninitialized palace. Require a genuine read
    # through the 3.7.1 authenticated HTTP owner and exercise graceful stop.
    args = ["--config", str(config)]
    env = {"PATH": os.environ["PATH"], "HOME": str(tmp_path), "ANONYMIZED_TELEMETRY": "False"}
    process = subprocess.Popen(
        ["bash", str(SCRIPT), "foreground", *args],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        env=env,
    )
    try:
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            assert process.poll() is None, "MemPalace hub exited before readiness"
            status = subprocess.run(
                ["bash", str(SCRIPT), "status", *args], env=env, capture_output=True, timeout=5
            )
            if status.returncode == 0:
                break
            time.sleep(0.1)
        else:
            raise AssertionError("MemPalace did not reach supervised readiness")
        read = MemoryAdminClient.from_config(config, timeout_seconds=5).call_tool(
            "mempalace_get_taxonomy"
        )
        assert read.payload == {"taxonomy": {}}
        subprocess.run(["bash", str(SCRIPT), "stop", *args], env=env, check=True, timeout=20)
        assert process.wait(timeout=5) == 0
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=20)


def test_refuses_invalid_port_unsafe_parent_and_existing_symlink(tmp_path: Path) -> None:
    tmp_path.chmod(0o700)
    leaf = tmp_path / "not-created"
    assert prepare(leaf, "80").returncode != 0
    assert not leaf.exists()
    shared = tmp_path / "shared"
    shared.mkdir()
    shared.chmod(0o755)
    assert prepare(shared / "not-created").returncode != 0
    assert not list(shared.iterdir())
    alias = tmp_path / "alias"
    alias.symlink_to(shared, target_is_directory=True)
    assert prepare(alias).returncode != 0
    assert alias.is_symlink() and not list(shared.iterdir())
