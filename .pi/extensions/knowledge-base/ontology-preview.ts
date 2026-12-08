import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  inspectOntologySlice,
  openLocalOntologySlice,
} from "../../../apps/knowledge-base/src/ingestion/ontology-local.js";

/** Optional local-only operator command. Settings select the owner job, never the command/model. */
export function installOntologyPreview(
  pi: ExtensionAPI,
  primary: (ctx: ExtensionContext, root: string) => boolean
) {
  const config = () => {
    const root = process.env.PROJECT_ROOT;
    const piPackageDir = process.env.PI_PACKAGE_DIR;
    const job = process.env.PENNY_KB_ONTOLOGY_JOB;
    return root && piPackageDir && job ? { root, piPackageDir, job } : undefined;
  };
  let session: AbortController | undefined;
  let registered = false;
  let busy = false;
  pi.on("session_shutdown", () => session?.abort());
  pi.on("session_start", (_event, ctx) => {
    session?.abort();
    session = new AbortController();
    const settings = config();
    if (registered || !settings || !primary(ctx, settings.root)) return;
    registered = true;
    pi.registerCommand("kb-ontology", {
      description:
        "Check the trusted local ontology job against current sources; no model or graph writes",
      handler: async (args, command) => {
        const settings = config();
        const lifetime = session;
        const allowed = () =>
          settings &&
          primary(command, settings.root) &&
          command.isIdle() &&
          process.env.PENNY_KB_ONTOLOGY_JOB === settings.job &&
          process.env.PI_PACKAGE_DIR === settings.piPackageDir;
        if (
          args !== "" ||
          !settings ||
          !lifetime ||
          lifetime.signal.aborted ||
          busy ||
          !allowed()
        ) {
          command.ui.notify(
            "Use /kb-ontology without arguments in the authorized idle primary terminal.",
            "warning"
          );
          return;
        }
        const signal = command.signal
          ? AbortSignal.any([lifetime.signal, command.signal])
          : lifetime.signal;
        busy = true;
        try {
          if (signal.aborted) return;
          const slice = await openLocalOntologySlice(
            { projectRoot: settings.root, piPackageDir: settings.piPackageDir, signal },
            settings.job
          );
          if (signal.aborted || !allowed()) return;
          const summary = inspectOntologySlice(slice).summary;
          command.ui.notify(
            `Ontology preview: ${summary.new} new, ${summary.changed} changed, ${summary.reused} reused, ${summary.withdrawn} removed from slice; ${summary.relationships} candidate relationships, ${summary.pending} pending. No model called or graph updated.`,
            "info"
          );
        } catch {
          if (!signal.aborted && allowed())
            command.ui.notify(
              "Ontology preview unavailable. Check owner configuration and current sources.",
              "warning"
            );
        } finally {
          busy = false;
        }
      },
    });
  });
}
