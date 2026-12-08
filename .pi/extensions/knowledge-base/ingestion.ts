import { resolve } from "node:path";
import type {
  ExtensionCommandContext,
  ExtensionContext,
  ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import {
  runExtractionSession,
  type ExtractionRunInput,
  type ExtractionSessionDependencies,
  type ExtractionSessionResult,
} from "../../../apps/knowledge-base/src/ingestion/extraction-run.js";
import {
  openProcessorRunStore,
  type ProcessorRunStore,
} from "../../../apps/knowledge-base/src/ingestion/run-store.js";

export const KNOWLEDGE_BASE_INGEST_COMMAND = "kb-ingest";

export interface KnowledgeBaseIngestionJob extends Pick<
  ExtractionSessionDependencies,
  "authority" | "maxNewSections" | "openTransport"
> {
  readonly input: ExtractionRunInput;
  /** Optional owner-side readback; must authorize the read separately from transfer. */
  readonly inspectFinished?: () => Promise<void>;
}

/** Configured by an owner-trusted Pi extension, not by a slash-command argument or model. */
export interface KnowledgeBaseIngestionBinding {
  readonly projectRoot: string;
  readonly stateRoot: string;
  /** Live admission for this terminal/principal, independent of a specific transfer decision. */
  readonly allow: (ctx: ExtensionContext) => boolean;
  /** Select one pinned job, optionally capturing originals first. No transfer or dispatch here.
   * Its authority reads the independently held exact-run approval.
   */
  readonly selectJob: (
    ctx: ExtensionContext,
    signal: AbortSignal
  ) => KnowledgeBaseIngestionJob | undefined | Promise<KnowledgeBaseIngestionJob | undefined>;
}

const outcomes: Record<ExtractionSessionResult["status"], string> = {
  "selection-finished":
    "No untouched sections remain in the pinned selection. Inspect the protected review queue for dispositions; nothing was published.",
  "session-limit":
    "Paused at the session limit. Run /kb-ingest again with the same pinned job and a current approval to continue.",
  "authority-denied": "Stopped: exact transfer approval is unavailable or no longer current.",
  cancelled: "Ingestion cancelled.",
  "credential-unavailable": "The credential for the approved recipient is unavailable.",
  "qualification-expired": "The selected adapter qualification has expired.",
  "exact-model-unavailable": "The exact approved adapter or model is unavailable.",
  "budget-exhausted": "Stopped at a pinned run limit. Resuming does not replenish it.",
  "reconciliation-required":
    "Stopped: a request has an uncertain outcome. The checkpoint is preserved and the request was not retried.",
  "checkpoint-unavailable":
    "The checkpoint could not be verified. Inspect or recover it before trying again.",
};

/** Compose alongside the ordinary knowledge-base extension, with no provider or graph default. */
export function createKnowledgeBaseIngestionExtension(
  binding: KnowledgeBaseIngestionBinding
): ExtensionFactory {
  const { projectRoot, stateRoot, allow, selectJob } = binding;
  return (pi) => {
    let lifetime: AbortController | undefined;
    let registered = false;
    let busy = false;

    function admitted(ctx: ExtensionContext): boolean {
      const role = process.env.PENNY_RUNTIME_ROLE;
      try {
        return (
          (role === undefined || role === "primary") &&
          ctx.mode === "tui" &&
          ctx.hasUI &&
          ctx.isProjectTrusted() &&
          resolve(ctx.cwd) === projectRoot &&
          allow(ctx) === true
        );
      } catch {
        return false;
      }
    }

    async function run(args: string, ctx: ExtensionCommandContext): Promise<void> {
      const warn = (message: string) => ctx.ui.notify(message, "warning");
      if (args !== "") {
        warn("Use /kb-ingest without arguments. Only a trusted host can select a pinned job.");
        return;
      }
      const session = lifetime;
      if (!session || session.signal.aborted || busy) {
        warn("Ingestion is unavailable or already running in this terminal.");
        return;
      }
      const signal = ctx.signal ? AbortSignal.any([session.signal, ctx.signal]) : session.signal;
      const allowed = () => !signal.aborted && ctx.isIdle() && admitted(ctx);
      busy = true;
      let store: ProcessorRunStore | undefined;
      let result: ExtractionSessionResult | undefined;
      try {
        if (!allowed()) {
          warn("Ingestion requires an idle, authorized primary terminal.");
          return;
        }
        const job = await selectJob(ctx, signal);
        if (signal.aborted) return;
        if (!allowed()) {
          warn("Ingestion admission changed while selecting the job. Nothing was submitted.");
          return;
        }
        if (!job) return; // A host can decline quietly or explain its own prerequisites.
        const { input, authority, maxNewSections, openTransport, inspectFinished } = job;
        const { runId } = input;
        const getStore = () => (store ??= openProcessorRunStore(stateRoot, runId));
        result = await runExtractionSession(input, {
          cancelled: signal,
          maxNewSections,
          authority: {
            revoked: authority.revoked,
            readDecision: () => (allowed() ? authority.readDecision() : undefined),
          },
          openTransport: () => openTransport(),
          // Open the owner store only if the coordinator reaches its first store operation,
          // after checking the approval and exact adapter. Opening can provision the database.
          store: {
            load: (id) => getStore().load(id),
            save: (id, checkpoint) => getStore().save(id, checkpoint),
          },
        });
        if (result.status === "selection-finished" && inspectFinished && allowed()) {
          // The review reader must reopen the persisted checkpoint, not observe the
          // processor's in-memory state. Hold the terminal admission until it returns.
          store?.close();
          store = undefined;
          await inspectFinished();
        }
      } catch {
        if (!signal.aborted)
          warn("Ingestion stopped. Check the trusted job and checkpoint before trying again.");
      } finally {
        try {
          store?.close();
        } catch {
          result = { status: "checkpoint-unavailable" };
        } finally {
          busy = false;
        }
      }
      // Do not deliver an old session's outcome into a replacement session.
      if (!session.signal.aborted && result) {
        const info = result.status === "selection-finished" || result.status === "session-limit";
        ctx.ui.notify(outcomes[result.status], info ? "info" : "warning");
      }
    }

    pi.on("session_shutdown", () => lifetime?.abort());
    pi.on("session_start", (_event, ctx) => {
      lifetime?.abort();
      lifetime = new AbortController();
      if (registered || !admitted(ctx)) return;
      pi.registerCommand(KNOWLEDGE_BASE_INGEST_COMMAND, {
        description: "Start or resume the trusted host’s approved extraction job; never publish",
        handler: run,
      });
      registered = true;
    });
  };
}
