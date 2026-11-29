# Private compute gate package

This package contains a local gate, IPC session, and peer-authenticated transport for the
host-owned [capacity and lease boundary](../../../docs/agents/architecture/host-operations.md#opt-in-capacity-accounting).
Importing Penny does not install, start, or qualify a service gate. The retained relay does not
admit or submit compute jobs, install policy, or grant a process exception.

## Ownership and identity

`ManagedComputeRelay` uses the existing concrete global capacity authority. Its Python helper,
`peer_transport.py`, transports frames; it is not another authority. The relay verifies the Python
interpreter, helper, and aggregate `helper.package_sha256` over every sibling `.py` file. It
loads that explicit package path with isolated Python, independent of the working directory or
`PYTHONPATH`. The service remains the owner of its gate, process identity, and build evidence.

Kernel AF_UNIX peer credentials, the pinned process epoch, worker ID, gate build digest, and
connection challenges bind the session. An unavailable process observation or mismatched pin
refuses. A same-UID listener requires an existing owner-private directory. Cross-UID listeners
require an administrator-provisioned AF_UNIX descriptor and an explicit permitted UID. The
transport does not change permissions, remove existing sockets, or create service access grants.

## Protocol and relay boundary

`penny.compute-gate.v1` uses bounded newline-delimited JSON. The service sends `hello` with
its challenge, process epoch, and build digest. The owner sends `claim` with the echoed service
challenge and its own challenge, which the service returns in `claimed`. A service `check`
requires exact current catalog grant evidence; neither the transport nor a previous successful
check can authorize work. Transport inactivity is not a fixed job deadline.

The retained TypeScript relay sends `close`, `status`, and `manual`. The Python session wire ABI
still recognizes `open`, `submit`, `cancel`, and `finish`; preserving those commands is not runtime
enrollment. The TypeScript relay exposes no job-execution methods.

An actual gate must close and drain before native baseline/admission; missing closure proof is
not a permit. The relay publishes CLOSED only after service acknowledgement and matching state.
Manual state is not closure evidence, and returning to manual invalidates the published state first.
Uncertain synchronization or incomplete drain cannot be published as CLOSED. The private gate's
cancellation is scoped to the exact owned window; lost owner contact prevents new admission.

IPC counters measure actual framed stream bytes, including the result frame itself while metering
is active. The relay's separate HTTP meter observes actual socket bytes, not estimated body sizes.
Neither includes IP/TCP overhead or retransmissions. Transfer exports are bound to the exact operation, request,
capacity request, and current fence. They do not establish activity or authorize settlement. A
restart does not prove that a service is idle; absent terminal or final counter proof leaves the
existing hold blocked or quarantined, as applicable.

## Verification and deployment boundary

The shared Python gate/IPC tests cover fake compute, drain, revocation, timeout-independent
catalog checks, peer credentials, and exact frame accounting. The TypeScript relay test uses a
local CPU-only peer and isolated stores. Neither constitutes native device or deployed lifecycle
qualification. The source-specific build wrapper is not a setup or runtime enrollment path.

A package-source change requires coordinated review of the helper package digest and, for any
retained installed gate, its source/build manifest, expected `gate_build_sha256`, and native
worker `gate_build.sha256` binding. Do not bypass build or package verification to reuse a pin.
