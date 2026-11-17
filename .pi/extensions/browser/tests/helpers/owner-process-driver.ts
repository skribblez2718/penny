import { fork, type ChildProcess } from "node:child_process";
import { createRequire, findPackageJSON } from "node:module";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";

export const FixtureStatus = Type.Object({
  generation: Type.String(),
  phase: Type.String(),
  browserPid: Type.Union([Type.Integer(), Type.Null()]),
  browserVersion: Type.Union([Type.String(), Type.Null()]),
  exit: Type.Unknown(),
  reason: Type.Union([Type.String(), Type.Null()]),
});
export const FixtureCredential = Type.Object({ generation: Type.String(), token: Type.String() });
export const BootResult = Type.Union([
  Type.Object({
    kind: Type.Literal("owner"),
    status: FixtureStatus,
    credentials: Type.Array(FixtureCredential, { minItems: 2 }),
  }),
  Type.Object({ kind: Type.Literal("existing"), generation: Type.String(), phase: Type.String() }),
]);
const Envelope = Type.Object({ id: Type.Integer(), result: Type.Unknown() });
export interface OwnerFixtureProcess {
  readonly child: ChildProcess;
  call<T extends TSchema>(message: Record<string, unknown>, schema: T): Promise<Static<T>>;
  dispose(): Promise<void>;
}
export function spawnOwnerFixture(): OwnerFixtureProcess {
  const packagePath = findPackageJSON("@earendil-works/pi-coding-agent", import.meta.url);
  if (packagePath === undefined) throw new Error("Installed Pi test loader unavailable");
  const sdk = createRequire(realpathSync(packagePath));
  const child = fork(
    join(dirname(sdk.resolve("jiti")), "jiti-cli.mjs"),
    [fileURLToPath(new URL("./owner-process.ts", import.meta.url))],
    { execArgv: [], stdio: ["ignore", "ignore", "pipe", "ipc"] }
  );
  let sequence = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  child.stderr?.resume(); // No raw SDK stderr/argv/cookies in assertions or model-visible output.
  child.on("message", (value: unknown) => {
    if (!Value.Check(Envelope, value)) return;
    const waiter = pending.get(value.id);
    if (waiter !== undefined) {
      pending.delete(value.id);
      waiter.resolve(value.result);
    }
  });
  child.on("exit", () => {
    for (const waiter of pending.values())
      waiter.reject(new Error("Owned fixture host exited before response"));
    pending.clear();
  });
  return {
    child,
    async call(message, schema) {
      const id = ++sequence;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const value = await new Promise<unknown>((resolve, reject) => {
          pending.set(id, { resolve, reject });
          timer = setTimeout(() => {
            pending.delete(id);
            reject(new Error("Controlled fixture IPC timeout"));
          }, 15000);
          child.send({ ...message, id }, (error) => {
            if (error !== null) {
              pending.delete(id);
              reject(new Error("Controlled fixture IPC unavailable"));
            }
          });
        });
        if (!Value.Check(schema, value)) throw new Error("Unexpected controlled fixture response");
        return value;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    },
    async dispose() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exit = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      if (child.connected) child.disconnect();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          exit,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error("Owned fixture host cleanup unconfirmed")),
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
