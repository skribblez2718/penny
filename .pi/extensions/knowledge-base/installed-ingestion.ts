import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { captureInventory } from "../../../apps/knowledge-base/src/ingestion/capture.js";
import {
  describeExtractionRun,
  readExtractionReviewQueue,
  type ExtractionRunInput,
  type ExtractionRunProposal,
} from "../../../apps/knowledge-base/src/ingestion/extraction-run.js";
import {
  captureReleaseInput,
  type CapturedReleaseInput,
} from "../../../apps/knowledge-base/src/ingestion/release-capture.js";
import { openProcessorRunStore } from "../../../apps/knowledge-base/src/ingestion/run-store.js";
import { identity } from "../../../apps/knowledge-base/src/provenance-source.js";
import { reviewIngestionTransfer } from "./approval.js";
import { createKnowledgeBaseIngestionExtension } from "./ingestion.js";
import {
  openSubscriptionPilot,
  pilotMaxProposals,
  pilotRequestBytes,
  pilotRequestMaxMs,
  pilotResponseBytes,
  subscriptionPilotBinding,
  subscriptionPilotModel,
} from "./subscription-ingestion.js";

const maxSampleSectionBytes = 4096;
const persistenceAllowanceMs = 60_000;
const docs = [
  { path: "docs/agents/knowledge-base/documentation-graph.md", heading: "Following reading rules" },
  {
    path: "docs/extensions.md",
    packageName: "@earendil-works/pi-coding-agent",
    heading: "Long-lived resources and shutdown",
  },
] as const;

function extractSamples(captured: CapturedReleaseInput) {
  const inventory = captureInventory(captured.manifest, captured.originals);
  return docs.map((sample) => {
    const document = inventory.documents.find(
      ({ pin: { key, role } }) =>
        role === "source" &&
        key.path === sample.path &&
        ("packageName" in sample
          ? key.namespace === "package" && key.packageName === sample.packageName
          : key.namespace === "penny")
    );
    const sections = inventory.sections.filter(
      ({ documentId, heading }) => documentId === document?.id && heading === sample.heading
    );
    const section = sections[0];
    if (
      !document ||
      sections.length !== 1 ||
      !section ||
      !captured.sectionIds.includes(section.id)
    ) {
      throw new Error("Required pilot section is missing or ambiguous");
    }
    const { path, digest, byteStart, byteEnd, start, end } = section.locator;
    if (byteEnd - byteStart > maxSampleSectionBytes)
      throw new Error("Pilot section exceeds its bound");
    return { path, sectionId: section.id, digest, text: document.text.slice(start, end) };
  });
}

function createPilotInput(captured: CapturedReleaseInput, binding: ExtractionRunInput["binding"]) {
  const samples = extractSamples(captured);
  const maxSubmissions = samples.length;
  const input: ExtractionRunInput = {
    // A changed prompt or transport budget is not a resume of an earlier sample.
    // Keep the earlier checkpoints intact and require fresh transfer approval.
    runId: identity(
      "installed-openai-coverage-checkpoint-v1",
      captured.worktreeId,
      binding.selection.config
    ),
    namespace: "penny-release-pilot",
    manifest: captured.manifest,
    originals: captured.originals,
    pins: { baseline: "nonpublishing-pilot", config: captured.revision },
    sectionIds: samples.map(({ sectionId }) => sectionId),
    // This smoke has no approved vocabulary interpretation. Check exact evidence
    // and pending shape, never claim that unknown senses or predicates are approved.
    vocabulary: { entityTypes: new Set(), relationships: new Map(), reviewedSenses: new Map() },
    binding,
    policy: {
      maxSubmissions,
      maxInputBytes: maxSubmissions * pilotRequestBytes,
      maxInputBytesPerSubmission: pilotRequestBytes,
      maxResponseBytes: pilotResponseBytes,
      maxProposals: pilotMaxProposals,
      usageUnit: binding.usage.unit,
      maxUsage: maxSubmissions * binding.usage.max,
      maxUsagePerSubmission: binding.usage.max,
      spendUnit: binding.spend.unit,
      maxSpend: maxSubmissions * binding.spend.max,
      maxSpendPerSubmission: binding.spend.max,
    },
  };
  return { input, samples };
}

async function inspectPilot(
  ctx: ExtensionContext,
  stateRoot: string,
  input: ExtractionRunInput,
  proposal: ExtractionRunProposal,
  current: () => boolean,
  signal: AbortSignal
) {
  const inspect = "Inspect the protected checkpoint locally";
  const review = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  if (
    !current() ||
    (await ctx.ui.select("KB ingestion: verify persisted sample", ["Skip", inspect], {
      signal: review,
    })) !== inspect ||
    review.aborted ||
    !current()
  )
    return;
  const notBefore = Date.now();
  const store = openProcessorRunStore(stateRoot, input.runId);
  try {
    const readback = readExtractionReviewQueue(input, {
      store,
      authority: {
        revoked: review,
        readDecision: () =>
          current()
            ? {
                action: "review",
                runPin: proposal.scope.runPin,
                recipient: proposal.recipient,
                notBefore,
                expiresAt: notBefore + 30_000,
              }
            : undefined,
      },
    });
    if (review.aborted || !current()) return;
    if (readback.status !== "available") {
      ctx.ui.notify("Ingestion readback unavailable. No verification result.", "warning");
      return;
    }
    const totals = readback.queue.flatMap(({ semantic }) => semantic.candidates);
    const entities = totals.filter(
      ({ proposal }) => proposal.kind === "sense" || proposal.kind === "instance"
    ).length;
    const relationships = totals.filter(({ proposal }) => proposal.kind === "claim").length;
    const { knownUnits, uncertainAttempts } = readback.progress.usage;
    const dispositions = readback.progress.sections.map(
      ({ disposition }, i) => `${docs[i]?.heading ?? "Sample"}: ${disposition}`
    );
    ctx.ui.notify(
      `Local checkpoint: ${dispositions.join("; ")}. Pending entities: ${entities}; pending directed claims: ${relationships}. ${knownUnits} metered tokens; uncertain attempts: ${uncertainAttempts}. Not an independent review or publication.`,
      "info"
    );
  } finally {
    store.close();
  }
}

function provisionDefaultState(home: string, stateRoot: string): void {
  const uid = process.geteuid?.();
  const parent = join(home, ".penny");
  if (uid === undefined || realpathSync(home) !== home) throw new Error("Unsafe home directory");
  for (const path of [home, parent, stateRoot]) {
    if (path !== home) {
      try {
        mkdirSync(path, { mode: 0o700 });
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
      }
    }
    const stat = lstatSync(path);
    if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & 0o022) !== 0)
      throw new Error("Unsafe ingestion state directory");
  }
}

/** Default installed route, using the trusted terminal's existing Pi subscription. */
export function installOpenAIPilot(
  pi: ExtensionAPI,
  primary: (ctx: ExtensionContext, root: string) => boolean
) {
  const projectRoot = process.env.PROJECT_ROOT;
  const configuredRoot = process.env.PENNY_KB_INGEST_STATE_ROOT;
  const home = configuredRoot ? undefined : userInfo().homedir;
  const stateRoot = home ? join(home, ".penny", "kb-ingest") : configuredRoot;
  if (
    !projectRoot ||
    !stateRoot ||
    ![projectRoot, stateRoot].every((p) => isAbsolute(p) && p === resolve(p))
  )
    return;
  const fromProject = relative(projectRoot, stateRoot);
  if (fromProject !== ".." && !fromProject.startsWith(`..${sep}`)) return;
  const allow = (ctx: ExtensionContext) =>
    primary(ctx, projectRoot) && process.env.PENNY_KB_INGEST_STATE_ROOT === configuredRoot;
  createKnowledgeBaseIngestionExtension({
    projectRoot,
    stateRoot,
    allow,
    async selectJob(ctx, signal) {
      const piPackageDir = process.env.PI_PACKAGE_DIR;
      const registry = ctx.modelRegistry;
      const model = subscriptionPilotModel(registry);
      if (!model) {
        ctx.ui.notify(
          "Pi's OpenAI ChatGPT subscription and gpt-6.1-sol must be available for this pilot.",
          "warning"
        );
        return;
      }
      if (!piPackageDir) throw new Error("Installed Pi documentation unavailable");
      const binding = subscriptionPilotBinding(model);
      const captured = await captureReleaseInput({ projectRoot, piPackageDir, signal });
      const current = () =>
        !signal.aborted &&
        ctx.isIdle() &&
        allow(ctx) &&
        process.env.PI_PACKAGE_DIR === piPackageDir;
      if (!current()) return;
      const { input, samples } = createPilotInput(captured, binding);
      const proposal = describeExtractionRun(input);
      const approved = await reviewIngestionTransfer(
        ctx,
        proposal,
        samples,
        pilotRequestMaxMs,
        current,
        signal
      );
      if (!approved || !current()) return;
      const notBefore = Date.now();
      const deadline = notBefore + samples.length * pilotRequestMaxMs + persistenceAllowanceMs;
      const revoked = AbortSignal.any([
        signal,
        AbortSignal.timeout(Math.max(0, deadline - Date.now())),
      ]);
      const decision = {
        action: "transfer",
        runPin: proposal.scope.runPin,
        recipient: proposal.recipient,
        notBefore,
        expiresAt: deadline,
      };
      return {
        input,
        maxNewSections: samples.length,
        authority: { revoked, readDecision: () => (current() ? decision : undefined) },
        inspectFinished: () => inspectPilot(ctx, stateRoot, input, proposal, current, signal),
        openTransport() {
          const opened = openSubscriptionPilot(registry, binding, current, (message) =>
            ctx.ui.notify(message, "warning")
          );
          if (opened.status === "ready" && home) provisionDefaultState(home, stateRoot);
          return opened;
        },
      };
    },
  })(pi);
}
