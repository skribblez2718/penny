import { Neo4jError, type Neo4jConfig } from "./neo4j.js";

export const DEFAULT_KB_HTTP_PORT = 17474;

// Local CLI containment bounds, not claims about live service capacity. Keep the
// JSON I/O envelope finite (on the scale of T03's 32 MiB raw capture envelope)
// and its use sequential. An oversize projection is refused, not truncated.
const CLI_LIMITS: Readonly<Neo4jConfig["limits"]> = {
  timeoutMs: 30_000, // same request deadline as the T08 operator runbook
  maxRequestBytes: 32 * 1024 * 1024,
  maxResponseBytes: 32 * 1024 * 1024,
  maxRecords: 32 * 1024,
  maxPageSize: 32,
  maxConcurrentOperations: 1,
};

export function readMaintenanceConfig(
  env: Readonly<Record<string, string | undefined>>,
  limits: Neo4jConfig["limits"] = CLI_LIMITS
): Omit<Neo4jConfig, "worktreeId"> {
  const raw = env.PENNY_KB_HTTP_PORT;
  const port =
    raw === undefined ? DEFAULT_KB_HTTP_PORT : /^[1-9][0-9]{0,4}$/u.test(raw) ? Number(raw) : 0;
  const password = env.PENNY_KB_NEO4J_PASSWORD;
  if (!password || /[\p{Cc}\p{Surrogate}]/u.test(password) || port < 1 || port > 65535) {
    throw new Neo4jError("invalid-input");
  }
  return { port, auth: { username: "neo4j", password }, limits: { ...limits } };
}
