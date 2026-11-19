import { isAbsolute } from "node:path";

import { readMaintenanceConfig } from "./config.js";
import { createNeo4jPublisher, createNeo4jReader } from "./neo4j.js";
import {
  knowledgeBaseStatus,
  refreshKnowledgeBase,
  type KnowledgeBaseMaintenancePorts,
} from "./refresh.js";

const HELP = `Usage: bun apps/knowledge-base/src/cli.ts [status|refresh|rebuild] [--project-root ABSOLUTE_PATH]
       bun apps/knowledge-base/src/cli.ts --help

status   Compare the current derived generation with the admitted working copy.
refresh  Publish a complete replacement if the projection changed.
rebuild  Re-derive and publish even when the source and projection identities match.

Run from the trusted Git worktree root or supply an authorized absolute root.
The service is local: PENNY_KB_HTTP_PORT defaults to 17474. Supply
PENNY_KB_NEO4J_PASSWORD through a protected environment binding.
This operator CLI does not use a model or edit Markdown.`;

type Command = "status" | "refresh" | "rebuild";
type Args = { kind: "run"; command: Command; root: string } | { kind: "help" | "invalid" };

function parseArgs(args: readonly string[], cwd: string): Args {
  const [command, flag, root] = args;
  if (
    args.length === 0 ||
    (args.length === 1 && ["help", "--help", "-h"].some((value) => command === value))
  ) {
    return { kind: "help" };
  }
  if (command !== "status" && command !== "refresh" && command !== "rebuild")
    return { kind: "invalid" };
  if (args.length === 1) return { kind: "run", command, root: cwd };
  if (args.length === 2 && (flag === "--help" || flag === "-h")) return { kind: "help" };
  if (args.length !== 3 || flag !== "--project-root" || !root || !isAbsolute(root))
    return { kind: "invalid" };
  return { kind: "run", command, root };
}

interface CliContext {
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  signal?: AbortSignal;
  /** Provider-free tests inject an adapter at the same trusted configuration boundary. */
  connect?: (config: ReturnType<typeof readMaintenanceConfig>) => KnowledgeBaseMaintenancePorts;
}

function connect({
  port,
  auth,
  limits,
}: ReturnType<typeof readMaintenanceConfig>): KnowledgeBaseMaintenancePorts {
  return {
    reader: (worktreeId) => createNeo4jReader({ port, auth, limits, worktreeId }),
    publisher: (worktreeId) => createNeo4jPublisher({ port, auth, limits, worktreeId }),
  };
}

export async function runCli(
  args: readonly string[],
  context: CliContext
): Promise<{ output: string; exitCode: number }> {
  const parsed = parseArgs(args, context.cwd);
  if (parsed.kind !== "run") return { output: HELP, exitCode: parsed.kind === "help" ? 0 : 2 };
  try {
    const ports = (context.connect ?? connect)(readMaintenanceConfig(context.env));
    if (parsed.command === "status") {
      const result = await knowledgeBaseStatus(parsed.root, ports, context.signal);
      const view =
        result.kind === "current"
          ? {
              kind: result.kind,
              health: result.health,
              corpus: result.corpus,
              current: result.current,
              previous: result.previous,
              semanticProposals: result.manifest.semantic === null ? "not-requested" : "checked",
            }
          : result;
      return { output: JSON.stringify(view), exitCode: result.kind === "current" ? 0 : 1 };
    }
    const result = await refreshKnowledgeBase(parsed.root, ports, {
      mode: parsed.command,
      signal: context.signal,
    });
    const success =
      result.kind === "unchanged" ||
      (result.kind === "published" && result.freshness === "current");
    return {
      output: JSON.stringify(result),
      exitCode: success ? 0 : result.kind === "conflict" || result.kind === "unknown" ? 3 : 1,
    };
  } catch {
    return {
      output:
        "Invalid or unavailable local graph configuration. Check the protected credential and loopback port binding.",
      exitCode: 2,
    };
  }
}

if (import.meta.main) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.on("SIGINT", abort);
  process.on("SIGTERM", abort);
  try {
    const result = await runCli(process.argv.slice(2), {
      cwd: process.cwd(),
      env: process.env,
      signal: controller.signal,
    });
    process.stdout.write(`${result.output}\n`);
    process.exitCode = result.exitCode;
  } finally {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
  }
}
