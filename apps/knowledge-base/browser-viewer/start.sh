#!/usr/bin/env bash
# Optional operator-local Browser UI. Does not start Neo4j, attach its volume, or read its binding.
set -euo pipefail
here=$(dirname "$(realpath "$0")")
image='docker.io/library/neo4j:2026.10.2-community@sha256:4a2fd4f41ce384aa7d6a74b399f22c202e154f3966119c28a18ed9a500904f5e'
name=penny-kb-browser
endpoint=unix:///var/run/docker.sock
clean=$(mktemp -d)
trap 'rmdir -- "$clean"' EXIT
d(){ env -i HOME="$clean" PATH="$PATH" docker --host "$endpoint" "$@"; }
# Never adopt, replace, stop or repair an existing container on name or port conflict.
d image inspect "$image" --format '{{.Id}}' >/dev/null
cid=$(d run -d --name "$name" --pull=never --restart=no --network host --read-only \
  --cap-drop ALL --security-opt no-new-privileges --user 7474:7474 \
  --pids-limit 96 --memory 384m --cpus 1 --log-driver local --log-opt max-size=1m --log-opt max-file=2 \
  --tmpfs /tmp:rw,nodev,nosuid,noexec,size=192m,mode=1777 \
  --tmpfs /data:ro,nodev,nosuid,noexec,size=1m --tmpfs /logs:ro,nodev,nosuid,noexec,size=1m \
  --entrypoint /bin/sh "$image" -ec '
    umask 077; mkdir /tmp/site; cd /tmp/site
    set -- "$1" /var/lib/neo4j/web/neo4j-browser-*.zip
    test "$#" = 2 && test -f "$2" && test -n "$1" || exit 1
    jar xf "$2" browser
    printf "%s\n" "$1" >/tmp/Viewer.java
    exec java -Xmx144m -XX:ActiveProcessorCount=2 -Dsun.net.httpserver.maxReqTime=10 \
      -Dsun.net.httpserver.maxRspTime=30 -Djdk.httpserver.maxConnections=32 /tmp/Viewer.java
  ' viewer "$(<"$here/Viewer.java")")
# Use the host curl: the pinned database image does not include curl. Compare the
# served bytes to the asset extracted in the new container. Never send credentials.
for ((n=0;n<40;n++)); do
  [[ $(d inspect --format '{{.State.Running}}' "$cid") == true ]] || break
  if expected=$(d exec "$cid" sha256sum /tmp/site/browser/index.html 2>/dev/null) &&
     served=$(curl -qfsS --noproxy '*' --max-time 2 http://127.0.0.1:17475/browser/ 2>/dev/null | sha256sum) &&
     [[ ${served%% *} == "${expected%% *}" ]]; then
    printf 'Viewer started: http://127.0.0.1:17475/browser/?connectURL=bolt%%3A%%2F%%2F127.0.0.1%%3A17687 (container %s)\n' "$name"
    exit 0
  fi
  sleep 0.5
done
printf 'Viewer did not become ready. Inspect the UI-only container %s; the database was not changed.\n' "$cid" >&2
exit 1
