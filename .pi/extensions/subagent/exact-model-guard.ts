import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Child-only identity fence. Pi's CLI lookup is case-insensitive, even for exact IDs. */
export default function exactModelGuard(pi: ExtensionAPI): void {
  const provider = process.env.PENNY_SUBAGENT_EXACT_PROVIDER;
  const id = process.env.PENNY_SUBAGENT_EXACT_MODEL;
  if (provider === undefined || id === undefined) return;
  // Extension event exceptions are reported and swallowed by Pi. A mismatch must
  // terminate the child, not throw and accidentally continue to a provider request.
  const refuse = (): never => {
    process.stderr.write("SUBAGENT_EXACT_MODEL_REFUSED\n");
    process.exit(1);
  };
  pi.on("session_start", async (_event, ctx) => {
    try {
      const model = ctx.modelRegistry
        .getAll()
        .find((entry) => entry.provider === provider && entry.id === id);
      if (model === undefined || !(await pi.setModel(model))) refuse();
    } catch {
      refuse();
    }
  });
  pi.on("before_provider_request", (_event, ctx) => {
    if (ctx.model?.provider !== provider || ctx.model.id !== id) refuse();
  });
}
