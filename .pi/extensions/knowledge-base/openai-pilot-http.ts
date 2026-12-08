import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import { PI_MODEL_ASSIST_TARGET } from "../../../apps/knowledge-base/src/model-assist.js";

export const pilotEndpoint = `${PI_MODEL_ASSIST_TARGET.baseUrl}/responses`;
const maxHeaderSize = 16 * 1024;

export class PilotHttpError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("OpenAI pilot request failed");
    this.status = status;
  }
}

function responseBody(response: IncomingMessage): ReadableStream<Uint8Array> {
  const chunks = response.iterator();
  return new ReadableStream({
    async pull(controller) {
      try {
        const chunk: unknown = await chunks.next();
        if (!chunk || typeof chunk !== "object") throw new Error("Invalid OpenAI response chunk");
        if ("done" in chunk && chunk.done === true) controller.close();
        else if ("value" in chunk && chunk.value instanceof Uint8Array)
          controller.enqueue(chunk.value);
        else throw new Error("Invalid OpenAI response chunk");
      } catch {
        response.destroy();
        controller.error(new Error("OpenAI pilot response interrupted"));
      }
    },
    cancel() {
      response.destroy();
    },
  });
}

/** Dedicated direct HTTPS transport; no ambient fetch dispatcher, proxy, redirects or retries. */
export function pilotDispatch(): typeof fetch {
  return async (url, init) => {
    const body = init?.body;
    const signal = init?.signal;
    const authorization = new Headers(init?.headers).get("authorization");
    if (
      url !== pilotEndpoint ||
      init?.method !== "POST" ||
      init.redirect !== "error" ||
      typeof body !== "string" ||
      !signal ||
      signal.aborted ||
      !authorization ||
      !/^Bearer (?!sk-)[!-~]+$/u.test(authorization)
    )
      throw new Error("OpenAI pilot dispatch refused");
    return new Promise<Response>((resolve, reject) => {
      const failed = () => reject(new Error("OpenAI pilot request failed"));
      const post = request(
        pilotEndpoint,
        {
          agent: false,
          rejectUnauthorized: true,
          method: "POST",
          signal,
          maxHeaderSize,
          headers: {
            authorization,
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            accept: "text/event-stream",
            "accept-encoding": "identity",
          },
        },
        (response) => {
          try {
            if (signal.aborted) throw new Error("Reply aborted");
            if (response.statusCode !== 200) {
              response.destroy();
              const status = response.statusCode;
              if (
                status !== undefined &&
                Number.isInteger(status) &&
                status >= 300 &&
                status <= 599
              )
                reject(new PilotHttpError(status));
              else failed();
              return;
            }
            const headers = new Headers();
            for (const name of ["content-type", "content-length", "content-encoding"]) {
              const values = response.headersDistinct[name];
              if (!values) continue;
              const [value, extra] = values;
              if (value === undefined || extra !== undefined)
                throw new Error("Invalid reply headers");
              headers.set(name, value);
            }
            // The native subscription endpoint can omit Content-Type on a successful
            // streaming POST. Do not overwrite an explicit type. Downstream still
            // checks encoding, byte bounds, SSE framing and the bound terminal event.
            if (!headers.has("content-type")) headers.set("content-type", "text/event-stream");
            resolve(new Response(responseBody(response), { status: 200, headers }));
          } catch {
            response.destroy();
            failed();
          }
        }
      );
      post.on("error", failed);
      post.end(body);
    });
  };
}
