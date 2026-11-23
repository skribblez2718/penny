"""Prepare a new private MemPalace hub and empty storage, never a retained palace."""

from __future__ import annotations

import argparse
import json
import os
import secrets
import stat
import sys
from collections.abc import Sequence
from pathlib import Path

from .common import ValidationError, require_identifier
from .hub_config import HUB_CONFIG_SCHEMA_VERSION, load_hub_config
from .hub_service import initialize_fresh_storage

PROJECT_ROOT = Path(__file__).resolve().parents[3]
DIRECTORIES = ("palace", "archive", "runtime", "logs", "home", "config", "cache", "state")


def _write_private(path: Path, contents: str) -> None:
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as stream:
        stream.write(contents)


def prepare_fresh(root: Path, palace_id: str, port: int) -> dict[str, str]:
    """Create only an explicitly named, previously nonexistent external root."""
    require_identifier(palace_id, "palace_id")
    # The JS and Python validators both require an explicit loopback port.
    if not 1024 <= port <= 65535:
        raise ValidationError("port must be an unprivileged TCP port (1024–65535)")
    if (
        not root.is_absolute()
        or root == root.parent
        or root.parent.resolve(strict=True) != root.parent
    ):
        raise ValidationError("root must be an absolute path under a canonical existing parent")
    if root.is_relative_to(PROJECT_ROOT):
        raise ValidationError("root must be outside the Penny checkout")
    parent = root.parent.stat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid != os.geteuid() or parent.st_mode & 0o077:
        raise ValidationError("root parent must be an owner-only directory")
    python = PROJECT_ROOT / ".venv/bin/python"
    if Path(sys.executable) != python:
        raise ValidationError("use Penny's .venv/bin/python (run make install-py first)")

    root.mkdir(mode=0o700, exist_ok=False)
    try:
        paths = {name: root / name for name in DIRECTORIES}
        for directory in paths.values():
            directory.mkdir(mode=0o700)
        paths["kg"] = paths["palace"] / "knowledge_graph.sqlite3"
        paths["logstream"] = paths["palace"] / "logstream.sqlite3"
        token_file = root / "hub-token"
        config_path = root / "hub.json"
        endpoint = f"http://127.0.0.1:{port}"
        _write_private(token_file, secrets.token_hex(32) + "\n")
        _write_private(
            config_path,
            json.dumps(
                {
                    "schema_version": HUB_CONFIG_SCHEMA_VERSION,
                    "endpoint": endpoint,
                    "palace_id": palace_id,
                    "backend": "chroma",
                    "python_executable": str(python),
                    "token_file": str(token_file),
                    "data_roots": {key: str(value) for key, value in paths.items()},
                    "health_timeout_seconds": 2.0,
                    "stop_timeout_seconds": 15.0,
                },
                indent=2,
            )
            + "\n",
        )
        initialize_fresh_storage(load_hub_config(config_path))
    except (OSError, ValidationError) as exc:
        # Keep any created files for inspection; never remove a root on error.
        raise ValidationError(f"{exc}; partial root preserved, review before proceeding") from exc
    return {
        "status": "prepared_not_started",
        "hub_config": str(config_path),
        "PENNY_MEMORY_PALACE_ID": palace_id,
        "PENNY_MEMORY_MCP_TOKEN_FILE": str(token_file),
        "PENNY_MEMORY_MCP_ENDPOINT": f"{endpoint}/mcp",
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--palace-id", required=True)
    parser.add_argument("--port", type=int, required=True)
    args = parser.parse_args(argv)
    try:
        result = prepare_fresh(args.root, args.palace_id, args.port)
    except (OSError, ValidationError) as exc:
        print(json.dumps({"status": "failed", "error": str(exc)}), file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
