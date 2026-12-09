import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  ModelProfileError,
  PLAYBOOK_REGISTRY,
  PROFILE_NAME_PATTERN,
  SkillModelProfiles,
  previewModelSelection,
  profileRoster,
} from "@penny/orchestration";
import { registerPrimaryTool } from "../../lib/primary-tool-discovery.js";

const Parameters = Type.Object(
  {
    action: Type.Union([
      Type.Literal("list"),
      Type.Literal("show"),
      Type.Literal("preview"),
      Type.Literal("validate"),
      Type.Literal("publish"),
    ]),
    skill_name: Type.String({ minLength: 1, maxLength: 64 }),
    name: Type.Optional(
      Type.String({
        pattern: PROFILE_NAME_PATTERN,
        description: "Exact profile name: default, a named lineup, or example (show only).",
      })
    ),
    lineup: Type.Optional(
      Type.String({
        maxLength: 65536,
        description:
          "For validate or publish, every registered role on its own line: agent provider model-id-or-alias (exact ID first, then exact case-sensitive name within that provider). Never include credentials or endpoints.",
      })
    ),
  },
  { additionalProperties: false }
);

export function registerModelProfileTool(pi: ExtensionAPI, pennyRoot: string): void {
  registerPrimaryTool(pi, {
    name: "skill_model_profiles",
    label: "Skill Model Profiles",
    description:
      "List, show, preview, validate, or publish Penny's local whole-team model lineups for one registered skill. Use for operator-requested inspection and configuration, not to run a skill or configure a provider. Ask for missing model or profile choices rather than guessing. Publish only at the operator's request; it atomically replaces the named file. 'example' is for copying, never for execution. Preview is nonbinding and makes no provider call. Use the skill tool with model_profile to select a runtime profile.",
    parameters: Parameters,
    async execute(_id, params, signal, _update, ctx) {
      const text = (value: string, isError = false) => ({
        content: [{ type: "text" as const, text: value }],
        isError,
      });
      if (!ctx.isProjectTrusted())
        return text("Model profile management requires a trusted Penny session.", true);
      const registration = PLAYBOOK_REGISTRY.get(params.skill_name);
      if (registration === undefined) return text("Choose a registered Penny skill.", true);
      const profiles = new SkillModelProfiles(pennyRoot);
      const name = params.name;
      try {
        switch (params.action) {
          case "list": {
            const names = profiles.list(registration);
            return text(
              [
                `${registration.name} profiles`,
                `Team: ${profileRoster(registration).join(", ") || "none"}`,
                ...names.map(
                  (entry) =>
                    `${entry} — ${entry === "example" ? "read-only template" : entry === "default" ? "local default" : "local named lineup"}`
                ),
                ...(names.includes("example") ? [] : ["Shipped example is missing."]),
              ].join("\n")
            );
          }
          case "show": {
            if (name === undefined) return text("Supply the exact name to show.", true);
            const rows = await profiles.show(registration, name);
            return text(
              [
                `${registration.name} / ${name}${name === "example" ? " (read-only template)" : " (local)"}`,
                ...rows.map((row) => `${row.agent} ${row.provider} ${row.model}`),
              ].join("\n")
            );
          }
          case "preview": {
            const selection = await profiles.resolve(
              registration,
              name === undefined ? {} : { model_profile: name },
              signal
            );
            return text(previewModelSelection(pennyRoot, registration, selection));
          }
          case "validate":
          case "publish": {
            if (name === undefined || params.lineup === undefined)
              return text(
                "Supply the exact target name and every role's explicit configured provider/model.",
                true
              );
            if (params.action === "validate") {
              await profiles.validateCandidate(registration, name, params.lineup, signal);
              return text(
                `${registration.name} / ${name}: complete candidate validated; nothing written. This does not check provider availability.`
              );
            }
            await profiles.publish(registration, name, params.lineup, signal);
            return text(
              `${registration.name} / ${name}: complete lineup published. It takes effect at the next eligible start or resume.`
            );
          }
        }
      } catch (error) {
        return text(
          error instanceof ModelProfileError
            ? error.message
            : "Model profile request refused. Check the name, action and complete lineup; 'example' is read-only.",
          true
        );
      }
    },
  });
}
