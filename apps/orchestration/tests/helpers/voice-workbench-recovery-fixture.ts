import { chmodSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Type } from "typebox";
import { canonicalJson, sha256 } from "../../dist/canonical-json.js";
import { validateContract } from "../../dist/contracts.js";
import {
  nativeFileSha256,
  observeNativeProcess,
  parseLinuxProcessStat,
} from "../../dist/host-operations/native-process.js";
import {
  VoicePrivateClient,
  VoicePrivateCommandSchema,
  voicePeerHelperPath,
  type VoicePrivateBinding,
} from "../../dist/videogen/voice-private-client.js";
import {
  VoicePrivateRecoveryCommandSchema,
  type WorkbenchRecoveryCredential,
} from "../../dist/videogen/voice-workbench-recovery-wire.js";
import { type WorkbenchRecoveryCredentialStore } from "../../dist/videogen/voice-workbench-recovery.js";
import {
  type WorkbenchAsset,
  type WorkbenchVersionRef,
} from "../../dist/videogen/voice-workbench-contracts.js";

import { job as fixedJob, wav, secondWav } from "./voice-workbench-fixture.js";
import type {
  WorkbenchJob,
  WorkbenchRequest,
} from "../../dist/videogen/voice-workbench-contracts.js";

const envelope = Type.Object(
  {
    schema_version: Type.Literal(1),
    process_epoch: Type.String(),
    challenge: Type.String(),
    seq: Type.Integer(),
    command: Type.Union([VoicePrivateCommandSchema, VoicePrivateRecoveryCommandSchema]),
  },
  { additionalProperties: false }
);
const key = (pin: WorkbenchVersionRef) => canonicalJson(pin);
function children(): number[] {
  return readFileSync(`/proc/${process.pid}/task/${process.pid}/children`, "utf8")
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map(Number);
}
/** Development protocol double with real SO_PEERCRED/native pin/client framing.
 * Models possession/custody semantics only: NOT the downstream store, owner or native join. */
export class RecoveryPeerFixture implements AsyncDisposable {
  readonly root = mkdtempSync(join(tmpdir(), "penny-recovery-peer-"));
  readonly originalChildren = children();
  readonly binding: VoicePrivateBinding;
  readonly server: Server;
  readonly sockets = new Set<Socket>();
  readonly clients: VoicePrivateClient[] = [];
  readonly commands: { kind: string; operation_id?: string }[] = [];
  readonly rows = new Map<string, { asset: WorkbenchAsset; wav: Buffer; lease: number }>();
  readonly grants = new Map<string, { token: string; members: WorkbenchVersionRef[] }>();
  readonly operations = new Map<string, { lease: number; selected: string }>();
  readonly pins: WorkbenchVersionRef[] = [];
  dropRecoveryReply = false;
  dropIssuanceReply = false;
  corruptAudio = false;
  corruptMembers = false;
  fault = false;
  #nextLease = 0;
  generation = false;
  generatedJob: WorkbenchJob | undefined;
  executions = 0;
  private constructor(python: string) {
    chmodSync(this.root, 0o700);
    const executable = readlinkSync(`/proc/${process.pid}/exe`);
    const processPin = {
      pid: process.pid,
      boot_id: readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim(),
      start_ticks: parseLinuxProcessStat(readFileSync(`/proc/${process.pid}/stat`, "utf8"))
        .start_ticks,
      executable: { path: executable, sha256: nativeFileSha256(executable) },
      cwd: readlinkSync(`/proc/${process.pid}/cwd`),
    };
    const interpreter = realpathSync(python);
    this.binding = {
      socket_path: join(this.root, "owner.sock"),
      checker_socket_path: join(this.root, "unused.sock"),
      python: { path: interpreter, sha256: nativeFileSha256(interpreter) },
      helper_sha256: nativeFileSha256(voicePeerHelperPath),
      worker: {
        worker_id: "synthetic-worker",
        process: processPin,
        gate_build: processPin.executable,
        state_file: join(this.root, "unused-state"),
        grant_file: join(this.root, "unused-grant"),
        max_age_ms: 10000,
      },
      transfer_counter_file: join(this.root, "{operation_record_id}.bytes"),
      refresh_ms: 100,
    };
    for (const [i, kind] of (["reference", "voice", "take", "edit", "audio"] as const).entries()) {
      const wav = Buffer.alloc(48);
      wav.write("RIFF", 0);
      wav.writeUInt32LE(40, 4);
      wav.write("WAVEfmt ", 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(24000, 24);
      wav.writeUInt32LE(48000, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write("data", 36);
      wav.writeUInt32LE(4, 40);
      wav.writeInt16LE(i, 44);
      const pin = { kind, id: `member-${i}`, version: 1, sha256: sha256(wav) };
      this.pins.push(pin);
      this.rows.set(key(pin), {
        lease: 1,
        wav,
        asset: {
          schema_version: 1,
          kind: "asset",
          version: pin,
          state: "temporary",
          retention: { mode: "temporary", policy_id: null, disclosure: "Synthetic temporary PCM" },
          audio: {
            sha256: pin.sha256,
            byte_length: wav.length,
            media_type: "audio/wav",
            codec: "pcm_s16le",
            sample_rate_hz: 24000,
            channels: 1,
            frame_count: 2,
            duration_seconds: 2 / 24000,
            completeness: "complete",
          },
          recipe: {
            schema_version: 1,
            kind: i === 0 ? "upload" : "selected",
            transcript: i === 0 ? "Synthetic reference" : null,
            result: null,
            caller: null,
            source: this.pins[i - 1] ?? null,
          },
          saved_take: null,
          audition_url: "/synthetic/audition.wav",
          export_url: "/synthetic/export.wav",
        },
      });
    }
    this.server = createServer((socket) => {
      this.sockets.add(socket);
      socket.once("close", () => this.sockets.delete(socket));
      socket.on("error", () => undefined);
      const challenge = randomBytes(32).toString("hex");
      const epoch = observeNativeProcess(processPin, nativeFileSha256).process_epoch;
      socket.write(
        canonicalJson({
          schema_version: 1,
          kind: "hello",
          process_epoch: epoch,
          challenge,
          ...processPin,
          cwd: undefined,
          backend_binding_id: "synthetic-backend",
          lease_idle_ms: 10000,
        }) + "\n"
      );
      let lease = 0,
        seq = 0,
        buffer = "";
      socket.on("data", (bytes: Buffer) => {
        buffer += bytes.toString("utf8");
        let end: number;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          const request = validateContract(envelope, JSON.parse(frame), "fixture private frame");
          if (
            request.seq !== ++seq ||
            request.challenge !== challenge ||
            request.process_epoch !== epoch
          ) {
            socket.destroy();
            return;
          }
          const command = request.command;
          if (command.op === "acquire") {
            lease = ++this.#nextLease;
            socket.write(
              canonicalJson({ schema_version: 1, kind: "ack", seq, op: "acquire" }) + "\n"
            );
          } else if (command.op === "bind_capacity" || command.op === "renew") {
            socket.write(
              canonicalJson({ schema_version: 1, kind: "ack", seq, op: command.op }) + "\n"
            );
          } else if (command.op === "snapshot") {
            socket.write(
              canonicalJson({
                schema_version: 1,
                kind: "observation",
                seq,
                observation: {
                  schema_version: 1,
                  process_epoch: epoch,
                  service_build_sha256: sha256("protocol-double"),
                  model_sha256: sha256("no-model"),
                  engine: "protocol-double",
                  observed_at_ms: Date.now(),
                  models_loaded: false,
                  model_identity_verified: false,
                  gpu_uuids: [],
                  jobs: [],
                  admission: {
                    mode: "host_exclusive",
                    backend_binding_id: "synthetic-backend",
                    active_job_ids: [],
                    active_unmanaged_calls: 0,
                  },
                },
              }) + "\n"
            );
          } else if (command.op === "release") {
            lease = 0;
            socket.end(
              canonicalJson({ schema_version: 1, kind: "ack", seq, op: "release" }) + "\n"
            );
          } else if (command.op === "workbench") {
            const c = command.request.command;
            // No raw command/response capture: credentials must not enter fixture logs/artifacts.
            this.commands.push({
              kind: c.kind,
              ...("operation_id" in c ? { operation_id: c.operation_id } : {}),
            });
            const denied = {
              schema_version: 1,
              kind: "error",
              error: { code: "denied", correlation_id: "fixture-denied" },
            };
            let value: unknown = denied;
            const selected = "selected" in c ? c.selected : undefined;
            const row = selected && this.rows.get(key(selected));
            if (lease && !this.fault) {
              if (this.generation && c.kind === "capabilities") {
                value = this.capabilities;
              } else if (this.generation && c.kind === "submit") {
                this.executions++;
                this.generatedJob = this.generate(c.request, lease);
                value = this.generatedJob;
              } else if (this.generation && c.kind === "reconcile_job") {
                value = { schema_version: 1, kind: "job_lookup", job: this.generatedJob ?? null };
              } else if (this.generation && c.kind === "job") {
                value = this.generatedJob ?? denied;
              } else if (c.kind === "save_recoverable" && row?.lease === lease) {
                const index = this.pins.findIndex((p) => key(p) === key(c.selected));
                // Fixed forward graph in this double; the final member is unrelated.
                const members = index < 0 ? [c.selected] : this.pins.slice(0, index + 1);
                for (const root of c.roots)
                  if (!members.some((p) => key(p) === key(root))) members.push(root);
                if (members.every((p) => this.rows.get(key(p))?.lease === lease)) {
                  for (const [grantKey, grant] of this.grants)
                    if (grant.members.some((p) => members.some((m) => key(m) === key(p))))
                      this.grants.delete(grantKey);
                  const token = randomBytes(32).toString("hex");
                  for (const p of members) {
                    const r = this.rows.get(key(p));
                    if (!r) throw new Error("fixture graph missing");
                    r.asset.state = "saved";
                    r.asset.retention = {
                      mode: "explicit_save",
                      receipt_id: `saved-${p.id}`,
                      policy_id: "fixture-save",
                    };
                  }
                  this.grants.set(key(c.selected), { token, members: structuredClone(members) });
                  value = {
                    schema_version: 1,
                    kind: "saved_recovery",
                    asset: row.asset,
                    members: this.corruptMembers ? [] : members,
                    recovery_token: token,
                  };
                  if (this.dropIssuanceReply) {
                    this.dropIssuanceReply = false;
                    socket.destroy();
                    return;
                  }
                }
              } else if (c.kind === "recover_saved") {
                const grant = this.grants.get(key(c.selected));
                const previous = this.operations.get(c.operation_id);
                if (
                  grant?.token === c.recovery_token &&
                  row &&
                  (!previous || (previous.lease === lease && previous.selected === key(c.selected)))
                ) {
                  if (!previous && row.lease !== lease) {
                    for (const p of grant.members) {
                      const r = this.rows.get(key(p));
                      if (!r) throw new Error("fixture graph missing");
                      r.lease = lease;
                    }
                    this.operations.set(c.operation_id, { lease, selected: key(c.selected) });
                  }
                  value = row.asset;
                  if (this.dropRecoveryReply) {
                    this.dropRecoveryReply = false;
                    socket.destroy();
                    return;
                  }
                }
              } else if (c.kind === "audio" || c.kind === "asset") {
                const found = [...this.rows.values()].find(
                  (r) =>
                    r.asset.version.id === c.asset_id &&
                    r.asset.version.version === c.version &&
                    r.lease === lease
                );
                if (found)
                  value =
                    c.kind === "asset"
                      ? found.asset
                      : {
                          schema_version: 1,
                          kind: "audio",
                          asset: found.asset,
                          wav_base64: (this.corruptAudio
                            ? Buffer.from("corrupt")
                            : found.wav
                          ).toString("base64"),
                        };
              }
            }
            socket.write(
              canonicalJson({ schema_version: 1, kind: "workbench", seq, value }) + "\n"
            );
          } else
            socket.write(
              canonicalJson({ schema_version: 1, kind: "error", seq, code: "not_owner" }) + "\n"
            );
        }
      });
    });
  }
  capabilities: unknown;
  private generate(request: WorkbenchRequest, lease: number): WorkbenchJob {
    const job = fixedJob(request);
    for (const [i, take] of (job.result?.takes ?? []).entries()) {
      take.assurance = "managed_custody";
      take.custody_evidence = [sha256("fixed managed protocol double")];
      take.identity = request.default_identity;
      take.dependencies = [];
      const data = i === 0 ? wav : secondWav;
      this.rows.set(key(take.take), {
        lease,
        wav: data,
        asset: {
          schema_version: 1,
          kind: "asset",
          version: take.take,
          state: "temporary",
          retention: take.retention,
          audio: take.audio,
          saved_take: take,
          recipe: {
            schema_version: 1,
            kind: "selected",
            transcript: null,
            result: job.result,
            caller: request.units[i] ?? null,
            source: null,
          },
          audition_url: "/synthetic/audition.wav",
          export_url: "/synthetic/export.wav",
        },
      });
    }
    return job;
  }
  static async start(python: string) {
    const f = new RecoveryPeerFixture(python);
    f.server.listen(f.binding.socket_path);
    await once(f.server, "listening");
    chmodSync(f.binding.socket_path, 0o600);
    return f;
  }
  async connect(acquire = true) {
    const c = await VoicePrivateClient.connect(this.binding, "synthetic-backend");
    this.clients.push(c);
    if (acquire)
      await c.command({
        op: "acquire",
        owner_id: "same-label",
        backend_binding_id: "synthetic-backend",
      });
    return c;
  }
  async [Symbol.asyncDispose]() {
    const exited = this.clients.map((c) =>
      c.peer.child.exitCode === null && c.peer.child.signalCode === null
        ? once(c.peer.child, "exit")
        : Promise.resolve()
    );
    for (const c of this.clients) c.close();
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve, reject) =>
      this.server.close((error) => (error ? reject(error) : resolve()))
    );
    await Promise.all(exited);
    // Also await the actual relay's owned peer/checker helpers, not only direct clients.
    const cleanup = AbortSignal.timeout(10000);
    while (children().some((pid) => !this.originalChildren.includes(pid)))
      await pause(10, undefined, { signal: cleanup });
    rmSync(this.root, { recursive: true, force: true });
  }
}
/** Test-only caller storage. Production chooses its own confidential atomic durable store. */
export class RecoveryMemoryStore implements WorkbenchRecoveryCredentialStore {
  readonly records = new Map<string, unknown>();
  writes = 0;
  async load(backend: string, selected: WorkbenchVersionRef): Promise<unknown> {
    return structuredClone(this.records.get(backend + key(selected)));
  }
  async replace(record: WorkbenchRecoveryCredential): Promise<void> {
    this.writes++;
    this.records.set(record.backend_binding_id + key(record.selected), structuredClone(record));
  }
}
