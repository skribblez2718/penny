import { readdirSync, statSync } from "node:fs";
import path from "node:path";
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostOperationSimulatedCrashError } from "../dist/host-operations/owner.js";
import { ArtifactRefSchema, validateContract, type ArtifactRef } from "../dist/contracts.js";
import { validateImageSlotLedger } from "../dist/imagegen/slot-ledger.js";
import {
  validateHostOperationResult,
  validateHostOperationReceipt,
  type HostOperationAdapterV1,
  type HostOperationDispositionV1,
} from "../dist/host-operations/contracts.js";
import {
  closeLifecycleFixture,
  lifecycleFixture,
  reopenLifecycleFixture,
  readinessAdapter,
} from "./helpers/imagegen-lifecycle-fixture.js";

import { ComfyHttpClient } from "../dist/imagegen/comfy-client.js";
import { ComfyImagegenOperationAdapter } from "../dist/imagegen/operation-owner.js";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import { encodeCanonicalPng } from "../dist/png-media.js";
import { generationAdapter } from "./helpers/imagegen-lifecycle-fixture.js";
import { syntheticInventory } from "./helpers/imagegen-fixtures.js";
import { ImagegenPlaybook } from "../dist/playbooks/imagegen.js";

afterEach(() => {
  vi.restoreAllMocks();
  closeLifecycleFixture();
});

function bytes(root: string): number {
  return readdirSync(root, { withFileTypes: true }).reduce(
    (sum, entry) =>
      sum +
      (entry.isDirectory()
        ? bytes(path.join(root, entry.name))
        : statSync(path.join(root, entry.name)).size),
    0
  );
}
function assertRetained(active: ReturnType<typeof lifecycleFixture>): void {
  using db = new DatabaseSync(path.join(active.root, "storage/imagegen-storage.sqlite"), {
    readOnly: true,
  });
  const row = db
    .prepare(
      "SELECT SUM(committed_bytes) AS bytes, SUM(CASE WHEN state='active' THEN reserved_bytes ELSE committed_bytes END) AS used FROM imagegen_storage_reservations"
    )
    .get();
  expect(row?.bytes).toBe(bytes(path.join(active.root, "artifacts/objects")));
  expect(row?.used).toBe(row?.bytes);
}
function json(active: ReturnType<typeof lifecycleFixture>, ref: ArtifactRef): unknown {
  return JSON.parse(active.artifacts.readById(ref.artifact_id).toString("utf8"));
}
function stopped(stage: "queued" | "guarded" | "accepted" | "fetched"): HostOperationAdapterV1 {
  const unknown = stage === "guarded" || stage === "accepted";
  const disposition: HostOperationDispositionV1 = unknown
    ? {
        outcome: "remote_unknown",
        remote_disposition: stage === "guarded" ? "unknown_acceptance" : "may_continue",
        lease_disposition: "quarantined",
        retryable: false,
        reason_code: "cancelled_remote_unconfirmed",
      }
    : {
        outcome: "cancelled",
        remote_disposition: stage === "queued" ? "proven_not_accepted" : "proven_terminal",
        lease_disposition: "released",
        retryable: false,
        reason_code: "cancelled_with_terminal_proof",
      };
  return {
    adapter_id: "imagegen.comfyui-adapter.v1",
    inspectRequest: ({ directive }) => ({
      schema_version: 1,
      operation_kind: directive.operation_kind,
      adapter_id: directive.policy_binding.adapter_id,
      backend_binding_id: directive.policy_binding.backend_binding_id,
      backend_key_sha256: directive.policy_binding.backend_key_sha256,
    }),
    run: async (context) => {
      if (stage !== "queued") context.beginSubmission();
      if (stage === "accepted" || stage === "fetched")
        context.recordRemoteAccepted("exact-cancelled-job");
      if (stage === "fetched")
        context.recordFetched({
          schema_version: 1,
          content_sha256: "a".repeat(64),
          byte_length: 0,
          item_count: 0,
          poll_count: 1,
        });
      return { disposition, operation_result_ref: null, output_artifacts: [] };
    },
  };
}

describe("imagegen domain lifecycle truth and retained bytes", () => {
  it.each(["identity", "kind", "registration"] as const)(
    "rejects a retained diagnostic receipt with conflicting %s",
    async (field) => {
      const active = lifecycleFixture({ count: 1 });
      const readiness = active.start();
      if (readiness.action !== "invoke_host_operation") throw new Error("missing readiness");
      await active.hostOperations.dispatch(active.engine, readiness);
      const context = active.checkpointer.loadRun(active.identity);
      const originalRef = context.selectedArtifacts.find(
        (ref) => ref.kind === "host-operation-receipt"
      );
      if (originalRef === undefined) throw new Error("missing exact readiness receipt");
      const original = validateHostOperationReceipt(json(active, originalRef));
      const forged = validateHostOperationReceipt({
        ...original,
        ...(field === "identity"
          ? { identity: { ...original.identity, run_id: "different-run" } }
          : {}),
        ...(field === "kind" ? { operation_kind: "different.operation.v1" } : {}),
        ...(field === "registration" ? { registration_sha256: "a".repeat(64) } : {}),
      });
      const ref = active.artifacts.persist({
        metadata: {
          schema_version: 2,
          run_id: active.identity.run_id,
          phase: "diagnostic-fixture",
          branch_id: null,
          kind: "host-operation-receipt",
          operation_id: "conflicting-diagnostic",
          version: 1,
          producer: "host:diagnostic-fixture",
          media_type: "application/json",
          parent_ref: null,
          upstream_refs: [],
        },
        content: canonicalJson(forged),
      });
      context.selectedArtifacts.push(ref);
      const playbook = new ImagegenPlaybook(active.artifacts, active.artifacts, active.providers);
      expect(() => playbook.cancel(context, "cancel fixture")).toThrow(
        "settled diagnostic evidence conflicts"
      );
    }
  );

  it.each([undefined, "vera", "carren"] as const)(
    "accounts owner, worker, host and repair outputs on %s success",
    async (repairCritic) => {
      const active = lifecycleFixture({
        count: 2,
        ...(repairCritic === undefined ? {} : { repairCritic }),
      });
      const terminal = await active.runner.runUntilBoundary(active.start());
      expect(terminal.action).toBe("complete");
      expect(active.calls).toHaveLength(repairCritic === undefined ? 2 : 3);
      assertRetained(active);
      const before = bytes(path.join(active.root, "artifacts/objects"));
      expect(
        active.engine.handle({ schema_version: 2, action: "recover", identity: active.identity })
      ).toEqual(terminal);
      expect(bytes(path.join(active.root, "artifacts/objects"))).toBe(before);
      assertRetained(active);
    }
  );

  it("preserves safe readiness reason and exact settled evidence without invoking cognition", async () => {
    const base = readinessAdapter();
    const active = lifecycleFixture({
      readiness: {
        ...base,
        run: async () => ({
          disposition: {
            outcome: "failed",
            remote_disposition: "proven_not_accepted",
            lease_disposition: "released",
            retryable: false,
            reason_code: "backend_inventory_drift",
          },
          operation_result_ref: null,
          output_artifacts: [],
        }),
      },
    });
    const terminal = await active.runner.runUntilBoundary(active.start());
    if (terminal.action !== "incomplete") throw new Error("readiness refusal was not terminal");
    expect(terminal.unresolved).toContain("imagegen readiness:backend_inventory_drift");
    expect(terminal.result.operation_diagnostic).toMatchObject({
      stage: "preflight",
      reason_code: "backend_inventory_drift",
      retryable: false,
      remote_disposition: "proven_not_accepted",
      lease_disposition: "released",
    });
    expect(
      terminal.artifacts.filter((ref) =>
        ["host-operation-result", "host-operation-receipt"].includes(ref.kind)
      )
    ).toHaveLength(2);
    expect(active.model.states).toEqual([]);
    expect(active.calls).toEqual([]);
    assertRetained(active);
    expect(
      active.engine.handle({ schema_version: 2, action: "recover", identity: active.identity })
    ).toEqual(terminal);
  });

  it.each(["queued", "guarded", "accepted", "fetched"] as const)(
    "reconciles exact %s cancellation into the slot and replay",
    async (stage) => {
      const active = lifecycleFixture({ count: 1, generation: stopped(stage) });
      const terminal = await active.runner.runUntilBoundary(active.start());
      if (terminal.action !== "cancelled") throw new Error("missing cancellation terminal");
      const unknown = stage === "guarded" || stage === "accepted";
      expect(terminal.result.remote_may_continue).toBe(unknown);
      const state = active.checkpointer.loadRun(active.identity).playbookData;
      const ledger = validateImageSlotLedger(state.ledger);
      expect(ledger.slots[0]).toMatchObject({
        state: unknown ? "remote_unknown" : "cancelled",
        remote_may_continue: unknown,
        lease_disposition: unknown ? "quarantined" : "released",
      });
      const ref = validateContract(
        ArtifactRefSchema,
        ledger.slots[0]?.operation_receipt_ref,
        "cancellation evidence"
      );
      const result = validateHostOperationResult(json(active, ref));
      expect(result.disposition.lease_disposition).toBe(unknown ? "quarantined" : "released");
      const record = active.checkpointer.hostOperationCallForDirective(
        active.identity.run_id,
        result.state_id,
        result.attempt,
        result.operation_id
      );
      expect(record?.lifecycle).toBe("consumed");
      expect(record?.disposition).toEqual(result.disposition);
      expect(terminal.result.operation_diagnostic).toMatchObject({
        platform_result_ref: ref,
        reason_code: result.disposition.reason_code,
      });
      assertRetained(active);
      expect(
        active.engine.handle({ schema_version: 2, action: "recover", identity: active.identity })
      ).toEqual(terminal);
    }
  );

  it.each(["guarded", "accepted", "fetched"] as const)(
    "projects actual caller-signal cancellation at %s",
    async (stage) => {
      const controller = new AbortController();
      const adapter: HostOperationAdapterV1 = {
        ...generationAdapter([]),
        run: async (context) => {
          context.beginSubmission();
          if (stage !== "guarded") context.recordRemoteAccepted("signal-cancelled-job");
          if (stage === "fetched")
            context.recordFetched({
              schema_version: 1,
              content_sha256: "a".repeat(64),
              byte_length: 0,
              item_count: 0,
              poll_count: 1,
            });
          controller.abort(new Error("caller cancellation fixture"));
          throw new Error("adapter interrupted at exact milestone");
        },
      };
      const active = lifecycleFixture({ count: 1, generation: adapter });
      const terminal = await active.runner.runUntilBoundary(active.start(), controller.signal);
      if (terminal.action !== "cancelled") throw new Error("missing caller cancellation");
      const unknown = stage !== "fetched";
      expect(terminal.result.remote_may_continue).toBe(unknown);
      expect(
        validateImageSlotLedger(active.checkpointer.loadRun(active.identity).playbookData.ledger)
          .slots[0]
      ).toMatchObject({
        state: unknown ? "remote_unknown" : "cancelled",
        remote_may_continue: unknown,
      });
      assertRetained(active);
    }
  );

  it("settles actual FIFO-queued cancellation without entering the generation adapter or releasing another owner", async () => {
    const adapter = generationAdapter([]),
      run = vi.spyOn(adapter, "run");
    const active = lifecycleFixture({ count: 1, generation: adapter });
    let pending = active.start();
    while (pending.action === "invoke_agent" || pending.action === "invoke_host_operation") {
      if (pending.action === "invoke_host_operation") {
        if (pending.operation_kind === "imagegen.comfyui-generate.v1") break;
        pending = await active.hostOperations.dispatch(active.engine, pending);
      } else {
        pending = active.engine.acceptWorkerResults(
          active.identity,
          await active.workers.execute(pending)
        );
      }
    }
    if (
      pending.action !== "invoke_host_operation" ||
      pending.operation_kind !== "imagegen.comfyui-generate.v1"
    )
      throw new Error("missing generation queue boundary");
    const controller = new AbortController();
    const competitor = {
      operation_record_id: "hop_" + "d".repeat(64),
      backend_key_sha256: pending.policy_binding.backend_key_sha256,
      project_id: active.projectId,
      run_id: "other-run",
      state_id: pending.state_id,
      attempt: 1,
      operation_id: "other-operation",
      registration_sha256: pending.registration_sha256,
      request_sha256: "b".repeat(64),
      duration_ms: 120_000,
      queue_inactivity_expires_at_ms: Date.now() + 120_000,
    };
    const acquired = active.leases.tryAcquire(competitor);
    if (acquired.kind !== "acquired") throw new Error("missing competitor lease");
    const acquire = active.leases.tryAcquire.bind(active.leases);
    vi.spyOn(active.leases, "tryAcquire").mockImplementation((request, now) => {
      const result = acquire(request, now);
      if (request.run_id === active.identity.run_id && result.kind === "waiting")
        controller.abort(new Error("cancel exact queued operation"));
      return result;
    });
    const terminal = await active.hostOperations.dispatch(
      active.engine,
      pending,
      controller.signal
    );
    if (terminal.action !== "cancelled") throw new Error("missing queued cancellation");
    expect(terminal.result.remote_may_continue).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(
      validateImageSlotLedger(active.checkpointer.loadRun(active.identity).playbookData.ledger)
        .slots[0]?.state
    ).toBe("cancelled");
    expect(active.leases.ownedActive(competitor)?.lease).toEqual(acquired.active.lease);
    assertRetained(active);
  });

  it.each(["valid", "invalid"] as const)(
    "accounts real PNG adapter %s output without network access",
    async (media) => {
      const generation: HostOperationAdapterV1 = {
        ...generationAdapter([]),
        run: async (context) => {
          const adapter = new ComfyImagegenOperationAdapter({
            profiles: active.providers.profiles,
            storage: active.providers.storage,
            client_factory: (endpoint, limits) => {
              const client = new ComfyHttpClient(endpoint, limits);
              const inventory = syntheticInventory();
              vi.spyOn(client, "ready").mockResolvedValue("f".repeat(64));
              vi.spyOn(client, "inventory").mockResolvedValue({
                object_info: inventory,
                sha256: sha256(canonicalJson(inventory)),
                class_types: new Set(Object.keys(inventory)),
                scalar_strings: new Set(["asset-primary"]),
              });
              vi.spyOn(client, "submit").mockResolvedValue("no-network-job");
              vi.spyOn(client, "history").mockResolvedValue({
                state: "completed",
                image: { filename: "image.png", subfolder: "", type: "output" },
              });
              vi.spyOn(client, "fetchImage").mockResolvedValue({
                status: 200,
                media_type: "image/png",
                bytes:
                  media === "valid"
                    ? Buffer.from(
                        encodeCanonicalPng({ width: 2, height: 2, rgba: Buffer.alloc(16, 255) })
                      )
                    : Buffer.from("not PNG bytes"),
              });
              return client;
            },
          });
          return adapter.run(context);
        },
      };
      const active = lifecycleFixture({ count: 1, generation });
      const terminal = await active.runner.runUntilBoundary(active.start());
      expect(terminal.action).toBe(media === "valid" ? "complete" : "incomplete");
      if (media === "invalid") {
        if (terminal.action !== "incomplete")
          throw new Error("invalid PNG did not stop incomplete");
        const slot = validateImageSlotLedger(
          active.checkpointer.loadRun(active.identity).playbookData.ledger
        ).slots[0];
        expect(slot?.state).toBe("downloaded_invalid");
        expect(active.model.reviews).toEqual([]);
        expect(terminal.artifacts.some((ref) => ref.kind === "generated-image")).toBe(false);
      }
      assertRetained(active);
    }
  );

  it("reopens all storage owners during persistence without resubmission or double debit", async () => {
    const active = lifecycleFixture({ count: 2, interruptOnGeneration: 2 });
    await expect(active.runner.runUntilBoundary(active.start())).rejects.toThrow(
      HostOperationSimulatedCrashError
    );
    const recovered = reopenLifecycleFixture(active);
    const next = recovered.engine.handle({
      schema_version: 2,
      action: "recover",
      identity: active.identity,
    });
    expect((await recovered.runner.runUntilBoundary(next)).action).toBe("complete");
    expect(active.calls).toHaveLength(2);
    assertRetained(recovered);
  });

  it("reopens settled quarantined cancellation and consumes exact disposition once", async () => {
    const adapter = stopped("accepted");
    const active = lifecycleFixture({
      count: 1,
      generation: adapter,
      fault: (point, kind) => {
        if (point === "before_consume" && kind === "imagegen.comfyui-generate.v1")
          throw new HostOperationSimulatedCrashError(point);
      },
    });
    await expect(active.runner.runUntilBoundary(active.start())).rejects.toThrow(
      HostOperationSimulatedCrashError
    );
    const recovered = reopenLifecycleFixture(active, {
      ...adapter,
      run: async () => {
        throw new Error("settled cancellation must not reenter adapter");
      },
    });
    const next = recovered.engine.handle({
      schema_version: 2,
      action: "recover",
      identity: active.identity,
    });
    const terminal = await recovered.runner.runUntilBoundary(next);
    if (terminal.action !== "cancelled") throw new Error("missing recovered cancellation");
    expect(terminal.result.remote_may_continue).toBe(true);
    expect(
      validateImageSlotLedger(recovered.checkpointer.loadRun(active.identity).playbookData.ledger)
        .slots[0]?.state
    ).toBe("remote_unknown");
    assertRetained(recovered);
  });

  it.each([1, 8, 9, 10])(
    "admits and exports the complete count=%s set through the real host declaration",
    async (count) => {
      const active = lifecycleFixture({ count, export: true });
      const terminal = await active.runner.runUntilBoundary(active.start());
      expect(terminal.action).toBe("complete");
      expect(readdirSync(path.join(active.exportRoot, "run-output"))).toHaveLength(count + 2);
      expect(active.calls).toHaveLength(count);
      assertRetained(active);
    }
  );
});
