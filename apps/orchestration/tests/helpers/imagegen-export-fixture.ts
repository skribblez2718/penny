import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ArtifactStore } from "../../dist/artifact-store.js";
import { canonicalJson, sha256 } from "../../dist/canonical-json.js";
import { Checkpointer } from "../../dist/checkpointer.js";
import type { Directive, InvokeHostOperationDirectiveV1 } from "../../dist/contracts.js";
import { RunContext } from "../../dist/context.js";
import { OrchestrationEngine } from "../../dist/engine.js";
import { hostOperationPolicyBinding } from "../../dist/host-operations/contracts.js";
import { HostOperationLeaseAuthority } from "../../dist/host-operations/lease-authority.js";
import {
  HostOperationRuntimeOwner,
  type HostOperationRuntimeOwnerOptions,
} from "../../dist/host-operations/owner.js";
import { FileHostOperationResultCache } from "../../dist/host-operations/result-cache.js";
import {
  createImagegenExportDeclaration,
  IMAGEGEN_EXPORT_ADAPTER_ID,
  IMAGEGEN_EXPORT_OPERATION_REQUEST_CONTRACT,
  ImagegenExportOperationAdapter,
} from "../../dist/imagegen/export-operation.js";
import {
  StaticImagegenExportRegistry,
  type ImagegenExportFaultPointV1,
} from "../../dist/imagegen/export-registry.js";
import type { ImagegenExportRegistry } from "../../dist/imagegen/types.js";
import type { Playbook } from "../../dist/playbooks/playbook.js";
import {
  resolvePlaybook,
  runtimeRegistrationSha256,
  skillContractSha256,
  type PlaybookRegistration,
} from "../../dist/playbooks/registry.js";
import { ReceiptAuthority } from "../../dist/receipts.js";
import { ProjectCatalog } from "../../dist/state/catalog.js";
import { requireValue } from "./narrowing.js";

const STATE = "export-fixture-state";

class ExportConsumer implements Playbook {
  initialize(context: RunContext): Directive {
    return this.dispatch(context);
  }
  dispatch(context: RunContext): Directive {
    if (context.pendingDirective !== null) return context.pendingDirective;
    const receipt = requireValue(
      context.selectedArtifacts.find((ref) => ref.kind === "host-operation-receipt"),
      "owner receipt"
    );
    const next: Directive = {
      schema_version: 2,
      action: "await_user",
      identity: context.identity,
      state_id: context.stateId,
      gate_id: "export-done",
      challenge: "export-ack",
      payload_digest: receipt.content_digest,
      questions: [{ id: "ack", prompt: "Acknowledge export evidence." }],
    };
    context.status = "awaiting_user";
    context.pendingDirective = next;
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

function registration(): PlaybookRegistration {
  const base = requireValue(resolvePlaybook("research"), "research registration");
  return {
    ...base,
    host_states: [...(base.host_states ?? []), STATE],
    host_operations: {
      schema_version: 1,
      max_active_per_run: 1,
      declarations: [
        createImagegenExportDeclaration({
          backend_binding_id: "fixture-export",
          lease_profile_id: "fixture-export-lease",
          lease_duration_ms: 30_000,
          lease_renew_after_ms: 10_000,
          queue_inactivity_ms: 5000,
          operation_inactivity_ms: 60_000,
          max_request_bytes: 65_536,
          max_input_artifacts: 12,
          max_input_bytes: 65_536,
          max_output_bytes: 65_536,
          max_progress_events: 64,
        }),
      ],
    },
    construct: () => new ExportConsumer(),
  };
}

export function createExportFixtureRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "penny-export-recovery-"));
  const catalog = new ProjectCatalog(path.join(root, "state"), { create: true });
  const project = catalog.registerProject(root);
  catalog.close();
  Checkpointer.provision(path.join(root, "orchestration.db"), undefined, {
    projectId: project.projectId,
  }).close();
  ArtifactStore.provision(path.join(root, "artifacts"), { projectId: project.projectId }).close();
  ReceiptAuthority.provision(path.join(root, "receipt.key"));
  mkdirSync(path.join(root, "exports"), { mode: 0o700 });
  return root;
}

export async function openExportFixture(
  root: string,
  options: {
    readonly cache?: boolean;
    readonly cacheOverride?: HostOperationRuntimeOwnerOptions["resultCache"];
    readonly ownerFault?: HostOperationRuntimeOwnerOptions["fault"];
    readonly exportFault?: (point: ImagegenExportFaultPointV1) => void;
  } = {}
) {
  const catalog = new ProjectCatalog(path.join(root, "state"), { create: false });
  const project = catalog.registerProject(root);
  catalog.close();
  const checkpointer = Checkpointer.openExisting(path.join(root, "orchestration.db"), undefined, {
    projectId: project.projectId,
  });
  const artifacts = ArtifactStore.openExisting(path.join(root, "artifacts"), {
    projectId: project.projectId,
  });
  const activeRegistration = registration();
  const engine = new OrchestrationEngine(checkpointer, {
    projectRoot: root,
    receiptAuthority: ReceiptAuthority.loadExisting(path.join(root, "receipt.key")),
    artifactRevisions: artifacts,
    artifactStore: artifacts,
    artifactReader: artifacts,
    playbookRegistration: activeRegistration,
  });
  const registry = new StaticImagegenExportRegistry(
    [
      {
        destination_id: "fixture-destination",
        root: path.join(root, "exports"),
        max_files: 12,
        max_bytes: 65_536,
      },
    ],
    options.exportFault === undefined ? {} : { fault: options.exportFault }
  );
  const leases = new HostOperationLeaseAuthority(path.join(root, "state"));
  const cache =
    options.cacheOverride ??
    (options.cache === true
      ? await FileHostOperationResultCache.provision(path.join(root, "cache"))
      : undefined);
  const owner = new HostOperationRuntimeOwner({
    projectId: project.projectId,
    checkpointer,
    artifacts,
    leaseAuthority: leases,
    adapters: new Map([[IMAGEGEN_EXPORT_ADAPTER_ID, new ImagegenExportOperationAdapter(registry)]]),
    ...(cache === undefined ? {} : { resultCache: cache }),
    ...(options.ownerFault === undefined ? {} : { fault: options.ownerFault }),
  });
  return {
    root,
    checkpointer,
    artifacts,
    engine,
    registry,
    owner,
    leases,
    registration: activeRegistration,
    record(directive: InvokeHostOperationDirectiveV1) {
      return requireValue(
        checkpointer.hostOperationCallForDirective(
          directive.identity.run_id,
          directive.state_id,
          directive.attempt,
          directive.operation_id
        ),
        "export owner record"
      );
    },
    close() {
      leases.close();
      artifacts.close();
      checkpointer.close();
    },
  };
}

export function prepareExportRun(
  fixture: Awaited<ReturnType<typeof openExportFixture>>,
  runId: string,
  directoryName = "output"
) {
  const identity = {
    schema_version: 2 as const,
    run_id: runId,
    session_id: `session-${runId}`,
    playbook: "research",
    engine_owner: "typescript" as const,
  };
  const payloads = [
    Buffer.from("exact candidate bytes"),
    Buffer.from("exact selected bytes"),
    Buffer.from("exact manifest bytes"),
  ];
  const names = ["candidate-0.png", "selected.png", "manifest.json"];
  const files = payloads.map((content, index) => ({
    filename: requireValue(names[index], "fixture filename"),
    source_ref: fixture.artifacts.persist({
      metadata: {
        schema_version: 2,
        run_id: runId,
        phase: STATE,
        branch_id: null,
        kind: "export-fixture-input",
        operation_id: `input-${index}-${runId}`,
        version: 1,
        producer: "host:fixture",
        media_type: "application/octet-stream",
        parent_ref: null,
        upstream_refs: [],
      },
      content,
    }),
  }));
  const request = {
    schema_id: "penny.imagegen-export-operation-request.v1",
    schema_version: 1,
    run_id: runId,
    export: { destination_id: "fixture-destination", directory_name: directoryName },
    files,
    selected_filename: "selected.png",
  };
  const contract = IMAGEGEN_EXPORT_OPERATION_REQUEST_CONTRACT;
  const requestRef = fixture.artifacts.persist({
    metadata: {
      schema_version: 2,
      run_id: runId,
      phase: STATE,
      branch_id: null,
      kind: contract.artifact_kind,
      operation_id: `export-request-${runId}`,
      version: 1,
      producer: "host:fixture",
      media_type: "application/json",
      parent_ref: null,
      upstream_refs: [],
      content_schema: { schema_id: contract.schema_id, schema_version: 1 },
    },
    content: canonicalJson(request),
  });
  const declaration = requireValue(
    fixture.registration.host_operations?.declarations[0],
    "export declaration"
  );
  const directive: InvokeHostOperationDirectiveV1 = {
    schema_version: 2,
    host_operation_schema_version: 1,
    action: "invoke_host_operation",
    identity,
    state_id: STATE,
    attempt: 1,
    operation_id: `export-${runId}`,
    operation_kind: declaration.operation_kind,
    registration_sha256: runtimeRegistrationSha256(fixture.registration),
    request_ref: requestRef,
    request_sha256: requestRef.content_digest,
    input_artifacts: {
      schema_version: 2,
      artifacts: files.map((file, index) => ({ slot: `file-${index}`, ref: file.source_ref })),
    },
    expected_result: declaration.result,
    policy_binding: hostOperationPolicyBinding(
      declaration,
      sha256(canonicalJson({ destination_id: request.export.destination_id }))
    ),
  };
  const context = RunContext.create({
    identity,
    goal: "verify exact export publication recovery",
    constraints: {},
    projectRoot: fixture.root,
    trustProfile: "trusted-interactive",
    registrationContractBinding: {
      schema_version: 1,
      registration_name: fixture.registration.name,
      contract_sha256: skillContractSha256(fixture.registration.contract),
      registration_sha256: runtimeRegistrationSha256(fixture.registration),
    },
    initialArtifacts: [requestRef, ...files.map((file) => file.source_ref)],
  });
  context.transition(STATE);
  context.pendingDirective = directive;
  fixture.checkpointer.createRun(context, "export_fixture_started", {});
  fixture.engine.liveness.bindPolicy(context);
  return { directive, request, payloads };
}

export function boundExportInput(
  fixture: Awaited<ReturnType<typeof openExportFixture>>,
  prepared: ReturnType<typeof prepareExportRun>
): Parameters<NonNullable<ImagegenExportRegistry["exportOperation"]>>[0] {
  return {
    intent: prepared.request.export,
    files: prepared.request.files,
    selected_filename: prepared.request.selected_filename,
    publication: {
      operation_record_id: prepared.directive.operation_id,
      request_sha256: prepared.directive.request_sha256,
    },
    readArtifact: (ref) => fixture.artifacts.readById(ref.artifact_id),
  };
}
