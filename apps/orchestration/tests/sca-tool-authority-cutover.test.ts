import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  bindGenericChildYamlAuthority,
  PLAYBOOK_REGISTRY,
  runtimeRegistrationSha256,
} from "../dist/playbooks/registry.js";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const GUARDED_ZERO_TOOL_CANONICAL_DOCS = [
  "docs/agents/agents/discovery-and-tools.md",
  "docs/agents/agents/invocation.md",
  "docs/agents/agents/overview.md",
  "docs/agents/agents/system-prompt-security.md",
  "docs/agents/agents/tool-profiles.md",
  "docs/agents/architecture/skill-tool-modes.md",
  "docs/agents/extensions/tool-description-standard.md",
  "docs/agents/orchestration/overview.md",
  "docs/agents/prompts/architecture.md",
  "docs/agents/prompts/layer-reference.md",
  "docs/agents/skills/orchestration.md",
  "docs/agents/skills/skill-standard.md",
  "docs/agents/skills/testing.md",
  "docs/agents/state-management/orchestration-integration.md",
] as const;

const EXPECTED_RUNTIME_REGISTRATION_DIGESTS = Object.freeze({
  // Pins the current YAML-bound registrations after retirement of the SCA tools.
  assess: "6eefff88fb123c1c0392ebb4d0f08548b88e7c3b91fcee984038f1be0c3efeeb",
  decide: "3e279a53c24a194ecb980d5680f81fa9b899f5ec1ec90f94841d516af6232ca2",
  define: "f5030f186bc5925e892b11421b89282d87b6a5bc2c6b8e691826bec0386de249",
  diagnose: "750fb9d341da6f4f2c540a553f92626e0bf27d2ef7eafd6f5e9a9692819c1778",
  plan: "f5a4b99b1200b09e8b7b94c971409cf51db1fad50a1123b7cfb7c43f4ce2bd95",
  produce: "5181a93420a070970918ff4d122175b43ea5a90438a756a934aa2fb33fe27898",
  research: "6f3d638dc149f43aba5138ece1ba8b6e2a540821ce8e101c0548a40fce20646c",
});

describe("retired SCA tool authority", () => {
  it("does not declare SCA tools in any catalog agent or registered workflow", () => {
    const catalog = path.join(PROJECT_ROOT, ".pi", "agents");
    for (const file of readdirSync(catalog).filter((name) => name.endsWith(".md"))) {
      const text = readFileSync(path.join(catalog, file), "utf8");
      const header = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(text)?.[1];
      const tools = header?.split(/\r?\n/u).find((line) => line.startsWith("tools:"));
      expect(tools, file).toBeDefined();
      expect(tools, file).not.toMatch(/\bsca_/u);
    }
    expect(PLAYBOOK_REGISTRY.has("sca")).toBe(false);
    for (const registration of PLAYBOOK_REGISTRY.values()) {
      if (registration.worker.kind !== "catalog-agent") continue;
      for (const phase of registration.worker.phases.values()) {
        expect(phase.allowed_tools?.some((tool) => tool.startsWith("sca_")) ?? false).toBe(false);
      }
    }
  });

  it("keeps every canonical tool-authority route explicit about the guarded zero-tool exception", () => {
    for (const relativePath of GUARDED_ZERO_TOOL_CANONICAL_DOCS) {
      const document = readFileSync(path.join(PROJECT_ROOT, relativePath), "utf8");
      expect(document, relativePath).toContain("guarded zero-tool");
    }
  });

  it.each(Object.entries(EXPECTED_RUNTIME_REGISTRATION_DIGESTS))(
    "freezes the bound runtime registration digest for %s",
    (name, expected) => {
      const registration = PLAYBOOK_REGISTRY.get(name);
      if (registration === undefined) throw new Error(`missing playbook registration '${name}'`);
      expect(
        runtimeRegistrationSha256(bindGenericChildYamlAuthority(registration, PROJECT_ROOT))
      ).toBe(expected);
    }
  );
});
