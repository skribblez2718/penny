import { cpSync } from "node:fs";
import path from "node:path";

export const defineAuthorPrompt =
  ".pi/skills/define/assets/prompts/rhea-authoring_specification.md";

/** Copy the public registration inputs so tests can change prompt availability without editing the checkout. */
export function copyAdmissionPromptCatalog(source: string, project: string): void {
  for (const entry of [
    "AGENTS.md",
    ".pi/SYSTEM.md",
    ".pi/agents",
    ".pi/skills/assess/assets/prompts",
    ".pi/skills/define/assets/prompts",
    ".pi/skills/plan/assets/prompts",
    "docs/agents/writing",
  ]) {
    cpSync(path.join(source, entry), path.join(project, entry), { recursive: true });
  }
}
