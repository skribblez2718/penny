# Fixture-safety launcher, self-check, and use

After creating [the core helper](manual-procedure-fixture-safety-core.md), create the launcher as a **new** file in the same directory; do not overwrite an existing path or symlink:

```sh
set -eu
umask 077
set -C
cat > fixture-safety.py <<'PY'
#!/usr/bin/env python3
import argparse
import ipaddress
import os
from pathlib import Path

from fixture_safety_core import (
    check_dir,
    check_private_path,
    cleanup_workspace,
    create_case,
    create_workspace,
    parse_base,
    request,
)

def self_check() -> None:
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    import threading
    counts = {'ok': 0, 'redirect': 0, 'landed': 0}

    class Handler(BaseHTTPRequestHandler):

        def do_GET(self) -> None:
            name = self.path.lstrip('/').split('?', 1)[0]
            counts[name] = counts.get(name, 0) + 1
            if name == 'redirect':
                self.send_response(302)
                self.send_header('Location', '/landed')
            else:
                self.send_response(200)
            self.end_headers()
            self.wfile.write(name.encode('ascii'))

        def log_message(self, _format: str, *_args: object) -> None:
            return
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    parent, evidence = create_workspace()
    os.environ['SELF_CHECK_TOKEN'] = 'synthetic-token'
    base = f'http://127.0.0.1:{server.server_port}'
    try:
        normal = create_case(parent, evidence, 'normal')
        status, peer = request('GET', base, '/ok', 'SELF_CHECK_TOKEN', parent, evidence, normal / 'body', normal / 'status', None, None)
        assert status == 200 and ipaddress.ip_address(peer).is_loopback and (counts['ok'] == 1)
        before = counts.copy()
        for bad in (f'http://localhost:{server.server_port}@outside.example', 'http://[::1', f'https://127.0.0.1:{server.server_port}'):
            try:
                parse_base(bad)
            except ValueError:
                pass
            else:
                raise AssertionError(f'accepted unsafe URL: {bad}')
        assert counts == before
        redirected = create_case(parent, evidence, 'redirect')
        try:
            request('GET', base, '/redirect', 'SELF_CHECK_TOKEN', parent, evidence, redirected / 'body', redirected / 'status', None, None)
        except ValueError as exc:
            assert str(exc) == 'redirect refused'
        else:
            raise AssertionError('accepted redirect')
        assert counts['redirect'] == 1 and counts['landed'] == 0
        assert not (redirected / 'body').exists() and (not (redirected / 'status').exists())
        preexisting = evidence / 'preexisting'
        preexisting.mkdir(mode=448)
        try:
            create_case(parent, evidence, 'preexisting')
        except FileExistsError:
            pass
        else:
            raise AssertionError('accepted pre-existing case root')
        link = evidence / 'linked'
        link.symlink_to(normal, target_is_directory=True)
        try:
            check_private_path(parent, evidence, link)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted symlink component')
        link.unlink()
        failed = create_case(parent, evidence, 'failed-setup')
        failed.chmod(493)
        before = counts.copy()
        try:
            check_private_path(parent, evidence, failed)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted wrong mode')
        assert counts == before
        failed.chmod(448)
        try:
            check_dir(parent, os.getuid() + 1)
        except ValueError:
            pass
        else:
            raise AssertionError('accepted wrong owner')
        print('PASS normal loopback')
        print('PASS user-info, malformed authority, and non-http rejected before request')
        print('PASS redirect rejected without following')
        print('PASS symlink, pre-existing root, wrong owner/mode, and failed setup rejected')
    finally:
        os.environ.pop('SELF_CHECK_TOKEN', None)
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
        cleanup_workspace(parent, evidence)

def main() -> None:
    parser = argparse.ArgumentParser()
    subparsers = parser.add_subparsers(dest='command', required=True)
    subparsers.add_parser('setup')
    subparsers.add_parser('self-check')
    validate_parser = subparsers.add_parser('validate-base')
    validate_parser.add_argument('base')
    case_parser = subparsers.add_parser('case')
    case_parser.add_argument('parent', type=Path)
    case_parser.add_argument('evidence', type=Path)
    case_parser.add_argument('case_id')
    request_parser = subparsers.add_parser('request')
    request_parser.add_argument('method', choices=('GET', 'POST', 'PATCH'))
    request_parser.add_argument('base')
    request_parser.add_argument('target')
    request_parser.add_argument('token_env')
    request_parser.add_argument('parent', type=Path)
    request_parser.add_argument('evidence', type=Path)
    request_parser.add_argument('body_output')
    request_parser.add_argument('status_output')
    request_parser.add_argument('data_file')
    request_parser.add_argument('case_header')
    cleanup_parser = subparsers.add_parser('cleanup')
    cleanup_parser.add_argument('parent', type=Path)
    cleanup_parser.add_argument('evidence', type=Path)
    arguments = parser.parse_args()
    if arguments.command == 'setup':
        parent, evidence = create_workspace()
        print(parent)
        print(evidence)
    elif arguments.command == 'validate-base':
        host, port = parse_base(arguments.base)
        print(f'validated={host}:{port}')
    elif arguments.command == 'case':
        print(create_case(arguments.parent, arguments.evidence, arguments.case_id))
    elif arguments.command == 'request':
        optional_path = lambda value: None if value == '-' else Path(value)
        status, peer = request(arguments.method, arguments.base, arguments.target, arguments.token_env, arguments.parent, arguments.evidence, optional_path(arguments.body_output), optional_path(arguments.status_output), optional_path(arguments.data_file), None if arguments.case_header == '-' else arguments.case_header)
        print(f'status={status} peer={peer}')
    elif arguments.command == 'cleanup':
        cleanup_workspace(arguments.parent, arguments.evidence)
    else:
        self_check()
if __name__ == '__main__':
    main()
PY
chmod 700 fixture-safety.py
python3 fixture-safety.py self-check
```

The self-check is an executable local synthetic fixture. Its normal case binds an ephemeral `127.0.0.1` listener. Its adverse cases prove that user-info, malformed authority, non-HTTP, a redirect, a symlink component, a pre-existing case root, wrong ownership/mode, and failed setup are rejected; the redirect is not followed and rejected setup sends no request. `PASS` lines are the expected output. A failure or traceback is a stop condition, not permission to continue.

For an explicitly installed local synthetic fixture, validate all bases **before** creating evidence or contacting the fixture, then create the private evidence parent:

```sh
set -eu
umask 077
: "${FIXTURE_SAFETY:?set the path to the just-created fixture-safety.py}"
: "${FIXTURE_BASE:?set an explicit synthetic fixture base}"
: "${FIXTURE_TOKEN:?set a disposable token outside command history}"
python3 "$FIXTURE_SAFETY" validate-base "$FIXTURE_BASE"
setup="$(python3 "$FIXTURE_SAFETY" setup)"
EVIDENCE_PARENT=${setup%%
*}
EVIDENCE_DIR=${setup#*
}
[ "$EVIDENCE_PARENT" != "$EVIDENCE_DIR" ] || { echo 'evidence setup failed' >&2; exit 2; }
id="manual-$$"
cleanup(){
  rc=$?
  trap - EXIT HUP INT TERM
  if result="$(python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/cleanup?case=$id" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" - - - "$id")" &&
     case "$result" in status=2??\ peer=*) true;; *) false;; esac
  then
    python3 "$FIXTURE_SAFETY" cleanup "$EVIDENCE_PARENT" "$EVIDENCE_DIR" || rc=1
  else
    echo "fixture cleanup failed; retain $EVIDENCE_PARENT for the recovery owner" >&2
    rc=1
  fi
  exit "$rc"
}
trap cleanup EXIT HUP INT TERM
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" \
  "/fixture/objects/fixture-001" FIXTURE_TOKEN \
  "$EVIDENCE_PARENT" "$EVIDENCE_DIR" \
  "$d/authorized.body" "$d/authorized.status" - "$id"
```

The named fixture route must be read-only or use only the declared disposable object. The procedure must explain how the token binds to the permitted synthetic identity. A redirect, non-loopback peer, missing token, pre-existing output, malformed response, or failed setup returns non-success before any later action. Do not retry by weakening the guard.

Cleanup is explicit and ordered: first call the fixture's idempotent cleanup route through the same guarded client and require a 2xx status; then verify and remove the private evidence tree with `fixture-safety.py cleanup`. If fixture cleanup fails, stop, retain the private evidence tree, and give its path to the recovery owner. Remove `fixture-safety.py` and `fixture_safety_core.py` only if they are the exact new regular files created above. Capture authoritative post-state separately, redact authorization data, and follow the retention policy; a status difference alone does not establish authorization or impact.
