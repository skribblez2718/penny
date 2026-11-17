import type { ComfyInventoryV1 } from "../comfy/client.js";
import type {
  ImagegenFallbackDispositionV1,
  ImagegenProfileV1,
} from "../skill-contracts/imagegen.js";

interface AssetBinding {
  readonly class_type: string;
  readonly input_name: string;
  readonly model_id: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Derive model ports from the already-approved graph and its host-matched input policies. */
function assetBindings(profile: ImagegenProfileV1, fallback: boolean): readonly AssetBinding[] {
  const bindings: AssetBinding[] = [];
  for (const [nodeId, node] of Object.entries(profile.source_graph)) {
    const policy = profile.node_classes.find((entry) => entry.class_type === node.class_type);
    if (policy === undefined) throw new Error("imagegen graph has no registered class policy");
    for (const input of policy.inputs) {
      if (input.semantic !== "registered_asset") continue;
      const rewrite = fallback
        ? profile.fallback?.rewrites.find(
            (entry) => entry.node_id === nodeId && entry.input_name === input.input_name
          )
        : undefined;
      const modelId = rewrite === undefined ? node.inputs[input.input_name] : rewrite.value;
      if (typeof modelId !== "string") throw new Error("imagegen model binding is not text");
      bindings.push({
        class_type: node.class_type,
        input_name: input.input_name,
        model_id: modelId,
      });
    }
  }
  return bindings;
}

function available(inventory: ComfyInventoryV1, binding: AssetBinding): boolean {
  const node = inventory.object_info[binding.class_type];
  if (!isRecord(node) || !isRecord(node["input"])) return false;
  const input = node["input"];
  // /object_info describes combo choices as input.required|optional[name] = [[choices], options?].
  // Descriptions, output strings, hidden inputs, and other classes/ports cannot prove availability.
  const required = isRecord(input["required"]) ? input["required"][binding.input_name] : undefined;
  const optional = isRecord(input["optional"]) ? input["optional"][binding.input_name] : undefined;
  if (required !== undefined && optional !== undefined) return false;
  const specification = required ?? optional;
  if (!Array.isArray(specification) || specification.length < 1 || specification.length > 2)
    return false;
  if (specification.length === 2 && !isRecord(specification[1])) return false;
  const choices: unknown = specification[0];
  return (
    Array.isArray(choices) &&
    choices.every((choice: unknown) => typeof choice === "string") &&
    choices.includes(binding.model_id)
  );
}

function missingModels(
  inventory: ComfyInventoryV1,
  bindings: readonly AssetBinding[],
  required: readonly string[]
): readonly string[] {
  return required.filter((id) => {
    const ports = bindings.filter((binding) => binding.model_id === id);
    return ports.length === 0 || ports.some((binding) => !available(inventory, binding));
  });
}

/** Exact inventory pin AND exact registered model-port choices; no schema or approval widening. */
export function imagegenInventoryDisposition(
  profile: ImagegenProfileV1,
  inventory: ComfyInventoryV1
): ImagegenFallbackDispositionV1 | null {
  if (profile.required_inventory.class_types.some((id) => !inventory.class_types.has(id)))
    return null;
  const primary = assetBindings(profile, false);
  const missing = missingModels(inventory, primary, profile.required_inventory.model_ids);
  if (
    inventory.sha256 === profile.required_inventory.object_info_sha256 &&
    missing.length === 0 &&
    primary.every((binding) => available(inventory, binding))
  )
    return { status: "not_applied" };
  const fallback = profile.fallback;
  if (
    fallback === null ||
    inventory.sha256 !== fallback.object_info_sha256 ||
    missing.length === 0 ||
    missing.some((id) => !fallback.when_model_ids_absent.includes(id))
  )
    return null;
  const rewritten = assetBindings(profile, true);
  if (
    missingModels(inventory, rewritten, fallback.required_model_ids).length > 0 ||
    !rewritten.every((binding) => available(inventory, binding))
  )
    return null;
  return { status: "applied", fallback_id: fallback.fallback_id };
}
