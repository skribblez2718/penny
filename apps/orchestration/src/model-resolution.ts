import { ModelRuntime, type ResourceLoader } from "@earendil-works/pi-coding-agent";
import type { ResolvedModelIdentityV1 } from "./required-model.js";

/** Data-only physical chat inventory: no endpoints, credentials or provider configuration. */
export interface ModelInventoryEntry {
  readonly provider: string;
  readonly id: string;
  readonly name: string;
}
export interface ModelSelector {
  readonly model: string;
  readonly provider?: string;
}
export type ModelInventory = readonly ModelInventoryEntry[];
export type ModelInventoryLoader = (signal?: AbortSignal) => Promise<ModelInventory>;

export class ModelResolutionError extends Error {
  constructor(readonly reason: "invalid" | "missing" | "ambiguous" | "inventory") {
    super(
      `MODEL_RESOLUTION_REFUSED: ${reason}; use a unique exact model ID or name and an explicit provider when needed`
    );
    this.name = "ModelResolutionError";
  }
}

/** Exact ID wins over exact, case-sensitive display name, within the supplied provider scope.
 * Never use availability, ordering, a global default or fuzzy matching to break a tie.
 */
export function resolveModelIdentity(
  selector: ModelSelector,
  inventory: ModelInventory
): ResolvedModelIdentityV1 {
  // Representation limits, not limits on model execution. Reject rather than truncate.
  if (
    selector.model.length === 0 ||
    selector.model.length > 512 ||
    (selector.provider !== undefined &&
      (selector.provider.length === 0 || selector.provider.length > 256))
  )
    throw new ModelResolutionError("invalid");
  if (
    inventory.length > 65536 ||
    inventory.some(
      (entry) =>
        entry.provider.length === 0 ||
        entry.provider.length > 256 ||
        entry.id.length === 0 ||
        entry.id.length > 512 ||
        entry.name.length > 512
    )
  )
    throw new ModelResolutionError("inventory");
  const scoped = inventory.filter(
    (entry) => selector.provider === undefined || entry.provider === selector.provider
  );
  const ids = scoped.filter((entry) => entry.id === selector.model);
  const matches = ids.length > 0 ? ids : scoped.filter((entry) => entry.name === selector.model);
  const unique = new Map(
    matches.map((entry) => [JSON.stringify([entry.provider, entry.id]), entry])
  );
  if (unique.size !== 1)
    throw new ModelResolutionError(unique.size === 0 ? "missing" : "ambiguous");
  const entry = unique.values().next().value;
  if (entry === undefined) throw new ModelResolutionError("missing");
  return Object.freeze({ provider: entry.provider, model: entry.id });
}

/** Compose declarations only from an already-loaded resource owner; never load project code for inspection. */
export function registerModelProviders(
  runtime: ModelRuntime,
  extensions: ReturnType<ResourceLoader["getExtensions"]>["runtime"]
): void {
  for (const entry of extensions.pendingNativeProviderRegistrations)
    runtime.registerNativeProvider(entry.provider);
  for (const entry of extensions.pendingProviderRegistrations)
    runtime.registerProvider(entry.name, entry.config);
}

/** Offline configured/cached inventory. Standalone inspection cannot discover executable extensions.
 * An execution owner may supply its already-loaded declarations without a second resource loader.
 */
export async function configuredModelInventory(
  signal?: AbortSignal,
  extensions?: ReturnType<ResourceLoader["getExtensions"]>["runtime"]
): Promise<ModelInventory> {
  let runtime;
  try {
    runtime = await ModelRuntime.create({
      allowModelNetwork: false,
      refreshOnCreate: false,
      ...(signal === undefined ? {} : { signal }),
    });
    if (extensions !== undefined) registerModelProviders(runtime, extensions);
    await runtime.refresh({ allowNetwork: false, ...(signal === undefined ? {} : { signal }) });
  } catch {
    signal?.throwIfAborted();
    throw new ModelResolutionError("inventory");
  }
  // Pi diagnostics may contain raw configuration. Never forward them.
  if (runtime.getError() !== undefined) throw new ModelResolutionError("inventory");
  signal?.throwIfAborted();
  return runtime
    .getModels()
    .filter((model) => runtime.getPhysicalModel(model.provider, model.id) !== undefined)
    .map(({ provider, id, name }) => Object.freeze({ provider, id, name }));
}

export const localModelInventory: ModelInventoryLoader = (signal) =>
  configuredModelInventory(signal);
