# Fixture-safety core helper

A copy/paste procedure that opens a network connection or writes evidence must use an equivalent fail-closed guard. The guard below is POSIX/Python 3 standard-library only. It accepts canonical `http://127.0.0.1:PORT` and `http://[::1]:PORT` bases, never credentials or hostnames; connects directly with proxies bypassed by construction; checks the connected socket peer before sending the HTTP request; and rejects every redirect without following it. It creates each evidence tree under a new private temporary parent, uses exclusive names, checks every used directory for directory type, symlinks, owner, and mode `0700`, and refuses unsafe cleanup.

Create the core as a **new** local file; do not overwrite an existing path or symlink:

```sh
set -eu
umask 077
set -C
cat > fixture_safety_core.py <<'PY'
import argparse
import http.client
import ipaddress
import os
from pathlib import Path
import shutil
import stat
import tempfile
from urllib.parse import urlsplit
MAX_RESPONSE = 1048576

def fail(message: str) -> None:
    raise ValueError(message)

def parse_base(value: str) -> tuple[str, int]:
    if not value or any((ord(ch) <= 32 or ord(ch) == 127 for ch in value)):
        fail('malformed fixture URL')
    try:
        parsed = urlsplit(value)
        host = parsed.hostname
        port = parsed.port
    except ValueError as exc:
        raise ValueError('malformed fixture URL') from exc
    if parsed.scheme != 'http' or not parsed.netloc or host is None or (port is None):
        fail('fixture URL must be http with an explicit loopback IP and port')
    if parsed.username is not None or parsed.password is not None:
        fail('fixture URL credentials are forbidden')
    if parsed.path not in ('', '/') or parsed.query or parsed.fragment:
        fail('fixture base URL must not contain a path, query, or fragment')
    try:
        address = ipaddress.ip_address(host)
    except ValueError as exc:
        raise ValueError('fixture host must be an IP literal') from exc
    if not address.is_loopback:
        fail('fixture host is not loopback')
    canonical_host = f'[{address.compressed}]' if address.version == 6 else address.compressed
    if parsed.netloc != f'{canonical_host}:{port}':
        fail('fixture authority is not canonical and unambiguous')
    return (address.compressed, port)

def request_target(value: str) -> str:
    if not value.startswith('/') or any((ord(ch) <= 32 or ord(ch) == 127 for ch in value)):
        fail('invalid fixture request target')
    parsed = urlsplit(value)
    if parsed.scheme or parsed.netloc or parsed.fragment:
        fail('fixture request target must be origin-relative')
    return value

def check_dir(path: Path, expected_uid: int | None=None) -> None:
    expected_uid = os.getuid() if expected_uid is None else expected_uid
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or path.is_symlink():
        fail(f'unsafe directory component: {path}')
    if info.st_uid != expected_uid or stat.S_IMODE(info.st_mode) != 448:
        fail(f'wrong owner or mode on directory: {path}')

def check_private_path(parent: Path, evidence: Path, leaf: Path | None=None) -> None:
    check_dir(parent)
    if evidence.parent != parent or evidence.name != 'evidence':
        fail('evidence directory escaped its private parent')
    check_dir(evidence)
    if leaf is not None:
        try:
            relative = leaf.relative_to(evidence)
        except ValueError as exc:
            raise ValueError('evidence path escaped its root') from exc
        if any((part in ('', '.', '..') for part in relative.parts)):
            fail('evidence path contains an unsafe component')
        current = evidence
        for part in relative.parts:
            current = current / part
            check_dir(current)

def create_workspace() -> tuple[Path, Path]:
    temporary_base = tempfile.gettempdir()
    if any((ord(ch) <= 32 or ord(ch) == 127 for ch in temporary_base)):
        fail('temporary base contains whitespace or control characters')
    parent = Path(tempfile.mkdtemp(prefix='penny-security-evidence-', dir=temporary_base))
    try:
        os.chmod(parent, 448)
        check_dir(parent)
        evidence = parent / 'evidence'
        evidence.mkdir(mode=448)
        check_private_path(parent, evidence)
        return (parent, evidence)
    except Exception:
        shutil.rmtree(parent, ignore_errors=True)
        raise

def create_case(parent: Path, evidence: Path, case_id: str) -> Path:
    check_private_path(parent, evidence)
    if not case_id or case_id in ('.', '..') or '/' in case_id or ('\x00' in case_id):
        fail('invalid case identifier')
    case_dir = evidence / case_id
    case_dir.mkdir(mode=448)
    check_private_path(parent, evidence, case_dir)
    return case_dir

def check_output(parent: Path, evidence: Path, output: Path) -> None:
    check_private_path(parent, evidence, output.parent)
    if output.exists() or output.is_symlink():
        fail(f'refusing pre-existing output: {output}')

def check_input_file(parent: Path, evidence: Path, path: Path) -> None:
    check_private_path(parent, evidence, path.parent)
    info = path.lstat()
    if path.is_symlink() or not stat.S_ISREG(info.st_mode):
        fail(f'unsafe input file: {path}')
    if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 384:
        fail(f'wrong owner or mode on input file: {path}')

def write_new(path: Path, data: bytes) -> None:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, 'O_NOFOLLOW'):
        flags |= os.O_NOFOLLOW
    descriptor = os.open(path, flags, 384)
    with os.fdopen(descriptor, 'wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())

def request(method: str, base: str, target: str, token_env: str, parent: Path, evidence: Path, body_output: Path | None, status_output: Path | None, data_file: Path | None, case_header: str | None) -> tuple[int, str]:
    host, port = parse_base(base)
    target = request_target(target)
    check_private_path(parent, evidence)
    for output in (body_output, status_output):
        if output is not None:
            check_output(parent, evidence, output)
    token = os.environ.get(token_env)
    if not token:
        fail(f'set disposable token in {token_env}')
    if data_file is not None:
        check_input_file(parent, evidence, data_file)
    body = data_file.read_bytes() if data_file is not None else None
    headers = {'Authorization': f'Bearer {token}', 'Connection': 'close'}
    if body is not None:
        headers['Content-Type'] = 'application/json'
    if case_header:
        headers['X-Fixture-Case'] = case_header
    connection = http.client.HTTPConnection(host, port, timeout=5)
    try:
        connection.connect()
        peer = connection.sock.getpeername()[0] if connection.sock is not None else ''
        if not ipaddress.ip_address(peer).is_loopback:
            fail('connected peer is not loopback')
        connection.request(method, target, body=body, headers=headers)
        response = connection.getresponse()
        if 300 <= response.status < 400:
            fail('redirect refused')
        payload = response.read(MAX_RESPONSE + 1)
        if len(payload) > MAX_RESPONSE:
            fail('fixture response exceeded limit')
        if body_output is not None:
            write_new(body_output, payload)
        if status_output is not None:
            write_new(status_output, f'{response.status}\n'.encode('ascii'))
        return (response.status, peer)
    finally:
        connection.close()

def cleanup_workspace(parent: Path, evidence: Path) -> None:
    check_private_path(parent, evidence)
    for root, directories, files in os.walk(parent, topdown=True, followlinks=False):
        root_path = Path(root)
        check_dir(root_path)
        for name in directories:
            check_dir(root_path / name)
        for name in files:
            item = root_path / name
            info = item.lstat()
            if item.is_symlink() or not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or (stat.S_IMODE(info.st_mode) != 384):
                fail(f'unsafe cleanup entry: {item}')
    shutil.rmtree(parent)
PY
chmod 600 fixture_safety_core.py
```
