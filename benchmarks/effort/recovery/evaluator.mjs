import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import process from "node:process";
import {
  createModels,
  getSupportedThinkingLevels,
  InMemoryCredentialStore,
} from "@earendil-works/pi-ai";
import { modelEntry } from "../../roster.mjs";
export { modelEntry };
import { hash } from "../suite.mjs";

export const controls = Object.freeze(["low", "high"]);
const ollamaTimeoutMs = 3000;
const maxInventoryBytes = 2 * 1024 * 1024;
const ensure = (condition, reason) => {
  if (!condition) throw Error(reason);
};
async function configuredModel(entry) {
  // Compose Pi's local catalog without loading stored auth, resolving availability,
  // executing extensions, or asking any provider for data. Cached catalog entries
  // matter: the same Pi version can see them when launched with PI_OFFLINE=1.
  const { getAgentDir, ModelRuntime } = await import("@earendil-works/pi-coding-agent");
  const runtime = await ModelRuntime.create({
    allowModelNetwork: false,
    refreshOnCreate: false,
    credentials: new InMemoryCredentialStore(),
  });
  ensure(!runtime.getError(), "Invalid local Pi model configuration");
  const provider = runtime.getProvider(entry.provider);
  ensure(provider, "Evaluator provider is absent from the offline Pi catalog");
  const readOnly = () => {
    throw Error("Recovery preflight is read-only");
  };
  const models = createModels({
    modelsStore: {
      async read(id) {
        let cached;
        try {
          cached = JSON.parse(
            readFileSync(join(getAgentDir(), "models-store.json"), "utf8").replace(/^\uFEFF/, "")
          );
        } catch (e) {
          if (e.code === "ENOENT") return undefined;
          throw Error("Cannot read the local Pi catalog cache");
        }
        return Object.hasOwn(cached, id) ? cached[id] : undefined;
      },
      write: readOnly,
      delete: readOnly,
    },
  });
  models.setProvider(provider);
  const refreshed = await models.refresh({ allowNetwork: false });
  ensure(!refreshed.aborted && !refreshed.errors.size, "Cannot restore the offline Pi catalog");
  const model = models.getModel(entry.provider, entry.id);
  ensure(
    model?.provider === entry.provider && model.id === entry.id,
    "Evaluator model is absent from the offline Pi chat catalog; no aliases or fallback"
  );
  const providerLower = entry.provider.toLowerCase(),
    idLower = entry.id.toLowerCase();
  // Pi's CLI is case-insensitive and can interpret an ID as a provider-qualified
  // reference. Refuse ambiguous literals before its fuzzy/default path can run.
  const peers = models.getModels(entry.provider);
  ensure(
    runtime.getProviders().filter((p) => p.id.toLowerCase() === providerLower).length === 1 &&
      peers.filter((m) => m.id.toLowerCase() === idLower).length === 1 &&
      !(
        idLower.startsWith(providerLower + "/") &&
        peers.some((m) => providerLower + "/" + m.id.toLowerCase() === idLower)
      ),
    "Evaluator identity is ambiguous in the Pi CLI"
  );
  return model;
}

function modelConfigDigest(model) {
  return hash(
    JSON.stringify([
      model.api,
      model.baseUrl,
      model.reasoning,
      model.thinkingLevelMap,
      model.input,
      model.inputLimits,
      model.contextWindow,
      model.maxTokens,
      model.promptCache,
      model.compat,
      model.samplingParams,
      model.samplingParamsByThinkingLevel,
    ])
  );
}

// Catalog declarations are a pre-spend check, not evidence of provider-internal reasoning.
export async function packetModelChecks({ models, jobs }, workspace) {
  const runtime = { ...adapterRuntime(workspace), pi: piVersion() };
  ensure(runtime.pi === runtime.sdk, "Installed Pi and SDK versions differ; no dispatch");
  const checks = [];
  for (const [alias, entry] of Object.entries(models)) {
    const model = await configuredModel(entry),
      levels = [
        ...new Set(
          jobs.filter((j) => j.alias === alias && j.effort !== "default").map((j) => j.effort)
        ),
      ];
    ensure(
      levels.every((l) => getSupportedThinkingLevels(model).includes(l)),
      `${alias}: unsupported requested effort; no dispatch`
    );
    ensure(
      new Set(levels.map((l) => model.thinkingLevelMap?.[l] ?? l)).size === levels.length,
      `${alias}: requested efforts collapse in the Pi catalog; no dispatch`
    );
    checks.push({ alias, levels, modelConfigDigest: modelConfigDigest(model), runtime });
  }
  return checks;
}

function nativeControls(model) {
  const supported = getSupportedThinkingLevels(model);
  ensure(
    controls.every((l) => supported.includes(l)),
    "Evaluator must support native Pi low and high without clamping"
  );
  const [low, high] = controls.map((l) => model.thinkingLevelMap?.[l] ?? l);
  ensure(low !== high, "Evaluator's Pi catalog maps low and high to the same value");
}

function packageVersion(workspace, pkg) {
  return JSON.parse(
    readFileSync(join(workspace, "node_modules/@earendil-works", pkg, "package.json"), "utf8")
  ).version;
}

export function adapterRuntime(workspace) {
  return {
    node: process.version,
    sdk: packageVersion(workspace, "pi-coding-agent"),
    piAI: packageVersion(workspace, "pi-ai"),
  };
}

function piVersion() {
  try {
    return execFileSync("pi", ["--version"], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    throw Error("Cannot determine the installed Pi CLI version");
  }
}

function ollamaOrigin(model) {
  if (model.provider !== "ollama" || /:(?:[^:]+-)?cloud$/i.test(model.id)) return null;
  let url;
  try {
    url = new globalThis.URL(model.baseUrl);
  } catch {
    throw Error("Invalid Ollama model route in Pi configuration");
  }
  if (url.protocol !== "http:" || !["127.0.0.1", "[::1]"].includes(url.hostname)) return null;
  ensure(
    !url.username && !url.password,
    "Local Ollama metadata requires a credential-free loopback route"
  );
  return url.origin;
}

async function ollamaMetadata(origin, path, payload) {
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  try {
    return await new Promise((resolve, reject) => {
      // Direct loopback, with no ambient HTTP proxy, redirects or auth headers.
      const req = request(
        origin + path,
        {
          agent: false,
          signal: globalThis.AbortSignal.timeout(ollamaTimeoutMs),
          method: body === undefined ? "GET" : "POST",
          headers:
            body === undefined
              ? undefined
              : {
                  "Content-Type": "application/json",
                  "Content-Length": Buffer.byteLength(body),
                },
        },
        async (res) => {
          try {
            ensure(res.statusCode === 200, "Invalid local metadata status");
            let total = 0;
            const parts = [];
            for await (const part of res) {
              total += part.length;
              ensure(total <= maxInventoryBytes, "Local metadata too large");
              parts.push(part);
            }
            resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
          } catch (e) {
            res.destroy();
            reject(e);
          }
        }
      );
      req.on("error", reject);
      req.end(body);
    });
  } catch {
    throw Error("Local Ollama inventory unavailable or invalid");
  }
}

async function weightsAndCache(model) {
  const origin = ollamaOrigin(model);
  if (!origin) return { weights: { status: "unobservable" }, cache: "unobservable", cold: null };
  const tags = await ollamaMetadata(origin, "/api/tags");
  const matches = Array.isArray(tags?.models)
    ? tags.models.filter((m) => m?.name === model.id)
    : [];
  const [tag] = matches;
  ensure(
    matches.length === 1 && typeof tag.digest === "string" && /^[a-f0-9]{64}$/.test(tag.digest),
    "Need the exact installed local Ollama model digest"
  );
  ensure(
    !tag.remote_model && !tag.remote_host,
    "Need installed local Ollama weights, not a cloud alias"
  );
  const info = await ollamaMetadata(origin, "/api/show", { model: model.id });
  ensure(
    info?.details?.family &&
      !info.remote_model &&
      !info.remote_host &&
      !info.details.remote_model &&
      !info.details.remote_host,
    "Need installed local Ollama weights, not a cloud alias"
  );
  const ps = await ollamaMetadata(origin, "/api/ps");
  ensure(Array.isArray(ps?.models), "Missing Ollama residency data");
  return {
    weights: { status: "local-ollama-digest", digest: tag.digest },
    cache: "require-idle-ollama",
    cold: ps.models.length === 0,
  };
}

export async function evaluatorEnvironment(entry, workspace) {
  const model = await configuredModel(modelEntry(entry));
  nativeControls(model);
  const runtime = { ...adapterRuntime(workspace), pi: piVersion() };
  ensure(
    runtime.pi === runtime.sdk,
    "Installed Pi CLI and the benchmark Pi SDK must have the same version"
  );
  const { weights, cache, cold } = await weightsAndCache(model);
  return {
    identity: {
      entry,
      model: entry.provider + "/" + entry.id,
      controls,
      // Freeze catalog settings without persisting routes, headers, credentials or provider responses.
      modelConfigDigest: modelConfigDigest(model),
      runtime,
      weights,
      cache,
    },
    cold,
  };
}
