import { AsyncLocalStorage } from "node:async_hooks";
import { Type } from "typebox";
import { canonicalJson, sha256 } from "../canonical-json.js";
import { validateContract } from "../contracts.js";
import {
  validateHostOperationDeclaration,
  type HostOperationAdapterV1,
  type HostOperationExecutionContextV1,
  type HostOperationDispositionV1,
} from "../host-operations/contracts.js";
import {
  isCanonicalHostOperationExecutionContextV1,
  HostOperationSimulatedCrashError,
} from "../host-operations/owner.js";
import { createVoiceStudioDeclaration, voiceStudioFailure } from "./voice-studio-adapter.js";
import { WorkbenchAuthority } from "./voice-workbench-authority.js";
import {
  WorkbenchAssetSchema,
  WorkbenchCapabilitiesSchema,
  WorkbenchJobSchema,
  WorkbenchLookupSchema,
  WorkbenchRawSchema,
  WORKBENCH_ADAPTER_ID,
  WORKBENCH_REQUEST,
  WORKBENCH_RESULT,
  type WorkbenchJob,
  type WorkbenchTake,
  type WorkbenchRequest,
} from "./voice-workbench-contracts.js";
import { VOICE_STUDIO_WAV } from "./voice-studio-contracts.js";
import { validateWorkbenchResult, validateWorkbenchTake } from "./voice-workbench-validation.js";
import { inspectCanonicalPcmWav } from "./media-decode.js";
import { parseVoiceStoredJson } from "./voice-json.js";
import { WorkbenchManagedClient, type WorkbenchClient } from "./voice-workbench-client.js";

const complete: HostOperationDispositionV1 = {
  outcome: "completed",
  remote_disposition: "proven_terminal",
  lease_disposition: "released",
  retryable: false,
  reason_code: null,
};
const Cache = Type.Object(
  {
    raw: WorkbenchRawSchema,
    wavs: Type.Array(Type.String({ maxLength: 357913944 }), { minItems: 1, maxItems: 1000 }),
  },
  { additionalProperties: false }
);
const Correlation = Type.Object(
  {
    request_id: Type.String(),
    job_id: Type.String(),
    request_sha256: Type.String(),
    assurance: Type.Union([Type.Literal("trusted_local_api"), Type.Literal("managed_custody")]),
  },
  { additionalProperties: false }
);
export function createWorkbenchDeclaration(p: Parameters<typeof createVoiceStudioDeclaration>[0]) {
  return validateHostOperationDeclaration({
    ...createVoiceStudioDeclaration(p),
    adapter_id: WORKBENCH_ADAPTER_ID,
    request: WORKBENCH_REQUEST,
    result: WORKBENCH_RESULT,
    max_output_artifacts: 1002,
  });
}
export function workbenchWireRequest(
  request: WorkbenchRequest,
  operation_id: string
): WorkbenchRequest {
  // The immutable owner request already contains this logical operation ID before submission.
  // The caller's plan ID is retained in that input; backend correlation uses the original effect ID.
  return { ...request, request_id: operation_id };
}
const terminal = (j: WorkbenchJob) =>
  ["completed", "partial", "failed", "cancelled"].includes(j.state);
async function pause(signal: AbortSignal, ms: number) {
  signal.throwIfAborted();
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
  signal.throwIfAborted();
}
/** Registered consumer only. No second journal, scheduler, engine or automatic compute replay. */
export class WorkbenchAdapter implements HostOperationAdapterV1 {
  readonly adapter_id = WORKBENCH_ADAPTER_ID;
  constructor(
    readonly authority: WorkbenchAuthority,
    readonly client: WorkbenchClient
  ) {
    if (
      client.assurance !== authority.profile.assurance ||
      (client.assurance === "managed_custody" && !(client instanceof WorkbenchManagedClient))
    )
      throw new Error("Workbench assurance mismatch");
  }
  inspectRequest(input: Parameters<HostOperationAdapterV1["inspectRequest"]>[0]) {
    const r = this.authority.parseRequest(input.request_bytes);
    this.authority.validateRequest(r, input.directive);
    const d = input.declaration;
    if (
      d.adapter_id !== this.adapter_id ||
      canonicalJson(d.result) !== canonicalJson(WORKBENCH_RESULT) ||
      d.operation_inactivity_ms !== r.policy_refs.inactivity_policy_ref.active_inactivity_ms ||
      d.lease_profile.queue_inactivity_ms !== r.policy_refs.queue_policy_ref.max_wait_ms ||
      this.authority.profile.limits.silence_ms !==
        r.policy_refs.inactivity_policy_ref.transport_silence_ms
    )
      throw new Error("Workbench declaration/policy drift");
    return {
      schema_version: 1 as const,
      operation_kind: "voice_job",
      adapter_id: this.adapter_id,
      backend_binding_id: this.authority.profile.backend_binding_id,
      backend_key_sha256: this.authority.backend_key_sha256,
    };
  }
  async prepare(ctx: HostOperationExecutionContextV1) {
    // Fetched recovery validates the exact owner cache below; it opens no new
    // remote window and must not reacquire a private lease or reuse an old relay.
    if (this.client instanceof WorkbenchManagedClient && ctx.journal.lifecycle !== "fetched") {
      const r = this.authority.parseRequest(ctx.request_bytes),
        { plan } = this.authority.validateRequest(r, ctx.directive);
      await this.client.relay.prepare(
        ctx,
        () => {
          this.authority.validateRequest(r, ctx.directive);
          this.authority.held(ctx.journal);
        },
        undefined,
        {
          request: workbenchWireRequest(plan.request, r.operation_id),
          pins: this.authority.profile.pins.map((a) => a.version),
        }
      );
    }
  }
  async run(ctx: HostOperationExecutionContextV1) {
    if (!isCanonicalHostOperationExecutionContextV1(ctx))
      throw new Error("Workbench real owner context required");
    const a = this.authority,
      client = this.client,
      r = a.parseRequest(ctx.request_bytes),
      { plan, policy, prepared } = a.validateRequest(r, ctx.directive);
    const wire = workbenchWireRequest(plan.request, r.operation_id);
    const accepted = { ...prepared, request: wire };
    let remote: "proven_not_accepted" | "proven_terminal" | "may_continue" =
      ctx.journal.lifecycle === "lease_acquired" ? "proven_not_accepted" : "may_continue";
    let jobId: string | undefined;
    const active = () => {
      ctx.signal.throwIfAborted();
      a.validateRequest(r, ctx.directive);
      a.held(ctx.journal);
    };
    const checkJob = (input: unknown) => {
      const j = validateContract(WorkbenchJobSchema, input, "Workbench exact job");
      if (
        j.request_id !== wire.request_id ||
        (jobId !== undefined && j.job_id !== jobId) ||
        canonicalJson(j.backend) !== canonicalJson(wire.backend) ||
        j.operation !== wire.operation ||
        (j.progress_completed !== null &&
          j.progress_total !== null &&
          j.progress_completed > j.progress_total)
      )
        throw new Error("Workbench original job drift");
      return j;
    };
    const observe = async (signal: AbortSignal, cleanup = false) => {
      if (!jobId) throw new Error("Workbench job not known");
      if (!cleanup) a.held(ctx.journal);
      return checkJob(
        await client.command({ schema_version: 1, kind: "job", job_id: jobId }, signal)
      );
    };
    let cancellation:
      | Promise<{ remote_disposition: "proven_terminal" | "may_continue"; reason_code: string }>
      | undefined;
    const cancel = (signal: AbortSignal) =>
      (cancellation ??= (async () => {
        try {
          if (!jobId) throw new Error("Workbench exact cancellation unavailable");
          // The owner enters capacity cleanup before invoking this exact-job callback.
          // requireHeld() forbids that phase; it must guard new work, not prevent stopping
          // already accepted work. Correlation and managed peer authority still apply.
          let j = checkJob(
            await client.command({ schema_version: 1, kind: "cancel_job", job_id: jobId }, signal)
          );
          for (
            let n = 0;
            n < a.profile.limits.cancel_observations && (!terminal(j) || j.drain !== "drained");
            n++
          ) {
            await pause(signal, a.profile.limits.poll_ms);
            j = await observe(signal, true);
          }
          if (terminal(j) && j.drain === "drained") {
            if (client instanceof WorkbenchManagedClient) await client.relay.drain();
            // Local HTTP producer drain is not independent physical exclusion. Cooperative
            // cancellation remains uncertain on this weaker branch.
            if (client instanceof WorkbenchManagedClient || j.state !== "cancelled")
              return {
                remote_disposition: "proven_terminal" as const,
                reason_code: "workbench_exact_terminal",
              };
          }
        } catch {
          /* An ack, lost lease or missing observation never means drained. */
        }
        return {
          remote_disposition: "may_continue" as const,
          reason_code: "workbench_cleanup_unproven",
        };
      })());
    const reconcile = async (signal: AbortSignal) => {
      a.held(ctx.journal);
      const lookup = validateContract(
        WorkbenchLookupSchema,
        await client.command(
          { schema_version: 1, kind: "reconcile_job", request_id: wire.request_id },
          signal
        ),
        "Workbench original request lookup"
      );
      return lookup.job === null ? null : checkJob(lookup.job);
    };
    try {
      a.held(ctx.journal);
      if (ctx.journal.remote_correlation_id !== null) {
        const c = parseVoiceStoredJson(
          Correlation,
          Buffer.from(ctx.journal.remote_correlation_id),
          a.bindings.limits
        );
        if (
          c.request_id !== wire.request_id ||
          c.request_sha256 !== ctx.directive.request_sha256 ||
          c.assurance !== client.assurance
        )
          throw new Error("Workbench retained correlation drift");
        jobId = c.job_id;
      }
      const cache = await ctx.readCachedResult();
      let raw: import("./voice-workbench-contracts.js").WorkbenchRaw, wavs: Buffer[];
      if (cache) {
        if (
          !jobId ||
          ctx.journal.lifecycle !== "fetched" ||
          cache.content_sha256 !== ctx.journal.fetched?.content_sha256
        )
          throw new Error("Workbench cache without original fetched proof");
        const cached = parseVoiceStoredJson(Cache, cache.bytes, {
          ...a.bindings.limits,
          max_json_bytes: ctx.declaration.max_output_bytes,
          max_text_bytes: ctx.declaration.max_output_bytes,
        });
        raw = cached.raw;
        wavs = cached.wavs.map((s) => {
          const b = Buffer.from(s, "base64");
          if (b.toString("base64") !== s) throw new Error("Workbench cache encoding");
          return b;
        });
        if (
          raw.operation_id !== r.operation_id ||
          raw.request_sha256 !== ctx.directive.request_sha256 ||
          raw.request_id !== wire.request_id ||
          raw.assurance !== client.assurance
        )
          throw new Error("Workbench original cache drift");
        checkJob(raw.job);
        remote = "proven_terminal";
      } else {
        if (["submitting", "fetched"].includes(ctx.journal.lifecycle))
          throw new Error("Workbench ambiguous journal cannot replay");
        if (client instanceof WorkbenchManagedClient && !jobId) {
          ctx.beginSubmission();
          client.relay.enter(ctx);
          remote = "may_continue";
        }
        const capabilities = validateContract(
          WorkbenchCapabilitiesSchema,
          await client.command({ schema_version: 1, kind: "capabilities" }, ctx.signal),
          "Workbench capabilities"
        );
        if (
          !capabilities.enabled ||
          !capabilities.families
            .flatMap((f) => f.operations)
            .some((c) => canonicalJson(c) === canonicalJson(a.profile.capability))
        )
          throw new Error("Workbench current capability drift");
        for (const pin of a.profile.pins) {
          active();
          const asset = validateContract(
            WorkbenchAssetSchema,
            await client.command(
              {
                schema_version: 1,
                kind: "asset",
                asset_id: pin.version.id,
                version: pin.version.version,
                purpose: "export",
              },
              ctx.signal
            ),
            "Workbench pinned asset"
          );
          if (
            canonicalJson(asset.version) !== canonicalJson(pin.version) ||
            asset.state !== "saved" ||
            canonicalJson(asset.audio) !== canonicalJson(pin.audio) ||
            canonicalJson(asset.saved_take) !== canonicalJson(pin.saved_take)
          )
            throw new Error("Workbench saved voice/sample pin drift");
          const bytes = await client.audio(pin.version, ctx.signal);
          inspectWorkbenchAudio(bytes, pin.audio, policy);
        }
        let j = await reconcile(ctx.signal);
        if (jobId && !j) throw new Error("Workbench original accepted job unavailable");
        if (!j) {
          if (jobId) throw new Error("Workbench never replace original job");
          if (!(client instanceof WorkbenchManagedClient)) {
            active();
            ctx.beginSubmission();
            remote = "may_continue";
          }
          // A lost/malformed success response is reconciled by ORIGINAL durable operation ID,
          // never by another POST. A missing lookup explicitly leaves acceptance unknown.
          try {
            j = checkJob(
              await client.command({ schema_version: 1, kind: "submit", request: wire }, ctx.signal)
            );
          } catch (error) {
            if (error instanceof HostOperationSimulatedCrashError) throw error;
            j = await reconcile(ctx.signal);
            if (!j) throw new Error("Workbench unresolved original acceptance");
          }
        }
        jobId = j.job_id;
        if (ctx.journal.lifecycle === "lease_acquired") {
          ctx.beginSubmission();
          remote = "may_continue";
        }
        if (ctx.journal.remote_correlation_id === null)
          ctx.recordRemoteAccepted(
            canonicalJson({
              request_id: wire.request_id,
              job_id: jobId,
              request_sha256: ctx.directive.request_sha256,
              assurance: client.assurance,
            })
          );
        ctx.registerRemoteCancellation(AsyncLocalStorage.bind(cancel));
        let completedUnits = 0,
          polls = 0;
        while (!terminal(j)) {
          active();
          if (j.progress_completed !== null && j.progress_completed > completedUnits) {
            ctx.reportActivity("workbench_productive_observation", j.progress_completed);
            completedUnits = j.progress_completed;
          }
          await pause(ctx.signal, a.profile.limits.poll_ms);
          j = await observe(ctx.signal);
          polls++;
        }
        if (
          !(client instanceof WorkbenchManagedClient) &&
          j.drain === "drained" &&
          j.state !== "cancelled"
        )
          remote = "proven_terminal";
        if (j.state !== "completed" || j.drain !== "drained" || !j.result)
          throw new Error("Workbench incomplete job");
        validateWorkbenchResult(
          accepted,
          j.result,
          jobId,
          client.assurance === "managed_custody" ? "managed_custody" : "trusted_local_observation"
        );
        const captures: WorkbenchTake[] = [...j.result.takes];
        for (const selected of plan.selected_takes) {
          const take = a.profile.pins.find(
            (p) => canonicalJson(p.version) === canonicalJson(selected.take)
          )?.saved_take;
          if (!take || take.unit_id !== selected.unit_id)
            throw new Error("Workbench selected take missing provenance");
          validateWorkbenchTake(take);
          captures.push(take);
        }
        wavs = [];
        let total = 0;
        for (const take of captures) {
          active();
          const bytes = await client.audio(take.take, ctx.signal);
          inspectWorkbenchAudio(bytes, take.audio, policy);
          total += bytes.length;
          if (total > r.limits.max_output_bytes)
            throw new Error("Workbench aggregate output allowance");
          wavs.push(bytes);
          ctx.reportActivity("workbench_exact_capture", bytes.length);
        }
        if (client instanceof WorkbenchManagedClient) {
          await client.relay.drain();
          remote = "proven_terminal";
        }
        raw = validateContract(
          WorkbenchRawSchema,
          {
            schema_id: "penny.videogen-voice-workbench-raw-result.v1",
            schema_version: 1,
            operation_id: r.operation_id,
            request_sha256: ctx.directive.request_sha256,
            request_id: wire.request_id,
            assurance: client.assurance,
            job: j,
            captures,
            selected_unit_ids: captures.map((t) => t.unit_id),
            alignment: "unavailable",
            external_work_exclusion:
              client.assurance === "managed_custody" ? "managed_lease" : "unknown",
            acoustic_identity: "unassessed",
          },
          "Workbench captured result"
        );
        const payload = Buffer.from(
          canonicalJson({ raw, wavs: wavs.map((b) => b.toString("base64")) })
        );
        if (payload.length > ctx.declaration.max_output_bytes)
          throw new Error("Workbench encoded capture allowance");
        const cached = await ctx.cacheResult(payload);
        ctx.recordFetched({
          schema_version: 1,
          content_sha256: cached.content_sha256,
          byte_length: cached.byte_length,
          item_count: captures.length,
          poll_count: polls,
        });
      }
      if (!raw.job.result || raw.job.state !== "completed" || raw.job.drain !== "drained")
        throw new Error("Workbench cached completion invalid");
      validateWorkbenchResult(
        accepted,
        raw.job.result,
        jobId,
        client.assurance === "managed_custody" ? "managed_custody" : "trusted_local_observation"
      );
      const expectedCaptures = [
        ...raw.job.result.takes,
        ...plan.selected_takes.map((s) => {
          const t = a.profile.pins.find(
            (p) => canonicalJson(p.version) === canonicalJson(s.take)
          )?.saved_take;
          if (!t || t.unit_id !== s.unit_id) throw new Error("Workbench retained selection drift");
          return t;
        }),
      ];
      if (canonicalJson(raw.captures) !== canonicalJson(expectedCaptures))
        throw new Error("Workbench cache selected provenance drift");
      if (
        raw.captures.length !== wavs.length ||
        canonicalJson(raw.selected_unit_ids) !==
          canonicalJson(raw.captures.map((t) => t.unit_id)) ||
        new Set(raw.selected_unit_ids).size !== raw.selected_unit_ids.length
      )
        throw new Error("Workbench captured coverage mismatch");
      for (const [i, take] of raw.captures.entries()) {
        const bytes = wavs[i];
        if (!bytes) throw new Error("Workbench missing selected bytes");
        validateWorkbenchTake(take);
        inspectWorkbenchAudio(bytes, take.audio, policy);
      }
      active();
      return {
        disposition: complete,
        ...ctx.persist({
          disposition: complete,
          operation_result: {
            contract: WORKBENCH_RESULT,
            media_type: "application/json",
            content: canonicalJson(raw),
          },
          outputs: wavs.map((b) => ({
            contract: VOICE_STUDIO_WAV,
            media_type: "audio/wav",
            content: b,
          })),
        }),
      };
    } catch (error) {
      if (error instanceof HostOperationSimulatedCrashError) throw error;
      if (remote === "may_continue" && jobId) {
        const result = await cancel(
          AbortSignal.timeout(r.policy_refs.cleanup_policy_ref.cancel_grace_ms)
        );
        if (result.remote_disposition === "proven_terminal") remote = "proven_terminal";
      }
      return {
        disposition: voiceStudioFailure(remote),
        operation_result_ref: null,
        output_artifacts: [],
      };
    }
  }
}
export function inspectWorkbenchAudio(
  bytes: Buffer,
  audio: WorkbenchTake["audio"],
  policy: Parameters<typeof inspectCanonicalPcmWav>[1]
): ReturnType<typeof inspectCanonicalPcmWav> {
  if (
    bytes.length !== audio.byte_length ||
    sha256(bytes) !== audio.sha256 ||
    audio.media_type !== "audio/wav" ||
    audio.codec !== "pcm_s16le" ||
    audio.completeness !== "complete"
  )
    throw new Error("Workbench exact selected byte mismatch");
  const pcm = inspectCanonicalPcmWav(bytes, policy);
  if (
    pcm.sample_rate !== audio.sample_rate_hz ||
    pcm.channels !== audio.channels ||
    pcm.samples !== audio.frame_count ||
    Math.abs(audio.duration_seconds - pcm.samples / pcm.sample_rate) >
      1e-12 * audio.duration_seconds
  )
    throw new Error("Workbench decoded metadata mismatch");
  return pcm;
}
