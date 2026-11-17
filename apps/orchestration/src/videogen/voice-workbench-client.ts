import type { Static } from "typebox";
import { validateContract } from "../contracts.js";
import {
  WorkbenchReplySchema,
  type WorkbenchCommand,
  type WorkbenchVersionRef,
} from "./voice-workbench-contracts.js";
import { VoiceStudioTransport } from "./voice-studio-transport.js";
import { VoiceManagedRelay } from "./voice-managed-relay.js";
export interface WorkbenchClient {
  readonly assurance: "trusted_local_api" | "managed_custody";
  command(
    command: WorkbenchCommand,
    signal: AbortSignal
  ): Promise<Static<typeof WorkbenchReplySchema>>;
  audio(pin: WorkbenchVersionRef, signal: AbortSignal): Promise<Buffer>;
}
export class WorkbenchHttpClient implements WorkbenchClient {
  readonly assurance = "trusted_local_api";
  constructor(readonly transport: VoiceStudioTransport) {}
  async command(command: WorkbenchCommand, signal: AbortSignal) {
    let route: string,
      method: "GET" | "POST" = "GET",
      body: unknown;
    switch (command.kind) {
      case "capabilities":
        route = "/api/workbench/capabilities";
        break;
      case "submit":
        route = "/api/workbench/jobs";
        method = "POST";
        body = command;
        break;
      case "reconcile_job":
        route = `/api/workbench/jobs/by-request/${command.request_id}`;
        break;
      case "job":
        route = `/api/workbench/jobs/${command.job_id}`;
        break;
      case "cancel_job":
        route = `/api/workbench/jobs/${command.job_id}/cancel`;
        method = "POST";
        body = { schema_version: 1 };
        break;
      case "asset":
        route = `/api/workbench/assets/${command.asset_id}/versions/${command.version}`;
        break;
      default:
        throw new Error("Workbench binary audio requires exact pin");
    }
    const reply = validateContract(
      WorkbenchReplySchema,
      await this.transport.json(method, route, signal, body),
      "Workbench HTTP reply"
    );
    if (reply.kind === "error") throw new Error("Workbench command refused");
    return reply;
  }
  audio(pin: WorkbenchVersionRef, signal: AbortSignal) {
    return this.transport.wav(
      `/api/workbench/assets/${pin.id}/versions/${pin.version}/export.wav`,
      signal
    );
  }
}
export class WorkbenchManagedClient implements WorkbenchClient {
  readonly assurance = "managed_custody";
  constructor(
    readonly relay: VoiceManagedRelay,
    readonly max_wav_bytes: number
  ) {
    // The existing private frame is 16 MiB including base64 and metadata. The adapter
    // additionally enforces the actual serialized response bound; no 256-MiB fiction.
    if (!Number.isSafeInteger(max_wav_bytes) || max_wav_bytes < 1 || max_wav_bytes > 12_000_000)
      throw new Error("Workbench managed frame allowance");
  }
  async command(command: WorkbenchCommand, signal: AbortSignal) {
    signal.throwIfAborted();
    const reply = await this.relay.workbench(command);
    signal.throwIfAborted();
    if (reply.kind === "error") throw new Error("Workbench managed command refused");
    return reply;
  }
  async audio(pin: WorkbenchVersionRef, signal: AbortSignal) {
    const r = await this.command(
      {
        schema_version: 1,
        kind: "audio",
        asset_id: pin.id,
        version: pin.version,
        purpose: "export",
      },
      signal
    );
    if (
      r.kind !== "audio" ||
      r.asset.version.id !== pin.id ||
      r.asset.version.version !== pin.version ||
      r.asset.version.sha256 !== pin.sha256 ||
      r.wav_base64.length > 4 * Math.ceil(this.max_wav_bytes / 3)
    )
      throw new Error("Workbench managed exact audio mismatch");
    const bytes = Buffer.from(r.wav_base64, "base64");
    if (bytes.length > this.max_wav_bytes || bytes.toString("base64") !== r.wav_base64)
      throw new Error("Workbench managed audio representation");
    return bytes;
  }
}
