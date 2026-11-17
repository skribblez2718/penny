import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import { validateContract } from "../dist/contracts.js";
import { HostOperationSimulatedCrashError } from "../dist/host-operations/owner.js";
import { FileHostOperationResultCache } from "../dist/host-operations/result-cache.js";
import {
  WorkbenchJobRequestSchema,
  WorkbenchRawSchema,
} from "../dist/videogen/voice-workbench-contracts.js";
import { VideogenRuntime } from "../dist/videogen/runtime.js";
import { bootstrapVideogenRuntime } from "../dist/videogen/runtime-manifest.js";
import { materializeRuntimeWorkbench } from "../dist/videogen/runtime-voice-workbench.js";
import { executionState, saveExecution } from "../dist/videogen/execution-state.js";
import { runtimeRegistrationSha256 } from "../dist/playbooks/runtime-registration-digest.js";
import { WorkbenchFixture } from "./helpers/voice-workbench-fixture.js";
import { WorkbenchHttpFixture } from "./helpers/voice-workbench-http-fixture.js";
import { MEDIA_LIMITS, required } from "./helpers/videogen-media-fixtures.js";

// Explicit caller-owned executable/config only. Default runner enrollment is automatic;
// absence is NOT RUN, never transport-mock qualification. No services/models are discovered.
const config = process.env.PENNY_WORKBENCH_HTTP_FIXTURE;
describe.skipIf(config === undefined)(
  "Workbench actual owner -> HTTP -> disposable CPU dispatcher (NOT RUN without private fixture config)",
  () => {
    it("loses the accepted response, reconciles original ID, reopens fetched cache and materializes two distinct exact units without replay", async () => {
      await using http = await WorkbenchHttpFixture.start(required(config));
      const binding = await http.binding();
      using f = new WorkbenchFixture(false, 100000, binding);
      const baseline = http.receipt();
      http.control("lost");
      let crashed = false;
      await expect(
        (
          await f.wbOwner((at) => {
            if (at === "after_fetch") {
              crashed = true;
              throw new HostOperationSimulatedCrashError(at);
            }
          })
        ).dispatch(f.engine, f.directive, new AbortController().signal)
      ).rejects.toThrow(HostOperationSimulatedCrashError);
      expect(crashed).toBe(true);
      expect(f.record().lifecycle).toBe("fetched");
      const fetched = http.receipt();
      expect(fetched.faults).toEqual(["lost"]);
      expect(
        fetched.submissions.slice(baseline.submissions.length).map((r) => r.request_id)
      ).toEqual([f.directive.operation_id]);
      expect(fetched.executions.slice(baseline.executions.length).map((r) => r.request_id)).toEqual(
        [f.directive.operation_id]
      );
      expect(fetched.lookups.filter((id) => id === f.directive.operation_id)).toHaveLength(2);
      const submitted = required(fetched.submissions.at(-1));
      expect(submitted.units).toEqual(binding.request.units);
      expect(submitted.default_identity).toEqual(binding.request.default_identity);
      expect(submitted.defaults).toEqual(binding.request.defaults);
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      // Records submissions, original-ID lookups, cancellations and executions, not every GET.
      expect(http.receipt()).toEqual(fetched); // recovery did not resubmit or execute again
      expect(f.record().lifecycle).toBe("consumed");
      expect(f.record().disposition).toMatchObject({
        outcome: "completed",
        lease_disposition: "released",
      });
      const raw = captured(f);
      expect(raw.assurance).toBe("trusted_local_api");
      expect(raw.external_work_exclusion).toBe("unknown");
      expect(raw.captures.map((t) => t.unit_id)).toEqual(
        binding.request.units.map((u) => u.unit_id)
      );
      expect(new Set(raw.captures.map((t) => t.audio.sha256)).size).toBe(2);
      expect(
        raw.captures.map((t) => ({
          unit_id: t.unit_id,
          speaker_id: t.speaker_id,
          text: t.original_text,
        }))
      ).toEqual(
        binding.request.units.map((u) => ({
          unit_id: u.unit_id,
          speaker_id: u.speaker_id,
          text: u.original_text,
        }))
      );
      verifyMaterialization(f, http);
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(http.receipt()).toEqual(fetched);
      expect(f.capacity.check(f.record())?.state).toBe("settled");
      expect(
        f.authority.finalMeters(f.record()).find((m) => m.meter === "egress_bytes")?.amount
      ).toBeGreaterThan(0);
      report(f, http, "lost-response/fetched-reopen/materialized/consumed-reopen");
    });

    it.each(["after_receipt", "after_wrapper", "after_consume"] as const)(
      "reopens %s and consumes the original real HTTP execution without another submission or execution",
      async (point) => {
        await using http = await WorkbenchHttpFixture.start(required(config));
        using f = new WorkbenchFixture(false, 100000, await http.binding());
        let crashed = false;
        await expect(
          (
            await f.wbOwner((at) => {
              if (at === point) {
                crashed = true;
                throw new HostOperationSimulatedCrashError(at);
              }
            })
          ).dispatch(f.engine, f.directive, new AbortController().signal)
        ).rejects.toThrow(HostOperationSimulatedCrashError);
        expect(crashed).toBe(true);
        const before = http.receipt();
        expect(
          before.executions.filter((e) => e.request_id === f.directive.operation_id)
        ).toHaveLength(1);
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(f.record().lifecycle).toBe("consumed");
        expect(f.record().disposition?.outcome).toBe("completed");
        expect(http.receipt()).toEqual(before);
        report(f, http, point);
      }
    );

    it("reuses an actually saved selected take and retakes only its sibling", async () => {
      await using http = await WorkbenchHttpFixture.start(required(config));
      const binding = await http.binding();
      using f = new WorkbenchFixture(true, 100000, binding);
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(f.record().disposition?.outcome).toBe("completed");
      const receipt = http.receipt();
      const sent = required(
        receipt.submissions.find((r) => r.request_id === f.directive.operation_id)
      );
      expect(sent.units).toEqual(f.plan.request.units);
      expect(sent.units).toHaveLength(1);
      const raw = captured(f);
      expect(raw.captures.map((t) => t.unit_id)).toEqual(
        binding.request.units.map((u) => u.unit_id)
      );
      const saved = required(
        binding.pins.find(
          (p) => p.saved_take?.unit_id === required(binding.request.units[1]).unit_id
        )
      );
      expect(raw.captures[1]).toEqual(saved.saved_take);
      expect(required(raw.captures[0]).supersedes).toEqual(required(sent.units[0]).supersedes);
      // A real retake may mint a new immutable ID at v1 rather than version the old ID.
      expect(required(raw.captures[0]).take).not.toEqual(required(sent.units[0]).supersedes);
      expect(
        receipt.executions.filter((e) => e.request_id === f.directive.operation_id)
      ).toHaveLength(1);
      verifyMaterialization(f, http);
      report(f, http, "saved-selection/selective-retake");
    });

    it.each(["partial", "digest", "schema"] as const)(
      "fails closed on actual %s output and records its terminal disposition without materialization",
      async (mode) => {
        await using http = await WorkbenchHttpFixture.start(required(config));
        const binding = await http.binding();
        if (mode === "partial")
          required(binding.request.units[0]).original_text = "FIXTURE_PARTIAL";
        using f = new WorkbenchFixture(false, 100000, binding);
        if (mode !== "partial") http.control(mode);
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(f.record().disposition).toMatchObject({
          outcome: "failed",
          remote_disposition: "proven_terminal",
          lease_disposition: "released",
        });
        expect(f.record().operation_result_ref).toBeNull();
        expect(f.record().output_artifacts).toEqual([]);
        const receipt = http.receipt();
        expect(
          receipt.executions.filter((e) => e.request_id === f.directive.operation_id)
        ).toHaveLength(1);
        expect(
          receipt.submissions.filter((r) => r.request_id === f.directive.operation_id)
        ).toHaveLength(1);
        if (mode === "partial")
          expect(receipt.jobs.find((j) => j.request_id === f.directive.operation_id)?.state).toBe(
            "partial"
          );
        else expect(receipt.faults).toContain(mode);
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(http.receipt()).toEqual(receipt);
        report(f, http, mode);
      }
    );

    it("targets exact running HTTP job cancellation but quarantines capacity instead of inventing managed physical drain", async () => {
      await using http = await WorkbenchHttpFixture.start(required(config));
      const stop = new AbortController();
      let observedRunning = false;
      const binding = await http.binding((kind, state) => {
        if (kind === "job" && state === "running") {
          observedRunning = true;
          stop.abort();
        }
      });
      required(binding.request.units[0]).original_text = "FIXTURE_SLOW";
      using f = new WorkbenchFixture(false, 100000, binding);
      await (await f.wbOwner()).dispatch(f.engine, f.directive, stop.signal);
      expect(observedRunning).toBe(true);
      expect(f.record().disposition).toMatchObject({
        remote_disposition: "may_continue",
        lease_disposition: "quarantined",
      });
      expect(f.record().operation_result_ref).toBeNull();
      expect(f.record().output_artifacts).toEqual([]);
      expect(f.capacity.check(f.record())?.state).toBe("quarantined");
      const original = required(
        http.receipt().jobs.find((j) => j.request_id === f.directive.operation_id)
      );
      const job = await http.observeTerminal(original.job_id);
      const receipt = http.receipt();
      expect(job.state).toBe("cancelled");
      expect(job.drain).toBe("drained"); // producer observation only; NOT a Penny physical-drain proof
      expect(receipt.cancellations).toEqual([job.job_id]);
      const disposition = f.record().disposition;
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(f.record().lifecycle).toBe("consumed");
      expect(f.record().disposition).toEqual(disposition);
      expect(f.capacity.check(f.record())?.state).toBe("quarantined");
      expect(http.receipt()).toEqual(receipt); // reopen cannot promote producer drain to owner proof
      report(f, http, "cancelled-producer/quarantined-owner/reopen");
      expect(
        receipt.executions.filter((e) => e.request_id === f.directive.operation_id)
      ).toHaveLength(1);
    });
  }
);
// Separate explicit fixture binding: both caller units must legitimately yield identical WAVs.
// The negative fault changes only the untrusted reply's second take pin, never stored recipes.
const pinConfig = process.env.PENNY_WORKBENCH_HTTP_PIN_FIXTURE;
describe.skipIf(pinConfig === undefined)(
  "Workbench immutable take pins through the real HTTP owner",
  () => {
    it.each([false, true])(
      "preserves identical audio but rejects cross-unit pin aliasing: %s",
      async (alias) => {
        await using http = await WorkbenchHttpFixture.start(required(pinConfig));
        const binding = await http.binding();
        expect(binding.request.units).toHaveLength(2);
        const originals = binding.pins.map((p) => required(p.saved_take));
        expect(new Set(originals.map((t) => t.take.id)).size).toBe(2);
        expect(new Set(originals.map((t) => t.audio.sha256)).size).toBe(1);
        expect(new Set(originals.map((t) => t.unit_id)).size).toBe(2);
        expect(required(originals[0]).speaker_id).not.toBe(required(originals[1]).speaker_id);
        expect(required(originals[0]).original_text).not.toBe(required(originals[1]).original_text);
        using f = new WorkbenchFixture(false, 100000, binding);
        if (alias) http.control("take-alias");
        let fetched = false;
        const dispatch = () =>
          f.wbOwner((at) => {
            if (at === "after_fetch") {
              fetched = true;
              if (!alias) throw new HostOperationSimulatedCrashError(at);
            }
          });
        if (alias)
          await (await dispatch()).dispatch(f.engine, f.directive, new AbortController().signal);
        else
          await expect(
            (await dispatch()).dispatch(f.engine, f.directive, new AbortController().signal)
          ).rejects.toThrow(HostOperationSimulatedCrashError);
        const receipt = http.receipt();
        const sent = required(
          receipt.submissions.find((s) => s.request_id === f.directive.operation_id)
        );
        const execution = required(
          receipt.executions.find((e) => e.request_id === sent.request_id)
        );
        expect(sent.units).toEqual(binding.request.units);
        expect(receipt.submissions.filter((s) => s.request_id === sent.request_id)).toHaveLength(1);
        expect(receipt.executions.filter((e) => e.request_id === sent.request_id)).toHaveLength(1);
        const correlation = canonicalJson({
          request_id: sent.request_id,
          job_id: execution.job_id,
          request_sha256: f.directive.request_sha256,
          assurance: "trusted_local_api",
        });
        expect(f.record().remote_correlation_id).toBe(correlation);
        const cached = await FileHostOperationResultCache.openExisting(join(f.root, "cache"));
        console.info(
          JSON.stringify({
            scenario: "immutable-pin-boundary-observation",
            alias,
            fetched,
            cached_sha256: (await cached.read(f.directive.request_sha256))?.content_sha256 ?? null,
            remote_correlation_id: f.record().remote_correlation_id,
          })
        );
        report(f, http, alias ? "immutable-pin-alias/observed" : "identical-audio/observed");
        if (alias) {
          expect(receipt.faults).toEqual(["take-alias"]);
          expect(fetched).toBe(false);
          expect(f.record().fetched).toBeNull();
          expect(f.record().operation_result_ref).toBeNull();
          expect(f.record().output_artifacts).toEqual([]);
          expect(await cached.read(f.directive.request_sha256)).toBeNull();
          expect(f.record().disposition).toMatchObject({
            outcome: "failed",
            remote_disposition: "proven_terminal",
            lease_disposition: "released",
          });
          const { c, materialize } = prepareMaterialization(f);
          expect(() => materialize()).toThrow();
          expect(executionState(c).slots).toEqual([]);
        } else {
          expect(fetched).toBe(true);
          expect(f.record().lifecycle).toBe("fetched");
          expect(await cached.read(f.directive.request_sha256)).not.toBeNull();
        }
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(http.receipt()).toEqual(receipt);
        expect(f.record().lifecycle).toBe("consumed");
        expect(f.record().remote_correlation_id).toBe(correlation);
        expect(f.record().disposition?.outcome).toBe(alias ? "failed" : "completed");
        if (!alias) {
          const raw = captured(f);
          expect(
            raw.captures.map((t) => ({
              unit: t.unit_id,
              speaker: t.speaker_id,
              text: t.original_text,
            }))
          ).toEqual(
            binding.request.units.map((u) => ({
              unit: u.unit_id,
              speaker: u.speaker_id,
              text: u.original_text,
            }))
          );
          expect(
            raw.captures.every(
              (t) => t.request_id === sent.request_id && t.job_id === execution.job_id
            )
          ).toBe(true);
          expect(new Set(raw.captures.map((t) => t.take.id)).size).toBe(2);
          expect(new Set(raw.captures.map((t) => t.audio.sha256)).size).toBe(1);
          verifyMaterialization(f, http);
        } else {
          expect(f.record().operation_result_ref).toBeNull();
          expect(f.record().output_artifacts).toEqual([]);
          expect(
            await (
              await FileHostOperationResultCache.openExisting(join(f.root, "cache"))
            ).read(f.directive.request_sha256)
          ).toBeNull();
        }
        expect(http.receipt()).toEqual(receipt);
        report(
          f,
          http,
          alias
            ? "immutable-pin-alias/rejected/reopen"
            : "identical-audio/distinct-pins/fetched-reopen/materialized"
        );
      }
    );
  }
);
function captured(f: WorkbenchFixture) {
  return validateContract(
    WorkbenchRawSchema,
    JSON.parse(f.store.read(required(f.record().operation_result_ref)).toString("utf8")),
    "real HTTP capture"
  );
}
function prepareMaterialization(f: WorkbenchFixture) {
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
            throw new Error("Materialization must not execute");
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
  const materialize = () =>
    materializeRuntimeWorkbench(
      runtime,
      c,
      f.record().operation_record_id,
      runtimeRegistrationSha256(f.registration),
      "voice"
    );
  return { c, materialize };
}
function verifyMaterialization(f: WorkbenchFixture, http: WorkbenchHttpFixture) {
  const raw = captured(f);
  const { c, materialize } = prepareMaterialization(f);
  materialize();
  for (const [i, t] of raw.captures.entries()) {
    const expected = Buffer.from(
      required(http.boot().expected_wavs.find((w) => w.unit_id === t.unit_id)).wav_base64,
      "base64"
    );
    const bytes = f.store.read(required(f.record().output_artifacts[i]));
    expect(bytes).toEqual(expected);
    expect(sha256(bytes)).toBe(t.audio.sha256);
    const slots = executionState(c).slots;
    const source = required(slots.find((s) => s.slot === `audio_source-voice-${t.unit_id}`));
    expect(JSON.parse(f.store.read(source.ref).toString("utf8"))).toMatchObject({
      source_kind: "voice_studio",
      media_ref: { content_digest: sha256(expected) },
      placement: { numerator: i, denominator: 1 },
    });
    expect(slots.some((s) => s.slot === `audio_measurement-voice-${t.unit_id}`)).toBe(true);
    expect(slots.some((s) => s.slot === `audio_evidence-voice-${t.unit_id}`)).toBe(true);
  }
  expect(executionState(c).slots.some((s) => s.slot === "performance")).toBe(false);
  const before = canonicalJson(executionState(c));
  materialize();
  expect(canonicalJson(executionState(c))).toBe(before);
}

function report(f: WorkbenchFixture, http: WorkbenchHttpFixture, scenario: string) {
  const receipt = http.receipt();
  const id = f.directive.operation_id;
  const record = f.record();
  console.info(
    JSON.stringify({
      scenario,
      operation_id: id,
      operation_record_id: record.operation_record_id,
      lifecycle: record.lifecycle,
      disposition: record.disposition,
      submissions: receipt.submissions.filter((r) => r.request_id === id).length,
      executions: receipt.executions.filter((r) => r.request_id === id).length,
      lookups: receipt.lookups.filter((r) => r === id).length,
      output_sha256: record.output_artifacts.map((r) => r.content_digest),
      raw_result_sha256: record.operation_result_ref?.content_digest ?? null,
      receipt_sha256: record.host_receipt_ref?.content_digest ?? null,
    })
  );
}
