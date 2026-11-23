import http from "node:http";
import {
  jsonRecord,
  NOMIC_MODEL,
  parseBoundedJson,
} from "../../../apps/knowledge-base/src/prepared-vector-pack.js";
import { QWEN_MODEL_ID } from "../../../apps/knowledge-base/src/qwen-rerank.js";

const ORIGIN = "http://127.0.0.1:11434";
const LOCAL_OLLAMA_MS = 25_000;
const QWEN_MODEL_DIGEST = "abb93be4d9f79b4a4e81157b28e0c92bffa8b83ff79e3fb720761664116172b4";
export const ENCODER_MS = LOCAL_OLLAMA_MS;
// Never use the process-global Agent, proxy environment, redirects or Pi transport.
const direct = new http.Agent({ keepAlive: false });

async function exchange(path: "/api/tags" | "/api/embed", signal: AbortSignal, body?: string) {
  signal.throwIfAborted();
  const maxBytes = path === "/api/tags" ? 256 * 1024 : 32 * 1024;
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const failure = () => reject(new Error("Local Ollama exchange failed"));
    const request = http.request(
      `${ORIGIN}${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        agent: direct,
        family: 4,
        maxHeaderSize: 8 * 1024,
        signal,
        headers: {
          Accept: "application/json",
          "Accept-Encoding": "identity",
          ...(body === undefined
            ? {}
            : {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body),
              }),
        },
      },
      (response) => {
        let failed = false;
        const stop = () => {
          if (failed) return;
          failed = true;
          failure();
          response.destroy();
        };
        response.on("error", stop);
        response.on("close", () => {
          if (!response.complete) stop();
        });
        if (
          response.statusCode !== 200 ||
          !/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/iu.test(
            response.headers["content-type"] ?? ""
          ) ||
          (response.headers["content-encoding"] ?? "identity") !== "identity" ||
          Number(response.headers["content-length"] ?? 0) > maxBytes
        )
          return stop();
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          if (failed) return;
          size += chunk.byteLength;
          if (size > maxBytes) return stop();
          chunks.push(chunk);
        });
        response.on("end", () => {
          if (failed) return;
          if (!response.complete) return stop();
          resolve(Buffer.concat(chunks, size));
        });
      }
    );
    request.on("error", failure);
    try {
      request.end(body);
    } catch {
      request.destroy();
      failure();
    }
  });
  signal.throwIfAborted();
  return parseBoundedJson(bytes, maxBytes);
}

function local(record: Record<string, unknown>) {
  return (
    !Object.hasOwn(record, "error") &&
    [record.remote_host, record.remote_model].every((value) => value === undefined || value === "")
  );
}

async function exactLocalModelInstalled(model: string, digest: string, signal: AbortSignal) {
  const reply = await exchange("/api/tags", signal);
  if (!jsonRecord(reply) || !local(reply) || !Array.isArray(reply.models)) return false;
  const rows: readonly unknown[] = reply.models;
  // Count aliases and case variants as competing claims, but never accept them as identity.
  const foldedModel = model.toLowerCase();
  const matches = rows.filter(
    (row) =>
      jsonRecord(row) &&
      [row.name, row.model].some(
        (tag) => typeof tag === "string" && tag.toLowerCase() === foldedModel
      )
  );
  const row = matches[0];
  return (
    matches.length === 1 &&
    jsonRecord(row) &&
    local(row) &&
    row.name === model &&
    (row.model === undefined || row.model === model) &&
    row.digest === digest
  );
}

export async function exactEncoderInstalled(digest: string, signal: AbortSignal) {
  return exactLocalModelInstalled(NOMIC_MODEL, digest, signal);
}

/** Observe the exact local Qwen pin. Failure or cancellation never confirms identity. */
export async function exactLocalQwenInstalled(signal: AbortSignal): Promise<boolean> {
  try {
    return await exactLocalModelInstalled(
      QWEN_MODEL_ID,
      QWEN_MODEL_DIGEST,
      AbortSignal.any([signal, AbortSignal.timeout(LOCAL_OLLAMA_MS)])
    );
  } catch {
    return false;
  }
}

export async function embedQuery(body: string, signal: AbortSignal): Promise<unknown> {
  const reply = await exchange("/api/embed", signal, body);
  if (
    !jsonRecord(reply) ||
    !local(reply) ||
    reply.model !== NOMIC_MODEL ||
    !Array.isArray(reply.embeddings) ||
    reply.embeddings.length !== 1
  )
    throw new Error("Invalid local encoder reply");
  return reply.embeddings[0]; // The dense kernel validates dimensions, values and nonzero norm.
}
