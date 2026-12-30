# Manual native and Linux assessment

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/coverage/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The filesystem scaffold is an **inert executable fixture**; tool-to-claim workflows are **target-specific templates**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

## Scope and safety

Use this procedure for bounded native, Linux, container, kernel, and device claims. First read the [native overview](overview.md), [shared method](../method/method.md), [manual procedure contract](../method/manual-procedure.md), and [evidence contract](../evidence/evidence-capture.md).

This page grants no testing authority. Record target, identity, synthetic data, destination, window, effects, limits, stop, and recovery owner. Prefer retained or passive evidence. Crashes, attachment, fuzzing, concurrency, and kernel/device effects require an owned disposable fixture and explicit acceptance.

Do not strengthen a production crash, extract credentials, invoke management, enter namespaces, load modules, alter policy, gain privilege, persist, conceal, or evade. Stop if identity, baseline, observation, containment, or recovery is uncertain. Each later capability stage needs separate authorization.

## Procedure header

Record the invariant/decision; hypotheses; exact build/runtime; authority/effects; fixture reset/recovery; baseline, control, changed variable, oracle, blind spots, and claim ceiling. A banner, package label, source revision, symbol, image tag, or advisory match is only a candidate. Bind source/symbols to executable bytes, loaded objects to the process, and evidence to that process instance and chronology.

## Passive-first Linux and container privilege triage

Advance only when safer evidence cannot settle the property.

1. **Retained evidence.** Inspect approved manifests, package/image provenance, deployment/service configuration, prior traces, crash records, and policy. Intent does not prove running state.
2. **Read-only state.** Under an authorized identity, collect only claim-relevant executable/loaded-object identity; process chronology/descriptors; real/effective/saved IDs, groups and capabilities; `NoNewPrivs`, seccomp and mandatory policy; namespace IDs and ID maps; cgroup membership/controllers; mount/root/device view; uninvoked management endpoints; interpreter/loader, mapping permissions and redacted resolution environment; and claimed container/guest roles.
3. **Visibility.** Prefer process-scoped records. Record procfs views, filters, stale inventory, event loss, and unreadable fields; unreadable is blocked, not absent.
4. **Comparison.** Compare one synthetic operation under known-allowed and expected-denied policy. Use authoritative decisions: missing resources, namespaces, cgroups, seccomp, and mandatory policy can look alike.
5. **Active gate.** State why passive evidence fails. Attachment, faulting, schedule or namespace/loader/policy changes, device operations, and stress are new effects. Require isolation, stop, and recovery conditions. Never add `sudo`, ptrace permission, capabilities, privileged containers, disabled confinement, or host mounts merely to enable observation; that evidence describes the modified fixture.

## Safe disposable fixture

This scaffold creates a fresh native case beneath the private temporary evidence parent owned by the [shared procedure's safety helper](../method/manual-procedure.md#safe-copypaste-script-shape). It accepts no caller-selected root, creates every directory exclusively with mode `0700`, verifies type, symlink status, ownership, and mode before writing, and runs no target. Run `python3 "$FIXTURE_SAFETY" self-check` first; its local synthetic cases cover normal loopback, user-info and malformed URLs, redirect refusal, symlink components, a pre-existing root, wrong owner/mode, and failed setup.

```sh
set -eu
umask 077
[ "$(id -u)" -ne 0 ] || { echo "refusing root" >&2; exit 2; }
: "${FIXTURE_SAFETY:?set the path to the self-checked fixture-safety.py}"
setup="$(python3 "$FIXTURE_SAFETY" setup)"
EVIDENCE_PARENT=${setup%%
*}
EVIDENCE_DIR=${setup#*
}
[ "$EVIDENCE_PARENT" != "$EVIDENCE_DIR" ] || { echo 'fixture setup failed' >&2; exit 2; }
id="native-$$"
DISPOSABLE_FIXTURE="$(python3 "$FIXTURE_SAFETY" case "$EVIDENCE_PARENT" "$EVIDENCE_DIR" "$id")"
cleanup(){
  rc=$?
  trap - EXIT HUP INT TERM
  if ! python3 "$FIXTURE_SAFETY" cleanup "$EVIDENCE_PARENT" "$EVIDENCE_DIR"; then
    echo "cleanup refused; retain $EVIDENCE_PARENT for the recovery owner" >&2
    rc=1
  fi
  exit "$rc"
}
trap cleanup EXIT HUP INT TERM
python3 - "$DISPOSABLE_FIXTURE" <<'PY'
import os
from pathlib import Path
import stat
import sys

root = Path(sys.argv[1])
uid = os.getuid()


def checked_directory(path: Path) -> None:
    info = path.lstat()
    if path.is_symlink() or not stat.S_ISDIR(info.st_mode):
        raise SystemExit(f"unsafe directory component: {path}")
    if info.st_uid != uid or stat.S_IMODE(info.st_mode) != 0o700:
        raise SystemExit(f"wrong owner or mode: {path}")


checked_directory(root)
for name in ("input", "output", "evidence"):
    child = root / name
    child.mkdir(mode=0o700)
    checked_directory(child)
if (root / "runtime.sock").exists() or (root / "runtime.sock").is_symlink():
    raise SystemExit("refusing pre-existing runtime socket path")


def write_new(path: Path, value: str) -> None:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    descriptor = os.open(path, flags, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        stream.write(value)


write_new(root / "evidence" / "manifest.txt", f"owner_uid={uid}\n")
write_new(root / "input" / "baseline.txt", "synthetic baseline\n")
write_new(root / "input" / "changed.txt", "synthetic boundary\n")
print("fixture prepared; no target executed")
PY
```

Any self-check, setup, ownership, mode, symlink, collision, or cleanup failure is terminal; do not reuse the path, call `mkdir -p`, change permissions on an existing tree, or fall back to another root. The trap validates the whole private tree before removal. If validation fails, it retains the path for the named recovery owner rather than deleting an object it can no longer identify safely.

Before execution, add build ID/digest, arguments, environment, limits, expected effects, and target-specific cleanup inside this case. The fixture executable must refuse external paths and network. Run baseline, benign control, then one changed case. Stop on escape, observer loss, timeout, resource growth, or failed cleanup. Verify no child, delayed work, mapping, mount, queue item, or device state remains, then re-establish the baseline. Only after target cleanup and the restored baseline should the shell exit and allow the trap to remove local evidence.

## Tool-to-claim evidence workflows

The complete lineages moved to [Native tool-to-claim workflows](tool-to-claim-workflows.md). The concise stubs below preserve their stable anchors.

### Sanitizer lineage

See the [sanitizer lineage](tool-to-claim-workflows.md#sanitizer-lineage).

### Core lineage

See the [core lineage](tool-to-claim-workflows.md#core-lineage).

### Debugger lineage

See the [debugger lineage](tool-to-claim-workflows.md#debugger-lineage).

### Syscall lineage

See the [syscall lineage](tool-to-claim-workflows.md#syscall-lineage).

### Loader lineage

See the [loader lineage](tool-to-claim-workflows.md#loader-lineage).

### Record-replay lineage

See the [record-replay lineage](tool-to-claim-workflows.md#record-replay-lineage).

### Fuzz lineage

See the [fuzz lineage](tool-to-claim-workflows.md#fuzz-lineage).

## Exact-build kernel/device applicability worksheet

For each kernel/device path, record status as `affected`, `excluded`, or `unresolved`, the exact evidence, and the next safe check:

- running kernel: distribution/package provenance, release/build identity, architecture, configuration digest, image/build ID, and boot-instance evidence;
- disputed decision: exact source/backport and compiled instruction/symbol/path correspondence;
- loaded module/driver: digest/build ID, signature, parameters, load time, and device binding;
- device/firmware: hardware revision or virtual model, queue/API, driver, firmware/microcode version/digest;
- reachability: handle ownership, namespace, device/cgroup policy, capabilities, mandatory policy, hypervisor grant, and valid baseline;
- translation/ownership: CPU/device mappings, IOMMU/SMMU, shared pages/queues, owner generation, and enforcement;
- mitigations: effective signing, lockdown, isolation, tagging, control flow, virtualization, and operation checks;
- teardown: cancellation, callbacks, refcounts, mapping revocation, recovery, and post-reset baseline;
- advisory: vendor range, patch/backport, prerequisites, aliases, source date, and contradiction resolution.

Release strings and upstream resemblance are insufficient. Do not load modules, operate/reset hardware, manipulate watchdogs, reflash, or attempt guest-to-host transitions to complete the worksheet. Missing recovery, shared tenancy, uncertain backing, or safety-critical use blocks active work.

## Stage-to-evidence report crosswalk

- **Candidate → Candidate/discovered:** provenanced reference; report in envelope coverage as a possible path only.
- **Reachability → Reached:** emitted bytes/state plus receiver correlation; report in reproduction/source-to-sink for the named boundary only.
- **Influence → Interpreted:** parser/normalization or changed decision input; report the exact interpretation.
- **Invalid operation/control → Interpreted:** bounds/lifetime/dispatch trace, controls, and primitive dimensions; claim only that operation or bounded control.
- **Authority → Authorized/Executed:** authoritative policy plus observed credentials/capabilities; claim only the named principal and operation.
- **Harmless execution/mutation → Executed/Committed:** fixture effect, entry/return, and healthy continuation; claim only that computation/state.
- **Bounded impact → Committed/Downstream:** independent protected-state or owned-destination effect; report only the named consequence.
- **Restoration/retest → Restored/new bundle:** cleanup/baseline, corrected build, original and benign cases; claim only restoration or the exercised correction.

Keep signal, cause, authority, and consequence separate. Put build and blocked variants in Application Issue and the coverage record; claim limits/alternatives in the description; fixture interaction in reproduction; transformations and first authoritative operation in source-to-sink; and correction, deployment, retest, and residual risk in remediation. A crash remains a signal until corruption is independently established.

## Defensive remediation map

Apply all nine [defensive-remediation concerns](../../remediation/defensive-remediation.md): root control, prevent, contain, detect, respond, compatibility, deploy, verify, and residual risk.

- **Capacity/representation:** checked arithmetic and explicit units; couple capacity, initialized extent, logical length, terminator/expansion, and work budget. Test zero, boundary, overflow, partial stream, wrap, and encoded/decoded sizes.
- **Lifetime/ownership:** explicit transfer/borrowing, generation-safe handles, one cleanup owner, cancellation-safe initialization, alias revocation, and correct managed/native roots. Test failure, cancellation, callback, reuse, and delayed work; retire stale handles.
- **Concurrency:** one stated invariant and synchronization/atomicity protocol; ordered publication/teardown and safe reentrancy. Test deterministic interactions, then bounded isolated stress; retain unexercised schedules.
- **FFI/ABI:** verified/generated bindings with exact widths, signedness, ABI, ownership, pinning, callback, error, and thread/runtime contracts. Test GC/deoptimization, exceptions, reentry, and architectures.
- **Parser/decoder:** maintained memory-safe facilities where feasible; grammar/canonicalization before use; depth/size/work limits; fail closed on ambiguity. Test truncation, duplicates, nesting, encoding, streams, and alternate consumers.
- **Loader/resolver:** trusted immutable object or verified handle, policy-owned absolute resolution, sanitized environment, no lower-trust search/write path. Log actual object/build; test missing, incompatible, replaced, cached, restarted, and plugin/export cases.
- **Container/host:** remove capabilities, host namespaces/mounts/devices/descriptors and management sockets; enforce user maps, syscall/mandatory policy, and resource controls. Treat containment as defense in depth; verify post-transition state and inherited authority.
- **Kernel/device:** correct exact-build bounds, ownership/refcount, mappings, cancellation, locking, teardown, and revocation with provenance-bound backports. Restrict device operations; test valid/denied/error/reset in a recoverable fixture and list unsupported builds.

A signature block, allocator change, restart, container, or mitigation is not the root fix. Deployment proof identifies corrected bytes/configuration on each claimed process/route. Retest the original, valid, benign, delayed, and alternate-representation cases; inspect protected state and healthy continuation independently.

## Integrated assurance loop

1. **Bound authority/claim:** target, identity, effects, exclusions, limits, stop/recovery, highest needed stage.
2. **Establish applicability:** source, binary, symbols, loader, libraries, runtime, kernel/device, container policy, and process; mark unknowns.
3. **Triage passively:** retained/read-only effective state and observer health without added authority.
4. **Design discrimination:** hypotheses, baseline, control, changed variable, oracle, ceiling.
5. **Prepare fixture:** synthetic local effects, no management endpoints, explicit reset/recovery.
6. **Select one lineage:** least intrusion, originals and transformations; related tools add no independence.
7. **Classify without escalation:** use exactly one canonical [experiment-result token](../../assurance/security-verification.md#evidence-states-and-reporting): `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable`; stop when sufficient.
8. **Report/remediate:** crosswalk claims, build limits, root cause, prevention through residual risk.
9. **Retest/restore:** corrected-build evidence; original, valid, benign, interaction, delayed cases; authority retirement and fixture health; preserve history.
10. **Set freshness:** unsupported builds, untested states, exclusions, owner, and [coverage ledger](../../assurance/coverage/coverage-and-freshness.md). Reopen on drift, contradiction, component change, expired exception, or regression.

Completion means evidence supports the bounded claim and exposes material gaps—not merely that a tool was clean, a crash disappeared, or a mitigation impeded a later stage.
