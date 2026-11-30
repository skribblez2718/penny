"""Offline regression checks: never connect to Docker, the database, or the worktree binding."""

import importlib.util
import json
import shutil
import stat
import subprocess
import sys
from contextlib import ExitStack
from email.message import Message
from pathlib import Path
from types import ModuleType
from unittest.mock import Mock, patch

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[4]
NODE = shutil.which("node")


@pytest.fixture
def deployment(monkeypatch: pytest.MonkeyPatch) -> ModuleType:
    file = PROJECT_ROOT / "apps/knowledge-base/neo4j-local.py"
    spec = importlib.util.spec_from_file_location("kb_local_under_test", file)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, module)
    spec.loader.exec_module(module)
    return module


def test_start_delivers_secret_only_through_compose(deployment: ModuleType) -> None:
    m = deployment
    cid = "a" * 64
    service = m.Service("test-project", "test-marker")
    with ExitStack() as stack:
        for method in (
            "check_ports_free",
            "check_candidate",
            "wait_ready",
            "constraints",
            "verify_sockets",
        ):
            stack.enter_context(patch.object(m, method, autospec=True))
        stack.enter_context(patch.object(m, "check_scope", return_value="volume"))
        stack.enter_context(patch.object(m, "container_state", return_value="created|0|time"))
        stack.enter_context(patch.object(m, "running", return_value=m.Run(123, "time")))
        commands = stack.enter_context(
            patch.object(m, "checked", side_effect=[m.IMAGE, "", cid, "", cid])
        )
        assert m.resume(service, "image-id") == cid
        calls = commands.call_args_list
        compose = (*m.DOCKER, "compose", "--env-file", "/dev/null")
        assert all(call.args[0][: len(compose)] == compose for call in calls[:-1])
        assert calls[-2].args[0][-2:] == ("start", "neo4j")
        assert calls[-2].kwargs["env"][m.AUTH_SOURCE] == "neo4j/test-marker"
        assert all(m.AUTH_SOURCE not in call.kwargs["env"] for call in calls[:-2])
        assert calls[-1].args == (
            (*m.DOCKER, "container", "update", "--restart", "unless-stopped", cid),
        )
        assert "env" not in calls[-1].kwargs
        assert [call.kwargs.get("admitted", True) for call in m.check_candidate.call_args_list] == [
            False,
            False,
            True,
        ]
        assert all("test-marker" not in " ".join(call.args[0]) for call in calls)
        assert m.check_scope.call_args_list[-1].args == (service, cid)
        m.wait_ready.assert_called_once_with(service, cid)


def test_failed_readiness_never_enables_restart(deployment: ModuleType) -> None:
    m = deployment
    cid = "b" * 64
    with ExitStack() as stack:
        for method in ("check_ports_free", "check_candidate", "running"):
            stack.enter_context(patch.object(m, method, autospec=True))
        stack.enter_context(patch.object(m, "check_scope", return_value="volume"))
        stack.enter_context(patch.object(m, "container_state", return_value="created|0|time"))
        stack.enter_context(patch.object(m, "wait_ready", side_effect=m.Blocked("not ready")))
        commands = stack.enter_context(
            patch.object(m, "checked", side_effect=[m.IMAGE, "", cid, "", cid])
        )
        with pytest.raises(m.Blocked, match="Stopped only candidate"):
            m.resume(m.Service("test-project", "dummy"), "image-id")
        assert not any("update" in call.args[0] for call in commands.call_args_list)
        assert commands.call_args_list[-1].args[0][-4:] == ("stop", "--time", "10", cid)


@pytest.mark.parametrize(
    ("statement", "code", "retry"),
    [
        ("RETURN 1 AS health", "Neo.TransientError.General.DatabaseUnavailable", True),
        ("RETURN 1 AS health", "Neo.ClientError.Security.Unauthorized", False),
        ("SHOW INDEXES", "Neo.TransientError.General.DatabaseUnavailable", False),
    ],
)
def test_only_pending_health_retries_on_400(
    deployment: ModuleType, statement: str, code: str, retry: bool
) -> None:
    m = deployment
    headers = Message()
    headers["Content-Type"] = "application/json"
    response = Mock(status=400, headers=headers)
    response.read.return_value = json.dumps({"errors": [{"code": code}]}).encode()
    with (
        patch.object(m, "connect_and_verify"),
        patch.object(m.http.client, "HTTPConnection", autospec=True) as client,
    ):
        client.return_value.getresponse.return_value = response
        with pytest.raises(m.NotReady if retry else m.Blocked):
            m.query(m.Service("fixture", "dummy"), "c" * 64, statement, ["health"])
        client.return_value.close.assert_called_once()


def test_graphrag_env_template_matches_service_and_pi(deployment: ModuleType) -> None:
    # Check the tracked template only. Never open the operator's live configuration in CI.
    m = deployment
    lines = (PROJECT_ROOT / "apps/knowledge-base/.env.example").read_bytes().splitlines()
    rows = [line for line in lines if line.startswith(b"PENNY_KB_")]
    fields = dict(row.split(b"=", 1) for row in rows)
    expected = {key.encode() for key in (*m.ENV_KEYS, *m.PI_FIELDS)}
    expected.remove(b"PENNY_KB_TERRA_PUBLIC_DOCS")  # Parse retained bindings, not new ones.
    assert set(fields) == expected and len(rows) == len(expected)
    assert fields[m.PASSWORD.encode()] == fields[m.PROJECT.encode()] == b""
    assert fields[m.PORT.encode()] == b"17474" and fields[b"PENNY_KB_PRIMARY"] == b"1"
    assert fields[b"PENNY_KB_LOCAL_SEARCH"] == b""  # Copying the template grants nothing.
    assert fields[b"PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS"] == b""
    fields[m.PASSWORD.encode()] = b"a" * 64
    fields[m.PROJECT.encode()] = b"penny-graphrag-" + b"b" * 24
    qwen = b"dengcao/Qwen3-Reranker-4B:Q8_0"
    assert fields[b"PENNY_KB_RERANK_MODEL_ID"] == b""
    assert fields[b"PENNY_KB_ENRICHMENT_MODEL_ID"] == b""
    for rerank, enrich in ((qwen, b""), (b"", b"test.Model-1"), (qwen, b"gpt-6.1-terra")):
        fields[b"PENNY_KB_RERANK_MODEL_ID"] = rerank
        fields[b"PENNY_KB_ENRICHMENT_MODEL_ID"] = enrich
        packet = b"\n".join(k + b"=" + v for k, v in fields.items())
        service = m.load_service(packet)
        assert service.project == fields[m.PROJECT.encode()].decode()
        for extra in (b"PENNY_KB_PRIMARY=0", b"PENNY_KB_DOCKER_AUTH=x", b"PENNY_KB_UNKNOWN=x"):
            with pytest.raises(m.Blocked):
                m.load_service(packet + b"\n" + extra)


@pytest.fixture
def service_packet() -> bytes:
    return (
        b"PENNY_KB_DOCKER_PROJECT=penny-graphrag-" + b"b" * 24 + b"\n"
        b"PENNY_KB_NEO4J_PASSWORD=" + b"a" * 64 + b"\n"
        b"PENNY_KB_HTTP_PORT=17474\n"
    )


@pytest.mark.parametrize(
    "key",
    ["PENNY_KB_LOCAL_SEARCH", "PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS", "PENNY_KB_TERRA_PUBLIC_DOCS"],
)
@pytest.mark.parametrize("value", [None, b"", b"0", b"1"])
def test_pi_opt_in_is_optional_and_never_reaches_compose(
    deployment: ModuleType,
    service_packet: bytes,
    key: str,
    value: bytes | None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    m = deployment
    legacy = m.load_service(service_packet)
    expected_envs = [legacy.compose_env("fixture-attempt", bootstrap=b) for b in (False, True)]
    setting = b"" if value is None else key.encode("ascii") + b"=" + value + b"\n"
    monkeypatch.setenv(key, "1")  # An inherited setting must not reach Compose either.
    service = m.load_service(service_packet + setting)
    assert service == legacy
    for bootstrap, expected in zip((False, True), expected_envs, strict=True):
        compose_env = service.compose_env("fixture-attempt", bootstrap=bootstrap)
        assert compose_env == expected
        assert key not in compose_env


@pytest.mark.parametrize("key", [b"PENNY_KB_LOCAL_SEARCH", b"PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS"])
@pytest.mark.parametrize("value", [b"true", b"2", b"01", b'"1"', b" 1", b"1 "])
def test_pi_opt_in_rejects_malformed_values(
    deployment: ModuleType, service_packet: bytes, key: bytes, value: bytes
) -> None:
    with pytest.raises(deployment.Blocked, match=r"Malformed GraphRAG \.env setting"):
        deployment.load_service(service_packet + key + b"=" + value + b"\n")


@pytest.mark.parametrize("key", [b"PENNY_KB_LOCAL_SEARCH", b"PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS"])
def test_pi_opt_in_rejects_duplicate_keys(
    deployment: ModuleType, service_packet: bytes, key: bytes
) -> None:
    with pytest.raises(deployment.Blocked, match="Conflicting GraphRAG .env keys"):
        deployment.load_service(service_packet + key + b"=1\n" + key + b"=0\n")


def test_fresh_host_preflight_stops_before_reading_binding_or_starting_services(
    deployment: ModuleType, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    m = deployment
    observer = Mock()
    engine = Mock()
    ports = Mock()
    project_env = Mock(side_effect=AssertionError("preflight must not open .env"))
    monkeypatch.setattr(m, "observer_preflight", observer)
    monkeypatch.setattr(m, "local_engine", engine)
    monkeypatch.setattr(m, "check_ports_free", ports)
    monkeypatch.setattr(m, "project_env", project_env)
    monkeypatch.setattr(sys, "argv", ["neo4j-local.py", "preflight"])
    for key in tuple(m.os.environ):
        if key.startswith("PENNY_KB_"):
            monkeypatch.delenv(key)

    m.main()
    assert "service not checked" in capsys.readouterr().out
    observer.assert_called_once_with()
    engine.assert_called_once_with(resume=True)
    ports.assert_called_once_with()
    project_env.assert_not_called()

    observer.side_effect = m.Blocked("no inspection capability")
    with pytest.raises(SystemExit) as blocked:
        m.main()
    assert blocked.value.code == 1
    assert "no inspection capability" in capsys.readouterr().err
    engine.assert_called_once()
    ports.assert_called_once()
    project_env.assert_not_called()


def _prepare_penny_home(home: Path) -> subprocess.CompletedProcess[str]:
    if NODE is None:
        raise AssertionError("Node is required by the GraphRAG home helper tests")
    # Call the setup operation on a disposable directory; never use the real account home.
    return subprocess.run(
        [
            NODE,
            "--input-type=module",
            "-e",
            "import { preparePennyHome } from './apps/knowledge-base/penny-home.mjs'; "
            "preparePennyHome(process.argv[1]);",
            str(home),
        ],
        cwd=PROJECT_ROOT,
        text=True,
        capture_output=True,
        check=False,
        umask=0,
        timeout=10,
    )


@pytest.mark.skipif(sys.platform != "linux", reason="installed GraphRAG pack loader is Linux-only")
def test_graphrag_penny_home_is_private_at_creation_and_repairs_only_group_write(
    tmp_path: Path,
) -> None:
    home = tmp_path / "operator home"
    home.mkdir(mode=0o700)
    penny = home / ".penny"
    result = _prepare_penny_home(home)
    assert result.returncode == 0, result.stderr
    assert stat.S_IMODE(penny.stat().st_mode) == 0o700
    child = penny / "leave alone"
    child.write_bytes(b"unchanged")
    child.chmod(0o660)
    penny.chmod(0o775)
    result = _prepare_penny_home(home)
    assert result.returncode == 0, result.stderr
    assert stat.S_IMODE(penny.stat().st_mode) == 0o755
    assert stat.S_IMODE(child.stat().st_mode) == 0o660 and child.read_bytes() == b"unchanged"
    before = penny.stat().st_ctime_ns
    assert _prepare_penny_home(home).returncode == 0
    assert penny.stat().st_ctime_ns == before


@pytest.mark.skipif(sys.platform != "linux", reason="installed GraphRAG pack loader is Linux-only")
@pytest.mark.parametrize("kind", ["linked-home", "linked-directory", "file", "world-writable"])
def test_graphrag_penny_home_refuses_unexpected_targets(tmp_path: Path, kind: str) -> None:
    home = tmp_path / "account"
    home.mkdir(mode=0o700)
    penny = home / ".penny"
    if kind == "linked-directory":
        target = tmp_path / "other"
        target.mkdir()
        penny.symlink_to(target, target_is_directory=True)
    else:
        target = penny
        if kind == "file":
            target.write_bytes(b"not a directory")
        else:
            target.mkdir()
        if kind == "linked-home":
            alias = tmp_path / "alias"
            alias.symlink_to(home, target_is_directory=True)
            home = alias
    mode = 0o777 if kind == "world-writable" else 0o775
    target.chmod(mode)
    assert _prepare_penny_home(home).returncode != 0
    assert stat.S_IMODE(target.stat().st_mode) == mode
