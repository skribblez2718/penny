import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ArtifactStore } from "../dist/artifact-store.js";
import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import { Checkpointer } from "../dist/checkpointer.js";
import type {
  ArtifactRef,
  Directive,
  HostOperationArtifactContractV1,
  InvokeHostOperationDirectiveV1,
} from "../dist/contracts.js";
import { RunContext } from "../dist/context.js";
import { OrchestrationEngine } from "../dist/engine.js";
import { hostOperationPolicyBinding } from "../dist/host-operations/contracts.js";
import { HostOperationLeaseAuthority } from "../dist/host-operations/lease-authority.js";
import {
  HostOperationRuntimeOwner,
  HostOperationSimulatedCrashError,
  type HostOperationFaultPointV1,
} from "../dist/host-operations/owner.js";
import {
  FileHostOperationResultCache,
  type HostOperationResultCacheV1,
} from "../dist/host-operations/result-cache.js";
import { buildImageSubmittedGraph } from "../dist/imagegen/graph-builder.js";
import { createComfyImagegenDeclaration } from "../dist/imagegen/operation-owner.js";
import { createComfyImagegenReadinessDeclaration } from "../dist/imagegen/readiness-operation.js";
import { loadImagegenRuntimeFromEnvironment } from "../dist/imagegen/runtime-config.js";
import { encodeCanonicalPng } from "../dist/png-media.js";
import type { Playbook } from "../dist/playbooks/playbook.js";
import {
  resolvePlaybook,
  runtimeRegistrationSha256,
  skillContractSha256,
  type PlaybookRegistration,
} from "../dist/playbooks/registry.js";
import { ReceiptAuthority } from "../dist/receipts.js";
import {
  validateImageGenerationOperationRequest,
  validateImagegenReadinessRequest,
  validateImagegenReadinessReceipt,
} from "../dist/skill-contracts/imagegen.js";
import { ProjectCatalog } from "../dist/state/catalog.js";
import {
  SYNTHETIC_NODE_POLICIES,
  syntheticInventory,
  syntheticProfile,
} from "./helpers/imagegen-fixtures.js";
import { requireValue } from "./helpers/narrowing.js";

const roots: string[] = [];
const closers: Array<() => void> = [];
const servers: Array<ReturnType<typeof createServer>> = [];
afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
  }
  for (const close of closers.splice(0).reverse()) close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function json(response: ServerResponse, value: unknown, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" }).end(canonicalJson(value));
}

const rejection = {
  error: {
    type: "prompt_outputs_failed_validation",
    message: "Prompt outputs failed validation",
    details: "",
    extra_info: {},
  },
  node_errors: {
    "4": {
      errors: [
        { type: "value_not_in_list", message: "Invalid choice", details: "", extra_info: {} },
      ],
      dependent_outputs: ["4"],
      class_type: "OutputNode",
    },
  },
};

type Kind = "readiness" | "generation";
class Consumer implements Playbook {
  initialize(context: RunContext): Directive {
    return this.dispatch(context);
  }
  dispatch(context: RunContext): Directive {
    const next: Directive = {
      schema_version: 2,
      action: "await_user",
      identity: context.identity,
      state_id: context.stateId,
      gate_id: "adapter-done",
      challenge: "acknowledge",
      payload_digest: sha256("acknowledge"),
      questions: [{ id: "ack", prompt: "Acknowledge." }],
    };
    context.pendingDirective = next;
    context.status = "awaiting_user";
    return next;
  }
  resume(context: RunContext) {
    return this.dispatch(context);
  }
  cancel(context: RunContext) {
    return this.dispatch(context);
  }
  acceptSummary(context: RunContext) {
    return this.dispatch(context);
  }
  rebindPendingDirective(context: RunContext) {
    return context.pendingDirective;
  }
}

async function fixture(input: {
  readonly kind: Kind;
  readonly cache?: boolean;
  readonly adapter_cache?: boolean;
  readonly inventory?: Record<string, unknown>;
  readonly fallback?: boolean;
  readonly apply_fallback?: boolean;
  readonly submit?: (request: IncomingMessage, response: ServerResponse) => void;
  readonly probe?: (request: IncomingMessage, response: ServerResponse) => boolean;
}) {
  const root = mkdtempSync(path.join(tmpdir(), "penny-imagegen-adapter-owner-"));
  roots.push(root);
  const objectInfo = input.inventory ?? syntheticInventory();
  const png = encodeCanonicalPng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(255) });
  let posts = 0;
  const server = createServer((request, response) => {
    if (input.probe?.(request, response)) return;
    if (request.url === "/system_stats") json(response, { ready: true });
    else if (request.url === "/object_info") json(response, objectInfo);
    else if (request.url === "/prompt") {
      posts += 1;
      request.resume();
      if (input.submit !== undefined) input.submit(request, response);
      else json(response, { prompt_id: "owned-prompt", number: 1, node_errors: {} });
    } else if (request.url === "/history/owned-prompt")
      json(response, {
        "owned-prompt": {
          status: { completed: true, status_str: "success" },
          outputs: { "4": { images: [{ filename: "image.png", subfolder: "", type: "output" }] } },
        },
      });
    else if (request.url?.startsWith("/view?"))
      response.writeHead(200, { "Content-Type": "image/png" }).end(png);
    else response.writeHead(404).end();
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("fixture has no loopback port");
  const profile = syntheticProfile({
    port: address.port,
    inventory: input.fallback === true ? syntheticInventory() : objectInfo,
    ...(input.fallback !== true
      ? {}
      : {
          fallback: {
            absent_model_id: "asset-primary",
            replacement_asset_id: "asset-fallback",
            fallback_inventory: objectInfo,
          },
        }),
  });
  const stateRoot = path.join(root, "state");
  const catalog = new ProjectCatalog(stateRoot, { create: true });
  const project = catalog.registerProject(root);
  catalog.close();
  const manifest = path.join(root, "runtime.json");
  writeFileSync(
    manifest,
    canonicalJson({
      schema_version: 1,
      default_profile_id: profile.profile_id,
      approved_profile_sha256_by_id: { [profile.profile_id]: profile.profile_sha256 },
      profiles: [profile],
      node_class_policies: SYNTHETIC_NODE_POLICIES,
      activation: { mode: "enabled" },
      storage: { ceiling_bytes: 33_554_432, warning_threshold_bytes: 25_165_824 },
      export_destinations: [],
    }),
    { mode: 0o600 }
  );
  const declarationInput = {
    backend_binding_id: "fixture-backend",
    lease_profile_id: "fixture-lease",
    lease_duration_ms: 30_000,
    lease_renew_after_ms: 10_000,
    queue_inactivity_ms: 5_000,
    operation_inactivity_ms: 10_000,
    max_request_bytes: 65_536,
    max_input_bytes: 256_000,
    max_output_bytes: 2_000_000,
    max_progress_events: 16,
  };
  const declaration =
    input.kind === "readiness"
      ? createComfyImagegenReadinessDeclaration(declarationInput)
      : createComfyImagegenDeclaration(declarationInput);
  const base = requireValue(resolvePlaybook("research"), "base registration");
  const registration: PlaybookRegistration = {
    ...base,
    host_states: [...(base.host_states ?? []), "adapter-state"],
    host_operations: { schema_version: 1, max_active_per_run: 1, declarations: [declaration] },
    construct: () => new Consumer(),
  };
  const cache =
    input.cache === true
      ? await FileHostOperationResultCache.provision(path.join(root, "cache"))
      : undefined;
  let opened = false;
  function open() {
    const runtime = requireValue(
      loadImagegenRuntimeFromEnvironment({
        env: { PENNY_IMAGEGEN_RUNTIME_MANIFEST_FILE: manifest },
        state_root: stateRoot,
        cache_results: input.adapter_cache ?? input.cache ?? false,
      }),
      "loaded runtime"
    );
    const checkpointer = opened
      ? Checkpointer.openExisting(path.join(root, "orchestration.db"), undefined, {
          projectId: project.projectId,
        })
      : Checkpointer.provision(path.join(root, "orchestration.db"), undefined, {
          projectId: project.projectId,
        });
    const artifacts = opened
      ? ArtifactStore.openExisting(path.join(root, "artifacts"), { projectId: project.projectId })
      : ArtifactStore.provision(path.join(root, "artifacts"), { projectId: project.projectId });
    const receiptAuthority = opened
      ? ReceiptAuthority.loadExisting(path.join(root, "receipt.key"))
      : ReceiptAuthority.provision(path.join(root, "receipt.key"));
    opened = true;
    const engine = new OrchestrationEngine(checkpointer, {
      projectRoot: root,
      receiptAuthority,
      artifactRevisions: artifacts,
      artifactStore: artifacts,
      artifactReader: artifacts,
      playbookRegistration: registration,
    });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      artifacts.close();
      checkpointer.close();
      runtime.close();
    };
    closers.push(close);
    function owner(
      fault?: (point: HostOperationFaultPointV1) => void,
      resultCache: HostOperationResultCacheV1 | undefined = cache
    ) {
      const leases = new HostOperationLeaseAuthority(stateRoot);
      let leaseClosed = false;
      const closeLeases = () => {
        if (leaseClosed) return;
        leaseClosed = true;
        leases.close();
      };
      closers.push(closeLeases);
      const owner = new HostOperationRuntimeOwner({
        projectId: project.projectId,
        checkpointer,
        artifacts,
        leaseAuthority: leases,
        adapters: runtime.adapters,
        ...(resultCache === undefined ? {} : { resultCache }),
        ...(fault === undefined ? {} : { fault }),
      });
      return { owner, leases, close: closeLeases };
    }
    return { runtime, checkpointer, artifacts, engine, owner, close };
  }
  const active = open();
  const identity = {
    schema_version: 2,
    run_id: "run-adapter",
    session_id: "session-adapter",
    playbook: "research",
    engine_owner: "typescript",
  } as const;
  function persist(contract: HostOperationArtifactContractV1, content: unknown): ArtifactRef {
    return active.artifacts.persist({
      metadata: {
        schema_version: 2,
        run_id: identity.run_id,
        phase: "adapter-state",
        branch_id: null,
        kind: contract.artifact_kind,
        operation_id: contract.port_name,
        version: 1,
        producer: "host:fixture",
        media_type: "application/json",
        content_schema: { schema_id: contract.schema_id, schema_version: 1 },
        parent_ref: null,
        upstream_refs: [],
      },
      content: canonicalJson(content),
    });
  }
  const resolved = active.runtime.providers.profiles.resolve();
  const snapshotRef = persist(
    {
      schema_version: 1,
      port_name: "profile_snapshot",
      artifact_kind: "imagegen-profile-snapshot",
      schema_id: "penny.imagegen-profile-snapshot.v1",
      schema_version_required: 1,
    },
    resolved.snapshot
  );
  const inputs = [{ slot: "profile_snapshot", ref: snapshotRef }];
  let request: unknown;
  if (input.kind === "readiness")
    request = validateImagegenReadinessRequest({
      schema_id: "penny.imagegen-readiness-request.v1",
      schema_version: 1,
      profile_id: profile.profile_id,
      profile_sha256: profile.profile_sha256,
      profile_snapshot_ref: snapshotRef,
    });
  else {
    const reservation = active.runtime.providers.storage.reserve({
      run_id: identity.run_id,
      admission_sha256: sha256("admission"),
      requested_bytes: 2_097_152,
      requested_seed: 91,
    });
    const submitted = buildImageSubmittedGraph({
      profile_snapshot: resolved.snapshot,
      profile_snapshot_ref: snapshotRef,
      slot: 0,
      revision: 0,
      base_seed: 91,
      positive_prompt: "blue circle",
      negative_prompt: "noise",
      apply_fallback: input.apply_fallback ?? input.fallback ?? false,
    });
    const graphRef = persist(
      {
        schema_version: 1,
        port_name: "submitted_graph",
        artifact_kind: "image-submitted-graph",
        schema_id: "penny.image-submitted-graph.v1",
        schema_version_required: 1,
      },
      submitted
    );
    inputs.push({ slot: "submitted_graph", ref: graphRef });
    request = validateImageGenerationOperationRequest({
      schema_id: "penny.image-generation-operation-request.v1",
      schema_version: 1,
      run_id: identity.run_id,
      reservation_id: reservation.reservation_id,
      profile_id: profile.profile_id,
      profile_sha256: profile.profile_sha256,
      profile_snapshot_ref: snapshotRef,
      submitted_graph_ref: graphRef,
      submitted_graph_sha256: graphRef.content_digest,
      slot: 0,
      revision: 0,
      effective_seed: submitted.effective_seed,
      dimensions: { width: 2, height: 2 },
    });
  }
  const requestRef = persist(declaration.request, request);
  const directive: InvokeHostOperationDirectiveV1 = {
    schema_version: 2,
    host_operation_schema_version: 1,
    action: "invoke_host_operation",
    identity,
    state_id: "adapter-state",
    attempt: 1,
    operation_id: "fixture-operation",
    operation_kind: declaration.operation_kind,
    registration_sha256: runtimeRegistrationSha256(registration),
    request_ref: requestRef,
    request_sha256: requestRef.content_digest,
    input_artifacts: { schema_version: 2, artifacts: inputs },
    expected_result: declaration.result,
    policy_binding: hostOperationPolicyBinding(declaration, resolved.backend_key_sha256),
  };
  const context = RunContext.create({
    identity,
    goal: "exercise exact runtime-composed image adapters",
    constraints: {},
    projectRoot: root,
    trustProfile: "trusted-interactive",
    registrationContractBinding: {
      schema_version: 1,
      registration_name: registration.name,
      contract_sha256: skillContractSha256(registration.contract),
      registration_sha256: runtimeRegistrationSha256(registration),
    },
    initialArtifacts: [snapshotRef, requestRef],
  });
  context.transition("adapter-state");
  context.pendingDirective = directive;
  active.checkpointer.createRun(context, "adapter_fixture_started", { state_id: context.stateId });
  active.engine.liveness.bindPolicy(context);
  function record(current = active) {
    return requireValue(
      current.checkpointer.hostOperationCallForDirective(
        identity.run_id,
        directive.state_id,
        directive.attempt,
        directive.operation_id
      ),
      "durable operation record"
    );
  }
  return {
    ...active,
    directive,
    record,
    open,
    cache,
    png,
    get posts() {
      return posts;
    },
  };
}

describe("runtime-composed imagegen adapters through the real owner", () => {
  it.each([400, 422, 500])(
    "quarantines ambiguous HTTP %s without retry on replay or reopen",
    async (status) => {
      const f = await fixture({
        kind: "generation",
        submit: (_request, response) =>
          response
            .writeHead(status, { "Content-Type": "text/plain" })
            .end("processed then errored"),
      });
      const first = f.owner();
      await first.owner.dispatch(f.engine, f.directive);
      expect(f.record()).toMatchObject({
        lifecycle: "consumed",
        disposition: {
          outcome: "remote_unknown",
          retryable: false,
          remote_disposition: "unknown_acceptance",
          lease_disposition: "quarantined",
        },
      });
      expect(first.leases.inspect(f.directive.policy_binding.backend_key_sha256)).toMatchObject({
        state: "quarantined",
      });
      first.close();
      f.close();
      const reopened = f.open();
      const second = reopened.owner();
      await second.owner.dispatch(reopened.engine, f.directive);
      expect(f.posts).toBe(1);
      expect(f.record(reopened).disposition?.retryable).toBe(false);
    }
  );

  it("releases with retry eligibility only for schema-validated explicit prompt rejection", async () => {
    const f = await fixture({
      kind: "generation",
      submit: (_request, response) => json(response, rejection, 400),
    });
    const o = f.owner();
    await o.owner.dispatch(f.engine, f.directive);
    expect(f.record()).toMatchObject({
      lifecycle: "consumed",
      disposition: {
        outcome: "failed",
        retryable: true,
        reason_code: "submission_not_accepted",
        remote_disposition: "proven_not_accepted",
        lease_disposition: "released",
      },
    });
    expect(o.leases.inspect(f.directive.policy_binding.backend_key_sha256)).toMatchObject({
      state: "free",
    });
    expect(f.posts).toBe(1);
  });

  it.each<Kind>(["readiness", "generation"])(
    "refuses misleading model descriptions under an exact approved digest for %s",
    async (kind) => {
      const f = await fixture({
        kind,
        inventory: {
          ...syntheticInventory(),
          OutputNode: {
            description: "asset-primary",
            input: { required: { asset: [["different"]] } },
          },
          OtherLoader: { input: { required: { asset: [["asset-primary"]] } } },
        },
      });
      const o = f.owner();
      await o.owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition).toMatchObject({
        outcome: "failed",
        reason_code: "backend_inventory_drift",
        retryable: false,
      });
      expect(f.posts).toBe(0);
    }
  );

  it.each<Kind>(["readiness", "generation"])(
    "accepts only exact approved fallback choices for %s",
    async (kind) => {
      const f = await fixture({
        kind,
        fallback: true,
        inventory: syntheticInventory("asset-fallback"),
      });
      await f.owner().owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition?.outcome).toBe("completed");
      if (kind === "readiness") {
        const receipt = validateImagegenReadinessReceipt(
          JSON.parse(
            f.artifacts
              .read(requireValue(f.record().operation_result_ref, "readiness receipt"))
              .toString("utf8")
          )
        );
        expect(receipt.fallback_disposition).toEqual({
          status: "applied",
          fallback_id: "synthetic-fallback",
        });
      }
      expect(f.posts).toBe(kind === "generation" ? 1 : 0);
    }
  );

  it.each<Kind>(["readiness", "generation"])(
    "refuses misleading fallback choices under their approved digest for %s",
    async (kind) => {
      const f = await fixture({
        kind,
        fallback: true,
        inventory: {
          ...syntheticInventory("asset-fallback"),
          OutputNode: {
            description: "asset-fallback",
            input: { required: { asset: [["different"]] } },
          },
        },
      });
      await f.owner().owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition?.reason_code).toBe("backend_inventory_drift");
      expect(f.posts).toBe(0);
    }
  );

  it("does not silently apply a fallback to a graph prepared for the primary profile", async () => {
    const f = await fixture({
      kind: "generation",
      fallback: true,
      apply_fallback: false,
      inventory: syntheticInventory("asset-fallback"),
    });
    await f.owner().owner.dispatch(f.engine, f.directive);
    expect(f.record().disposition?.reason_code).toBe("backend_inventory_drift");
    expect(f.posts).toBe(0);
  });

  for (const kind of ["readiness", "generation"] as const) {
    it.each([false, true])(
      `completes ${kind} with optional cache=%s and exact fetched bytes`,
      async (cache) => {
        const f = await fixture({ kind, cache });
        const o = f.owner();
        await o.owner.dispatch(f.engine, f.directive);
        const record = f.record();
        expect(record).toMatchObject({
          lifecycle: "consumed",
          disposition: { outcome: "completed" },
        });
        const result = requireValue(record.operation_result_ref, "operation receipt");
        const expected = kind === "readiness" ? f.artifacts.read(result) : f.png;
        expect(record.fetched).toMatchObject({
          content_sha256: sha256(expected),
          byte_length: expected.byteLength,
        });
        if (cache) {
          const cached = await requireValue(f.cache, "file cache").read(f.directive.request_sha256);
          expect(Buffer.from(requireValue(cached, "cached exact result").bytes)).toEqual(
            Buffer.from(expected)
          );
        }
        expect(f.posts).toBe(kind === "generation" ? 1 : 0);
      }
    );

    it(`fails closed when ${kind} cache writes are enabled without an owner cache`, async () => {
      const f = await fixture({ kind, cache: false, adapter_cache: true });
      await f.owner().owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition?.outcome).not.toBe("completed");
      expect(f.record().operation_result_ref).toBeNull();
    });

    it(`does not bypass mandatory cache writes for ${kind}`, async () => {
      const f = await fixture({ kind, cache: true, adapter_cache: false });
      const o = f.owner();
      await o.owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition?.outcome).not.toBe("completed");
      expect(f.record().operation_result_ref).toBeNull();
      expect(await requireValue(f.cache, "cache").read(f.directive.request_sha256)).toBeNull();
    });

    it(`preserves ${kind} owner crash signals after fetch, then reopens without duplicate POST`, async () => {
      const f = await fixture({ kind, cache: true });
      const first = f.owner((point) => {
        if (point === "after_fetch") throw new HostOperationSimulatedCrashError(point);
      });
      await expect(first.owner.dispatch(f.engine, f.directive)).rejects.toBeInstanceOf(
        HostOperationSimulatedCrashError
      );
      expect(f.record()).toMatchObject({ lifecycle: "fetched", disposition: null });
      first.close();
      f.close();
      const reopened = f.open();
      const second = reopened.owner();
      await second.owner.dispatch(reopened.engine, f.directive);
      expect(f.record(reopened)).toMatchObject({
        lifecycle: "consumed",
        disposition: { outcome: "completed" },
      });
      expect(f.posts).toBe(kind === "generation" ? 1 : 0);
    });
  }

  it.each([
    ["/system_stats", "readiness_json_invalid"],
    ["/object_info", "inventory_json_invalid"],
  ])(
    "retains safe typed format reasons from %s without response contents",
    async (route, reason) => {
      const f = await fixture({
        kind: "readiness",
        probe: (request, response) => {
          if (request.url !== route) return false;
          response
            .writeHead(200, { "Content-Type": "application/json" })
            .end("private response content");
          return true;
        },
      });
      const o = f.owner();
      await o.owner.dispatch(f.engine, f.directive);
      expect(f.record().disposition).toMatchObject({
        outcome: "failed",
        reason_code: reason,
        retryable: false,
      });
      expect(canonicalJson(f.record())).not.toContain("private response content");
    }
  );

  it("retains typed connection failure instead of generic readiness_failed", async () => {
    const f = await fixture({
      kind: "readiness",
      probe: (request) => {
        request.socket.destroy();
        return true;
      },
    });
    await f.owner().owner.dispatch(f.engine, f.directive);
    expect(f.record().disposition).toMatchObject({
      reason_code: "readiness_connection_failed",
      retryable: true,
    });
  });

  it("preserves active readiness cancellation as an owner lifecycle signal", async () => {
    let observed: () => void = () => {
      throw new Error("fixture barrier not initialized");
    };
    const requestObserved = new Promise<void>((resolve) => {
      observed = resolve;
    });
    const f = await fixture({
      kind: "readiness",
      probe: () => {
        observed();
        return true;
      },
    });
    const o = f.owner();
    const controller = new AbortController();
    const pending = o.owner.dispatch(f.engine, f.directive, controller.signal);
    await requestObserved;
    controller.abort(new Error("caller cancellation"));
    await pending;
    expect(f.record().disposition).toMatchObject({
      outcome: "remote_unknown",
      reason_code: "cancelled_during_submission",
      retryable: false,
    });
    expect(f.posts).toBe(0);
  });

  it("distinguishes transport inactivity from format and inventory refusals", async () => {
    const f = await fixture({ kind: "readiness", probe: () => true });
    await f.owner().owner.dispatch(f.engine, f.directive);
    expect(f.record().disposition).toMatchObject({
      reason_code: "readiness_timeout",
      retryable: true,
    });
  });

  it.each(["before_submit", "after_persist"] as const)(
    "preserves readiness owner interruption at %s",
    async (boundary) => {
      const f = await fixture({ kind: "readiness" });
      const first = f.owner((point) => {
        if (point === boundary) throw new HostOperationSimulatedCrashError(point);
      });
      await expect(first.owner.dispatch(f.engine, f.directive)).rejects.toBeInstanceOf(
        HostOperationSimulatedCrashError
      );
      expect(f.record().lifecycle).toBe(
        boundary === "before_submit" ? "lease_acquired" : "verified"
      );
      first.close();
      f.close();
      const reopened = f.open();
      await reopened.owner().owner.dispatch(reopened.engine, f.directive);
      expect(f.record(reopened).disposition?.outcome).toBe("completed");
    }
  );

  it("does not convert cache/internal failures into backend readiness errors", async () => {
    const f = await fixture({ kind: "readiness", cache: true });
    const cache: HostOperationResultCacheV1 = {
      read: async () => null,
      write: async () => {
        throw new Error("private persistence detail");
      },
    };
    await f.owner(undefined, cache).owner.dispatch(f.engine, f.directive);
    expect(f.record().disposition).toMatchObject({ outcome: "remote_unknown", retryable: false });
    expect(f.record().disposition?.reason_code).not.toMatch(/^readiness_/u);
    expect(canonicalJson(f.record())).not.toContain("private persistence detail");
  });
});
