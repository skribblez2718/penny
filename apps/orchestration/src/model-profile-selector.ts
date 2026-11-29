import { Type, type Static } from "typebox";

export const PROFILE_NAME_PATTERN = "^[a-z0-9][a-z0-9_-]{0,63}$";
const profileName = new RegExp(PROFILE_NAME_PATTERN, "u");

export const ModelProfileSelectorSchema = Type.Object(
  {
    model: Type.Optional(Type.String({ minLength: 1, maxLength: 768 })),
    model_profile: Type.Optional(Type.String({ pattern: PROFILE_NAME_PATTERN })),
    model_selector_origin: Type.Optional(
      Type.Union([Type.Literal("invocation"), Type.Literal("group"), Type.Literal("step")])
    ),
  },
  { additionalProperties: false }
);
export type ModelProfileSelector = Static<typeof ModelProfileSelectorSchema>;

export function validateProfileName(name: string, allowExample = false): string {
  if (!profileName.test(name) || (!allowExample && name === "example")) {
    throw new Error(
      "Invalid model_profile: use an exact lowercase profile name or 'default'; 'example' is inspection-only."
    );
  }
  return name;
}

export function validateModelSelector(selector: ModelProfileSelector): void {
  if (selector.model !== undefined && selector.model_profile !== undefined) {
    throw new Error("Choose either model or model_profile at the same invocation level, not both.");
  }
  if (selector.model_profile !== undefined) validateProfileName(selector.model_profile);
}

export function composeModelSelector(
  step: ModelProfileSelector,
  group: ModelProfileSelector
): ModelProfileSelector {
  validateModelSelector(group);
  validateModelSelector(step);
  if (step.model !== undefined) return { model: step.model, model_selector_origin: "step" };
  if (step.model_profile !== undefined) {
    return { model_profile: step.model_profile, model_selector_origin: "step" };
  }
  if (group.model !== undefined) return { model: group.model, model_selector_origin: "group" };
  if (group.model_profile !== undefined) {
    return { model_profile: group.model_profile, model_selector_origin: "group" };
  }
  return {};
}
