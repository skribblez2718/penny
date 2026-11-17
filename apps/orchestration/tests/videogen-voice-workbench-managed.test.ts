import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateContract } from "../dist/contracts.js";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import {
  ManagedLeaseGrantSchema,
  NativeTransferCounterSchema,
} from "../dist/host-operations/native-capacity-contracts.js";
import { HostOperationSimulatedCrashError } from "../dist/host-operations/owner.js";
import {
  WorkbenchRawSchema,
  WorkbenchJobRequestSchema,
} from "../dist/videogen/voice-workbench-contracts.js";
import { VideogenRuntime } from "../dist/videogen/runtime.js";
import { bootstrapVideogenRuntime } from "../dist/videogen/runtime-manifest.js";
import { materializeRuntimeWorkbench } from "../dist/videogen/runtime-voice-workbench.js";
import { executionState, saveExecution } from "../dist/videogen/execution-state.js";
import { runtimeRegistrationSha256 } from "../dist/playbooks/runtime-registration-digest.js";
import { VoicePrivateClient } from "../dist/videogen/voice-private-client.js";
import { WorkbenchFixture } from "./helpers/voice-workbench-fixture.js";
import { WorkbenchManagedFixture } from "./helpers/voice-workbench-managed-fixture.js";
import { MEDIA_LIMITS, required } from "./helpers/videogen-media-fixtures.js";
const config = process.env.PENNY_WORKBENCH_MANAGED_FIXTURE;
describe.skipIf(config === undefined)(
  "Actual managed owner -> relay -> pinned peer -> CPU dispatcher (NOT RUN without private config; no GPU qualification)",
  () => {
    it("captures two distinct exact managed takes and reopens fetched custody without another Workbench command or execution", async () => {
      await using managed = await WorkbenchManagedFixture.start(required(config));
      const binding = await managed.binding();
      expect(binding.pins).toEqual([]);
      expect(binding.request.default_identity.mode).toBe("description");
      using f = new WorkbenchFixture(false, 100000, binding);
      let crashed = false;
      await expect(
        (
          await f.wbOwner((point) => {
            if (point === "after_fetch") {
              crashed = true;
              throw new HostOperationSimulatedCrashError(point);
            }
          })
        ).dispatch(f.engine, f.directive, new AbortController().signal)
      ).rejects.toThrow(HostOperationSimulatedCrashError);
      expect(crashed).toBe(true);
      expect(f.record().lifecycle).toBe("fetched");
      const before = managed.commands();
      required(managed.relay).close();
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(f.record().lifecycle).toBe("consumed");
      expect(f.record().disposition).toMatchObject({
        outcome: "completed",
        lease_disposition: "released",
      });
      expect(managed.commands()).toEqual(before);
      const raw = captured(f);
      expect(raw.assurance).toBe("managed_custody");
      expect(raw.request_id).toBe(f.directive.operation_id);
      expect(raw.job.request_id).toBe(f.directive.operation_id);
      expect(raw.captures).toHaveLength(2);
      expect(new Set(raw.captures.map((t) => t.audio.sha256)).size).toBe(2);
      for (const [i, t] of raw.captures.entries()) {
        const u = required(binding.request.units[i]);
        expect(t).toMatchObject({
          request_id: f.directive.operation_id,
          unit_id: u.unit_id,
          speaker_id: u.speaker_id,
          original_text: u.original_text,
          effective_text: u.original_text,
          assurance: "managed_custody",
          identity: binding.request.default_identity,
          backend: binding.request.backend,
        });
        expect(t.custody_evidence.length).toBeGreaterThan(0);
        const setting = required(u.overrides[0] ?? binding.request.defaults[0]);
        expect(t.controls).toContainEqual(
          expect.objectContaining({
            feature: setting.feature,
            name: setting.name,
            requested: setting.value,
            effective: setting.value,
            status: "applied",
          })
        );
        const expected = Buffer.from(
          required(managed.http.boot().expected_wavs.find((w) => w.unit_id === t.unit_id))
            .wav_base64,
          "base64"
        );
        expect(f.store.read(required(f.record().output_artifacts[i]))).toEqual(expected);
        expect(t.audio.sha256).toBe(sha256(expected));
      }
      expect(managed.http.receipt().submissions.map((r) => r.request_id)).toEqual([
        f.directive.operation_id,
      ]);
      expect(managed.http.receipt().executions.map((r) => r.request_id)).toEqual([
        f.directive.operation_id,
      ]);
      verifyMaterialization(f);
      expect(f.capacity.check(f.record())?.state).toBe("settled");
      const transfer = validateContract(
        NativeTransferCounterSchema,
        JSON.parse(
          readFileSync(join(managed.http.root, `${f.record().operation_record_id}.bytes`), "utf8")
        ),
        "Actual private transfer counter"
      );
      expect(transfer).toMatchObject({
        operation_record_id: f.record().operation_record_id,
        operation_request_sha256: f.directive.request_sha256,
      });
      expect(transfer.egress_bytes).toBeGreaterThan(0);
      report(f, managed, "exact-managed/fetched-reopen");
    });
    it.each(["partial", "schema", "pin", "digest"] as const)(
      "refuses actual %s output without capture or duplicate work",
      async (mode) => {
        await using managed = await WorkbenchManagedFixture.start(required(config));
        const binding = await managed.binding();
        if (mode === "partial")
          required(binding.request.units[0]).original_text = "FIXTURE_PARTIAL";
        else managed.control(mode);
        using f = new WorkbenchFixture(false, 100000, binding);
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(f.record().disposition?.outcome).toBe("failed");
        expect(f.record().operation_result_ref).toBeNull();
        expect(f.record().output_artifacts).toEqual([]);
        const receipt = managed.http.receipt();
        const job = required(receipt.jobs.find((j) => j.request_id === f.directive.operation_id));
        expect(job.state).toBe(mode === "partial" ? "partial" : "completed");
        if (mode !== "partial") expect(receipt.faults).toEqual([mode]);
        expect(receipt.submissions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
        expect(receipt.executions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
        const commands = managed.commands();
        const exports = commands.filter((c) => c.kind === "audio");
        if (mode === "pin" || mode === "digest") {
          // The fault must reach the selected generated take's real export, not a
          // capability/bootstrap/irrelevant-asset failure with the same final outcome.
          const take = required(required(job.result).takes[0]).take;
          expect(exports).toEqual([
            {
              schema_version: 1,
              kind: "audio",
              asset_id: take.id,
              version: take.version,
              purpose: "export",
            },
          ]);
        } else expect(exports).toEqual([]);
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(managed.commands()).toEqual(commands);
        expect(managed.http.receipt()).toEqual(receipt);
        report(f, managed, mode);
      }
    );
    it.each([false, true])(
      "observes actual CPU work then cancels exact current job (owner abort=%s); cleanup refusal retains quarantine",
      async (ownerAbort) => {
        await using managed = await WorkbenchManagedFixture.start(required(config));
        const binding = await managed.binding();
        required(binding.request.units[0]).original_text = "FIXTURE_SLOW";
        using f = new WorkbenchFixture(false, 100000, binding);
        const stop = new AbortController();
        const run = (await f.wbOwner()).dispatch(f.engine, f.directive, stop.signal);
        let cpu: Awaited<ReturnType<typeof managed.workingCpu>>;
        try {
          cpu = await managed.workingCpu();
          expect(cpu.delta).toBeGreaterThan(0);
          if (ownerAbort) stop.abort();
          else {
            const job = required(
              managed.http.receipt().jobs.find((j) => j.request_id === f.directive.operation_id)
            );
            const relay = required(managed.relay);
            await expect(
              relay.workbench({ schema_version: 1, kind: "cancel_job", job_id: "wrong-job" })
            ).rejects.toThrow("wrong owned job");
            await relay.workbench({ schema_version: 1, kind: "cancel_job", job_id: job.job_id });
          }
        } finally {
          if (ownerAbort) stop.abort();
          await run;
        }
        const job = required(
          managed.http.receipt().jobs.find((j) => j.request_id === f.directive.operation_id)
        );
        await managed.gone(cpu.pid);
        if (ownerAbort) {
          // Current downstream entry checks cannot distinguish a cleanup command from
          // new work after the owner marks cleanup. Do not invent permission or drain.
          expect(managed.http.receipt().cancellations).toEqual([]);
          expect(f.record().disposition).toMatchObject({
            remote_disposition: "may_continue",
            lease_disposition: "quarantined",
          });
          expect(f.capacity.check(f.record())?.state).toBe("quarantined");
        } else {
          expect(managed.http.receipt().cancellations.length).toBeGreaterThan(0);
          expect(new Set(managed.http.receipt().cancellations)).toEqual(new Set([job.job_id]));
          expect(job).toMatchObject({ state: "cancelled", drain: "drained" });
          expect(f.record().disposition).toMatchObject({
            remote_disposition: "proven_terminal",
            lease_disposition: "released",
          });
          expect(f.capacity.check(f.record())?.state).toBe("settled");
        }
        expect(f.record().output_artifacts).toEqual([]);
        console.info(JSON.stringify({ scenario: "cancel-cpu-observation", ...cpu }));
        const receipt = managed.http.receipt();
        expect(receipt.submissions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
        expect(receipt.executions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
        const commands = managed.commands();
        expect(commands.some((c) => c.kind === "cancel_job" && c.job_id === "wrong-job")).toBe(
          false
        );
        const disposition = f.record().disposition;
        required(managed.relay).close();
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(f.record().disposition).toEqual(disposition);
        expect(managed.commands()).toEqual(commands);
        // The child can exit before its durable job row finishes settling. That
        // asynchronous observation is not new peer activity or authority to release.
        expect(peerActivity(managed.http.receipt())).toEqual(peerActivity(receipt));
        report(
          f,
          managed,
          ownerAbort ? "owner-abort/cleanup-refused/quarantined" : "exact-current-cancel/drain"
        );
      }
    );
    it("latches actual lease revocation while CPU work is active and preserves quarantine across reopen", async () => {
      await using managed = await WorkbenchManagedFixture.start(required(config));
      const binding = await managed.binding();
      required(binding.request.units[0]).original_text = "FIXTURE_SLOW";
      using f = new WorkbenchFixture(false, 100000, binding);
      const run = (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      let cpu: Awaited<ReturnType<typeof managed.workingCpu>>;
      try {
        cpu = await managed.workingCpu();
      } finally {
        managed.control("revoke");
        await run;
      }
      await managed.gone(cpu.pid);
      const receipt = managed.http.receipt();
      expect(receipt.faults).toEqual(["revoke"]);
      expect(receipt.cancellations).toEqual([]);
      expect(receipt.submissions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
      expect(receipt.executions.map((r) => r.request_id)).toEqual([f.directive.operation_id]);
      expect(f.record().disposition).toMatchObject({
        remote_disposition: "may_continue",
        lease_disposition: "quarantined",
      });
      expect(f.capacity.check(f.record())?.state).toBe("quarantined");
      expect(f.record().output_artifacts).toEqual([]);
      const commands = managed.commands();
      f.reopenWorkbench();
      await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
      expect(managed.commands()).toEqual(commands);
      expect(peerActivity(managed.http.receipt())).toEqual(peerActivity(receipt));
      expect(f.capacity.check(f.record())?.state).toBe("quarantined");
      report(f, managed, "revoked/cpu-ended/not-GPU-proof");
    });
    it.each(["request", "fence"] as const)(
      "refuses an actual published grant with wrong %s before any private submit",
      async (fault) => {
        await using managed = await WorkbenchManagedFixture.start(required(config));
        managed.grantFault = fault;
        using f = new WorkbenchFixture(false, 100000, await managed.binding());
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        const grant = validateContract(
          ManagedLeaseGrantSchema,
          JSON.parse(readFileSync(managed.privateBinding.worker.grant_file, "utf8")),
          "Actual faulted published grant"
        );
        expect(grant.operation_record_id).toBe(f.record().operation_record_id);
        if (fault === "request") {
          expect(grant.operation_request_sha256).toBe("d".repeat(64));
          expect(grant.lease).toEqual(f.record().lease);
          expect(grant.operation_request_sha256).not.toBe(f.directive.request_sha256);
        } else {
          expect(grant.operation_request_sha256).toBe(f.directive.request_sha256);
          expect(grant.lease.fencing_token_sha256).toBe("d".repeat(64));
          expect(grant.lease.fencing_token_sha256).not.toBe(
            required(f.record().lease).fencing_token_sha256
          );
        }
        expect(managed.commands()).toEqual([]);
        expect(managed.http.receipt().submissions).toEqual([]);
        expect(managed.http.receipt().executions).toEqual([]);
        expect(f.record().disposition).toMatchObject({
          remote_disposition: "proven_not_accepted",
          lease_disposition: "released",
        });
        expect(f.capacity.check(f.record())?.state).toBe("settled");
        expect(f.record().output_artifacts).toEqual([]);
        const receipt = managed.http.receipt();
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, new AbortController().signal);
        expect(managed.commands()).toEqual([]);
        expect(managed.http.receipt()).toEqual(receipt);
        report(f, managed, `wrong-grant-${fault}`);
      }
    );
    it("refuses wrong executable/helper/process/backend pins and unowned/released private commands before any execution", async () => {
      await using managed = await WorkbenchManagedFixture.start(required(config));
      const b = managed.privateBinding;
      await expect(
        VoicePrivateClient.connect({ ...b, helper_sha256: "0".repeat(64) }, "synthetic-backend")
      ).rejects.toThrow("helper pin");
      await expect(
        VoicePrivateClient.connect(
          { ...b, python: { ...b.python, sha256: "0".repeat(64) } },
          "synthetic-backend"
        )
      ).rejects.toThrow("helper pin");
      await expect(
        VoicePrivateClient.connect(
          {
            ...b,
            worker: {
              ...b.worker,
              process: { ...b.worker.process, start_ticks: b.worker.process.start_ticks + 1 },
            },
          },
          "synthetic-backend"
        )
      ).rejects.toThrow();
      await expect(VoicePrivateClient.connect(b, "wrong-backend")).rejects.toThrow("mismatch");
      const client = await VoicePrivateClient.connect(b, "synthetic-backend");
      try {
        await expect(
          client.command({
            op: "workbench",
            request: { schema_version: 1, command: { schema_version: 1, kind: "capabilities" } },
          })
        ).rejects.toThrow("not_owner");
      } finally {
        client.close();
      }
      const owner = await VoicePrivateClient.connect(b, "synthetic-backend");
      try {
        await owner.command({
          op: "acquire",
          owner_id: "fixture-negative",
          backend_binding_id: "synthetic-backend",
        });
        await owner.command({ op: "release" });
        await expect(
          owner.command({
            op: "workbench",
            request: { schema_version: 1, command: { schema_version: 1, kind: "capabilities" } },
          })
        ).rejects.toThrow();
      } finally {
        owner.close();
      }
      expect(managed.http.receipt().executions).toEqual([]);
      expect(managed.http.receipt().submissions).toEqual([]);
      const evidence = {
        scenario: "private-pins/ownership",
        helper_executable_process_backend_pins_refused: true,
        unowned_and_released_commands_refused: true,
        executions: 0,
        submissions: 0,
        allocation_meter_only: true,
        GPU_evidence: "absent",
      };
      writeFileSync(join(managed.http.root, "penny-evidence.json"), canonicalJson(evidence), {
        mode: 0o600,
      });
      console.info(canonicalJson(evidence));
    });
  }
);
function peerActivity(receipt: ReturnType<WorkbenchManagedFixture["http"]["receipt"]>) {
  return {
    submissions: receipt.submissions,
    executions: receipt.executions,
    cancellations: receipt.cancellations,
    lookups: receipt.lookups,
    faults: receipt.faults,
  };
}
function captured(f: WorkbenchFixture) {
  return validateContract(
    WorkbenchRawSchema,
    JSON.parse(f.store.read(required(f.record().operation_result_ref)).toString("utf8")),
    "Actual managed capture"
  );
}
function report(f: WorkbenchFixture, m: WorkbenchManagedFixture, scenario: string) {
  const record = f.record();
  const capacity = required(f.capacity.check(record));
  const evidence = {
    scenario,
    operation_id: f.directive.operation_id,
    record_id: record.operation_record_id,
    disposition: record.disposition,
    outputs: record.output_artifacts.map((r) => r.content_digest),
    workbench_commands: m.commands().length,
    executions: m.http.receipt().executions.length,
    allocation_meter_only: true,
    GPU_evidence: "absent",
  };
  const save = (name: string, bytes: string | Buffer) =>
    writeFileSync(join(m.http.root, name), bytes, { mode: 0o600 });
  save("penny-evidence.json", canonicalJson(evidence));
  save("penny-journal.json", canonicalJson(record));
  save("penny-capacity.json", canonicalJson(capacity));
  for (const [i, ref] of record.output_artifacts.entries())
    save(`penny-output-${i}.wav`, f.store.read(ref));
  if (record.operation_result_ref !== null)
    save("penny-raw.json", f.store.read(record.operation_result_ref));
  if (record.host_receipt_ref !== null)
    save("penny-receipt.json", f.store.read(record.host_receipt_ref));
  console.info(canonicalJson(evidence));
}

function verifyMaterialization(f: WorkbenchFixture) {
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
            throw new Error("Materialization cannot execute");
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
  materialize();
  for (const [i, t] of captured(f).captures.entries()) {
    const slots = executionState(c).slots;
    const source = required(slots.find((s) => s.slot === `audio_source-voice-${t.unit_id}`));
    expect(JSON.parse(f.store.read(source.ref).toString("utf8"))).toMatchObject({
      source_kind: "voice_studio",
      media_ref: { content_digest: t.audio.sha256 },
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
