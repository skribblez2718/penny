import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  PI_MODEL_ASSIST_TARGET,
  type ModelAssistGrant,
  type ModelAssistScope,
  type PiModelRuntime,
} from "../../../apps/knowledge-base/src/model-assist.js";
import type { EnrichmentSelection } from "../../../apps/knowledge-base/src/enrichment.js";

import { isEligibleMarkdownPath } from "../../../apps/knowledge-base/src/corpus-path.js";

export const TERRA_MODEL_ID = "gpt-6.1-terra";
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

export function modelRuntime(ctx: ExtensionContext, permitted: () => boolean): PiModelRuntime {
  const registry = ctx.modelRegistry;
  return {
    getPhysicalModel(provider, id) {
      // The installed catalog facade may also return virtual models. Matching the
      // provider, transport and fixed endpoint in the adapter excludes virtual routes.
      if (!permitted()) return undefined;
      const model = registry.find(provider, id);
      return model?.provider === provider &&
        model.id === id &&
        model.api === PI_MODEL_ASSIST_TARGET.api &&
        model.baseUrl === PI_MODEL_ASSIST_TARGET.baseUrl &&
        registry.hasConfiguredAuth(model)
        ? model
        : undefined;
    },
    streamSimple(model, context, options) {
      const dispatch = options?.fetch;
      if (!permitted() || !dispatch) throw new Error("Enrichment dispatch refused");
      return registry.streamSimple(model, context, {
        ...options,
        // Recheck at the actual POST, including after asynchronous SDK auth resolution.
        fetch: (...args) => {
          if (!permitted()) throw new Error("Enrichment authority changed");
          return dispatch(...args);
        },
      });
    },
  };
}

/** Called only by the operator's explicit command, after core corpus/section eligibility checks. */
export async function authorizeEnrichment(
  ctx: ExtensionContext,
  root: string,
  modelId: string,
  ids: readonly string[],
  standing: boolean,
  scope: ModelAssistScope,
  disclosure: EnrichmentSelection,
  allowed: () => boolean,
  signal: AbortSignal
): Promise<ModelAssistGrant | undefined> {
  const target = PI_MODEL_ASSIST_TARGET;
  if (
    signal.aborted ||
    !allowed() ||
    scope.operation !== "analysis" ||
    scope.target !== target ||
    ids.length !== disclosure.excerpts.length ||
    ids.length !== scope.candidateIds.length ||
    !disclosure.excerpts.every(
      ({ id, locator }, i) =>
        id === ids[i] && id === scope.candidateIds[i] && isEligibleMarkdownPath(locator.path)
    )
  )
    return undefined;
  if (standing && modelId !== TERRA_MODEL_ID) return undefined;
  if (
    !standing &&
    !(await reviewEnrichment(ctx, root, modelId, scope, disclosure, allowed, signal))
  )
    return undefined;
  if (signal.aborted || !allowed()) return undefined;
  return {
    requestDigest: scope.requestDigest,
    provider: target.provider,
    modelId,
    dataClass: "public",
    expiresAt: Date.now() + 30_000,
  };
}

async function reviewEnrichment(
  ctx: ExtensionContext,
  root: string,
  modelId: string,
  scope: ModelAssistScope,
  disclosure: EnrichmentSelection,
  allowed: () => boolean,
  signal: AbortSignal
): Promise<boolean> {
  const metadata = preview({
    project: root,
    model: `${scope.target.provider}/${modelId}`,
    endpoint: scope.target.baseUrl,
    operation: scope.operation,
    requestDigest: scope.requestDigest,
    corpus: disclosure.corpus,
  });
  // A prompt title is not a scrollable document in Pi. Present all data in
  // deliberately short pages and require the operator to advance every page.
  const body = preview({
    excerpts: disclosure.excerpts.map(({ id, locator, text }) => ({
      id,
      path: locator.path,
      lines: [locator.startLine, locator.endLine],
      text,
    })),
  });
  return reviewDisclosure(
    ctx,
    `${metadata}\n${body}`,
    "Send this exact public selection once",
    allowed,
    signal
  );
}

/** Native, lossless per-call review. Advancing a page is not approval. */
async function reviewDisclosure(
  ctx: ExtensionContext,
  display: string,
  approve: string,
  allowed: () => boolean,
  signal: AbortSignal
): Promise<boolean> {
  const review = AbortSignal.any([signal, AbortSignal.timeout(APPROVAL_MS)]);
  const pages = Array.from(display).reduce<string[]>((out, ch, i) => {
    const page = Math.floor(i / 420);
    out[page] = (out[page] ?? "") + ch;
    return out;
  }, []);
  for (const [index, page] of pages.entries()) {
    if (review.aborted || !allowed()) return false;
    const next = index + 1 === pages.length ? approve : "Continue reviewing";
    const choice = await ctx.ui.select(
      `KB disclosure review (${index + 1}/${pages.length}) — cancel if not public or not fully visible\n${page}`,
      ["Cancel", next],
      { signal: review }
    );
    if (choice !== next) return false;
  }
  return !review.aborted && allowed();
}
