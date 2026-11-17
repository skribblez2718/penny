import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Duplex } from "node:stream";
import { Socket } from "node:net";
import { isAbsolute } from "node:path";
import { Value } from "typebox/value";
import { BrowserOwnerClient } from "../../../apps/orchestration/dist/browser-owner-client.js";
import {
  BrowserOwnerFrames,
  BrowserOwnerClientError,
  validateBrowserOwnerChannelPolicy,
  type BrowserOwnerChannelPolicy,
  OwnerSecretSchema,
} from "../../../apps/orchestration/dist/browser-owner-wire.js";
import { validateBrowserOwnerHostConfig, type BrowserOwnerHostConfig } from "./owner-host.js";

export interface BrowserOwnerLaunchOptions {
  readonly config: BrowserOwnerHostConfig;
  readonly bootstrapPolicy: BrowserOwnerChannelPolicy;
  /** Trusted installed runtime paths; not worker arguments, PATH search or shell commands. */
  readonly nodeExecutable: string;
  readonly typescriptLoader: string;
  readonly hostCwd: string;
  readonly hostEnvironment: Readonly<Record<string, string>>;
  /** Private canonical custody only. Never an argv/environment value. */
  readonly controllerSecret?: string;
}
/** Private launcher custody object. Losing a caller/extension must not call stop(). */
export class BrowserOwnerHostProcess {
  #frames: BrowserOwnerFrames;
  #secret = randomBytes(32).toString("hex");
  #endpoint: string | null = null;
  #child: ChildProcess;
  #waiter: {
    id: string;
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  } | null = null;
  #policy: BrowserOwnerChannelPolicy;
  #channelPolicy: BrowserOwnerChannelPolicy;
  #heartbeat: ReturnType<typeof setInterval>;
  private constructor(options: BrowserOwnerLaunchOptions) {
    if (options.controllerSecret !== undefined) this.#secret = options.controllerSecret;
    this.#policy = Object.freeze({ ...options.bootstrapPolicy });
    this.#channelPolicy = Object.freeze({ ...options.config.channel });
    this.#child = spawn(
      options.nodeExecutable,
      [
        options.typescriptLoader,
        fileURLToPath(new URL("./owner-host-entry.ts", import.meta.url)),
        JSON.stringify(options.bootstrapPolicy),
      ],
      {
        cwd: options.hostCwd,
        env: { ...options.hostEnvironment },
        shell: false,
        detached: true,
        // Dedicated duplex bootstrap/lifecycle descriptor. Nothing secret on stdout/stderr/stdin.
        stdio: ["ignore", "ignore", "ignore", "pipe"],
      }
    );
    this.#child.unref();
    const channel = this.#child.stdio[3];
    if (!(channel instanceof Duplex))
      throw new BrowserOwnerClientError("BROWSER_HOST_BOOTSTRAP_UNAVAILABLE");
    this.#frames = new BrowserOwnerFrames(
      channel,
      this.#policy,
      (value) => {
        if (
          this.#waiter !== null &&
          typeof value === "object" &&
          value !== null &&
          "id" in value &&
          value.id === this.#waiter.id
        ) {
          const waiter = this.#waiter;
          this.#waiter = null;
          waiter.resolve(value);
        }
      },
      () => {
        this.#waiter?.reject(
          new BrowserOwnerClientError("BROWSER_HOST_LIFECYCLE_UNCONFIRMED", "ambiguous")
        );
        this.#waiter = null;
        clearInterval(this.#heartbeat);
      }
    );
    if (channel instanceof Socket) channel.unref();
    this.#child.on("error", () => this.#frames.close());
    this.#heartbeat = setInterval(
      () => {
        if (this.#waiter === null)
          void this.call({ command: "status" }).catch(() => this.#frames.close());
      },
      Math.max(1, Math.floor(this.#policy.idleMs / 3))
    );
    this.#heartbeat.unref();
  }
  static async launch(options: BrowserOwnerLaunchOptions): Promise<BrowserOwnerHostProcess> {
    validateBrowserOwnerHostConfig(options.config);
    validateBrowserOwnerChannelPolicy(options.bootstrapPolicy);
    if (
      ![options.nodeExecutable, options.typescriptLoader, options.hostCwd].every(isAbsolute) ||
      (options.controllerSecret !== undefined &&
        !Value.Check(OwnerSecretSchema, options.controllerSecret))
    )
      throw new BrowserOwnerClientError("BROWSER_HOST_CONFIG_INVALID");
    const host = new BrowserOwnerHostProcess(options);
    let reply: unknown;
    try {
      reply = await host.call({
        command: "launch",
        config: options.config,
        controllerSecret: host.#secret,
      });
    } catch {
      throw new BrowserOwnerLaunchError(host);
    }
    if (
      typeof reply !== "object" ||
      reply === null ||
      !("code" in reply) ||
      reply.code !== "OK" ||
      !("endpoint" in reply) ||
      typeof reply.endpoint !== "string"
    ) {
      // Keep the exact lifecycle object available for reconciliation; never discover/kill a PID.
      throw new BrowserOwnerLaunchError(
        host,
        typeof reply === "object" &&
          reply !== null &&
          "code" in reply &&
          typeof reply.code === "string" &&
          /^BROWSER_[A-Z0-9_]{1,100}$/u.test(reply.code)
          ? reply.code
          : "BROWSER_HOST_START_UNCONFIRMED"
      );
    }
    host.#endpoint = reply.endpoint;
    return host;
  }
  private async call(value: Readonly<Record<string, unknown>>): Promise<unknown> {
    if (this.#waiter !== null) throw new BrowserOwnerClientError("BROWSER_HOST_LIFECYCLE_BUSY");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const id = randomUUID();
    try {
      return await new Promise<unknown>((resolve, reject) => {
        timer = setTimeout(() => {
          this.#waiter = null;
          reject(new BrowserOwnerClientError("BROWSER_HOST_LIFECYCLE_UNCONFIRMED", "ambiguous"));
        }, this.#policy.requestMs);
        this.#waiter = { id, resolve, reject };
        try {
          this.#frames.send({ ...value, id });
        } catch {
          this.#waiter = null;
          reject(new BrowserOwnerClientError("BROWSER_HOST_LIFECYCLE_UNCONFIRMED", "ambiguous"));
        }
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  /** Drop launcher-local custody after durable management admission. Does NOT stop host/browser. */
  disconnect(): void {
    clearInterval(this.#heartbeat);
    this.#frames.close();
  }
  connectController(): Promise<BrowserOwnerClient> {
    if (this.#endpoint === null) throw new BrowserOwnerClientError("BROWSER_HOST_NOT_READY");
    return BrowserOwnerClient.connect(
      { version: 1, endpoint: this.#endpoint, token: this.#secret, policy: this.#channelPolicy },
      "controller"
    );
  }
  /** Separate trusted dispatcher bootstrap, never a model-visible/tool-result channel. */
  deliverController(channel: Duplex): void {
    if (this.#endpoint === null) throw new BrowserOwnerClientError("BROWSER_HOST_NOT_READY");
    const frames = new BrowserOwnerFrames(
      channel,
      this.#channelPolicy,
      () => frames.close(),
      () => {}
    );
    frames.send({
      version: 1,
      endpoint: this.#endpoint,
      token: this.#secret,
      policy: this.#channelPolicy,
    });
    channel.end();
  }
  status(): Promise<unknown> {
    return this.call({ command: "status" });
  }
  reconcile(): Promise<unknown> {
    return this.call({ command: "reconcile" });
  }
  async stop(): Promise<void> {
    const reply = await this.call({ command: "stop" });
    if (
      typeof reply !== "object" ||
      reply === null ||
      !("code" in reply) ||
      reply.code !== "STOPPED"
    )
      throw new BrowserOwnerClientError("BROWSER_HOST_STOP_UNCONFIRMED", "ambiguous");
    clearInterval(this.#heartbeat);
    this.#frames.close();
    if (this.#child.exitCode === null && this.#child.signalCode === null) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new BrowserOwnerClientError("BROWSER_HOST_EXIT_UNCONFIRMED", "ambiguous")),
          this.#policy.requestMs
        );
        this.#child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
  toJSON(): object {
    return { boundary: "private-browser-owner-host", pid: this.#child.pid ?? null };
  }
}
export class BrowserOwnerLaunchError extends BrowserOwnerClientError {
  constructor(
    readonly host: BrowserOwnerHostProcess,
    code = "BROWSER_HOST_START_UNCONFIRMED"
  ) {
    super(code, "ambiguous");
  }
}
