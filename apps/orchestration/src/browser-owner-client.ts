import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { createConnection } from "node:net";
import type { Duplex } from "node:stream";
import { Value } from "typebox/value";
import {
  BrowserOwnerBootstrapSchema,
  BrowserOwnerReplySchema,
  BrowserOwnerFrames,
  BrowserOwnerClientError,
  type BrowserOwnerBootstrap,
  type BrowserOwnerDispatch,
  type BrowserOwnerReply,
} from "./browser-owner-wire.js";

/** Private channel object: tokens and responses are deliberately not enumerable metadata. */
export class BrowserOwnerClient {
  #frames: BrowserOwnerFrames;
  #pending = new Map<
    string,
    {
      resolve: (reply: BrowserOwnerReply) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  #heartbeat: ReturnType<typeof setInterval>;
  #ready: Promise<BrowserOwnerReply>;
  #connected = false;
  #policy;
  private constructor(bootstrap: BrowserOwnerBootstrap, audience: "worker" | "controller") {
    this.#policy = Object.freeze({ ...bootstrap.policy });
    const stat = lstatSync(bootstrap.endpoint);
    if (
      !stat.isSocket() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o777) !== 0o600 ||
      stat.uid !== process.getuid?.()
    )
      throw new BrowserOwnerClientError("BROWSER_HOST_ENDPOINT_INVALID");
    const socket = createConnection({ path: bootstrap.endpoint });
    this.#frames = new BrowserOwnerFrames(
      socket,
      this.#policy,
      (value) => {
        if (!Value.Check(BrowserOwnerReplySchema, value)) {
          this.close();
          return;
        }
        const waiter = this.#pending.get(value.id);
        if (waiter === undefined) return;
        this.#pending.delete(value.id);
        clearTimeout(waiter.timer);
        waiter.resolve(value);
      },
      () => {
        clearInterval(this.#heartbeat);
        for (const waiter of this.#pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(
            new BrowserOwnerClientError("BROWSER_HOST_RESPONSE_UNCONFIRMED", "ambiguous")
          );
        }
        this.#pending.clear();
      }
    );
    this.#ready = this.wait("hello", () => {
      socket.once("connect", () =>
        this.#frames.send({ version: 1, audience, token: bootstrap.token })
      );
    });
    this.#heartbeat = setInterval(
      () => {
        void this.request({ command: "status" }).catch(() => this.close());
      },
      Math.max(1, Math.floor(this.#policy.idleMs / 3))
    );
    this.#heartbeat.unref();
  }
  static async connect(
    raw: unknown,
    audience: "worker" | "controller" = "worker"
  ): Promise<BrowserOwnerClient> {
    if (!Value.Check(BrowserOwnerBootstrapSchema, raw))
      throw new BrowserOwnerClientError("BROWSER_HOST_BOOTSTRAP_INVALID");
    const client = new BrowserOwnerClient(raw, audience);
    try {
      const reply = await client.#ready;
      if (reply.code !== "OK") throw new BrowserOwnerClientError(reply.code);
      client.#connected = true;
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }
  private wait(id: string, send: () => void): Promise<BrowserOwnerReply> {
    if (this.#pending.has(id))
      return Promise.reject(new BrowserOwnerClientError("BROWSER_HOST_CORRELATION_REUSED"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        // Never automatically resend. Closing fences this worker and its outstanding work.
        this.close();
        reject(new BrowserOwnerClientError("BROWSER_HOST_RESPONSE_UNCONFIRMED", "ambiguous"));
      }, this.#policy.requestMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        send();
      } catch {
        this.#pending.delete(id);
        clearTimeout(timer);
        reject(new BrowserOwnerClientError("BROWSER_HOST_RESPONSE_UNCONFIRMED", "ambiguous"));
      }
    });
  }
  request(
    command: Readonly<Record<string, unknown>>,
    id: string = randomUUID()
  ): Promise<BrowserOwnerReply> {
    const send = () => this.wait(id, () => this.#frames.send({ ...command, id }));
    // Connected callers must queue synchronously: yielding here would reopen their
    // final local grant/cancellation fence before the frame is submitted.
    return this.#connected ? send() : this.#ready.then(send);
  }
  execute(
    operation: string,
    targetId: string | null,
    params: unknown,
    id: string = randomUUID()
  ): Promise<BrowserOwnerReply> {
    return this.request({ command: "execute", operation, targetId, params }, id);
  }
  cancel(actionId: string): Promise<BrowserOwnerReply> {
    return this.request({ command: "cancel", actionId });
  }
  close(): void {
    clearInterval(this.#heartbeat);
    this.#frames.close();
  }
  toJSON(): object {
    return { boundary: "private-browser-owner-client" };
  }
}
export class PreparedBrowserOwnerDispatch {
  #bootstrap: BrowserOwnerBootstrap;
  constructor(
    private readonly controller: BrowserOwnerClient,
    readonly dispatchId: string,
    bootstrap: BrowserOwnerBootstrap
  ) {
    this.#bootstrap = bootstrap;
  }
  /** Must follow actual SDK active-set equality; no browser attachment exists before activation. */
  activate(tools: readonly string[]): Promise<BrowserOwnerReply> {
    return this.controller.request({ command: "activate", dispatchId: this.dispatchId, tools });
  }
  /** Authenticated PRIMARY controller only; catalog-worker maxima/equality remain unchanged. */
  refreshPrimary(tools: readonly string[]): Promise<BrowserOwnerReply> {
    return this.controller.request({
      command: "refresh-primary",
      dispatchId: this.dispatchId,
      tools,
    });
  }
  admitPrimaryAction(
    tools: readonly string[],
    actionId: string,
    operation: string
  ): Promise<BrowserOwnerReply> {
    return this.controller.request({
      command: "admit-primary-action",
      dispatchId: this.dispatchId,
      tools,
      actionId,
      operation,
    });
  }
  /** Discard only this controller's exact unused PRIMARY ticket. Never cancels work. */
  releasePrimaryAction(actionId: string, operation: string): Promise<BrowserOwnerReply> {
    return this.controller.request({
      command: "release-primary-action",
      dispatchId: this.dispatchId,
      actionId,
      operation,
    });
  }
  revoke(): Promise<BrowserOwnerReply> {
    return this.controller.request({ command: "revoke", dispatchId: this.dispatchId });
  }
  reconcile(): Promise<BrowserOwnerReply> {
    return this.controller.request({ command: "reconcile", dispatchId: this.dispatchId });
  }
  connect(): Promise<BrowserOwnerClient> {
    return BrowserOwnerClient.connect(this.#bootstrap);
  }
  /** Scoped worker capability only. Host-private transport; never expose in result metadata. */
  workerBootstrap(): BrowserOwnerBootstrap {
    return { ...this.#bootstrap, policy: { ...this.#bootstrap.policy } };
  }
  /** Deliver on a dedicated inherited/private descriptor, not stdin, env, argv, prompt or result. */
  deliver(channel: Duplex): void {
    const frames = new BrowserOwnerFrames(
      channel,
      this.#bootstrap.policy,
      () => channel.destroy(),
      () => {}
    );
    frames.send(this.#bootstrap);
    channel.end();
  }
  toJSON(): object {
    return { dispatchId: this.dispatchId };
  }
}
export async function prepareBrowserOwnerDispatch(
  controller: BrowserOwnerClient,
  dispatch: BrowserOwnerDispatch
): Promise<PreparedBrowserOwnerDispatch> {
  const reply = await controller.request({ command: "prepare", dispatch });
  const body = reply.body;
  if (reply.code !== "OK") throw new BrowserOwnerClientError(reply.code);
  if (
    typeof body !== "object" ||
    body === null ||
    !("dispatchId" in body) ||
    typeof body.dispatchId !== "string" ||
    !("bootstrap" in body) ||
    !Value.Check(BrowserOwnerBootstrapSchema, body.bootstrap)
  )
    throw new BrowserOwnerClientError("BROWSER_HOST_RESPONSE_INVALID", "ambiguous");
  return new PreparedBrowserOwnerDispatch(controller, body.dispatchId, body.bootstrap);
}
/** Private bootstrap consumption is bounded independently of caller JSON/output streams. */
export function receiveBrowserOwnerBootstrap(
  channel: Duplex,
  policy: BrowserOwnerBootstrap["policy"]
): Promise<BrowserOwnerBootstrap> {
  return new Promise((resolve, reject) => {
    let candidate: BrowserOwnerBootstrap | null = null;
    let invalid = false;
    const frames = new BrowserOwnerFrames(
      channel,
      policy,
      (value) => {
        if (candidate !== null || !Value.Check(BrowserOwnerBootstrapSchema, value)) {
          invalid = true;
          frames.close();
          return;
        }
        candidate = value;
      },
      (reason) => {
        // Only a clean read EOF with no pending frame bytes completes this one-shot
        // capability. Execution connections retain their independent streaming protocol.
        if (reason !== "clean-eof" || invalid || candidate === null)
          reject(new BrowserOwnerClientError("BROWSER_HOST_BOOTSTRAP_INVALID"));
        else resolve(candidate);
      }
    );
  });
}
