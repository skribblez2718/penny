import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import type { HostOperationExecutionContextV1 } from "../dist/host-operations/contracts.js";
import {
  ManagedComputeRelay,
  managedComputePackageSha256,
} from "../dist/host-operations/managed-compute-relay.js";
import {
  ManagedLeaseClient,
  publishManagedLeaseFile,
} from "../dist/host-operations/managed-lease-client.js";
import { nativeFileSha256 } from "../dist/host-operations/native-process.js";
import { CapacityFixture, type CapacityFixtureOperation } from "./helpers/capacity-fixtures.js";
import { nativeProcessPin } from "./helpers/native-capacity-fixture.js";
import { parseJson, requireValue } from "./helpers/narrowing.js";

// The real private transport and peer checks, with no workload implementation.
const controlOnlyFixture = `
import os
import sys
import threading
from pathlib import Path

from penny_compute_gate.gate import Gate
from penny_compute_gate.ipc import Session, private_listener, process_identity, serve

def denied(*args):
    raise ValueError("control-only fixture")

uid = os.getuid()
listener = private_listener(Path(sys.argv[1]) / "gate.sock", uid)
identity = process_identity(os.getpid())
identity["worker_id"] = "worker-a"
gate = Gate(lambda: None)
threading.Thread(
    target=serve,
    args=(listener, lambda conn: Session(conn, gate, uid, identity, "b" * 64, denied, denied)),
    daemon=True,
).start()
print("ready", flush=True)
sys.stdin.read()
`;

function meterContext(
  f: CapacityFixture,
  op: CapacityFixtureOperation
): HostOperationExecutionContextV1 {
  const unavailable = (): never => {
    throw new Error("meter-only fixture");
  };
  return {
    directive: op.record.directive,
    declaration: requireValue(
      f.registration.host_operations?.declarations.find(
        (d) => d.operation_kind === op.record.operation_kind
      ),
      "meter fixture declaration"
    ),
    request_bytes: op.project.artifacts.readById(op.record.request_ref.artifact_id),
    journal: op.record,
    signal: new AbortController().signal,
    reportActivity: unavailable,
    readInput: unavailable,
    emitProgress: unavailable,
    beginSubmission: unavailable,
    recordRemoteAccepted: unavailable,
    cacheResult: unavailable,
    readCachedResult: unavailable,
    recordFetched: unavailable,
    persist: unavailable,
    registerRemoteCancellation: unavailable,
  };
}

describe("private compute relay: authenticated local gate control and fenced metering", () => {
  it.each(["close", "expiry", "duplicate"] as const)(
    "counts one-use socket observations under the exact active hold (%s)",
    async (ending) => {
      using f = new CapacityFixture();
      const root = path.resolve("../..");
      // The fixture uses only the standard library; clean Node validation has no .venv.
      const python = realpathSync(
        execFileSync("python3", ["-I", "-c", "import sys; print(sys.executable)"], {
          encoding: "utf8",
          timeout: 5_000,
        }).trim()
      );
      const service = spawn(python, ["-B", "-c", controlOnlyFixture, f.root], {
        stdio: "pipe",
        env: { ...process.env, PYTHONPATH: path.join(root, "scripts/system") },
      });
      const exited = once(service, "exit");
      let relay: ManagedComputeRelay | undefined;
      try {
        await Promise.race([
          once(service.stdout, "data"),
          exited.then(() => {
            throw new Error("control-only fixture exited before readiness");
          }),
        ]);
        const pin = nativeProcessPin(requireValue(service.pid, "fixture PID"));
        const authority = f.core();
        const helper = path.join(root, "scripts/system/penny_compute_gate/peer_transport.py");
        const state = path.join(f.root, "state.json");
        relay = new ManagedComputeRelay({
          authority,
          worker_id: "worker-a",
          backend: pin,
          backend_uid: requireValue(process.getuid?.(), "UID"),
          gate_build_sha256: "b".repeat(64),
          socket_path: path.join(f.root, "gate.sock"),
          python: { path: python, sha256: nativeFileSha256(python) },
          helper: {
            path: helper,
            sha256: nativeFileSha256(helper),
            package_sha256: managedComputePackageSha256(helper),
          },
          state_file: state,
          counter_file: path.join(f.root, "counter-{operation_record_id}.json"),
        });
        const openedRelay = relay;
        await relay.close();
        expect(parseJson(readFileSync(state, "utf8"))).toMatchObject({
          sequence: 1,
          state: { kind: "closed", active_calls: 0, grant_sha256: null },
        });
        expect(() => openedRelay.beginSocket()).toThrow("preparation absent");
        const op = f.operation("relay-fixture");
        const held = authority.reserve(op.request);
        const context = meterContext(f, op);
        await relay.prepare(context);
        const counter = path.join(f.root, `counter-${op.record.operation_record_id}.json`);
        const readCounter = () => parseJson(readFileSync(counter, "utf8"));
        expect(readCounter()).toMatchObject({
          operation_record_id: op.record.operation_record_id,
          operation_request_sha256: op.record.request_sha256,
          capacity_request_sha256: sha256(canonicalJson(held.request)),
          lease: held.lease,
          egress_bytes: 0,
        });
        const finishSocket = relay.beginSocket();
        await expect(relay.reopenManual()).rejects.toThrow("sockets not drained");
        if (ending === "expiry") {
          f.now += f.policy.active_inactivity_ms + 1;
          expect(() => finishSocket(31, 53)).not.toThrow();
          await expect(relay.sample()).rejects.toThrow();
          expect(() => readFileSync(state)).toThrow();
          expect(readCounter()).toMatchObject({ egress_bytes: 0 });
          return;
        }
        finishSocket(31, 53);
        expect(readCounter()).toMatchObject({ egress_bytes: 84 });
        if (ending === "duplicate") {
          finishSocket(31, 53);
          await expect(relay.sample()).rejects.toThrow("duplicate HTTP socket meter");
          expect(() => readFileSync(state)).toThrow();
          expect(readCounter()).toMatchObject({ egress_bytes: 84 });
          return;
        }
        await expect(relay.sample()).resolves.toMatchObject({
          mode: "closed",
          active_calls: 0,
          prompt_id: null,
          graph_sha256: null,
        });
        await relay.reopenManual();
        expect(() => readFileSync(state)).toThrow();
        expect(() => openedRelay.beginSocket()).toThrow("preparation absent");
      } finally {
        relay?.disconnect();
        service.stdin.end();
        await exited;
      }
    },
    15000
  );

  it("keeps exact request, current fence and replay protection in the local lease client", () => {
    using f = new CapacityFixture();
    const authority = f.core();
    const op = f.operation("lease-fixture");
    const held = authority.reserve(op.request);
    const lease = requireValue(op.record.lease, "fixture fence");
    f.leases.guardSubmission(op.leaseRequest, lease, f.now);
    f.transition(op, { lifecycle: "submitting" });
    const process_epoch = sha256("synthetic service epoch");
    const grant = {
      schema_id: "penny.managed-lease-grant.v1" as const,
      schema_version: 1 as const,
      operation_record_id: op.record.operation_record_id,
      project_id: op.record.project_id,
      operation_request_sha256: op.record.request_sha256,
      capacity_request_sha256: sha256(canonicalJson(held.request)),
      directive_sha256: op.record.directive_sha256,
      lease,
      worker_id: "worker-a",
      process_epoch,
      gate_sequence: 1,
      resource_ids: op.request.demands.map((d) => d.resource_id),
      issued_at_ms: f.now,
      expires_at_ms: requireValue(op.record.lease_expires_at_ms, "lease expiry"),
    };
    authority.recordNativeEvent(op.record.operation_record_id, "managed_lease_grant_v1", grant);
    const file = path.join(f.root, "grant.json");
    publishManagedLeaseFile(file, grant);
    const client = new ManagedLeaseClient(authority, { worker_id: "worker-a", process_epoch });
    expect(() => client.enter(file, sha256("wrong request"))).toThrow("replay conflict");
    expect(client.enter(file, op.record.request_sha256)).toEqual(grant);
    expect(client.requireCurrent()).toEqual(grant);
    expect(client.meterIdentity()).toMatchObject({
      operation_record_id: op.record.operation_record_id,
      lease,
    });
    f.now += f.policy.active_inactivity_ms + 1;
    expect(() => client.requireCurrent()).toThrow();
    client.leave();
    expect(() => client.enter(file, op.record.request_sha256)).toThrow("replay conflict");
  });
});
