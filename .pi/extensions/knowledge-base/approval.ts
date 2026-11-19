import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  PI_MODEL_ASSIST_TARGET,
  type ModelAssistGrant,
  type ModelAssistScope,
  type PiModelRuntime,
} from "../../../apps/knowledge-base/src/model-assist.js";
import type { EnrichmentSelection } from "../../../apps/knowledge-base/src/enrichment.js";

export const APPROVAL_MS = 120_000;

/** Lossless display as JSON, without terminal controls or Unicode bidi formatting. */
export function preview(value: unknown) {
  return JSON.stringify(value, null, 2).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (ch) =>
    ch === "\n"
      ? ch
      : ch
          .split("")
          .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)
          .join("")
  );
}

export function modelRuntime(ctx: ExtensionContext): PiModelRuntime {
  const registry = ctx.modelRegistry;
  return {
    getPhysicalModel(provider, id) {
      // The installed catalog facade may also return virtual models. Matching the
      // provider, transport and fixed endpoint in the adapter excludes virtual routes.
      const model = registry.find(provider, id);
      return model?.provider === provider &&
        model.id === id &&
        model.api === PI_MODEL_ASSIST_TARGET.api &&
        model.baseUrl === PI_MODEL_ASSIST_TARGET.baseUrl &&
        registry.hasConfiguredAuth(model)
        ? model
        : undefined;
    },
    streamSimple: (...args) => registry.streamSimple(...args),
  };
}

export async function approveModel(
  ctx: ExtensionContext,
  root: string,
  modelId: string,
  scope: ModelAssistScope,
  disclosure: EnrichmentSelection & { readonly query?: string; readonly generationId?: string },
  allowed: () => boolean,
  signal: AbortSignal
): Promise<ModelAssistGrant | undefined> {
  if (!allowed() || signal.aborted) return undefined;
  const review = AbortSignal.any([signal, AbortSignal.timeout(APPROVAL_MS)]);
  const metadata = preview({
    project: root,
    model: `${scope.target.provider}/${modelId}`,
    endpoint: scope.target.baseUrl,
    operation: scope.operation,
    requestDigest: scope.requestDigest,
    corpus: disclosure.corpus,
    generation: disclosure.generationId,
  });
  // A prompt title is not a scrollable document in Pi. Present all data in
  // deliberately short pages and require the operator to advance every page.
  const body = preview({
    query: disclosure.query,
    excerpts: disclosure.excerpts.map(({ id, locator, text }) => ({
      id,
      path: locator.path,
      lines: [locator.startLine, locator.endLine],
      text,
    })),
  });
  const pages = Array.from(`${metadata}\n${body}`).reduce<string[]>((out, ch, i) => {
    const page = Math.floor(i / 420);
    out[page] = (out[page] ?? "") + ch;
    return out;
  }, []);
  for (const [index, page] of pages.entries()) {
    if (review.aborted || !allowed()) return undefined;
    const next =
      index + 1 === pages.length ? "Send this exact public selection once" : "Continue reviewing";
    const choice = await ctx.ui.select(
      `KB disclosure review (${index + 1}/${pages.length}) — cancel if not public or not fully visible\n${page}`,
      ["Cancel", next],
      { signal: review }
    );
    if (choice !== next) return undefined;
  }
  if (review.aborted || !allowed()) return undefined;
  return {
    requestDigest: scope.requestDigest,
    provider: scope.target.provider,
    modelId,
    dataClass: "public",
    expiresAt: Date.now() + 30_000,
  };
}
