import {
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Type } from "typebox";
import { validateContract } from "../../dist/contracts.js";
import { canonicalJson, sha256 } from "../../dist/canonical-json.js";
import {
  nativeFileSha256,
  observeNativeProcess,
  parseLinuxProcessStat,
} from "../../dist/host-operations/native-process.js";
import {
  ManagedLeaseGrantSchema,
  ManagedWorkerStateSchema,
} from "../../dist/host-operations/native-capacity-contracts.js";
import { publishManagedLeaseFile } from "../../dist/host-operations/managed-lease-client.js";
import type {
  HostOperationCapacityAuthority,
  HostCapacityMeasurementSourceV1,
} from "../../dist/host-operations/capacity-authority.js";
import { VoiceManagedRelay } from "../../dist/videogen/voice-managed-relay.js";
import { WorkbenchManagedClient } from "../../dist/videogen/voice-workbench-client.js";
import {
  VoicePrivateBindingSchema,
  voicePeerHelperPath,
} from "../../dist/videogen/voice-private-client.js";
import { WorkbenchCommandSchema } from "../../dist/videogen/voice-workbench-contracts.js";
import { WorkbenchHttpFixture } from "./voice-workbench-http-fixture.js";
import type { WorkbenchFixtureBinding } from "./voice-workbench-fixture.js";
import { required } from "./videogen-media-fixtures.js";
const closed = { additionalProperties: false };
function json(path: string): unknown {
  const bytes = readFileSync(path);
  if (bytes.length > 2_000_000) throw new Error("Managed fixture JSON allowance");
  return JSON.parse(bytes.toString("utf8"));
}
function children() {
  return readFileSync(`/proc/${process.pid}/task/${process.pid}/children`, "utf8")
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map(Number);
}
/** Real relay, peer and catalog grant, with allocation-only metering. Not native GPU qualification.
 * The external fixture protocol extends the HTTP fixture with managed.json and commands.json.
 * No saved-asset recovery credentials are accepted or fabricated here. */
export class WorkbenchManagedFixture implements AsyncDisposable {
  relay: VoiceManagedRelay | undefined;
  grantFault: "request" | "fence" | undefined;
  readonly originalChildren = children();
  private constructor(
    readonly http: WorkbenchHttpFixture,
    readonly privateBinding: ReturnType<typeof parseBinding>
  ) {}
  static async start(config: string) {
    const http = await WorkbenchHttpFixture.start(config);
    try {
      return new WorkbenchManagedFixture(http, parseBinding(http.root));
    } catch (error) {
      await http[Symbol.asyncDispose]();
      throw error;
    }
  }
  commands() {
    return validateContract(
      Type.Array(WorkbenchCommandSchema),
      json(join(this.http.root, "commands.json")),
      "Actual private commands"
    );
  }
  control(mode: "ok" | "schema" | "pin" | "digest" | "revoke") {
    const path = join(this.http.root, "control.json");
    writeFileSync(`${path}.new`, JSON.stringify({ mode }), { mode: 0o600 });
    renameSync(`${path}.new`, path);
  }
  /** Independent /proc CPU observation of the actual downstream fixed child, not job state. */
  async workingCpu() {
    const signal = AbortSignal.timeout(this.http.timings.startup_ms);
    const path = join(this.http.root, "cpu.json");
    while (!existsSync(path)) await pause(this.http.timings.poll_ms, undefined, { signal });
    const row = validateContract(
      Type.Object({ pid: Type.Integer({ minimum: 1 }) }, closed),
      json(path),
      "Owned CPU child"
    );
    const stat = () => {
      const text = readFileSync(`/proc/${row.pid}/stat`, "utf8");
      const fields = text.slice(text.lastIndexOf(")") + 2).split(/\s+/u);
      return {
        ticks: Number(required(fields[11])) + Number(required(fields[12])),
        start: required(fields[19]),
      };
    };
    const before = stat();
    while (true) {
      signal.throwIfAborted();
      await pause(this.http.timings.poll_ms, undefined, { signal });
      const after = stat();
      if (after.start !== before.start) throw new Error("CPU child identity drift");
      if (after.ticks > before.ticks) {
        const observed = { pid: row.pid, start: before.start, delta: after.ticks - before.ticks };
        writeFileSync(join(this.http.root, "penny-cpu-observation.json"), canonicalJson(observed), {
          mode: 0o600,
        });
        return observed;
      }
    }
  }
  async gone(pid: number) {
    const signal = AbortSignal.timeout(this.http.timings.cleanup_ms);
    while (existsSync(`/proc/${pid}`))
      await pause(this.http.timings.poll_ms, undefined, { signal });
  }
  async binding(): Promise<WorkbenchFixtureBinding> {
    const base = await this.http.binding();
    return {
      ...base,
      assurance: "managed_custody",
      pins: [],
      measurements: (meter) => {
        let authority: HostOperationCapacityAuthority | undefined;
        const measurements: HostCapacityMeasurementSourceV1 = {
          bind(value) {
            authority = value;
          },
          begin: (input) => meter.begin(input),
          cached: (input) => meter.cached(input),
          guarded: (input) => {
            meter.guarded(input);
            // Test-only host grant issuer uses the actual CLOSED relay export and concrete
            // catalog/journal custody. No native meter baseline or GPU proof is asserted.
            const pin = this.privateBinding.worker;
            const process = observeNativeProcess(pin.process, nativeFileSha256);
            const state = validateContract(
              ManagedWorkerStateSchema,
              json(pin.state_file),
              "Actual relay gate"
            );
            if (
              state.state.kind !== "closed" ||
              state.process_epoch !== process.process_epoch ||
              state.worker_id !== pin.worker_id ||
              state.gate_build_sha256 !== nativeFileSha256(pin.gate_build.path) ||
              state.observed_at_ms + pin.max_age_ms <= Date.now()
            )
              throw new Error("Actual closed gate required");
            const grant = validateContract(
              ManagedLeaseGrantSchema,
              {
                schema_id: "penny.managed-lease-grant.v1",
                schema_version: 1,
                operation_record_id: input.journal.operation_record_id,
                project_id: input.journal.project_id,
                operation_request_sha256: input.journal.request_sha256,
                capacity_request_sha256: sha256(canonicalJson(input.capacity.request)),
                directive_sha256: input.journal.directive_sha256,
                lease: input.journal.lease,
                worker_id: pin.worker_id,
                process_epoch: state.process_epoch,
                gate_sequence: state.sequence,
                resource_ids: input.capacity.request.demands.map((d) => d.resource_id),
                issued_at_ms: Date.now(),
                expires_at_ms: input.journal.lease_expires_at_ms,
              },
              "Exact fixture catalog grant"
            );
            required(authority).recordNativeEvent(
              input.journal.operation_record_id,
              "managed_lease_grant_v1",
              grant
            );
            // Deliberately corrupt only the published copy, not catalog authority.
            if (this.grantFault === "request") grant.operation_request_sha256 = "d".repeat(64);
            if (this.grantFault === "fence") grant.lease.fencing_token_sha256 = "d".repeat(64);
            publishManagedLeaseFile(pin.grant_file, grant);
          },
          end: (input) => meter.end(input),
          read: (input) => meter.read(input),
        };
        return measurements;
      },
      createClient: (_meter, authority) => {
        if (this.relay) return new WorkbenchManagedClient(this.relay, base.limits.max_wav_bytes);
        this.relay = new VoiceManagedRelay(this.privateBinding, authority, "synthetic-backend");
        return new WorkbenchManagedClient(this.relay, base.limits.max_wav_bytes);
      },
    };
  }
  async [Symbol.asyncDispose]() {
    const owned = children().filter((pid) => !this.originalChildren.includes(pid));
    this.relay?.close();
    try {
      for (const pid of owned) await this.gone(pid);
    } finally {
      await this.http[Symbol.asyncDispose]();
    }
  }
}
function parseBinding(root: string) {
  const boot = validateContract(
    Type.Object(
      {
        socket_path: Type.String(),
        pid: Type.Integer({ minimum: 1 }),
        gate_build: Type.String(),
        python: Type.String(),
      },
      closed
    ),
    json(join(root, "managed.json")),
    "Private managed fixture bootstrap"
  );
  const pin = (path: string) => ({ path, sha256: nativeFileSha256(path) });
  const python = realpathSync(boot.python);
  return validateContract(
    VoicePrivateBindingSchema,
    {
      socket_path: boot.socket_path,
      checker_socket_path: join(root, "check.sock"),
      python: pin(python),
      helper_sha256: nativeFileSha256(voicePeerHelperPath),
      worker: {
        worker_id: "synthetic-worker",
        process: {
          pid: boot.pid,
          boot_id: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
          start_ticks: parseLinuxProcessStat(readFileSync(`/proc/${boot.pid}/stat`, "utf8"))
            .start_ticks,
          executable: pin(readlinkSync(`/proc/${boot.pid}/exe`)),
          cwd: readlinkSync(`/proc/${boot.pid}/cwd`),
        },
        gate_build: pin(boot.gate_build),
        state_file: join(root, "gate.json"),
        grant_file: join(root, "grant.json"),
        max_age_ms: 10000,
      },
      transfer_counter_file: join(root, "{operation_record_id}.bytes"),
      refresh_ms: 100,
    },
    "Pinned actual CPU fixture binding"
  );
}
