import type { ArtifactRef } from "../contracts.js";
import type { LocalApiOperationMeter } from "../host-operations/local-api-meter.js";
import type { FoundationLimitsV1 } from "./bounds.js";
import type { VideogenEffectProviderV1 } from "./runtime-config.js";
import {
  WorkbenchProfileSchema,
  WorkbenchJobRequestSchema,
  type WorkbenchProfile,
} from "./voice-workbench-contracts.js";
import { validateContract } from "../contracts.js";
import { WorkbenchAuthority } from "./voice-workbench-authority.js";
import { createWorkbenchDeclaration, WorkbenchAdapter } from "./voice-workbench-adapter.js";
import { WorkbenchHttpClient, WorkbenchManagedClient } from "./voice-workbench-client.js";
import { VoiceStudioTransport } from "./voice-studio-transport.js";
import type { VoiceManagedRelay } from "./voice-managed-relay.js";

/** Explicit trusted-constructor opt-in. Credentials/lease proofs never enter JSON manifests,
 * runtime digests, approved plans, artifact metadata, logs or model transcripts. */
export function createWorkbenchProvider(input: {
  profile_ref: ArtifactRef;
  profile: WorkbenchProfile;
  transport: ConstructorParameters<typeof VoiceStudioTransport>[0];
  limits: FoundationLimitsV1;
  policy: Parameters<typeof createWorkbenchDeclaration>[0];
  binding:
    | { assurance: "trusted_local_api"; token: string; meter: LocalApiOperationMeter }
    | { assurance: "managed_custody"; relay: VoiceManagedRelay };
}): VideogenEffectProviderV1 {
  const profile = validateContract(WorkbenchProfileSchema, input.profile, "Workbench profile");
  if (
    profile.assurance !== input.binding.assurance ||
    profile.backend_binding_id !== input.policy.backend_binding_id
  )
    throw new Error("Workbench provider assurance/binding drift");
  const declaration = createWorkbenchDeclaration(input.policy);
  return {
    declaration,
    request_schema: WorkbenchJobRequestSchema,
    createAdapter: (owners) => {
      if (!owners.capacity) throw new Error("Workbench concrete capacity owner required");
      const authority = new WorkbenchAuthority({
        ...owners,
        profile,
        profile_ref: input.profile_ref,
        transport: input.transport,
        limits: input.limits,
        capacity: owners.capacity.runtime,
        capacity_authority: owners.capacity.authority,
      });
      if (input.binding.assurance === "managed_custody")
        return new WorkbenchAdapter(
          authority,
          new WorkbenchManagedClient(input.binding.relay, profile.limits.max_wav_bytes)
        );
      const meter = input.binding.meter;
      return meter.wrap(
        new WorkbenchAdapter(
          authority,
          new WorkbenchHttpClient(
            new VoiceStudioTransport(input.transport, profile.limits, undefined, meter, {
              token: input.binding.token,
            })
          )
        )
      );
    },
  };
}
