import { readFileSync } from "node:fs";
import path from "node:path";
import { ssotModel, ssotProvider } from "./model-client.js";
import type { ModelSelectionInterval } from "./model-profiles.js";
import { researchOptionalModel } from "./playbooks/research.js";
import type { PlaybookRegistration } from "./playbooks/registry.js";
import type { ModelSelector } from "./model-resolution.js";
import type { ResolvedModelIdentityV1 } from "./required-model.js";

export function catalogModel(root: string, agent: string): ModelSelector | undefined {
  try {
    const doc = readFileSync(path.join(root, ".pi", "agents", `${agent}.md`), "utf8");
    const model = ssotModel(doc);
    const provider = ssotProvider(doc);
    return model === undefined
      ? undefined
      : { model, ...(provider === undefined ? {} : { provider }) };
  } catch {
    return undefined;
  }
}

export function previewModelSelection(
  root: string,
  registration: PlaybookRegistration,
  selection: ModelSelectionInterval,
  cachedAvailability?: (
    identity: ResolvedModelIdentityV1
  ) => "known unavailable" | "cached available" | "availability unknown"
): string {
  const header = `Preview only (nonbinding): ${registration.name} / ${selection.source === "profile" ? selection.name : selection.source}`;
  if (registration.worker.kind !== "catalog-agent") return `${header}\nNo catalog worker phases.`;
  const lines = [...registration.worker.phases].map(([phaseId, phase]) => {
    const required = phase.required_model;
    const profile =
      selection.source === "profile"
        ? selection.rows.find((r) => r.agent === phase.agent)
        : undefined;
    const catalog = catalogModel(root, phase.agent);
    const optional = registration.name === "research" ? researchOptionalModel(phaseId) : undefined;
    const candidate =
      profile === undefined
        ? selection.source === "legacy"
          ? selection.override
          : undefined
        : `${profile.provider}/${profile.model}`;
    const location = `${phaseId} (${phase.agent}; runs only if reached)`;
    if (required !== undefined && candidate !== undefined && candidate !== required.override) {
      return `${location}: ${candidate} — blocked by mandatory ${required.override}; no substitute`;
    }
    const source =
      required !== undefined
        ? "mandatory"
        : profile !== undefined
          ? "profile"
          : candidate !== undefined
            ? "legacy model"
            : optional !== undefined
              ? "optional phase"
              : "catalog";
    const pair =
      required ??
      profile ??
      (candidate === undefined && optional === undefined && catalog?.provider !== undefined
        ? { provider: catalog.provider, model: catalog.model }
        : undefined);
    const identity =
      required?.override ??
      candidate ??
      optional ??
      (catalog === undefined
        ? undefined
        : `${catalog.provider === undefined ? "" : `${catalog.provider}/`}${catalog.model}`);
    const available =
      pair === undefined
        ? "availability unknown"
        : (cachedAvailability?.(pair) ?? "availability unknown");
    const bound =
      identity === undefined
        ? "unknown — missing catalog identity"
        : `${identity} — ${source}; ${available === "known unavailable" ? "blocked for affected use (known unavailable)" : available}`;
    const verifier =
      registration.name === "research" &&
      phaseId === "validating" &&
      source !== "profile" &&
      source !== "legacy model"
        ? "; an admitted verifier override may change this"
        : "";
    return `${location}: ${bound}${verifier}`;
  });
  return [header, ...lines].join("\n");
}
