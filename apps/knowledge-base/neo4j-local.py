"""Resume the pre-provisioned local GraphRAG service or verify it read-only."""

import argparse
import base64
import fcntl
import http.client
import ipaddress
import json
import os
import re
import secrets
import socket
import stat
import struct
import subprocess
import time
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = Path(__file__).resolve().with_name("compose.yaml")
PROC = Path("/proc")
HOST = "unix:///var/run/docker.sock"
DOCKER = ("docker", "--host", HOST)
IMAGE = (
    "docker.io/library/neo4j:2026.10.2-community@"
    "sha256:4a2fd4f41ce384aa7d6a74b399f22c202e154f3966119c28a18ed9a500904f5e"
)
LOOPBACK = "127.0.0.1"
HTTP_PORT = 17474
BOLT_PORT = 17687
PORT = "PENNY_KB_HTTP_PORT"
PASSWORD = "PENNY_KB_NEO4J_PASSWORD"
PROJECT = "PENNY_KB_DOCKER_PROJECT"
AUTH_SOURCE = "PENNY_KB_DOCKER_AUTH"
ATTEMPT = "PENNY_KB_RESUME_ATTEMPT"
ATTEMPT_LABEL = "org.penny.kb.resume-attempt"
ADMITTED_RESTART_POLICY = "unless-stopped"
ENV_KEYS = (PORT, PASSWORD, PROJECT)
# Validate optional Pi-only fields in the shared .env; never pass them to Compose.
PI_FIELDS = {
    "PENNY_KB_PRIMARY": rb"[01]",
    "PENNY_KB_LOCAL_SEARCH": rb"[01]?",
    "PENNY_KB_OPENAI_TERRA_PUBLIC_DOCS": rb"[01]?",
    # Recognize a retained legacy key while the Pi runtime leaves it inert.
    "PENNY_KB_TERRA_PUBLIC_DOCS": rb"[01]?",
    "PENNY_KB_RERANK_MODEL_ID": rb"(?:dengcao/Qwen3-Reranker-4B:Q8_0)?",
    "PENNY_KB_ENRICHMENT_MODEL_ID": rb"(?:[A-Za-z0-9][A-Za-z0-9._-]{0,95})?",
}
CONSTRAINTS = {
    "penny_kb_worktree": ("PennyKbWorktree", ["id"]),
    "penny_kb_generation": ("PennyKbGeneration", ["generationId"]),
    "penny_kb_item": ("PennyKbItem", ["generationId", "id"]),
}


class Blocked(Exception):
    """Safe message: never include raw subprocess, procfs, or HTTP output."""


class NotReady(Exception):
    """Incomplete positive evidence, not permission to send a request."""


@dataclass(frozen=True)
class Service:
    project: str
    password: str = field(repr=False)

    @property
    def container(self) -> str:
        return f"{self.project}-neo4j-1"

    @property
    def volume(self) -> str:
        return f"{self.project}_graph-data"

    def compose_env(self, attempt: str, *, bootstrap: bool = False) -> dict[str, str]:
        # Compose never receives the project .env, shell COMPOSE_* overrides, or unrelated keys.
        env = {
            "PATH": os.environ.get("PATH", os.defpath),
            "HOME": str(Path.home()),
            PROJECT: self.project,
            ATTEMPT: attempt,
            "PENNY_KB_DOCKER_AUTH_SOURCE": AUTH_SOURCE,
        }
        if bootstrap:
            env[AUTH_SOURCE] = "neo4j/" + self.password
        return env


@dataclass(frozen=True)
class Run:
    pid: int
    started_at: str


@dataclass(frozen=True)
class InternetSocket:
    protocol: str
    local: tuple[str, int]
    remote: tuple[str, int]
    state: str
    inode: int

    @property
    def listening(self) -> bool:
        # Treat every UDP bind, including connected UDP sockets, as an unexpected endpoint.
        return self.state == "0A" if self.protocol == "tcp" else self.local[1] != 0


def checked(args: tuple[str, ...], *, env: dict[str, str] | None = None, timeout: int = 30) -> str:
    result = subprocess.run(
        args, cwd=ROOT, env=env, capture_output=True, timeout=timeout, check=False
    )
    if result.returncode:
        raise Blocked("Git or Docker check failed; raw diagnostics were withheld.")
    return result.stdout.decode("utf-8").strip()


def local_engine(*, resume: bool) -> None:
    overrides = (
        "DOCKER_HOST",
        "DOCKER_CONTEXT",
        "DOCKER_TLS",
        "DOCKER_TLS_VERIFY",
        "DOCKER_CONFIG",
    )
    if any(key in os.environ for key in overrides):
        raise Blocked("Docker endpoint override present; use the conventional local context.")
    context = checked(("docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}"))
    endpoint = Path("/var/run/docker.sock").stat()
    if context != HOST or not stat.S_ISSOCK(endpoint.st_mode) or endpoint.st_uid != 0:
        raise Blocked("Conventional local Unix Docker socket required.")
    if checked((*DOCKER, "info", "--format", "{{.Name}}")) != socket.gethostname():
        raise Blocked("The Docker server does not identify this host.")
    version = checked((*DOCKER, "version", "--format", "{{.Server.Os}} {{.Server.Version}}"))
    server = re.match(r"linux (\d+)\.", version)
    if not server or int(server[1]) < 28:
        raise Blocked("Linux Docker Engine 28 or newer is required.")
    if resume:
        compose = checked((*DOCKER, "compose", "version", "--short"))
        release = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", compose)
        if not release or tuple(map(int, release.groups())) < (5, 7, 1):
            raise Blocked("Docker Compose 5.7.1 or newer is required for the owner-only secret.")


def observer_preflight() -> None:
    caps = re.search(r"^CapEff:\s*([0-9a-f]+)$", (PROC / "self/status").read_text(), re.M)
    if not caps or not int(caps[1], 16) & (1 << 19):  # Linux CAP_SYS_PTRACE
        raise Blocked("Host /proc inspection requires CAP_SYS_PTRACE; see OPERATIONS.md.")


def env_owner() -> int:
    # With an explicit sudo invocation, still require the invoking operator's ownership.
    owner = os.geteuid()
    return int(os.environ.get("SUDO_UID", "0")) if owner == 0 else owner


@contextmanager
def project_env(*, exclusive: bool) -> Iterator[BinaryIO]:
    if checked(("git", "check-ignore", "--", ".env")) != ".env":
        raise Blocked("The existing project .env must be untracked and ignored.")
    path = ROOT / ".env"
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as file:
        fcntl.flock(file, (fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH) | fcntl.LOCK_NB)
        metadata = os.fstat(fd)
        named = path.stat(follow_symlinks=False)
        if (
            not stat.S_ISREG(metadata.st_mode)
            or stat.S_IMODE(metadata.st_mode) != 0o600
            or metadata.st_nlink != 1
            or metadata.st_uid != env_owner()
            or (named.st_dev, named.st_ino) != (metadata.st_dev, metadata.st_ino)
        ):
            raise Blocked("The existing .env must be single-link, operator-owned and mode 0600.")
        yield file


def load_service(raw: bytes) -> Service:
    if len(raw) > 1024 * 1024:
        raise Blocked("The existing .env exceeds its size limit.")
    fields: dict[str, str] = {}
    for line in raw.splitlines():
        match = re.match(rb"^[ \t]*(?:export[ \t]+)?(PENNY_KB_\w+)(?:[ \t]*[=:]|[ \t]*$)", line)
        if match is None:
            continue
        key = match[1].decode("ascii")
        if (key not in ENV_KEYS and key not in PI_FIELDS) or key in fields:
            raise Blocked("Conflicting GraphRAG .env keys; nothing will be adopted.")
        pattern = PI_FIELDS.get(key, rb"[a-z0-9-]+")
        value = re.fullmatch(match[1] + rb"=(" + pattern + rb")", line)
        if value is None:
            raise Blocked("Malformed GraphRAG .env setting.")
        fields[key] = value[1].decode("ascii")
    project, password = fields.get(PROJECT, ""), fields.get(PASSWORD, "")
    if (
        not re.fullmatch(r"penny-graphrag-[a-f0-9]{24}", project)
        or not re.fullmatch(r"[a-f0-9]{64}", password)
        or fields.get(PORT) != str(HTTP_PORT)
    ):
        raise Blocked(
            "Missing or conflicting GraphRAG settings; no alternate port or service allowed."
        )
    return Service(project, password)


def validate_id(value: str) -> str:
    if not re.fullmatch(r"[a-f0-9]{64}", value):
        raise Blocked("Expected exactly one full Docker container ID.")
    return value


def resource_ids(kind: str, selector: str) -> set[str]:
    flags = "-aq" if kind == "container" else "-q"
    return set(
        checked((*DOCKER, kind, "ls", flags, "--no-trunc", "--filter", selector)).splitlines()
    )


def check_scope(service: Service, cid: str | None = None) -> str:
    project = f"label=com.docker.compose.project={service.project}"
    expected = {cid} if cid is not None else set()
    for selector in (project, f"name=^/{service.container}$", f"volume={service.volume}"):
        if resource_ids("container", selector) != expected:
            raise Blocked("Docker container name, project, or volume use conflicts with recovery.")
    if resource_ids("network", project) or resource_ids(
        "network", f"name=^{service.project}_graph$"
    ):
        raise Blocked("Unexpected dedicated network; nothing will be changed.")
    template = (
        '{{.Name}}|{{index .Labels "com.docker.compose.project"}}'
        '|{{index .Labels "com.docker.compose.volume"}}|{{.Driver}}|{{.Scope}}|{{len .Options}}'
        "|{{.CreatedAt}}"
    )
    volume = checked((*DOCKER, "volume", "inspect", "--format", template, service.volume))
    labels = volume.split("|")
    if len(labels) != 7 or labels[:6] != [
        service.volume,
        service.project,
        "graph-data",
        "local",
        "local",
        "0",
    ]:
        raise Blocked("Existing local volume identity or Compose labels do not match.")
    return volume


def image_id() -> str:
    identity = checked((*DOCKER, "image", "inspect", "--format", "{{.Id}} {{.Os}}", IMAGE))
    if not re.fullmatch(r"sha256:[a-f0-9]{64} linux", identity):
        raise Blocked("The pinned Neo4j Community image must already be present locally.")
    return identity.split()[0]


def check_candidate(
    service: Service, cid: str, image: str, attempt: str | None = None, *, admitted: bool = True
) -> None:
    template = (
        "{{.Id}}|{{.Name}}|{{.Image}}|{{.Config.Image}}|{{.HostConfig.NetworkMode}}"
        "|{{len .HostConfig.PortBindings}}|{{.HostConfig.PublishAllPorts}}|{{.HostConfig.PidMode}}"
        "|{{.HostConfig.Privileged}}|{{.HostConfig.RestartPolicy.Name}}"
        '|{{index .Config.Labels "com.docker.compose.project"}}'
        '|{{index .Config.Labels "com.docker.compose.service"}}'
        '|{{index .Config.Labels "com.docker.compose.container-number"}}'
        '|{{with index .Config.Labels "com.docker.compose.oneoff"}}{{.}}{{else}}False{{end}}'
        f'|{{{{index .Config.Labels "{ATTEMPT_LABEL}"}}}}\n'
        '{{range .Mounts}}{{if not (and (eq .Type "tmpfs") (eq .Destination "/logs"))}}'
        "{{.Type}}|{{.Name}}|{{.Destination}}|{{.RW}}{{end}}{{end}}"
    )
    metadata, _, mounts = checked(
        (*DOCKER, "container", "inspect", "--format", template, cid)
    ).partition("\n")
    policy = ADMITTED_RESTART_POLICY if admitted else "no"
    prefix = (
        f"{cid}|/{service.container}|{image}|{IMAGE}|host|0|false||false|{policy}|"
        f"{service.project}|neo4j|1|False|"
    )
    if not metadata.startswith(prefix) or mounts != f"volume|{service.volume}|/data|true":
        raise Blocked(
            "Candidate identity, host network, port publication, or mount policy did not match."
        )
    actual = metadata.removeprefix(prefix)
    if not re.fullmatch(r"[a-f0-9]{32}", actual) or (attempt is not None and actual != attempt):
        raise Blocked("Candidate does not belong to the required host-network resume attempt.")


def container_state(cid: str) -> str:
    return checked(
        (
            *DOCKER,
            "container",
            "inspect",
            "--format",
            "{{.State.Status}}|{{.State.Pid}}|{{.State.StartedAt}}",
            cid,
        )
    )


def running(cid: str) -> Run:
    match = re.fullmatch(r"running\|([1-9][0-9]*)\|([^|]+)", container_state(cid))
    if match is None:
        raise Blocked("The dedicated candidate is not running.")
    return Run(int(match[1]), match[2])


def container_pids(cid: str) -> set[int]:
    # Never use docker top's default arguments (which would include command lines).
    lines = checked((*DOCKER, "container", "top", cid, "-o", "pid")).splitlines()
    pids = lines[1:]
    if (
        len(lines) < 2
        or lines[0].strip() != "PID"
        or not all(re.fullmatch(r"[1-9][0-9]*", p.strip()) for p in pids)
    ):
        raise Blocked("Docker did not return the candidate's PID-only process list.")
    return {int(pid) for pid in pids}


def socket_snapshot(cid: str, run: Run) -> tuple[set[int], list[InternetSocket]]:
    proc = PROC / str(run.pid)
    net = (proc / "ns/net").readlink()
    pid_ns = (proc / "ns/pid").readlink()
    if net != (PROC / "self/ns/net").readlink() or pid_ns == (PROC / "self/ns/pid").readlink():
        raise Blocked(
            "Expected the Linux host network namespace and a private candidate PID namespace."
        )
    if not re.search(r"^NSpid:[ \t]+(?:[0-9]+[ \t]+)*1$", (proc / "status").read_text(), re.M):
        raise Blocked("Docker's candidate PID is not init in its private namespace.")
    pids = container_pids(cid)
    if run.pid not in pids:
        raise NotReady
    inodes: set[int] = set()
    for pid in pids:
        process = PROC / str(pid)
        if (process / "ns/pid").readlink() != pid_ns or (process / "ns/net").readlink() != net:
            raise Blocked("Candidate process namespace did not match.")
        for fd in (process / "fd").iterdir():
            # An individual descriptor can legitimately close during enumeration.
            with suppress(FileNotFoundError):
                match = re.fullmatch(r"socket:\[([0-9]+)\]", str(fd.readlink()))
                if match:
                    inodes.add(int(match[1]))
    sockets = list(internet_sockets(proc / "net"))
    if pids != container_pids(cid):
        raise NotReady
    return inodes, sockets


def endpoint(raw: str) -> tuple[str, int]:
    hex_address, hex_port = raw.split(":")
    # procfs presents each 32-bit word in native byte order, including on IPv6.
    packed = b"".join(
        struct.pack("=I", int(hex_address[i : i + 8], 16)) for i in range(0, len(hex_address), 8)
    )
    address = ipaddress.ip_address(packed)
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped  # mapped IPv4 cannot receive native IPv6
    return str(address), int(hex_port, 16)


def internet_sockets(net: Path) -> Iterator[InternetSocket]:
    for table in ("tcp", "tcp6", "udp", "udp6"):
        with (net / table).open(encoding="ascii") as file:
            if not next(file, "").lstrip().startswith("sl"):
                raise Blocked("Unrecognized Linux socket table; no listener proof.")
            for line in file:
                columns = line.split()
                yield InternetSocket(
                    table[:3],
                    endpoint(columns[1]),
                    endpoint(columns[2]),
                    columns[3],
                    int(columns[9]),
                )


def check_ports_free() -> None:
    ports = (HTTP_PORT, BOLT_PORT)
    if any(s.listening and s.local[1] in ports for s in internet_sockets(PROC / "self/net")):
        raise Blocked("An approved GraphRAG port is already in use; no service was started.")
    for port in ports:
        # Docker can publish a port using NAT with no docker-proxy listener in procfs.
        for protocol in ("tcp", "udp"):
            if resource_ids("container", f"publish={port}/{protocol}"):
                raise Blocked("A Docker publication conflicts with a required GraphRAG port.")
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind((LOOPBACK, port))
            except OSError:
                raise Blocked("A required GraphRAG port could not be bound.") from None


def verify_sockets(cid: str, peer: tuple[str, int] | None = None) -> None:
    run = running(cid)
    try:
        inodes, sockets = socket_snapshot(cid, run)
    except FileNotFoundError:
        raise NotReady from None
    if run != running(cid):
        raise Blocked("Candidate changed while collecting socket proof.")
    allowed = {(LOOPBACK, HTTP_PORT), (LOOPBACK, BOLT_PORT)}
    owned = [s for s in sockets if s.inode in inodes]
    listeners = [s.local for s in owned if s.listening and s.protocol == "tcp"]
    if (
        any(s.listening and s.protocol == "udp" for s in owned)
        or not set(listeners) <= allowed
        or len(set(listeners)) != len(listeners)
    ):
        raise Blocked("Unexpected candidate TCP/UDP listener; no further credentials will be sent.")
    if any(
        s.listening and s.inode not in inodes and s.local[1] in (HTTP_PORT, BOLT_PORT)
        for s in sockets
    ):
        raise Blocked("A required port has a listener not attributed to the candidate.")
    if set(listeners) != allowed:
        raise NotReady
    if peer is not None and not any(
        s.protocol == "tcp"
        and s.state == "01"
        and s.local == (LOOPBACK, HTTP_PORT)
        and s.remote == peer
        for s in owned
    ):
        # The connected server-side fd may not be accepted by the JVM yet.
        raise NotReady


def inspect_response(reply: http.client.HTTPResponse, fields: list[str] | None) -> list[object]:
    if reply.status != 202:
        raise Blocked("Fixed Query API request did not return HTTP 202.")
    raw = reply.read(32769)
    if len(raw) > 32768:
        raise Blocked("Fixed Query API response exceeded its size limit.")
    if fields is None and not raw.strip():
        return []  # a successful DDL response need not return a result set
    if reply.headers.get_content_type() != "application/json":
        raise Blocked("Fixed Query API response was not JSON.")
    envelope: object = json.loads(raw)
    if not isinstance(envelope, dict) or envelope.get("errors") not in (None, []):
        raise Blocked("Fixed Query API reported an error or returned an invalid envelope.")
    data: object = envelope.get("data")
    if fields is None and (
        data is None
        or (
            isinstance(data, dict)
            and data.get("fields") in (None, [])
            and data.get("values") in (None, [])
        )
    ):
        return []
    if isinstance(data, dict) and fields is not None and data.get("fields") == fields:
        rows: object = data.get("values")
        if isinstance(rows, list):
            return rows
    raise Blocked("Fixed Query API returned an unexpected result shape.")


def connect_and_verify(connection: http.client.HTTPConnection, cid: str) -> None:
    # Bind the proof to this accepted connection, not just a prior check of the port.
    connection.connect()
    transport = connection.sock
    if transport is None:
        raise NotReady
    local: object = transport.getsockname()
    if (
        not isinstance(local, tuple)
        or len(local) != 2
        or local[0] != LOOPBACK
        or not isinstance(local[1], int)
    ):
        raise Blocked("Query API connection did not originate on IPv4 loopback.")
    deadline = time.monotonic() + 5
    while True:
        try:
            verify_sockets(cid, (LOOPBACK, local[1]))
            return
        except NotReady:
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.1)


def query(
    service: Service,
    cid: str,
    statement: str,
    fields: list[str] | None,
    *,
    authenticated: bool = True,
) -> list[object]:
    connection = http.client.HTTPConnection(LOOPBACK, HTTP_PORT, timeout=5)
    try:
        connect_and_verify(connection, cid)
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if authenticated:
            token = base64.b64encode(f"neo4j:{service.password}".encode("ascii")).decode("ascii")
            headers["Authorization"] = f"Basic {token}"
        connection.request(
            "POST", "/db/neo4j/query/v2", json.dumps({"statement": statement}), headers
        )
        reply = connection.getresponse()
        if reply.status == 503:
            raise NotReady
        if not authenticated:
            if reply.status != 401:
                raise Blocked("Unauthenticated fixed query did not return HTTP 401.")
            return []
        if reply.status == 400 and statement == "RETURN 1 AS health":
            # The Query API may listen before the database is online. Retry only this
            # read-only health check and its specific transient code, within wait_ready.
            raw = reply.read(32769)
            if len(raw) <= 32768 and reply.headers.get_content_type() == "application/json":
                envelope: object = json.loads(raw)
                errors = envelope.get("errors") if isinstance(envelope, dict) else None
                if (
                    isinstance(errors, list)
                    and len(errors) == 1
                    and isinstance(errors[0], dict)
                    and errors[0].get("code") == "Neo.TransientError.General.DatabaseUnavailable"
                ):
                    raise NotReady
            raise Blocked("Fixed Query API health request returned HTTP 400.")
        return inspect_response(reply, fields)
    finally:
        connection.close()


def wait_ready(service: Service, cid: str) -> None:
    deadline = time.monotonic() + 120
    while True:
        try:
            verify_sockets(cid)
            query(service, cid, "RETURN 1 AS health", ["health"], authenticated=False)
            if query(service, cid, "RETURN 1 AS health", ["health"]) != [[1]]:
                raise Blocked("Authenticated health check did not return 1.")
            return
        except (NotReady, ConnectionError, TimeoutError):
            if time.monotonic() >= deadline:
                raise Blocked(
                    "Dedicated listeners or Query API readiness could not be verified."
                ) from None
            time.sleep(1)


def constraints(service: Service, cid: str, *, create: bool) -> None:
    if create:
        for name, (label, properties) in CONSTRAINTS.items():
            keys = ", ".join(f"n.{key}" for key in properties)
            expression = f"({keys})" if len(properties) > 1 else keys
            query(
                service,
                cid,
                f"CREATE CONSTRAINT {name} IF NOT EXISTS FOR (n:{label}) REQUIRE {expression} IS UNIQUE",
                None,
            )
    columns = ["name", "labelsOrTypes", "properties", "state"]
    names = ", ".join(f"'{name}'" for name in CONSTRAINTS)
    expected = [
        [name, [label], properties, "ONLINE"]
        for name, (label, properties) in sorted(CONSTRAINTS.items())
    ]
    deadline = time.monotonic() + 30
    while True:
        indexes = query(
            service,
            cid,
            "SHOW INDEXES YIELD name, type, entityType, labelsOrTypes, properties, state, owningConstraint "
            f"WHERE name IN [{names}] AND owningConstraint = name AND type = 'RANGE' AND entityType = 'NODE' "
            f"RETURN {', '.join(columns)} ORDER BY name",
            columns,
        )
        if indexes == expected:
            return
        if not create or time.monotonic() >= deadline:
            raise Blocked("Expected uniqueness indexes are not online; keep Penny disconnected.")
        time.sleep(1)


def enable_admitted_restart(
    service: Service, cid: str, image: str, attempt: str, volume: str, run: Run
) -> None:
    if running(cid) != run or check_scope(service, cid) != volume:
        raise Blocked("Candidate changed during admission; restart policy not enabled.")
    checked((*DOCKER, "container", "update", "--restart", ADMITTED_RESTART_POLICY, cid))
    check_candidate(service, cid, image, attempt)
    if running(cid) != run:
        raise Blocked("Candidate restarted during admission; reverify before connecting.")


def resume(service: Service, image: str) -> str:
    volume = check_scope(service)
    check_ports_free()
    compose = (*DOCKER, "compose", "--env-file", "/dev/null", "-f", str(COMPOSE))
    attempt = secrets.token_hex(16)
    if checked((*compose, "config", "--images"), env=service.compose_env(attempt)) != IMAGE:
        raise Blocked("Compose must use the exact pinned Neo4j Community image.")
    checked(
        (*compose, "create", "--pull", "never", "--no-build", "--no-recreate", "neo4j"),
        env=service.compose_env(attempt),
        timeout=90,
    )
    cid = validate_id(
        checked((*compose, "ps", "--all", "--quiet", "neo4j"), env=service.compose_env(attempt))
    )
    if check_scope(service, cid) != volume:
        raise Blocked("Dedicated volume state changed during creation; candidate was not started.")
    check_candidate(service, cid, image, attempt, admitted=False)
    if not container_state(cid).startswith("created|0|"):
        raise Blocked("Candidate is not in the expected freshly created state.")
    check_ports_free()
    try:
        # Compose materializes environment-backed secrets at start, not create.
        # Use the sole service in the checked project, with exclusive operator control.
        # Raw `docker start <id>` skips that secret delivery on a new container.
        checked(
            (*compose, "start", "neo4j"),
            env=service.compose_env(attempt, bootstrap=True),
            timeout=60,
        )
        if check_scope(service, cid) != volume:
            raise Blocked("Dedicated volume state changed during startup.")
        check_candidate(service, cid, image, attempt, admitted=False)
        run = running(cid)
        wait_ready(service, cid)
        constraints(service, cid, create=True)
        verify_sockets(cid)
        enable_admitted_restart(service, cid, image, attempt, volume, run)
    except (Exception, KeyboardInterrupt) as exc:
        # Stop only the immutable ID just verified above, even if a name is reused.
        # Do not delete the container, volume, or credentials, or touch another resource.
        try:
            checked((*DOCKER, "container", "stop", "--time", "10", cid), timeout=30)
        except (Blocked, OSError, ValueError, subprocess.SubprocessError, KeyboardInterrupt):
            raise Blocked(
                f"Admission failed and stop was not confirmed for candidate {cid}; keep Penny disconnected."
            ) from None
        reason = (
            str(exc) if isinstance(exc, Blocked) else "Readiness or verification was not completed."
        )
        raise Blocked(f"{reason} Stopped only candidate {cid}; keep Penny disconnected.") from None
    return cid


def verify(service: Service, image: str) -> str:
    cid = validate_id(next(iter(resource_ids("container", f"name=^/{service.container}$")), ""))
    check_scope(service, cid)
    check_candidate(service, cid, image)
    wait_ready(service, cid)
    constraints(service, cid, create=False)
    verify_sockets(cid)
    return cid


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preflight", "resume", "verify"))
    args = parser.parse_args()
    try:
        if any(key.startswith("PENNY_KB_") for key in os.environ):
            raise Blocked("Exported GraphRAG settings conflict with the project .env binding.")
        observer_preflight()
        resuming = args.action == "resume"
        local_engine(resume=args.action != "verify")
        if args.action == "preflight":
            check_ports_free()
            print(
                "GraphRAG host preflight passed; image, binding, volume, and service not checked."
            )
            return
        with project_env(exclusive=resuming) as file:
            service = load_service(file.read(1024 * 1024 + 1))
            image = image_id()
            cid = resume(service, image) if resuming else verify(service, image)
        print(
            f"Verified GraphRAG HTTP 127.0.0.1:{HTTP_PORT}, Bolt 127.0.0.1:{BOLT_PORT}; candidate {cid}, volume {service.volume}."
        )
    except Blocked as exc:
        parser.exit(1, f"GraphRAG blocked: {exc}\n")
    except (
        NotReady,
        OSError,
        ValueError,
        IndexError,
        RecursionError,
        subprocess.SubprocessError,
        http.client.HTTPException,
        KeyboardInterrupt,
    ):
        parser.exit(
            1,
            "GraphRAG blocked: setup or verification failed. Keep Penny disconnected; no resources were removed.\n",
        )


if __name__ == "__main__":
    main()
