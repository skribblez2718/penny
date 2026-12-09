import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import {
  configuredModelInventory,
  localModelInventory,
  resolveModelIdentity,
  ModelResolutionError,
} from "../dist/index.js";

const inventory = [
  { provider: "machine-a", id: "physical-a", name: "sol" },
  { provider: "machine-b", id: "physical-b", name: "sol" },
  { provider: "machine-b", id: "sol", name: "exact-id" },
];

describe("provider-portable exact model resolution", () => {
  it("restores cached catalogs offline and composes declarations from an existing loader only", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-offline-inventory-"));
    const previous = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = root;
    const model = {
      type: "chat" as const,
      provider: "openai",
      id: "cached-only",
      name: "cached-alias",
      api: "openai-completions" as const,
      baseUrl: "http://127.0.0.1:1/v1",
      reasoning: false,
      input: ["text" as const],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 4096,
      maxTokens: 1024,
    };
    try {
      writeFileSync(path.join(root, "models.json"), JSON.stringify({ providers: {} }));
      writeFileSync(path.join(root, "auth.json"), "{}");
      writeFileSync(
        path.join(root, "models-store.json"),
        JSON.stringify({ openai: { models: [model], lastModified: 4102444800000 } })
      );
      expect(
        (await localModelInventory()).some(
          (entry) => entry.provider === "openai" && entry.id === "cached-only"
        )
      ).toBe(true);
      const loader = new DefaultResourceLoader({
        cwd: root,
        agentDir: root,
        settingsManager: SettingsManager.inMemory(),
        noExtensions: true,
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
        extensionFactories: [
          (pi) => {
            pi.registerProvider("extension-fixture", {
              api: "openai-completions",
              baseUrl: model.baseUrl,
              apiKey: "not-a-secret",
              models: [{ ...model, id: "extension-only" }],
            });
          },
        ],
      });
      await loader.reload();
      const inventory = await configuredModelInventory(undefined, loader.getExtensions().runtime);
      expect(inventory).toContainEqual({
        provider: "extension-fixture",
        id: "extension-only",
        name: "cached-alias",
      });
      expect(() => resolveModelIdentity({ model: "cached-alias" }, inventory)).toThrow(
        /ambiguous/u
      );
      expect(await localModelInventory()).not.toContainEqual({
        provider: "extension-fixture",
        id: "extension-only",
        name: "cached-alias",
      });
    } finally {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("resolves the same alias on different machines without a provider pin", () => {
    for (const entry of inventory.slice(0, 2))
      expect(resolveModelIdentity({ model: "sol" }, [entry])).toEqual({
        provider: entry.provider,
        model: entry.id,
      });
  });

  it("gives exact ID precedence across the scope, then matches exact case-sensitive name", () => {
    expect(resolveModelIdentity({ model: "sol" }, inventory)).toEqual({
      provider: "machine-b",
      model: "sol",
    });
    expect(resolveModelIdentity({ model: "sol", provider: "machine-a" }, inventory)).toEqual({
      provider: "machine-a",
      model: "physical-a",
    });
    expect(() => resolveModelIdentity({ model: "Sol" }, inventory)).toThrow(/missing/u);
    expect(() => resolveModelIdentity({ model: "phy" }, inventory)).toThrow(/missing/u);
  });

  it("refuses missing, ambiguous names and ambiguous IDs instead of provider-order selection", () => {
    const aliases = inventory.slice(0, 2);
    for (const ordered of [aliases, [...aliases].reverse()])
      expect(() => resolveModelIdentity({ model: "sol" }, ordered)).toThrow(/ambiguous/u);
    expect(() =>
      resolveModelIdentity({ model: "physical-a", provider: "machine-b" }, inventory)
    ).toThrow(/missing/u);
    expect(() =>
      resolveModelIdentity(
        { model: "same" },
        aliases.map((entry) => ({ ...entry, id: "same" }))
      )
    ).toThrow(/ambiguous/u);
    expect(() => resolveModelIdentity({ model: "" }, inventory)).toThrow(ModelResolutionError);
  });

  it("returns only frozen physical identity data and rejects oversized inventory fields", () => {
    const result = resolveModelIdentity({ model: "physical-a" }, inventory);
    expect(result).toEqual({ provider: "machine-a", model: "physical-a" });
    expect(Object.isFrozen(result)).toBe(true);
    expect(() =>
      resolveModelIdentity({ model: "sol" }, [{ provider: "a", id: "a", name: "x".repeat(513) }])
    ).toThrow(/inventory/u);
  });
});
