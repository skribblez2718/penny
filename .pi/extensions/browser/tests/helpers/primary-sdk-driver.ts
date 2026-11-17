import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Value } from "typebox/value";
import { Type } from "typebox";
import { fixtureNodeLoader } from "./owner-admission-fixture.js";
import { fixtureWithin } from "./persistent-fixture.js";

const Envelope = Type.Object({ id: Type.Integer(), result: Type.Unknown() });
export function spawnPrimarySdk(cwd: string, stateRoot: string) {
  const child = fork(
    fixtureNodeLoader(),
    [fileURLToPath(new URL("./primary-sdk-process.ts", import.meta.url))],
    {
      cwd,
      execArgv: [],
      env: { PENNY_STATE_ROOT: stateRoot },
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    }
  );
  let stderr = "";
  child.stderr?.on("data", (data: Buffer) => {
    stderr += data.toString();
  });
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let sequence = 0;
  const ready = new Promise<unknown>((resolve, reject) => pending.set(0, { resolve, reject }));
  child.on("message", (value: unknown) => {
    if (!Value.Check(Envelope, value)) return;
    pending.get(value.id)?.resolve(value.result);
    pending.delete(value.id);
  });
  child.once("exit", () => {
    for (const waiter of pending.values())
      waiter.reject(new Error(`Synthetic SDK exited: ${stderr}`));
    pending.clear();
  });
  return {
    child,
    ready,
    async call(command: Record<string, unknown>): Promise<unknown> {
      const id = ++sequence;
      return fixtureWithin(
        new Promise<unknown>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          child.send({ ...command, id }, (error) => {
            if (error !== null) reject(error);
          });
        }),
        "native SDK callback"
      );
    },
    async dispose(kill = false): Promise<void> {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      if (kill) child.kill("SIGKILL");
      else child.disconnect();
      await fixtureWithin(exited, "complete native SDK process exit");
    },
    diagnostics: () => stderr,
  };
}
