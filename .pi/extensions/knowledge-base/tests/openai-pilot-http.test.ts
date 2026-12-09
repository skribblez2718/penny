import { EventEmitter } from "node:events";
import { IncomingMessage } from "node:http";
import type { RequestOptions } from "node:https";
import { Socket } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { boundedOpenAIEventStream } from "../../../../apps/knowledge-base/src/ingestion/openai-extraction.js";
import { PilotHttpError, pilotDispatch } from "../openai-pilot-http.js";

const { request } = vi.hoisted(() => ({
  request:
    vi.fn<
      (
        url: string,
        options: RequestOptions,
        respond: (response: IncomingMessage) => void
      ) => EventEmitter
    >(),
}));
vi.mock("node:https", () => ({ request }));
afterEach(() => request.mockReset());

const endpoint = "https://api.openai.com/v1/responses";
const post = (signal = new AbortController().signal): RequestInit => ({
  method: "POST",
  redirect: "error",
  body: "{}",
  signal,
  headers: { authorization: "Bearer offline-subscription", "x-extra": "not forwarded" },
});

function relay(status: number, headers: IncomingMessage["headersDistinct"], body: string) {
  request.mockImplementation((_url, _options, respond) => {
    const output = new IncomingMessage(new Socket());
    output.statusCode = status;
    output.headersDistinct = headers;
    return Object.assign(new EventEmitter(), {
      end(payload: string) {
        expect(payload).toBe("{}");
        respond(output);
        if (!output.destroyed) {
          output.push(Buffer.from(body));
          output.push(null);
        }
      },
    });
  });
}

it("uses fixed direct HTTPS, only operation headers", async () => {
  const init = post();
  relay(200, { "content-type": ["text/event-stream"] }, "data: {}\n\n");
  const response = await pilotDispatch()(endpoint, init);
  expect(await response.text()).toBe("data: {}\n\n");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    endpoint,
    {
      agent: false,
      rejectUnauthorized: true,
      method: "POST",
      signal: init.signal,
      maxHeaderSize: 16 * 1024,
      headers: {
        authorization: "Bearer offline-subscription",
        "content-type": "application/json",
        "content-length": 2,
        accept: "text/event-stream",
        "accept-encoding": "identity",
      },
    },
    expect.any(Function)
  );
});

it("refuses a different destination and aborted or ambiguous requests before HTTP", async () => {
  const send = pilotDispatch();
  await expect(send("https://example.invalid/", post())).rejects.toThrow("dispatch refused");
  await expect(send(endpoint, post(AbortSignal.abort()))).rejects.toThrow("dispatch refused");
  await expect(send(endpoint, { ...post(), redirect: "follow" })).rejects.toThrow(
    "dispatch refused"
  );
  expect(request).not.toHaveBeenCalled();
});

it("accepts the native subscription's headerless SSE and still enforces framing", async () => {
  const signal = new AbortController().signal;
  relay(200, {}, "data: {}\n\n");
  const response = await pilotDispatch()(endpoint, post(signal));
  expect(await boundedOpenAIEventStream(response, 8192, signal).text()).toBe("data: {}\n\n");
  relay(200, {}, "data: {}");
  const truncated = await pilotDispatch()(endpoint, post(signal));
  await expect(boundedOpenAIEventStream(truncated, 8192, signal).text()).rejects.toThrow(
    "Incomplete"
  );
});

it("identifies an enforced wire limit separately from incomplete framing", async () => {
  const signal = new AbortController().signal;
  const report = vi.fn();
  relay(200, {}, "data: {}\n\n");
  const response = await pilotDispatch()(endpoint, post(signal));
  await expect(boundedOpenAIEventStream(response, 8, signal, report).text()).rejects.toThrow(
    "stream limit exceeded"
  );
  expect(report).toHaveBeenCalledWith("wire-limit");
});

it("does not reinterpret an explicit non-SSE media type", async () => {
  const signal = new AbortController().signal;
  relay(200, { "content-type": ["application/json"] }, "{}\n\n");
  const response = await pilotDispatch()(endpoint, post(signal));
  expect(() => boundedOpenAIEventStream(response, 8192, signal)).toThrow("Invalid");
});

it("reports an HTTP failure without exposing its body", async () => {
  relay(403, {}, "private error body");
  const response = pilotDispatch()(endpoint, post());
  await expect(response).rejects.toBeInstanceOf(PilotHttpError);
  await expect(response).rejects.toMatchObject({
    status: 403,
    message: "OpenAI pilot request failed",
  });
});

it.each([
  { status: 302, headers: { location: ["https://example.invalid/"] } },
  { status: 200, headers: { "content-type": ["text/event-stream", "text/plain"] } },
])(
  "does not follow or expose an invalid response with status $status",
  async ({ status, headers }) => {
    relay(status, headers, "private error body");
    await expect(pilotDispatch()(endpoint, post())).rejects.toThrow("OpenAI pilot request failed");
    expect(request).toHaveBeenCalledTimes(1);
  }
);
