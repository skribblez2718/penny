import type { Duplex } from "node:stream";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { BrowserCaller, type BrowserCallerOutputPolicy } from "./browser-caller.js";
import type { PreparedBrowserOwnerDispatch } from "./browser-owner-client.js";
import {
  BrowserOwnerFrames,
  BrowserOwnerBootstrapSchema,
  BrowserOwnerClientError,
  validateBrowserOwnerChannelPolicy,
  type BrowserOwnerChannelPolicy,
} from "./browser-owner-wire.js";

const Positive = Type.Integer({ minimum: 1, maximum: 2147483647 });
const Output = Type.Object(
  { maxFileBytes: Positive, maxRetainedBytes: Positive, chunkBytes: Positive },
  { additionalProperties: false }
);
const Tools = Type.Array(Type.String({ minLength: 1, maxLength: 128 }), {
  minItems: 1,
  uniqueItems: true,
});
const Bootstrap = Type.Object(
  {
    type: Type.Literal("bootstrap"),
    tools: Tools,
    output: Output,
    worker: Type.Union([BrowserOwnerBootstrapSchema, Type.Null()]),
    failure: Type.Union([
      Type.String({ minLength: 1, maxLength: 128, pattern: "^[A-Z][A-Z0-9_]*$" }),
      Type.Null(),
    ]),
  },
  { additionalProperties: false }
);
const Ready = Type.Object(
  { type: Type.Literal("ready"), tools: Tools },
  { additionalProperties: false }
);
const Ack = Type.Object({ type: Type.Literal("ack") }, { additionalProperties: false });
const Connected = Type.Object({ type: Type.Literal("connected") }, { additionalProperties: false });
export function exactBrowserTools(expected: readonly string[], actual: readonly string[]): boolean {
  return (
    expected.length === actual.length &&
    new Set(actual).size === actual.length &&
    expected.every((tool) => actual.includes(tool))
  );
}
function failure(): BrowserOwnerClientError {
  return new BrowserOwnerClientError("BROWSER_CHILD_HANDSHAKE_FAILED");
}
function accepted(code: string): void {
  if (code !== "OK") throw new BrowserOwnerClientError(code);
}
/** Parent-owned activation. This exchange does not wait for EOF as the old one-shot helper did.
 * Controller capability never crosses the descriptor; cancellation fences both sides of activation. */
export function serveBrowserOwnerChild(input: {
  channel: Duplex;
  policy: BrowserOwnerChannelPolicy;
  output: BrowserCallerOutputPolicy;
  tools: readonly string[];
  prepared: PreparedBrowserOwnerDispatch | null;
  failure: string | null;
  signal: AbortSignal;
  assertCurrent(): void;
}): Promise<void> {
  validateBrowserOwnerChannelPolicy(input.policy);
  return new Promise((resolve, reject) => {
    let phase: "ready" | "activating" | "connected" | "done" = "ready";
    const finish = (error?: Error) => {
      if (phase === "done") return;
      phase = "done";
      clearTimeout(timer);
      input.signal.removeEventListener("abort", abort);
      frames.close();
      if (error === undefined) resolve();
      else reject(error);
    };
    const abort = () => finish(new BrowserOwnerClientError("BROWSER_EXECUTION_CANCELLED"));
    const frames = new BrowserOwnerFrames(
      input.channel,
      input.policy,
      (value) => {
        if (
          phase === "ready" &&
          Value.Check(Ready, value) &&
          exactBrowserTools(input.tools, value.tools)
        ) {
          phase = "activating";
          void (async () => {
            input.assertCurrent();
            if (input.signal.aborted) throw failure();
            if (input.prepared !== null)
              accepted((await input.prepared.activate(value.tools)).code);
            input.assertCurrent();
            if (input.signal.aborted || phase !== "activating") throw failure();
            phase = "connected";
            frames.send({ type: "ack" });
          })().catch(() => finish(failure()));
        } else if (phase === "connected" && Value.Check(Connected, value)) finish();
        else finish(failure());
      },
      () => finish(failure())
    );
    const timer = setTimeout(() => finish(failure()), input.policy.requestMs);
    input.signal.addEventListener("abort", abort, { once: true });
    if (input.signal.aborted) {
      abort();
      return;
    }
    try {
      // Fixed-size public framing prelude: four validated uint32 policy fields. The actual
      // operator policy travels privately, not as guessed child defaults or argv/env values.
      const prelude = Buffer.alloc(16);
      [
        input.policy.maxFrameBytes,
        input.policy.maxNesting,
        input.policy.idleMs,
        input.policy.requestMs,
      ].forEach((value, index) => prelude.writeUInt32BE(value, index * 4));
      input.channel.write(prelude);
      frames.send({
        type: "bootstrap",
        tools: [...input.tools],
        output: input.output,
        worker: input.prepared?.workerBootstrap() ?? null,
        failure: input.failure,
      });
    } catch {
      finish(failure());
    }
  });
}
export interface BrowserChildJoin {
  readonly caller: BrowserCaller;
  ready(tools: readonly string[], signal?: AbortSignal): Promise<void>;
  close(): Promise<void>;
}
/** Child side. Reads policy before installing persistent framing; no EOF shortcut or stdout IPC. */
export function receiveBrowserOwnerChild(channel: Duplex): Promise<BrowserChildJoin> {
  return new Promise((resolve, reject) => {
    const prelude = Buffer.alloc(16);
    let offset = 0;
    let framed = false;
    const initialFailure = () => {
      if (!framed) {
        channel.destroy();
        reject(failure());
      }
    };
    channel.on("error", initialFailure);
    channel.once("close", initialFailure);
    const read = (chunk: Buffer) => {
      const count = Math.min(16 - offset, chunk.length);
      chunk.copy(prelude, offset, 0, count);
      offset += count;
      if (offset !== 16) return;
      channel.pause();
      channel.removeListener("data", read);
      try {
        const policy = {
          maxFrameBytes: prelude.readUInt32BE(0),
          maxNesting: prelude.readUInt32BE(4),
          idleMs: prelude.readUInt32BE(8),
          requestMs: prelude.readUInt32BE(12),
        };
        validateBrowserOwnerChannelPolicy(policy);
        framed = true;
        let caller: BrowserCaller | null = null;
        let phase: "bootstrap" | "pending" | "ack" | "active" | "closed" = "bootstrap";
        let expected: readonly string[] = [];
        let workerPresent = false;
        let waiter: { resolve(): void; reject(error: Error): void } | null = null;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let releaseAbort: (() => void) | undefined;
        const lost = () => {
          const wasBootstrap = phase === "bootstrap";
          phase = "closed";
          clearTimeout(timer);
          releaseAbort?.();
          waiter?.reject(failure());
          waiter = null;
          void caller?.close().catch(() => {});
          if (wasBootstrap) reject(failure());
        };
        const frames = new BrowserOwnerFrames(
          channel,
          policy,
          (value) => {
            if (
              phase === "bootstrap" &&
              Value.Check(Bootstrap, value) &&
              (value.worker === null) !== (value.failure === null)
            ) {
              expected = Object.freeze([...value.tools]);
              workerPresent = value.worker !== null;
              if (
                value.worker !== null &&
                JSON.stringify(value.worker.policy) !== JSON.stringify(policy)
              ) {
                frames.close();
                return;
              }
              caller =
                value.worker === null
                  ? BrowserCaller.failed(
                      value.failure ?? "BROWSER_CHILD_HANDSHAKE_FAILED",
                      expected,
                      value.output
                    )
                  : BrowserCaller.scopedPending(value.worker, expected, value.output);
              const captured = caller;
              phase = "pending";
              clearTimeout(timer);
              resolve({
                caller: captured,
                ready(actual, signal) {
                  if (phase === "active") {
                    return exactBrowserTools(expected, actual) && !signal?.aborted
                      ? Promise.resolve()
                      : Promise.reject(failure());
                  }
                  if (
                    phase !== "pending" ||
                    !exactBrowserTools(expected, actual) ||
                    signal?.aborted
                  ) {
                    frames.close();
                    return Promise.reject(failure());
                  }
                  phase = "ack";
                  return new Promise<void>((accept, deny) => {
                    waiter = { resolve: accept, reject: deny };
                    const abort = () => frames.close();
                    signal?.addEventListener("abort", abort, { once: true });
                    releaseAbort = () => signal?.removeEventListener("abort", abort);
                    timer = setTimeout(abort, policy.requestMs);
                    try {
                      frames.send({ type: "ready", tools: [...actual] });
                    } catch {
                      frames.close();
                    }
                  });
                },
                async close() {
                  phase = "closed";
                  clearTimeout(timer);
                  releaseAbort?.();
                  waiter?.reject(failure());
                  frames.close();
                  await captured.close();
                },
              });
            } else if (phase === "ack" && Value.Check(Ack, value) && caller !== null) {
              const captured = caller;
              void (async () => {
                if (workerPresent) await captured.activate(expected);
                if (phase !== "ack") throw failure();
                frames.send({ type: "connected" });
                phase = "active";
                clearTimeout(timer);
                releaseAbort?.();
                waiter?.resolve();
                waiter = null;
                // No idle timer or descriptor handle is retained for productive model work.
                // Normal exchange closure must not retire the now-connected caller.
                channel.end();
              })().catch(() => frames.close());
            } else frames.close();
          },
          () => {
            if (phase !== "active") lost();
          }
        );
        timer = setTimeout(() => frames.close(), policy.requestMs);
        if (chunk.length > count) channel.unshift(chunk.subarray(count));
        channel.resume();
      } catch {
        initialFailure();
      }
    };
    channel.on("data", read);
  });
}
