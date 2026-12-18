# Web/API local synthetic fixture examples

The commands require a deliberately installed loopback fixture implementing the named routes. Tokens are disposable synthetic identities; `/fixture/oracle/*` is a separately backed read-only observer. First create and run the standard-library `fixture-safety.py` self-check in the [shared procedure](../method/manual-procedure.md#safe-copypaste-script-shape). Paste this guard and exactly one example into the same shell. It validates the exact base before evidence creation, creates a new private evidence parent rather than accepting a caller-selected directory, checks the connected peer before sending, and refuses redirects. Each example is bounded and harmless; retained output still follows engagement rules.

```sh
set -eu
umask 077
: "${FIXTURE_SAFETY:?set the self-checked fixture-safety.py path}"
: "${FIXTURE_BASE:?set an explicit local synthetic fixture base}"
: "${FIXTURE_TOKEN:?set a disposable fixture token}"
: "${ORACLE_TOKEN:?set a disposable oracle token}"
python3 "$FIXTURE_SAFETY" validate-base "$FIXTURE_BASE"
setup="$(python3 "$FIXTURE_SAFETY" setup)"
EVIDENCE_PARENT=${setup%%
*}
EVIDENCE_DIR=${setup#*
}
[ "$EVIDENCE_PARENT" != "$EVIDENCE_DIR" ] || { echo 'evidence setup failed' >&2; exit 2; }
id=
cleanup(){
  rc=$?
  trap - EXIT HUP INT TERM
  if [ -n "$id" ]; then
    if result="$(python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/cleanup?case=$id" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" - - - "$id")" &&
       case "$result" in status=2??\ peer=*) true;; *) false;; esac
    then :
    else
      echo "fixture cleanup failed; retain private evidence at $EVIDENCE_PARENT for the recovery owner" >&2
      exit 1
    fi
  fi
  python3 "$FIXTURE_SAFETY" cleanup "$EVIDENCE_PARENT" "$EVIDENCE_DIR" || rc=1
  exit "$rc"
}
trap cleanup EXIT HUP INT TERM
```

A validation or setup error is terminal: do not create a fallback directory, use `curl`, enable redirects, or retry with a weakened URL. Cleanup is idempotent fixture cleanup followed by validated local removal. If fixture cleanup fails, the trap deliberately retains the private evidence and reports its path.

### Object and field authorization

Also set `PEER_TOKEN` to a disposable peer token.

```sh
: "${PEER_TOKEN:?set a disposable peer token}"
id="object-field-$$"
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
printf %s '{"ownerNote":"peer-change"}' >"$d/changed.json"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/reset?case=$id" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/reset" - - "$id"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" /fixture/objects/owner-object FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/baseline" - - "$id"
python3 "$FIXTURE_SAFETY" request PATCH "$FIXTURE_BASE" /fixture/objects/owner-object PEER_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/changed" "$d/changed.status" "$d/changed.json" "$id"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" /fixture/objects/absent-object PEER_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/control" "$d/control.status" - "$id"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" "/fixture/oracle/objects/owner-object?case=$id" ORACLE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/oracle" - - "$id"
```

The oracle—not a denial body—settles whether the known `ownerNote` changed.

### Parser control without executable content

```sh
id="parser-$$"
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
printf %s '{"label":"alpha"}' >"$d/baseline.json"
printf %s '{"label":"alpha","label":"beta"}' >"$d/changed.json"
printf %s '{"label":"alpha","note":"{\"label\":\"beta\"}"}' >"$d/control.json"
for c in baseline changed control; do
  python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" /fixture/parser/labels FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/$c.body" "$d/$c.status" "$d/$c.json" "$id-$c"
done
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" "/fixture/oracle/parser?case=$id" ORACLE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/oracle" - - "$id"
```

These are harmless labels. Preserve emitted files; only receiver parse and consumed-value evidence supports parser control.

### Browser interpretation at the final consumer

```sh
id="browser-$$"
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
for c in inert formatting changed; do
  printf '{"case":"%s-%s","mode":"%s","text":"fixture-canary"}' "$id" "$c" "$c" >"$d/$c.json"
  python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" /fixture/browser/run FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/$c.run" "$d/$c.status" "$d/$c.json" "$id-$c"
done
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" "/fixture/oracle/browser?case=$id" ORACLE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/oracle" - - "$id"
```

The fixture's disposable browser records received bytes, final DOM text, realm, and fixture-local interpretation event. Reflection alone supports no execution claim.

### Egress and webhook destination binding

Also set `RECEIVER_BASE` and `RECEIVER_TOKEN` for the separate loopback receiver.

```sh
: "${RECEIVER_BASE:?set the explicit local synthetic receiver base}"
: "${RECEIVER_TOKEN:?set a disposable receiver token}"
python3 "$FIXTURE_SAFETY" validate-base "$RECEIVER_BASE"
id="egress-$$"
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
for c in allowed unregistered; do
  printf '{"case":"%s-%s","destination":"%s/fixture/%s"}' "$id" "$c" "$RECEIVER_BASE" "$c" >"$d/$c.json"
  python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" /fixture/egress/send FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/$c.body" "$d/$c.status" "$d/$c.json" "$id-$c"
done
python3 "$FIXTURE_SAFETY" request GET "$RECEIVER_BASE" "/fixture/oracle/receipts?case=$id" RECEIVER_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/receiver" - - "$id"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" "/fixture/oracle/jobs?case=$id" ORACLE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/jobs" - - "$id"
```

A receipt proves one attributed fixture request, not arbitrary egress or service authority. Check connect/job traces and delayed retries.

### Bounded concurrency and atomic consumption

```sh
id="concurrency-$$"
d="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/reset/single-use?case=$id" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/reset" - - "$id"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/single-use/consume?case=$id&mode=serial" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/serial-1" "$d/serial-1.status" - "$id"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/single-use/consume?case=$id&mode=serial" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/serial-2" "$d/serial-2.status" - "$id"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/reset/single-use?case=$id" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/reset-overlap" - - "$id"
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/single-use/consume?case=$id&mode=overlap" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/overlap-1" "$d/overlap-1.status" - "$id-1" &
pid_one=$!
python3 "$FIXTURE_SAFETY" request POST "$FIXTURE_BASE" "/fixture/single-use/consume?case=$id&mode=overlap" FIXTURE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/overlap-2" "$d/overlap-2.status" - "$id-2" &
pid_two=$!
status=0
wait "$pid_one" || status=$?
wait "$pid_two" || status=$?
[ "$status" -eq 0 ] || exit "$status"
python3 "$FIXTURE_SAFETY" request GET "$FIXTURE_BASE" "/fixture/oracle/single-use?case=$id" ORACLE_TOKEN "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$d/oracle" - - "$id"
```

Exactly two fixture requests overlap. Committed count/revision and descendants—not timing or status—settle atomicity.
