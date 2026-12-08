/** Isolated SDK configuration: no private models, credentials, sessions, or provider calls. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";

import { ssotModel, ssotProvider } from "../../dist/model-client.js";

export const FIXTURE_HEAVY_MODEL_ID = "zz-fixture-heavy";
export const FIXTURE_MID_MODEL_ID = "zz-fixture-mid";
export const FIXTURE_OVERRIDE_MODEL_ID = "zz-fixture-override";

interface FixtureModel {
  readonly provider: string;
  readonly id: string;
  readonly name: string;
}

function writeInventory(agentDir: string, entries: readonly FixtureModel[]): void {
  mkdirSync(agentDir, { recursive: true, mode: 0o700 });
  const providers = new Map<string, Map<string, FixtureModel>>();
  for (const entry of entries) {
    const models = providers.get(entry.provider) ?? new Map<string, FixtureModel>();
    models.set(entry.id, entry);
    providers.set(entry.provider, models);
  }
  writeFileSync(
    path.join(agentDir, "models.json"),
    JSON.stringify({
      providers: Object.fromEntries(
        [...providers].map(([provider, models]) => [
          provider,
          {
            baseUrl: "http://127.0.0.1:1/v1",
            api: "openai-completions",
            apiKey: "provider-free-fixture-not-a-secret",
            models: [...models.values()].map(({ id, name }) => ({
              id,
              name,
              reasoning: true,
              input: ["text"],
              contextWindow: 32768,
              maxTokens: 4096,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            })),
          },
        ])
      ),
    })
  );
  writeFileSync(path.join(agentDir, "auth.json"), "{}");
}

function catalogModels(agentsDir: string): FixtureModel[] {
  return readdirSync(agentsDir)
    .filter((file) => file.endsWith(".md"))
    .flatMap((file) => {
      const doc = readFileSync(path.join(agentsDir, file), "utf8");
      const id = ssotModel(doc);
      return id === undefined
        ? []
        : [{ provider: ssotProvider(doc) ?? "fixture-catalog", id, name: id }];
    });
}

/** Supply exact catalog identities to scripted workers; restore the stub with vi.unstubAllEnvs(). */
export function stubCatalogModelFixture(temporaryRoot: string, projectRoot: string): void {
  const agentDir = path.join(temporaryRoot, "agent");
  writeInventory(agentDir, catalogModels(path.join(projectRoot, ".pi", "agents")));
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
}

export function writeModelSelectionFixture(agentDir: string, agentsDir?: string): void {
  const catalog = agentsDir === undefined ? [] : catalogModels(agentsDir);
  const providers = new Set(["openai", ...catalog.map(({ provider }) => provider)]);
  writeInventory(agentDir, [
    // Keep the aliases distinct from physical IDs; bare overrides use the catalog provider.
    ...catalog.filter(({ id }) => id !== "sol" && id !== "terra"),
    ...[...providers].flatMap((provider) => [
      { provider, id: FIXTURE_HEAVY_MODEL_ID, name: "sol" },
      { provider, id: FIXTURE_MID_MODEL_ID, name: "terra" },
    ]),
    { provider: "fixture-other", id: FIXTURE_OVERRIDE_MODEL_ID, name: "approved" },
    { provider: "fixture-other", id: "zz-collision", name: "sol" },
  ]);
  writeFileSync(
    path.join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "fixture-other",
      defaultModel: FIXTURE_OVERRIDE_MODEL_ID,
      cacheWarming: "off",
    })
  );
}
