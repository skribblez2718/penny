import { fork, type ChildProcess } from "node:child_process";
import { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import { Value } from "typebox/value";
import { Type, type Static, type TSchema } from "typebox";
import type { PreparedBrowserOwnerDispatch } from "../../../../../apps/orchestration/dist/browser-owner-client.js";
import { fixtureNodeLoader } from "./owner-admission-fixture.js";

const Envelope = Type.Object({ id: Type.Integer(), result: Type.Unknown() });
export interface AdmissionWorker {
  readonly child: ChildProcess;
  readonly ready: Promise<unknown>;
  call<T extends TSchema>(command: Record<string, unknown>, schema: T): Promise<Static<T>>;
  dispose(): Promise<void>;
}
export function spawnAdmissionWorker(dispatch: PreparedBrowserOwnerDispatch): AdmissionWorker {
  const child = fork(
    fixtureNodeLoader(),
    [fileURLToPath(new URL("./admission-worker-process.ts", import.meta.url))],
    { execArgv: [], env: {}, stdio: ["ignore", "ignore", "pipe", "ipc", "pipe"] }
  );
  child.stderr?.resume();
  const channel = child.stdio[4];
  if (!(channel instanceof Duplex)) throw new Error("Private fixture descriptor unavailable");
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let sequence = 0;
  const ready = new Promise<unknown>((resolve, reject) => pending.set(0, { resolve, reject }));
  child.on("message", (value: unknown) => {
    if (!Value.Check(Envelope, value)) return;
    const waiter = pending.get(value.id);
    pending.delete(value.id);
    waiter?.resolve(value.result);
  });
  child.once("exit", () => {
    for (const waiter of pending.values()) waiter.reject(new Error("Owned fixture worker exited"));
    pending.clear();
  });
  dispatch.deliver(channel);
  return {
    child,
    ready,
    async call(command, schema) {
      const id = ++sequence;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await new Promise<unknown>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          timer = setTimeout(() => {
            pending.delete(id);
            reject(new Error("Fixture worker IPC timeout"));
          }, 15000);
          child.send({ ...command, id }, (error) => {
            if (error !== null) {
              pending.delete(id);
              reject(new Error("Fixture worker IPC unavailable"));
            }
          });
        });
        if (!Value.Check(schema, result)) throw new Error("Malformed fixture worker reply");
        return result;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
    async dispose() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      if (child.connected) child.disconnect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          exited,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error("Exact fixture worker cleanup unconfirmed")),
              15000
            );
          }),
        ]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
  };
}
