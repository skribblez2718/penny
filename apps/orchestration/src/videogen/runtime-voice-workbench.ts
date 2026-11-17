import { readVideogenOwnerSelection, VideogenOwnerSelection } from "./owner-selection.js";
import { checkGateApproval } from "./gates.js";
import { canonicalJson } from "../canonical-json.js";
import type { RunContext } from "../context.js";
import type { VideogenRuntime } from "./runtime.js";
import { SettledEvidenceCustody } from "./settled-evidence-custody.js";
import {
  WorkbenchRawSchema,
  WorkbenchJobRequestSchema,
  WorkbenchProfileSchema,
  WorkbenchPlanSchema,
  WORKBENCH_RESULT,
} from "./voice-workbench-contracts.js";
import {
  validateWorkbenchPlan,
  validateWorkbenchResult,
  validateWorkbenchTake,
} from "./voice-workbench-validation.js";
import { inspectWorkbenchAudio, workbenchWireRequest } from "./voice-workbench-adapter.js";
import { ScriptV1Schema } from "./foundation-contracts.js";
import { MediaDecodePolicyV1Schema } from "./media-contracts.js";
import { AudioSourceV1Schema, AudioMeasurementV1Schema } from "./audio-sources.js";
import { AudioEvidenceV1Schema } from "./stage-contracts.js";
import { RightsBindingV1Schema, checkRights } from "./rights-ledger.js";
import { measurePcm16 } from "./media-decode.js";
import { rationalTime } from "./rational-time.js";
import { executionState, setSlot } from "./execution-state.js";
/** Exact unit sources, not inferred film arrangement or a synthetic concatenated performance. */
export function materializeRuntimeWorkbench(
  r: VideogenRuntime,
  c: RunContext,
  recordId: string,
  registration: string,
  subject: string
) {
  const provider = r.providers.effects.get("voice_job"),
    owners = r.providers.host_owners,
    record = r.checkpointer.hostOperationCall(recordId);
  if (!provider || !owners || !record || record.identity.run_id !== c.identity.run_id)
    throw new Error("Workbench settled owners required");
  const custody = new SettledEvidenceCustody({
    project_id: r.project_id,
    store: r.store,
    checkpointer: r.checkpointer,
    leases: owners.leases,
    limits: r.config.limits,
    registration_sha256: registration,
    declaration: provider.declaration,
    backend_key_sha256: record.policy_binding.backend_key_sha256,
  }).verifySettled(recordId, WORKBENCH_RESULT);
  const raw = r.read(custody.rawRef, WorkbenchRawSchema),
    request = custody.read(
      record.request_ref,
      WorkbenchJobRequestSchema,
      "penny.videogen-voice-workbench-job-request.v1"
    ),
    plan = r.read(request.chunk_plan_ref, WorkbenchPlanSchema),
    profile = r.read(request.profile_ref, WorkbenchProfileSchema),
    policy = r.read(profile.media_policy_ref, MediaDecodePolicyV1Schema);
  const current = readVideogenOwnerSelection(
    new VideogenOwnerSelection({
      store: r.store,
      checkpointer: r.checkpointer,
      project_id: r.project_id,
      run_id: c.identity.run_id,
    })
  );
  checkGateApproval(current.gate, "G1", request.gate_decision_ref);
  checkRights(current.rights, request.script_ref, request.script_rights_ref, "preview");
  checkRights(current.rights, request.voice_ref, request.voice_rights_ref, "preview");
  const prepared = validateWorkbenchPlan(plan, r.read(request.script_ref, ScriptV1Schema), profile);
  if (
    !raw.job.result ||
    raw.job.state !== "completed" ||
    raw.job.drain !== "drained" ||
    raw.request_sha256 !== record.request_sha256 ||
    raw.operation_id !== record.operation_id ||
    raw.request_id !== record.operation_id ||
    raw.assurance !== profile.assurance ||
    record.remote_correlation_id !==
      canonicalJson({
        request_id: raw.request_id,
        job_id: raw.job.job_id,
        request_sha256: record.request_sha256,
        assurance: raw.assurance,
      })
  )
    throw new Error("Workbench exact owner correlation drift");
  validateWorkbenchResult(
    { ...prepared, request: workbenchWireRequest(plan.request, record.operation_id) },
    raw.job.result,
    raw.job.job_id,
    profile.assurance === "managed_custody" ? "managed_custody" : "trusted_local_observation"
  );
  const expected = [
    ...raw.job.result.takes,
    ...plan.selected_takes.map((s) => {
      const t = profile.pins.find(
        (p) => canonicalJson(p.version) === canonicalJson(s.take)
      )?.saved_take;
      if (!t || t.unit_id !== s.unit_id)
        throw new Error("Workbench saved capture selection missing");
      return t;
    }),
  ];
  if (
    canonicalJson(raw.captures) !== canonicalJson(expected) ||
    canonicalJson(raw.selected_unit_ids) !== canonicalJson(expected.map((t) => t.unit_id)) ||
    new Set(raw.selected_unit_ids).size !== raw.selected_unit_ids.length ||
    record.output_artifacts.length !== expected.length ||
    request.unit_placements.length !== expected.length
  )
    throw new Error("Workbench selected output coverage drift");
  const s = executionState(c);
  for (const [i, take] of expected.entries()) {
    validateWorkbenchTake(take);
    const wav = record.output_artifacts[i],
      positions = request.unit_placements.filter((p) => p.unit_id === take.unit_id);
    const position = positions[0];
    if (!wav || wav.media_type !== "audio/wav" || positions.length !== 1 || !position)
      throw new Error("Workbench exact source/placement missing");
    const pcm = inspectWorkbenchAudio(r.store.read(wav), take.audio, policy),
      measured = measurePcm16(pcm.data);
    if (!measured.peak_abs_s16) throw new Error("Workbench silent speech unqualified");
    const duration = rationalTime(BigInt(pcm.samples), BigInt(pcm.sample_rate)),
      rate = { numerator: pcm.sample_rate, denominator: 1 },
      channels = pcm.channels === 1 ? ("mono" as const) : ("stereo" as const);
    const rightsRef = r.inheritRights(
        c,
        wav,
        [request.script_ref, request.voice_ref],
        custody.receiptRef,
        "voice"
      ),
      rights = r.read(rightsRef, RightsBindingV1Schema);
    const upstream = [custody.rawRef, custody.receiptRef, wav];
    const measurement = r.seal(
      c,
      "audio-measurement",
      {
        schema_id: "penny.videogen-audio-measurement.v1",
        schema_version: 1,
        source_ref: wav,
        source_track_ids: ["pcm_track"],
        track_codecs: ["canonical_pcm"],
        decoded_sample_count: pcm.samples,
        sample_rate: rate,
        channels,
        measured_sync_offsets: [],
        decode_receipt_ref: custody.receiptRef,
      },
      upstream,
      AudioMeasurementV1Schema
    );
    const source = r.seal(
      c,
      "audio-source",
      {
        schema_id: "penny.videogen-audio-source.v1",
        schema_version: 1,
        source_kind: "voice_studio",
        media_ref: wav,
        rights_ref: rightsRef,
        consent_ref: request.consent_ref,
        role: request.role,
        placement: position.placement,
        duration,
        decoded_audio_ref: custody.receiptRef,
        channels,
        sample_rate: rate,
        codec: "canonical_pcm",
        provenance_ref: rights.provenance_ref,
      },
      [...upstream, measurement, rightsRef],
      AudioSourceV1Schema
    );
    const evidence = r.seal(
      c,
      "audio-evidence",
      {
        schema_id: "penny.videogen-audio-evidence.v1",
        schema_version: 1,
        audio_ref: wav,
        decode_receipt_ref: custody.receiptRef,
        codec: "canonical_pcm",
        channels,
        sample_rate: rate,
        sample_count: pcm.samples,
        decoded_duration: duration,
        peak_dbfs: 20 * Math.log10(measured.peak_abs_s16 / 32768),
        loudness_lufs: null,
        speech_intervals: [],
        sync_offsets: [],
        unassessed: ["intelligibility", "identity", "word_alignment"],
      },
      [...upstream, measurement],
      AudioEvidenceV1Schema
    );
    setSlot(c, s, `audio_source-${subject}-${take.unit_id}`, source);
    setSlot(c, s, `audio_measurement-${subject}-${take.unit_id}`, measurement);
    setSlot(c, s, `audio_evidence-${subject}-${take.unit_id}`, evidence);
    if (expected.length === 1) {
      setSlot(c, s, `audio_source-${subject}`, source);
      setSlot(c, s, `audio_measurement-${subject}`, measurement);
      setSlot(c, s, `audio_evidence-${subject}`, evidence);
      setSlot(c, s, "performance", wav);
    }
  }
  setSlot(c, s, `voice_workbench_capture-${subject}`, custody.rawRef);
}
