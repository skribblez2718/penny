import { spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Type } from "typebox";
import { validateContract } from "../../dist/contracts.js";
import {
  WorkbenchAssetSchema,
  WorkbenchJobSchema,
  WorkbenchRequestSchema,
  WorkbenchPlanSchema,
} from "../../dist/videogen/voice-workbench-contracts.js";
import { MediaDecodePolicyV1Schema } from "../../dist/videogen/media-contracts.js";
import { VoiceStudioLimitsV1Schema } from "../../dist/videogen/voice-studio-contracts.js";
import {
  validateVoiceStudioTransport,
  VoiceStudioTransport,
} from "../../dist/videogen/voice-studio-transport.js";
import { WorkbenchHttpClient } from "../../dist/videogen/voice-workbench-client.js";
import type { WorkbenchFixtureBinding } from "./voice-workbench-fixture.js";
import { required } from "./videogen-media-fixtures.js";

const closed = { additionalProperties: false };
const ConfigSchema = Type.Object(
  {
    executable: Type.String({ minLength: 1 }),
    args: Type.Array(Type.String()),
    cwd: Type.String({ minLength: 1 }),
    env: Type.Record(Type.String(), Type.String()),
    startup_ms: Type.Integer({ minimum: 1 }),
    cleanup_ms: Type.Integer({ minimum: 1 }),
    poll_ms: Type.Integer({ minimum: 1 }),
  },
  closed
);
const BootSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    origin: Type.String(),
    token: Type.String(),
    request: WorkbenchRequestSchema,
    pins: Type.Array(WorkbenchAssetSchema),
    limits: VoiceStudioLimitsV1Schema,
    media_policy: MediaDecodePolicyV1Schema,
    delivery_parameter: WorkbenchPlanSchema.properties.delivery_parameter,
    expected_wavs: Type.Array(
      Type.Object({ unit_id: Type.String(), wav_base64: Type.String() }, closed)
    ),
  },
  closed
);
const ReceiptSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    submissions: Type.Array(WorkbenchRequestSchema),
    lookups: Type.Array(Type.String()),
    cancellations: Type.Array(Type.String()),
    executions: Type.Array(
      Type.Object({ job_id: Type.String(), request_id: Type.String() }, closed)
    ),
    faults: Type.Array(Type.String()),
    jobs: Type.Array(WorkbenchJobSchema),
  },
  closed
);
function json(path: string): unknown {
  const bytes = readFileSync(path);
  if (bytes.length > 2_000_000) throw new Error("HTTP fixture JSON allowance");
  return JSON.parse(bytes.toString("utf8"));
}

/** Optional cross-repository CPU fixture protocol, not a deployment launcher.
 * PENNY_WORKBENCH_HTTP_FIXTURE names private JSON matching ConfigSchema. Its explicit executable
 * receives one appended fresh private root. It must serve only owned loopback fake-CPU work,
 * atomically publish fixture.json/receipt.json, and read control.json for the declared wire faults.
 * No downstream imports, layout, service discovery, activation or credential defaults live here. */
export class WorkbenchHttpFixture implements AsyncDisposable {
  private ready = false;
  private constructor(
    readonly root: string,
    private readonly child: ChildProcess,
    private readonly config: ReturnType<typeof parseConfig>
  ) {}

  static async start(path: string) {
    const config = parseConfig(path);
    const root = mkdtempSync(join(tmpdir(), "penny-workbench-http-"));
    chmodSync(root, 0o700);
    for (const dir of ["home", "cache", "config", "tmp"])
      mkdirSync(join(root, dir), { mode: 0o700 });
    const log = openSync(join(root, "server.log"), "wx", 0o600);
    let fixture: WorkbenchHttpFixture | undefined;
    try {
      const child = spawn(config.executable, [...config.args, root], {
        cwd: config.cwd,
        shell: false,
        detached: true,
        stdio: ["ignore", log, log],
        env: {
          PATH: process.env.PATH,
          ...config.env,
          HOME: join(root, "home"),
          XDG_CACHE_HOME: join(root, "cache"),
          XDG_CONFIG_HOME: join(root, "config"),
          TMPDIR: join(root, "tmp"),
          PYTHONDONTWRITEBYTECODE: "1",
          CUDA_VISIBLE_DEVICES: "",
          HF_HUB_OFFLINE: "1",
          TRANSFORMERS_OFFLINE: "1",
        },
      });
      let spawnError: Error | undefined;
      child.on("error", (error) => {
        spawnError = error;
      });
      fixture = new WorkbenchHttpFixture(root, child, config);
      const stop = AbortSignal.timeout(config.startup_ms);
      while (!existsSync(join(root, "fixture.json"))) {
        if (spawnError || child.exitCode !== null || child.signalCode !== null)
          throw new Error("HTTP fixture startup failed");
        await pause(config.poll_ms, undefined, { signal: stop });
      }
      const boot = fixture.boot();
      // Readiness must use the actual HTTP client, not merely the process/handshake file.
      const client = new WorkbenchHttpClient(
        new VoiceStudioTransport(
          { mode: "isolated_loopback", origin: boot.origin },
          boot.limits,
          undefined,
          undefined,
          { token: boot.token }
        )
      );
      while (true) {
        stop.throwIfAborted();
        try {
          const caps = await client.command({ schema_version: 1, kind: "capabilities" }, stop);
          if (caps.kind !== "capabilities" || caps.execution !== "test_fixture")
            throw new Error("Not a CPU fixture");
          break;
        } catch {
          await pause(config.poll_ms, undefined, { signal: stop });
        }
      }
      fixture.ready = true;
      return fixture;
    } catch (error) {
      if (fixture) await fixture[Symbol.asyncDispose]();
      else rmSync(root, { recursive: true, force: true });
      throw error;
    } finally {
      closeSync(log);
    }
  }
  get timings() {
    return {
      startup_ms: this.config.startup_ms,
      cleanup_ms: this.config.cleanup_ms,
      poll_ms: this.config.poll_ms,
    };
  }
  boot() {
    const boot = validateContract(
      BootSchema,
      json(join(this.root, "fixture.json")),
      "HTTP fixture bootstrap"
    );
    validateVoiceStudioTransport({ mode: "isolated_loopback", origin: boot.origin });
    return boot;
  }
  async observeTerminal(jobId: string) {
    const b = this.boot();
    const client = new WorkbenchHttpClient(
      new VoiceStudioTransport(
        { mode: "isolated_loopback", origin: b.origin },
        b.limits,
        undefined,
        undefined,
        { token: b.token }
      )
    );
    const signal = AbortSignal.timeout(this.config.startup_ms);
    while (true) {
      signal.throwIfAborted();
      const job = await client.command({ schema_version: 1, kind: "job", job_id: jobId }, signal);
      if (job.kind !== "job") throw new Error("Exact HTTP job observation required");
      if (job.drain === "drained") return job;
      await pause(this.config.poll_ms, undefined, { signal });
    }
  }
  receipt() {
    return validateContract(
      ReceiptSchema,
      json(join(this.root, "receipt.json")),
      "HTTP fixture receipt"
    );
  }
  control(mode: "ok" | "lost" | "digest" | "schema" | "take-alias") {
    const path = join(this.root, "control.json");
    writeFileSync(`${path}.new`, JSON.stringify({ mode }), { mode: 0o600 });
    renameSync(`${path}.new`, path);
  }
  async binding(
    onReply?: (kind: string, state: string | undefined) => void
  ): Promise<WorkbenchFixtureBinding> {
    const b = this.boot();
    const transport = { mode: "isolated_loopback" as const, origin: b.origin };
    const caps = await new WorkbenchHttpClient(
      new VoiceStudioTransport(transport, b.limits, undefined, undefined, { token: b.token })
    ).command(
      { schema_version: 1, kind: "capabilities" },
      AbortSignal.timeout(this.config.startup_ms)
    );
    if (caps.kind !== "capabilities" || caps.execution !== "test_fixture")
      throw new Error("CPU fixture required");
    const capability = required(
      caps.families
        .flatMap((f) => f.operations)
        .find(
          (c) =>
            c.backend.route_id === b.request.backend.route_id && c.operation === b.request.operation
        )
    );
    return {
      request: b.request,
      capability,
      pins: b.pins,
      limits: b.limits,
      media_policy: b.media_policy,
      delivery_parameter: b.delivery_parameter,
      transport,
      createClient(meter) {
        const client = new WorkbenchHttpClient(
          new VoiceStudioTransport(transport, b.limits, undefined, meter, { token: b.token })
        );
        return {
          assurance: client.assurance,
          async command(command, signal) {
            const reply = await client.command(command, signal);
            onReply?.(command.kind, reply.kind === "job" ? reply.state : undefined);
            return reply;
          },
          audio: (pin, signal) => client.audio(pin, signal),
        };
      },
    };
  }
  async [Symbol.asyncDispose]() {
    const pid = this.child.pid;
    if (pid !== undefined) {
      const gone = () => {
        try {
          process.kill(-pid, 0);
          return false;
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ESRCH") return true;
          throw error;
        }
      };
      if (!gone()) process.kill(-pid, "SIGTERM");
      const stop = AbortSignal.timeout(this.config.cleanup_ms);
      try {
        while (!gone()) await pause(this.config.poll_ms, undefined, { signal: stop });
      } catch {
        if (!gone()) process.kill(-pid, "SIGKILL");
        const killed = AbortSignal.timeout(this.config.cleanup_ms);
        while (!gone()) await pause(this.config.poll_ms, undefined, { signal: killed });
      }
    }
    if (this.ready) {
      validateContract(
        Type.Object(
          {
            schema_version: Type.Literal(1),
            work_pending: Type.Literal(false),
            scratch_entries: Type.Literal(0),
            live_child_groups: Type.Literal(0),
          },
          closed
        ),
        json(join(this.root, "shutdown.json")),
        "HTTP fixture clean shutdown"
      );
    }
    // Failed shutdown proof must retain the owned root, after safe process shutdown above.
    rmSync(this.root, { recursive: true, force: true });
    if (existsSync(this.root)) throw new Error("HTTP fixture cleanup incomplete");
    if (this.ready)
      console.info(
        "HTTP fixture cleanup: observed empty child groups/scratch; owned server group gone; private root removed"
      );
  }
}
function parseConfig(path: string) {
  const config = validateContract(ConfigSchema, json(path), "Private HTTP fixture config");
  if (!isAbsolute(config.executable) || !isAbsolute(config.cwd))
    throw new Error("Explicit absolute fixture executable/cwd required");
  return config;
}
