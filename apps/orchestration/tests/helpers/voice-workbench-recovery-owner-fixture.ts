import { readFileSync } from "node:fs";
import { canonicalJson, sha256 } from "../../dist/canonical-json.js";
import { validateContract } from "../../dist/contracts.js";
import {
  ManagedLeaseGrantSchema,
  ManagedWorkerStateSchema,
} from "../../dist/host-operations/native-capacity-contracts.js";
import { publishManagedLeaseFile } from "../../dist/host-operations/managed-lease-client.js";
import type { HostOperationCapacityAuthority } from "../../dist/host-operations/capacity-authority.js";
import { VoiceManagedRelay } from "../../dist/videogen/voice-managed-relay.js";
import { WorkbenchManagedClient } from "../../dist/videogen/voice-workbench-client.js";
import type {
  WorkbenchSavedSelection,
  WorkbenchRecoveryCredentialStore,
} from "../../dist/videogen/voice-workbench-recovery.js";
import type { WorkbenchVersionRef } from "../../dist/videogen/voice-workbench-contracts.js";
import { MEDIA_POLICY, required } from "./videogen-media-fixtures.js";
import { request, capability, type WorkbenchFixtureBinding } from "./voice-workbench-fixture.js";
import type { RecoveryPeerFixture } from "./voice-workbench-recovery-fixture.js";

/** Real Penny catalog, journal, guard and relay; remote service/model are a protocol double.
 * This allocation-only fixture does not establish backend possession enforcement or GPU drain. */
export function recoveryOwnerBinding(
  peer: RecoveryPeerFixture,
  store: WorkbenchRecoveryCredentialStore
) {
  peer.generation = true;
  const selectedRequest = structuredClone(request);
  selectedRequest.default_identity = {
    mode: "description",
    identity: null,
    voice: null,
    references: [],
  };
  const selectedCapability = { ...capability, identity_modes: ["description" as const] };
  peer.capabilities = {
    schema_version: 1,
    kind: "capabilities",
    enabled: true,
    execution: "test_fixture",
    families: [
      { family: "qwen", readiness: selectedCapability.readiness, operations: [selectedCapability] },
    ],
    temporary_disclosure: "Fixed CPU protocol double, no model",
    max_json_bytes: 1000000,
    max_upload_bytes: 100000,
  };
  let relay: VoiceManagedRelay | undefined;
  let receipt: WorkbenchSavedSelection | undefined;
  let rejectedUnselected = false;
  const binding: WorkbenchFixtureBinding = {
    request: selectedRequest,
    capability: selectedCapability,
    pins: [],
    assurance: "managed_custody",
    transport: { mode: "isolated_loopback", origin: "http://127.0.0.1:1" },
    delivery_parameter: { feature: "delivery", name: "instruction" },
    media_policy: MEDIA_POLICY,
    limits: {
      max_text_bytes: 10000,
      max_chunks: 10,
      max_json_bytes: 1000000,
      max_wav_bytes: 100000,
      max_sample_bytes: 100000,
      max_request_bytes: 100000,
      connect_ms: 1000,
      silence_ms: 1000,
      poll_ms: 1,
      cancel_observations: 2,
    },
    measurements(meter) {
      let authority: HostOperationCapacityAuthority | undefined;
      return {
        bind(value) {
          authority = value;
        },
        begin: (input) => meter.begin(input),
        cached: (input) => meter.cached(input),
        end: (input) => meter.end(input),
        read: (input) => meter.read(input),
        guarded(input) {
          meter.guarded(input);
          const state = validateContract(
            ManagedWorkerStateSchema,
            JSON.parse(readFileSync(peer.binding.worker.state_file, "utf8")),
            "actual fixture relay gate"
          );
          if (state.state.kind !== "closed") throw new Error("actual closed relay required");
          const grant = validateContract(
            ManagedLeaseGrantSchema,
            {
              schema_id: "penny.managed-lease-grant.v1",
              schema_version: 1,
              operation_record_id: input.journal.operation_record_id,
              project_id: input.journal.project_id,
              operation_request_sha256: input.journal.request_sha256,
              capacity_request_sha256: sha256(canonicalJson(input.capacity.request)),
              directive_sha256: input.journal.directive_sha256,
              lease: input.journal.lease,
              worker_id: peer.binding.worker.worker_id,
              process_epoch: state.process_epoch,
              gate_sequence: state.sequence,
              resource_ids: input.capacity.request.demands.map((d) => d.resource_id),
              issued_at_ms: Date.now(),
              expires_at_ms: input.journal.lease_expires_at_ms,
            },
            "exact fixture catalog grant"
          );
          required(authority).recordNativeEvent(
            input.journal.operation_record_id,
            "managed_lease_grant_v1",
            grant
          );
          publishManagedLeaseFile(peer.binding.worker.grant_file, grant);
        },
      };
    },
    createClient(_meter, authority) {
      relay ??= new VoiceManagedRelay(peer.binding, authority, "synthetic-backend");
      const current = relay;
      class ExplicitPrivateSelectionClient extends WorkbenchManagedClient {
        override async audio(pin: WorkbenchVersionRef, signal: AbortSignal) {
          const bytes = await super.audio(pin, signal);
          const selected = peer.generatedJob?.result?.takes.find(
            (t) => t.unit_id === selectedRequest.units[0]?.unit_id
          )?.take;
          if (!receipt && selected && canonicalJson(selected) === canonicalJson(pin)) {
            try {
              await current.saveWorkbenchSelection(
                { ...pin, sha256: "0".repeat(64) },
                [],
                store,
                { max_members: 8, max_wav_bytes: 100000, command_timeout_ms: 10000 },
                signal
              );
            } catch {
              rejectedUnselected = true;
            }
            if (!rejectedUnselected) throw new Error("unselected root was accepted");
            receipt = await current.saveWorkbenchSelection(
              pin,
              [],
              store,
              { max_members: 8, max_wav_bytes: 100000, command_timeout_ms: 10000 },
              signal
            );
          }
          return bytes;
        }
      }
      return new ExplicitPrivateSelectionClient(current, binding.limits.max_wav_bytes);
    },
  };
  return {
    binding,
    relay: () => required(relay),
    receipt: () => required(receipt),
    rejectedUnselected: () => rejectedUnselected,
  };
}
