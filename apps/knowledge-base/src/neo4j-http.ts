import { Buffer, constants } from "node:buffer";
import http from "node:http";
import { TextDecoder } from "node:util";

import { array, digest, integer, invalid, Neo4jError, record } from "./neo4j-model.js";

export interface Neo4jConfig {
  /** Only 127.0.0.1 is supported, never a URL, hostname or proxy. */
  port: number;
  worktreeId: string;
  auth: { username: string; password: string };
  limits: {
    timeoutMs: number;
    maxRequestBytes: number;
    maxResponseBytes: number;
    maxRecords: number;
    maxPageSize: number;
    maxConcurrentOperations: number;
  };
}

const queryPath = "/db/neo4j/query/v2";
// Deliberately not the ambient global Agent (which can use environment proxies).
const directAgent = new http.Agent({ keepAlive: false });
const decode = new TextDecoder("utf-8", { fatal: true });

function decodeRows(body: Buffer, column: string, maxRows: number): readonly unknown[] {
  try {
    const parsed: unknown = JSON.parse(decode.decode(body));
    const envelope = record(parsed);
    if (envelope.errors !== undefined) {
      const errors = array(envelope.errors);
      if (errors.length > 0) {
        const denied = errors.some((entry) => {
          const code = record(entry).code;
          return typeof code === "string" && code.startsWith("Neo.ClientError.Security.");
        });
        throw new Neo4jError(denied ? "refused" : "query-failed");
      }
    }
    const data = record(envelope.data);
    const fields = array(data.fields);
    const values = array(data.values);
    if (fields.length !== 1 || fields[0] !== column || values.length > maxRows) invalid();
    return values.map((value) => {
      const row = array(value);
      if (row.length !== 1) invalid();
      return row[0];
    });
  } catch (error) {
    if (error instanceof Neo4jError && error.code !== "invalid-input") throw error;
    throw new Neo4jError("invalid-response");
  }
}

export function createNeo4jTransport(config: Neo4jConfig) {
  const settings = record(config);
  const port = integer(settings.port, 1, 65535);
  const worktree = digest(settings.worktreeId);
  const auth = record(settings.auth);
  if (
    typeof auth.username !== "string" ||
    !auth.username ||
    /[:\p{Cc}\p{Surrogate}]/u.test(auth.username)
  )
    invalid();
  if (
    typeof auth.password !== "string" ||
    !auth.password ||
    /[\p{Cc}\p{Surrogate}]/u.test(auth.password)
  )
    invalid();
  const raw = record(settings.limits);
  const limits = {
    timeoutMs: integer(raw.timeoutMs, 1, 2_147_483_647), // maximum Node timer delay
    maxRequestBytes: integer(
      raw.maxRequestBytes,
      1,
      Math.min(constants.MAX_LENGTH, constants.MAX_STRING_LENGTH)
    ),
    maxResponseBytes: integer(
      raw.maxResponseBytes,
      1,
      Math.min(constants.MAX_LENGTH, constants.MAX_STRING_LENGTH)
    ),
    maxRecords: integer(raw.maxRecords, 1),
    maxPageSize: integer(raw.maxPageSize, 1, Number.MAX_SAFE_INTEGER - 1), // leave space for lookahead
    maxConcurrentOperations: integer(raw.maxConcurrentOperations, 1),
  };
  // Basic over the dedicated local hop only. Never surface the value or raw remote errors.
  const authorization = `Basic ${Buffer.from(`${auth.username}:${auth.password}`, "utf8").toString("base64")}`;
  let active = 0;

  async function run<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    cancel?: AbortSignal
  ): Promise<T> {
    if (cancel?.aborted) throw new Neo4jError("cancelled");
    if (active >= limits.maxConcurrentOperations) throw new Neo4jError("busy");
    active++;
    const deadline = AbortSignal.timeout(limits.timeoutMs);
    const signal = cancel ? AbortSignal.any([cancel, deadline]) : deadline;
    try {
      return await operation(signal);
    } catch (error) {
      if (error instanceof Neo4jError && error.code === "invalid-input") throw error;
      if (signal.aborted) throw new Neo4jError(cancel?.aborted ? "cancelled" : "timeout");
      throw error;
    } finally {
      active--;
    }
  }

  function query(
    statement: string,
    parameters: Record<string, unknown>,
    column: string,
    maxRows: number,
    signal: AbortSignal,
    submitting?: () => void
  ): Promise<readonly unknown[]> {
    const body = JSON.stringify({ statement, parameters });
    const bytes = Buffer.byteLength(body);
    if (bytes > limits.maxRequestBytes) throw new Neo4jError("limit");
    if (signal.aborted) throw new Neo4jError("cancelled");

    return new Promise((resolve, reject) => {
      let request: http.ClientRequest;
      try {
        request = http.request(
          {
            protocol: "http:",
            hostname: "127.0.0.1",
            family: 4,
            port,
            path: queryPath,
            method: "POST",
            agent: directAgent,
            signal,
            headers: {
              Authorization: authorization,
              Accept: "application/json",
              "Accept-Encoding": "identity",
              "Content-Type": "application/json",
              "Content-Length": bytes,
            },
          },
          (response) => {
            const fail = (code: ConstructorParameters<typeof Neo4jError>[0]) => {
              reject(new Neo4jError(code));
              response.destroy();
            };
            response.on("error", () => fail("unavailable"));
            response.on("close", () => {
              if (!response.complete) fail("unavailable");
            });
            if (response.statusCode === 401 || response.statusCode === 403) return fail("refused");
            // Do not follow redirects or use server-provided Location, links or URLs.
            if (response.statusCode !== 202) return fail("unavailable");
            if (
              !/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(
                response.headers["content-type"] ?? ""
              )
            ) {
              return fail("invalid-response");
            }
            const encoding = response.headers["content-encoding"];
            if (encoding !== undefined && encoding !== "identity") return fail("invalid-response");
            const announced = response.headers["content-length"];
            if (announced !== undefined && Number(announced) > limits.maxResponseBytes)
              return fail("limit");

            const chunks: Buffer[] = [];
            let size = 0;
            response.on("data", (chunk: unknown) => {
              if (!Buffer.isBuffer(chunk)) return fail("invalid-response");
              size += chunk.byteLength;
              if (size > limits.maxResponseBytes) return fail("limit");
              chunks.push(chunk);
            });
            response.on("end", () => {
              if (!response.complete) return fail("unavailable");
              try {
                resolve(decodeRows(Buffer.concat(chunks, size), column, maxRows));
              } catch (error) {
                reject(error);
              }
            });
          }
        );
      } catch {
        reject(new Neo4jError("unavailable"));
        return;
      }
      request.on("error", () => reject(new Neo4jError("unavailable")));
      submitting?.();
      try {
        request.end(body);
      } catch {
        request.destroy();
        reject(new Neo4jError("unavailable"));
      }
    });
  }

  return { limits, worktree, run, query };
}
