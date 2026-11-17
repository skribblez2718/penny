import http from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { canonicalJson } from "../dist/canonical-json.js";
import { validateContract } from "../dist/contracts.js";
import { HostOperationSimulatedCrashError } from "../dist/host-operations/owner.js";
import {
  WorkbenchRawSchema,
  WorkbenchJobRequestSchema,
  WorkbenchCommandSchema,
  WorkbenchAudioSchema,
  WorkbenchRequestSchema,
} from "../dist/videogen/voice-workbench-contracts.js";
import {
  prepareWorkbenchRequest,
  validateWorkbenchPlan,
  validateWorkbenchResult,
  validateWorkbenchTake,
} from "../dist/videogen/voice-workbench-validation.js";
import { selectVideogenRights } from "../dist/videogen/owner-selection.js";
import { inspectWorkbenchAudio } from "../dist/videogen/voice-workbench-adapter.js";
import { WorkbenchHttpClient } from "../dist/videogen/voice-workbench-client.js";
import { VoiceStudioTransport, isWorkbenchRoute } from "../dist/videogen/voice-studio-transport.js";
import { VoicePrivateCommandSchema } from "../dist/videogen/voice-private-client.js";
import { ScriptV1Schema } from "../dist/videogen/foundation-contracts.js";
import {
  WorkbenchFixture,
  request,
  capability,
  backend,
  identity,
  audio,
  job,
  take,
  wav,
} from "./helpers/voice-workbench-fixture.js";
import { VideogenRuntime } from "../dist/videogen/runtime.js";
import { bootstrapVideogenRuntime } from "../dist/videogen/runtime-manifest.js";
import { materializeRuntimeWorkbench } from "../dist/videogen/runtime-voice-workbench.js";
import { saveExecution, executionState } from "../dist/videogen/execution-state.js";
import { runtimeRegistrationSha256 } from "../dist/playbooks/runtime-registration-digest.js";
import { MEDIA_LIMITS, MEDIA_POLICY } from "./helpers/videogen-media-fixtures.js";
import { required } from "./helpers/videogen-media-fixtures.js";

const limits = { max_text_bytes: 10000, max_units: 10, max_control_bytes: 10000 };
describe("Workbench closed negotiated contract (synthetic, no live compute)", () => {
  it("preserves caller boundaries and accepts packed/split internal chunks only with explicit complete takes", () => {
    prepareWorkbenchRequest(request, capability, limits);
    const result = required(job(request).result);
    expect(
      validateWorkbenchResult(
        prepareWorkbenchRequest(request, capability, limits),
        result,
        "exact-job",
        "trusted_local_observation"
      )
    ).toEqual(result);
    expect(result.chunks).toHaveLength(2);
    expect(result.takes.map((t) => t.unit_id)).toEqual(["line-a", "line-b"]);
  });
  it.each(["distinct IDs", "distinct versions"] as const)(
    "accepts identical audio for distinct take pins with %s",
    (kind) => {
      const result = structuredClone(required(job(request).result));
      const first = required(result.takes[0]);
      const second = required(result.takes[1]);
      second.audio = first.audio;
      second.clean_audio = first.clean_audio;
      second.take = {
        ...first.take,
        ...(kind === "distinct IDs" ? { id: second.take.id } : { version: first.take.version + 1 }),
      };
      expect(
        validateWorkbenchResult(
          prepareWorkbenchRequest(request, capability, limits),
          result,
          "exact-job",
          "trusted_local_observation"
        )
      ).toEqual(result);
    }
  );
  it("rejects one immutable take pin relabelled with another caller unit's provenance", () => {
    const result = structuredClone(required(job(request).result));
    const first = required(result.takes[0]);
    const second = required(result.takes[1]);
    second.audio = first.audio;
    second.clean_audio = first.clean_audio;
    second.take = { ...first.take };
    // Each take is individually valid, including its text/speaker/controls. Only the
    // cross-unit reuse is invalid; identical audio hashes are not an identity oracle.
    validateWorkbenchTake(first);
    validateWorkbenchTake(second);
    expect(() =>
      validateWorkbenchResult(
        prepareWorkbenchRequest(request, capability, limits),
        result,
        "exact-job",
        "trusted_local_observation"
      )
    ).toThrow("Workbench take pin reused across caller units");
  });
  it.each([
    ["unsupported family", { ...request, backend: { ...backend, route_id: "substitute" } }],
    [
      "processing execution",
      {
        ...request,
        operation: "process",
        processing: { source: identity.voice, transforms: [{ name: "normalize" }] },
      },
    ],
    [
      "duplicate unit",
      { ...request, units: [required(request.units[0]), required(request.units[0])] },
    ],
    [
      "unknown control",
      { ...request, defaults: [{ feature: "emotion", name: "unknown", value: "happy" }] },
    ],
    ["seed unavailable", { ...request, seed: 17 }],
    [
      "identity unavailable",
      {
        ...request,
        default_identity: { mode: "preset", identity: "invented", voice: null, references: [] },
      },
    ],
  ])("rejects %s before effect", (_name, value) => {
    expect(() =>
      prepareWorkbenchRequest(
        validateContract(WorkbenchRequestSchema, value, "request"),
        capability,
        limits
      )
    ).toThrow();
  });
  it.each(["design", "clone"] as const)(
    "keeps %s distinct and requires its exact capability",
    (operation) => {
      expect(
        prepareWorkbenchRequest({ ...request, operation }, { ...capability, operation }, limits)
          .request.operation
      ).toBe(operation);
      expect(() =>
        prepareWorkbenchRequest({ ...request, operation }, capability, limits)
      ).toThrow();
    }
  );
  it("checks numeric mechanisms, conditional combinations and seed provenance", () => {
    const parameter = {
      feature: "sampling" as const,
      name: "temperature",
      kind: "number" as const,
      semantics: "mechanism" as const,
      description: "Synthetic",
      units: null,
      required: true,
      minimum: 0,
      maximum: 1,
      default: null,
    };
    const cap = {
      ...capability,
      parameters: [...capability.parameters, parameter],
      seed: { status: "supported" as const, minimum: 0, maximum: 100, mechanism: "synthetic_seed" },
    };
    const selected = {
      ...request,
      seed: 7,
      defaults: [
        ...request.defaults,
        { feature: "sampling" as const, name: "temperature", value: 0.5 },
      ],
    };
    prepareWorkbenchRequest(selected, cap, limits);
    expect(() => prepareWorkbenchRequest(request, cap, limits)).toThrow();
    expect(() => prepareWorkbenchRequest({ ...selected, seed: 101 }, cap, limits)).toThrow();
    expect(() =>
      prepareWorkbenchRequest(
        selected,
        {
          ...cap,
          combinations: [
            {
              when: [{ feature: "sampling", name: "temperature", equals: null }],
              requires: [],
              forbids: [{ feature: "delivery", name: "instruction" }],
              reason: "Synthetic conflict",
            },
          ],
        },
        limits
      )
    ).toThrow();
    expect(() =>
      prepareWorkbenchRequest(
        selected,
        { ...cap, parameters: [{ ...parameter, semantics: "instruction" }] },
        limits
      )
    ).toThrow();
  });
  it("rejects unready capability and explicit unknown parameter values", () => {
    expect(() =>
      prepareWorkbenchRequest(
        request,
        {
          ...capability,
          readiness: {
            state: "unavailable",
            causes: [{ code: "synthetic", operator_action: "fixture" }],
          },
        },
        limits
      )
    ).toThrow();
    expect(() =>
      prepareWorkbenchRequest(
        { ...request, defaults: [{ feature: "delivery", name: "instruction", value: 0.5 }] },
        capability,
        limits
      )
    ).toThrow();
  });
  it.each([
    "missing",
    "duplicate",
    "partial",
    "wrong-request",
    "wrong-speaker",
    "wrong-text",
    "wrong-controls",
    "unknown-chunk",
    "no-evidence",
    "wrong-backend",
  ])("rejects %s result without padding/count inference", (change) => {
    const result = structuredClone(required(job(request).result));
    const first = required(result.takes[0]);
    if (change === "missing") result.takes.pop();
    if (change === "duplicate") result.takes.push(first);
    if (change === "partial") result.status = "partial";
    if (change === "wrong-request") result.request_id = "other";
    if (change === "wrong-speaker") first.speaker_id = "other";
    if (change === "wrong-text") first.original_text = "changed";
    if (change === "wrong-controls") first.controls = [];
    if (change === "unknown-chunk") result.chunks.push({ chunk_id: "bad", unit_ids: ["invented"] });
    if (change === "no-evidence") result.completion_evidence = [];
    if (change === "wrong-backend") first.backend.route_id = "other";
    expect(() =>
      validateWorkbenchResult(
        prepareWorkbenchRequest(request, capability, limits),
        result,
        "exact-job",
        "trusted_local_observation"
      )
    ).toThrow();
  });
  it("checks exact original caller text, delivery and speaker in the approved script", () => {
    using f = new WorkbenchFixture();
    const script: unknown = JSON.parse(f.store.read(f.request.script_ref).toString("utf8"));
    validateWorkbenchPlan(f.plan, validateContract(ScriptV1Schema, script, "script"), f.profile);
    expect(() =>
      validateWorkbenchPlan(
        f.plan,
        validateContract(
          ScriptV1Schema,
          { ...validateContract(ScriptV1Schema, script, "script"), scenes: [] },
          "script"
        ),
        f.profile
      )
    ).toThrow();
  });
  it("bounds generated plus reused units together before compute", () => {
    using f = new WorkbenchFixture(true);
    const script = validateContract(
      ScriptV1Schema,
      JSON.parse(f.store.read(f.request.script_ref).toString("utf8")),
      "script"
    );
    expect(() =>
      validateWorkbenchPlan(f.plan, script, {
        ...f.profile,
        limits: { ...f.profile.limits, max_chunks: 1 },
      })
    ).toThrow();
  });
  it("rejects pinned sample bytes over the operator input allowance before network or compute", async () => {
    using f = new WorkbenchFixture(false, 1);
    await expect(
      (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal)
    ).rejects.toThrow("allowance");
    expect(f.calls).toEqual([]);
    expect(f.submissions).toBe(0);
  });
  it("reuses only exact explicitly saved, dependency-complete takes", () => {
    const t = take(request, 0);
    validateWorkbenchTake(t);
    expect(() =>
      validateWorkbenchTake({
        ...t,
        dependencies: [
          { asset: { ...t.take, sha256: "0".repeat(64) }, state: "saved", required: true },
        ],
      })
    ).toThrow();
    expect(() =>
      validateWorkbenchTake({
        ...t,
        retention: { mode: "explicit_save", policy_id: "policy", receipt_id: "receipt" },
        dependencies: [{ asset: identity.voice, state: "unavailable", required: true }],
      })
    ).toThrow();
  });
  it.each([
    ["codec", { ...audio, codec: "mp3" }],
    ["sample rate", { ...audio, sample_rate_hz: 48000 }],
    ["sample count", { ...audio, frame_count: audio.frame_count + 1 }],
    ["duration", { ...audio, duration_seconds: 0.5 }],
    ["byte length", { ...audio, byte_length: audio.byte_length + 1 }],
    ["hash", { ...audio, sha256: "0".repeat(64) }],
  ])("rejects exact WAV %s metadata drift", (_name, value) => {
    expect(() =>
      inspectWorkbenchAudio(
        wav,
        validateContract(WorkbenchAudioSchema, value, "audio"),
        MEDIA_POLICY
      )
    ).toThrow();
  });
  it("rejects bearer-proof and arbitrary private commands", () => {
    for (const value of [
      { kind: "recover_saved", proof: "secret" },
      { kind: "save_recoverable", proof: "secret" },
      { kind: "url", url: "file:///secret" },
    ]) {
      expect(() => validateContract(WorkbenchCommandSchema, value, "command")).toThrow();
      expect(() =>
        validateContract(
          VoicePrivateCommandSchema,
          { op: "workbench", request: { schema_version: 1, command: value } },
          "private"
        )
      ).toThrow();
    }
  });
  it("allows only concrete consumer routes, never returned URLs or asset mutation", () => {
    expect(
      isWorkbenchRoute(
        "GET",
        "/api/workbench/assets/take-a/versions/1/export.wav",
        "audio/wav",
        false
      )
    ).toBe(true);
    for (const route of [
      "https://evil.invalid",
      "/api/workbench/assets",
      "/api/workbench/assets/a/save",
      "/api/workbench/../secret",
      "/api/workbench/jobs/a?token=secret",
    ])
      expect(isWorkbenchRoute("GET", route, "application/json", false)).toBe(false);
  });
  it("sends credentials only to Workbench routes and processing opt-in only to capabilities without opening a socket", async () => {
    using f = new WorkbenchFixture();
    const transport = new VoiceStudioTransport(
      { mode: "isolated_loopback", origin: "http://127.0.0.1:1" },
      f.profile.limits,
      undefined,
      undefined,
      { token: "synthetic-token", processing_version: 1 }
    );
    const requestSpy = vi.spyOn(http, "request").mockImplementation(() => {
      throw new Error("Synthetic socket-free boundary");
    });
    try {
      for (const route of [
        "/api/workbench/capabilities",
        "/api/workbench/jobs/exact-job",
        "/api/system/health",
      ])
        await expect(transport.json("GET", route, new AbortController().signal)).rejects.toThrow();
      expect(requestSpy.mock.calls[0]?.[1]).toMatchObject({
        headers: {
          authorization: "Bearer synthetic-token",
          "X-Voice-Studio-Processing-Version": "1",
        },
      });
      expect(requestSpy.mock.calls[1]?.[1]).toMatchObject({
        headers: { authorization: "Bearer synthetic-token" },
      });
      expect(requestSpy.mock.calls[1]?.[1]).not.toHaveProperty(
        "headers.X-Voice-Studio-Processing-Version"
      );
      expect(requestSpy.mock.calls[2]?.[1]).not.toHaveProperty("headers.authorization");
    } finally {
      requestSpy.mockRestore();
    }
  });
  it("constructs exact export routes and keeps configured credentials private", async () => {
    using f = new WorkbenchFixture();
    const token = "synthetic-private-token";
    const transport = new VoiceStudioTransport(
      { mode: "isolated_loopback", origin: "http://127.0.0.1:1" },
      f.profile.limits,
      undefined,
      undefined,
      { token }
    );
    const exportSpy = vi.spyOn(transport, "wav").mockResolvedValue(wav);
    const c = new WorkbenchHttpClient(transport);
    await c.audio(take(request, 0).take, new AbortController().signal);
    expect(exportSpy.mock.calls[0]?.[0]).toBe(
      "/api/workbench/assets/take-line-a/versions/1/export.wav"
    );
    expect(JSON.stringify(transport)).not.toContain(token);
    await expect(
      transport.json("GET", "/api/workbench/assets/a/save", new AbortController().signal)
    ).rejects.not.toThrow(token);
    exportSpy.mockRestore();
  });
});

describe("Workbench adapter with real fenced owner/artifact/receipt custody", () => {
  it("settles one exact submission, caches unit captures, and re-enters without resubmitting", async () => {
    using f = new WorkbenchFixture();
    const owner = await f.wbOwner();
    await owner.dispatch(f.engine, f.directive, new AbortController().signal);
    const record = f.record();
    expect(record.lifecycle).toBe("consumed");
    expect(record.disposition?.outcome).toBe("completed");
    expect(record.remote_correlation_id).toContain('"job_id":"exact-job"');
    expect(f.submissions).toBe(1);
    const resultRef = required(record.operation_result_ref);
    const raw = validateContract(
      WorkbenchRawSchema,
      JSON.parse(f.store.read(resultRef).toString("utf8")),
      "raw"
    );
    expect(raw.request_id).toBe(f.directive.operation_id);
    expect(raw.captures.map((c) => c.unit_id)).toEqual(["line-a", "line-b"]);
    expect(raw.captures.map((c) => c.audio.sha256)).toEqual([
      audio.sha256,
      take(request, 1).audio.sha256,
    ]);
    await owner.dispatch(f.engine, f.directive, new AbortController().signal);
    expect(f.submissions).toBe(1);
    expect(canonicalJson(raw)).not.toContain("synthetic-private-token");
  });
  it("retakes only the selected caller unit and materializes exact per-unit sources and placements", async () => {
    using f = new WorkbenchFixture(true);
    await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
    expect(f.record().disposition?.outcome).toBe("completed");
    expect(required(f.remoteRequest).units.map((u) => u.unit_id)).toEqual(["line-a"]);
    const raw = validateContract(
      WorkbenchRawSchema,
      JSON.parse(f.store.read(required(f.record().operation_result_ref)).toString("utf8")),
      "raw"
    );
    expect(raw.captures.map((t) => t.unit_id)).toEqual(["line-a", "line-b"]);
    expect(required(raw.captures[0]).supersedes).toEqual(
      required(f.plan.request.units[0]).supersedes
    );
    expect(required(raw.captures[1]).request_id).toBe(request.request_id);
    const manifest: unknown = JSON.parse(
      readFileSync(new URL("./fixtures/videogen-minimal-manifest.json", import.meta.url), "utf8")
    );
    const base = bootstrapVideogenRuntime({ store: f.store, project_id: f.projectId, manifest });
    const runtime = new VideogenRuntime(f.store, f.checkpointer, f.projectId, {
      ...base,
      config: { ...base.config, territory: "synthetic-territory", limits: MEDIA_LIMITS },
      host_owners: { leases: f.leases, state_root: join(f.root, "state") },
      effects: new Map([
        [
          "voice_job",
          {
            declaration: f.declaration,
            request_schema: WorkbenchJobRequestSchema,
            createAdapter() {
              throw new Error("Materialization must never generate");
            },
          },
        ],
      ]),
    });
    const c = required(f.checkpointer.loadRunById(f.runId));
    saveExecution(c, {
      schema_version: 1,
      config_digest: runtime.binding_digest,
      slots: [],
      shot_ids: [],
      shot_index: 0,
      asset_index: 0,
      effect_index: 0,
      effects: [],
    });
    materializeRuntimeWorkbench(
      runtime,
      c,
      f.record().operation_record_id,
      runtimeRegistrationSha256(f.registration),
      "voice"
    );
    for (const [i, id] of ["line-a", "line-b"].entries()) {
      const source = required(
        executionState(c).slots.find((x) => x.slot === `audio_source-voice-${id}`)
      );
      expect(JSON.parse(f.store.read(source.ref).toString("utf8"))).toMatchObject({
        source_kind: "voice_studio",
        media_ref: { content_digest: take(request, i).audio.sha256 },
        placement: { numerator: i, denominator: 1 },
      });
    }
    expect(executionState(c).slots.some((x) => x.slot === "performance")).toBe(false);
    const before = canonicalJson(executionState(c));
    materializeRuntimeWorkbench(
      runtime,
      c,
      f.record().operation_record_id,
      runtimeRegistrationSha256(f.registration),
      "voice"
    );
    expect(canonicalJson(executionState(c))).toBe(before);
    expect(f.submissions).toBe(1);
  });
  it("reconciles original request after acceptance with lost response", async () => {
    using f = new WorkbenchFixture();
    f.mode = "lost";
    await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
    expect(f.record().disposition?.outcome).toBe("completed");
    expect(f.submissions).toBe(1);
    expect(f.calls.filter((c) => c.kind === "reconcile_job")).toHaveLength(2);
    expect(
      f.calls
        .filter((c) => c.kind === "reconcile_job")
        .every((c) => c.request_id === f.directive.operation_id)
    ).toBe(true);
  });
  it.each(["missing", "wrong-job", "partial", "wrong-bytes"] as const)(
    "never materializes invalid %s execution",
    async (mode) => {
      using f = new WorkbenchFixture();
      f.mode = mode;
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(f.record().disposition?.outcome).not.toBe("completed");
      expect(f.submissions).toBe(1);
      expect(f.record().operation_result_ref).toBeNull();
    }
  );
  it.each(["after_fetch", "after_receipt", "after_wrapper", "after_consume"] as const)(
    "recovers %s from owner journal/cache without a new job",
    async (point) => {
      using f = new WorkbenchFixture();
      let fired = false;
      const owner = await f.wbOwner((at) => {
        if (at === point && !fired) {
          fired = true;
          throw new HostOperationSimulatedCrashError(at);
        }
      });
      await expect(
        owner.dispatch(f.engine, f.directive, new AbortController().signal)
      ).rejects.toThrow(HostOperationSimulatedCrashError);
      expect(fired).toBe(true);
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(f.record().lifecycle).toBe("consumed");
      expect(f.record().disposition?.outcome).toBe("completed");
      expect(f.submissions).toBe(1);
    }
  );
  it.each(["capability", "pin"] as const)(
    "denies current %s drift before any submission",
    async (kind) => {
      using f = new WorkbenchFixture();
      const original = f.client.command;
      const spy = vi.spyOn(f.client, "command").mockImplementation(async (c, signal) => {
        const reply = await original(c, signal);
        if (kind === "capability" && reply.kind === "capabilities")
          return { ...reply, families: [] };
        if (kind === "pin" && reply.kind === "asset")
          return { ...reply, version: { ...reply.version, sha256: "0".repeat(64) } };
        return reply;
      });
      try {
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(f.submissions).toBe(0);
        expect(f.record().operation_result_ref).toBeNull();
        expect(f.record().disposition?.remote_disposition).toBe("proven_not_accepted");
      } finally {
        spy.mockRestore();
      }
    }
  );
  it("revoked current rights block reopened receipt/cache replay", async () => {
    using f = new WorkbenchFixture();
    await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
    const rights = f.authority.current().rights.current_rights;
    required(
      rights.find((r) => r.subject_ref.artifact_id === f.request.voice_ref.artifact_id)
    ).status = "revoked";
    const c = required(f.checkpointer.loadRunById(f.runId));
    selectVideogenRights(c, [...rights]);
    f.checkpointer.saveRun(c, "synthetic-revocation", {});
    f.reopenWorkbench();
    const calls = f.calls.length;
    await expect(
      (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal)
    ).rejects.toThrow();
    expect(f.calls).toHaveLength(calls);
    expect(f.submissions).toBe(1);
  });
  it("cooperative cancellation is not independent HTTP drain evidence", async () => {
    using f = new WorkbenchFixture();
    f.mode = "cancel";
    const stop = new AbortController();
    f.beforeCommand = (c) => {
      if (c.kind === "job") stop.abort();
    };
    await (await f.wbOwner()).dispatch(f.engine, f.directive, stop.signal);
    expect(f.record().disposition?.outcome).not.toBe("completed");
    expect(f.record().disposition?.lease_disposition).toBe("quarantined");
    expect(f.calls.filter((c) => c.kind === "cancel_job")).toEqual([
      { schema_version: 1, kind: "cancel_job", job_id: "exact-job" },
    ]);
    expect(f.submissions).toBe(1);
  });
});
