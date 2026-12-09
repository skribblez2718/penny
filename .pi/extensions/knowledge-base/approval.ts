import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  PI_MODEL_ASSIST_TARGET,
  type ModelAssistGrant,
  type ModelAssistScope,
  type PiModelRuntime,
} from "../../../apps/knowledge-base/src/model-assist.js";
import type {
  EnrichmentSelection,
  EnrichmentSummary,
} from "../../../apps/knowledge-base/src/enrichment.js";
import type { EnrichmentChanges } from "../../../apps/knowledge-base/src/refresh.js";

import { isEligibleMarkdownPath } from "../../../apps/knowledge-base/src/corpus-path.js";
import type { ExtractionRunProposal } from "../../../apps/knowledge-base/src/ingestion/extraction-run.js";

export const TERRA_MODEL_ID = "gpt-6.1-terra";
const APPROVAL_MS = 120_000;
// Keep the native dialogs short; Pi wraps these plain-text lines to terminal width.
const PAGE_CHARS = 420;

const escapeControls = (line: string) =>
  line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (ch) =>
    ch
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("")
  );

/** Lossless display as JSON, without terminal controls or Unicode bidi formatting. */
function preview(value: unknown) {
  return JSON.stringify(value, null, 2).split("\n").map(escapeControls).join("\n");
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
  const body = preview({
    excerpts: disclosure.excerpts.map(({ id, locator, text }) => ({
      id,
      path: locator.path,
      lines: [locator.startLine, locator.endLine],
      text,
    })),
  });
  return reviewPages(ctx, {
    title: "KB disclosure review",
    display: `${metadata}\n${body}`,
    instruction: "Continue only if public and fully visible",
    approve: "Send this exact public selection once",
    allowed,
    signal,
  });
}

/** Operator approval for one pinned, bounded sample. Does not grant review or graph writes. */
export function reviewIngestionTransfer(
  ctx: ExtensionContext,
  proposal: ExtractionRunProposal,
  samples: readonly { path: string; sectionId: string; digest: string; text: string }[],
  requestMaxMs: number,
  allowed: () => boolean,
  signal: AbortSignal
): Promise<boolean> {
  return reviewPages(ctx, {
    title: "KB ingestion: OpenAI disclosure review",
    display: preview({
      model: `${proposal.recipient.provider}/${proposal.recipient.modelId}`,
      endpoint: proposal.recipient.endpoint,
      authentication: "Existing Pi ChatGPT subscription (no API key)",
      runPin: proposal.scope.runPin,
      maxRequests: proposal.scope.policy.maxSubmissions,
      maxSecondsPerRequest: requestMaxMs / 1000,
      purpose:
        "Measure evidence-backed extraction coverage. Earlier sample checkpoints are unchanged.",
      samples,
    }),
    instruction: "Continue only if this exact sample may be sent",
    approve: "Send only these public sections using my Pi subscription",
    allowed,
    signal,
  });
}

type Publication =
  | { action: "enrich"; summary: EnrichmentSummary }
  | { action: "refresh" | "rebuild"; changes: EnrichmentChanges };

/** Only the installed operator path uses this UI; the core binds the applied candidate. */
export function reviewPublication(
  ctx: ExtensionContext,
  root: string,
  publication: Publication,
  allowed: () => boolean,
  signal: AbortSignal
): Promise<boolean> {
  const { action } = publication;
  const { added, retained, removed } =
    action === "enrich" ? publication.summary.changes : publication.changes;
  const counts = `Added: ${added.length} · Retained: ${retained.length} · Removed: ${removed.length}`;
  const scope =
    action === "refresh"
      ? "Refresh publishes only if the derived graph changes."
      : action === "rebuild"
        ? "Rebuild forces a new derived generation."
        : "Publish the checked enrichment candidate if the derived graph changes.";
  const effect = "Publication rotates retained history and leaves Markdown unchanged.";
  const approve = action === "enrich" ? "Publish checked batch once" : `Approve ${action} once`;
  if (action !== "enrich" && !added.length && !retained.length && !removed.length)
    return reviewPages(ctx, {
      title: `KB ${action}: ${preview(root)}\n${scope} ${effect}\n${counts}`,
      approve,
      allowed,
      signal,
    });

  const sections = [
    `Project: ${preview(root)}\n${scope}\n${effect}\n${counts}`,
    ...(action === "enrich"
      ? [
          `Checked batch: ${publication.summary.selected} selected, ${publication.summary.admitted} admitted, ${publication.summary.rejected} rejected, ${publication.summary.ignored} ignored.`,
        ]
      : []),
    ...[
      { label: "Added — new checked annotations", entries: added },
      { label: "Retained — evidence still matches", entries: retained },
      { label: "Removed — reason follows each annotation", entries: removed },
    ].flatMap(({ label, entries }) =>
      entries.length ? [label, ...entries.map((entry) => `• ${escapeControls(entry)}`)] : []
    ),
  ];
  return reviewPages(ctx, {
    title: `KB ${action} publication review`,
    display: sections.join("\n"),
    instruction: "Continue only if fully visible",
    approve,
    allowed,
    signal,
  });
}

/** Preserve short lines; split only labels too long to fit a page. */
function reviewPagesFor(display: string): string[] {
  const pages: string[] = [];
  let page = "";
  for (const line of display.split("\n")) {
    const chars = Array.from(line);
    for (let offset = 0; offset < chars.length; offset += PAGE_CHARS) {
      const part = chars.slice(offset, offset + PAGE_CHARS).join("");
      if (page && page.length + part.length + 1 > PAGE_CHARS) {
        pages.push(page);
        page = "";
      }
      page = page ? `${page}\n${part}` : part;
    }
  }
  if (page) pages.push(page);
  return pages;
}

/** Advancing a page is not approval. Pi emits dialog titles in events, not confirm bodies. */
async function reviewPages(
  ctx: ExtensionContext,
  {
    title,
    display,
    instruction,
    approve,
    allowed,
    signal,
  }: {
    title: string;
    display?: string;
    instruction?: string;
    approve: string;
    allowed: () => boolean;
    signal: AbortSignal;
  }
): Promise<boolean> {
  const review = AbortSignal.any([signal, AbortSignal.timeout(APPROVAL_MS)]);
  const permitted = () => !review.aborted && allowed();
  const pages = display === undefined ? [] : reviewPagesFor(display);
  for (const [index, page] of pages.entries()) {
    if (!permitted()) return false;
    if (
      (await ctx.ui.confirm(`${title} (${index + 1}/${pages.length}) — ${instruction}?`, page, {
        signal: review,
      })) !== true
    )
      return false;
  }
  if (!permitted()) return false;
  const choice = await ctx.ui.select(title, ["Cancel", approve], { signal: review });
  return choice === approve && permitted();
}
