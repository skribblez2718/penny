import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import { describe, expect, it } from "vitest";
import { Type } from "typebox";
import { createConnection } from "node:net";
import { chmodSync, existsSync, lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { preparePersistentLaunch } from "../../persistent-launch-compat.js";
import { launchGuardedPersistentContext } from "../../persistent-launch.js";
import { ProfileOwnerStore } from "../../owner-state.js";
import { unrestrictedNetworkPolicy } from "../../network-policy.js";
import { provisionOwnerProfile } from "../../profile-owner.js";
import { requestProfileOwner } from "../../owner-transport.js";
import {
  persistentFixture,
  fixtureWithin,
  type PersistentFixture,
} from "../helpers/persistent-fixture.js";
import {
  ownerFixtureIdentity,
  ownerFixtureTransportPolicy,
} from "../helpers/owner-host-fixture.js";
import {
  BootResult,
  FixtureStatus,
  FixtureCredential,
  spawnOwnerFixture,
  type OwnerFixtureProcess,
} from "../helpers/owner-process-driver.js";
const enabled = isBrowserTestEnabled(process.env);
const ExitResult = Type.Object({
  exit: Type.Object({
    pid: Type.Integer(),
    exitCode: Type.Union([Type.Integer(), Type.Null()]),
    signalCode: Type.Union([Type.String(), Type.Null()]),
  }),
});
const Response = Type.Object({
  code: Type.String(),
  attachmentId: Type.Union([Type.String(), Type.Null()]),
  status: Type.Unknown(),
});
function options(fixture: PersistentFixture) {
  return { stateRoot: join(fixture.root, "state"), identity: ownerFixtureIdentity };
}
function provision(fixture: PersistentFixture): void {
  provisionOwnerProfile(options(fixture), {
    policySignature: "unrestricted",
    settingsId: "synthetic-settings-v1",
  });
}
async function boot(host: OwnerFixtureProcess, fixture: PersistentFixture) {
  return host.call(
    { action: "boot", root: options(fixture).stateRoot, browserPath: fixture.settings.browserPath },
    BootResult
  );
}
function versionCalls(fixture: PersistentFixture): number {
  return existsSync(fixture.versionCalls)
    ? readFileSync(fixture.versionCalls, "utf8").trim().split("\n").length
    : 0;
}
function processState(pid: number): { start: string; state: string; parent: number } | null {
  try {
    const text = readFileSync(`/proc/${pid}/stat`, "utf8");
    const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
    const start = fields[19],
      state = fields[0];
    if (start === undefined || state === undefined) throw new Error("Missing process identity");
    return { start, state, parent: Number(fields[1]) };
  } catch {
    return null;
  }
}
async function waitUntil(check: () => boolean): Promise<void> {
  await fixtureWithin(
    (async () => {
      while (!check()) await new Promise((resolve) => setTimeout(resolve, 25));
    })(),
    "controlled process/phase observation"
  );
}
async function rawFrame(fixture: PersistentFixture, text: string): Promise<string> {
  using store = new ProfileOwnerStore(options(fixture));
  const endpoint = store.endpoint(store.read());
  return fixtureWithin(
    new Promise<string>((resolve, reject) => {
      const socket = createConnection(endpoint);
      let response = "";
      socket.once("connect", () => socket.end(text));
      socket.on("data", (data: Buffer) => {
        response += data.toString();
      });
      socket.once("error", reject);
      socket.once("close", () => resolve(response));
    }),
    "raw local transport refusal"
  );
}
async function fixtureHosts(
  fixture: PersistentFixture,
  run: (a: OwnerFixtureProcess, b: OwnerFixtureProcess) => Promise<void>
): Promise<void> {
  const a = spawnOwnerFixture(),
    b = spawnOwnerFixture();
  try {
    await run(a, b);
  } finally {
    await Promise.all([a.dispose(), b.dispose()]);
  }
}
describe.skipIf(!enabled)("real host-local persistent profile owner", () => {
  it("refuses a real independently held Chromium native lock without launch, unlink or signal", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      using store = new ProfileOwnerStore(options(f));
      // The fixture explicitly owns this synthetic native browser; the owner under test does not.
      const external = await launchGuardedPersistentContext({
        directory: store.directory,
        policy: unrestrictedNetworkPolicy(),
        settings: f.settings,
      });
      try {
        const pid = external.process.pid;
        if (pid === undefined) throw new Error("Missing native browser pid");
        const lock = join(store.directory, "SingletonLock");
        const before = readFileSync(`/proc/${pid}/stat`, "utf8");
        await fixtureHosts(f, async (a) => {
          const refusal = await a.call(
            { action: "boot", root: options(f).stateRoot, browserPath: f.settings.browserPath },
            Type.Object({ error: Type.String() })
          );
          expect(refusal.error).toBe("BROWSER_NATIVE_LOCK_RETAINED");
        });
        expect(processState(pid)?.state).not.toBe("Z");
        expect(readFileSync(`/proc/${pid}/stat`, "utf8").split(" ")[0]).toBe(before.split(" ")[0]);
        expect(lstatSync(lock).isSymbolicLink()).toBe(true);
        expect(external.context.browser()?.isConnected()).toBe(true);
        expect(versionCalls(f)).toBe(1);
        expect(store.read().phase).toBe("stopped");
      } finally {
        await external.close();
      }
    });
  }, 60000);
  it("populated unknown-version state refuses before executable invocation and preserves bytes", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      using store = new ProfileOwnerStore(options(f));
      const artifact = join(store.directory, "unknown-retained-state");
      writeFileSync(artifact, "synthetic-unknown");
      await fixtureHosts(f, async (a) => {
        const refusal = await a.call(
          { action: "boot", root: options(f).stateRoot, browserPath: f.settings.browserPath },
          Type.Object({ error: Type.String() })
        );
        expect(refusal.error).toBe("BROWSER_PROFILE_VERSION_UNKNOWN");
      });
      expect(versionCalls(f)).toBe(0);
      expect(readFileSync(artifact, "utf8")).toBe("synthetic-unknown");
      expect(store.read().browserVersion).toBeNull();
      expect(store.read().phase).toBe("stopped");
    });
  }, 60000);
  it("independent processes race once and reconnect to one live owner/browser; detach cannot stop siblings", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a, b) => {
        const results = await Promise.all([boot(a, f), boot(b, f)]);
        const first = results[0],
          second = results[1];
        if (first === undefined || second === undefined) throw new Error("Missing race result");
        expect([first.kind, second.kind].sort()).toEqual(["existing", "owner"]);
        const winner = first.kind === "owner" ? a : b,
          loser = first.kind === "owner" ? b : a;
        const result = first.kind === "owner" ? first : second;
        if (result.kind !== "owner" || result.status.browserPid === null)
          throw new Error("Owner/browser absent");
        expect(processState(result.status.browserPid)?.parent).toBe(winner.child.pid);
        expect(versionCalls(f)).toBe(1);
        const one = result.credentials[0],
          two = result.credentials[1];
        if (one === undefined || two === undefined) throw new Error("Credentials absent");
        const [left, right] = await Promise.all([
          loser.call(
            { action: "client", credential: one, operation: "attach", attachmentId: null },
            Response
          ),
          requestProfileOwner(options(f), two, ownerFixtureTransportPolicy, "attach"),
        ]);
        expect(left.attachmentId).not.toBeNull();
        expect(right.attachmentId).not.toBe(left.attachmentId);
        const reconnect = await loser.call(
          { action: "client", credential: one, operation: "attach", attachmentId: null },
          Response
        );
        expect(reconnect.attachmentId).toBe(left.attachmentId);
        await expect(
          requestProfileOwner(
            options(f),
            one,
            ownerFixtureTransportPolicy,
            "detach",
            right.attachmentId
          )
        ).rejects.toThrow("BROWSER_ATTACHMENT_DENIED");
        await requestProfileOwner(
          options(f),
          one,
          ownerFixtureTransportPolicy,
          "detach",
          left.attachmentId
        );
        const status = await requestProfileOwner(
          options(f),
          two,
          ownerFixtureTransportPolicy,
          "status"
        );
        expect(status.status?.browserPid).toBe(result.status.browserPid);
        expect(status.attachmentId).toBe(right.attachmentId);
        expect((await winner.call({ action: "status" }, FixtureStatus)).phase).toBe("ready");
        const exit = await winner.call({ action: "stop" }, ExitResult);
        expect(exit.exit.pid).toBe(result.status.browserPid);
        expect(processState(result.status.browserPid)).toBeNull();
      });
    });
  }, 60000);
  it("headless-shell recovery uses durable exact-directory version evidence when no Last Version exists", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      using store = new ProfileOwnerStore(options(f));
      const plan = await preparePersistentLaunch(store.directory, {
        headless: true,
        timeout: 5000,
      });
      const wrapper = f.settings.browserPath;
      if (wrapper === undefined) throw new Error("Missing containment wrapper");
      const quote = (value: string): string => "'" + value.replaceAll("'", "'\\''") + "'";
      const source = readFileSync(wrapper, "utf8"),
        original = `exec ${quote(chromium.executablePath())}`;
      if (!source.includes(original) || plan.executablePath === chromium.executablePath())
        throw new Error("Headless-shell containment seam unavailable");
      const shellWrapper = join(f.root, "headless-shell-fixture");
      writeFileSync(shellWrapper, source.replace(original, `exec ${quote(plan.executablePath)}`), {
        mode: 0o700,
      });
      await fixtureHosts(f, async (a, b) => {
        const first = await a.call(
          { action: "boot", root: options(f).stateRoot, browserPath: shellWrapper },
          BootResult
        );
        if (first.kind !== "owner") throw new Error("Missing shell owner");
        const PageResult = Type.Object({
          status: Type.Integer(),
          preference: Type.Union([Type.String(), Type.Null()]),
          browserPid: Type.Integer(),
        });
        await a.call({ action: "login", origin: f.origin }, PageResult);
        await a.call({ action: "stop" }, ExitResult);
        expect(existsSync(join(store.directory, "Last Version"))).toBe(false);
        expect(store.read().browserVersion).toBe(plan.probedBrowserVersion);
        const next = await b.call(
          { action: "boot", root: options(f).stateRoot, browserPath: shellWrapper },
          BootResult
        );
        expect(next.kind).toBe("owner");
        const auth = await b.call({ action: "auth", origin: f.origin }, PageResult);
        expect(auth.status).toBe(200);
        expect(auth.preference).toBe("synthetic-dark");
        await b.call({ action: "stop" }, ExitResult);
        expect(existsSync(join(store.directory, "Last Version"))).toBe(false);
        expect(versionCalls(f)).toBe(2);
      });
    });
  }, 60000);
  it("confirmed stop/restart retains synthetic HttpOnly auth, preferences and recorded exact-directory browser version", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a, b) => {
        const first = await boot(a, f);
        if (first.kind !== "owner") throw new Error("No first owner");
        const PageResult = Type.Object({
          status: Type.Integer(),
          preference: Type.Union([Type.String(), Type.Null()]),
          browserPid: Type.Integer(),
        });
        expect((await a.call({ action: "login", origin: f.origin }, PageResult)).status).toBe(200);
        await a.call({ action: "stop" }, ExitResult);
        using store = new ProfileOwnerStore(options(f));
        expect(store.read().phase).toBe("stopped");
        expect(store.read().browserVersion).toBe("148.0.7778.96");
        writeFileSync(join(store.directory, "retained-owned-artifact"), "synthetic-retained");
        const second = await boot(b, f);
        if (second.kind !== "owner") throw new Error("No restart owner");
        expect(second.status.generation).not.toBe(first.status.generation);
        const auth = await b.call({ action: "auth", origin: f.origin }, PageResult);
        expect(auth.status).toBe(200);
        expect(auth.preference).toBe("synthetic-dark");
        expect(readFileSync(join(store.directory, "retained-owned-artifact"), "utf8")).toBe(
          "synthetic-retained"
        );
        expect(versionCalls(f)).toBe(2);
        const old = first.credentials[0];
        if (old === undefined) throw new Error("Missing old credential");
        await expect(
          requestProfileOwner(options(f), old, ownerFixtureTransportPolicy, "status")
        ).rejects.toThrow("BROWSER_OWNER_NOT_READY");
        await b.call({ action: "stop" }, ExitResult);
      });
    });
  }, 60000);
  it("client reload and transport exposure replacement retain browser custody; old transport credentials fail", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a, b) => {
        const first = await boot(a, f);
        if (first.kind !== "owner") throw new Error("Missing owner");
        const initial = first.credentials[0];
        if (initial === undefined) throw new Error("Missing credential");
        await boot(b, f);
        await b.call(
          { action: "client", credential: initial, operation: "attach", attachmentId: null },
          Response
        );
        await b.dispose(); // Simulates caller process exit/reload, NOT owner shutdown.
        expect((await a.call({ action: "status" }, FixtureStatus)).browserPid).toBe(
          first.status.browserPid
        );
        await a.call({ action: "close-exposure" }, FixtureStatus);
        const reopened = await a.call(
          { action: "reopen-exposure" },
          Type.Object({ status: FixtureStatus, credentials: Type.Array(FixtureCredential) })
        );
        expect(reopened.status.browserPid).toBe(first.status.browserPid);
        expect(reopened.status.generation).toBe(first.status.generation);
        await expect(
          requestProfileOwner(options(f), initial, ownerFixtureTransportPolicy, "status")
        ).rejects.toThrow("BROWSER_TRANSPORT_AUTH_DENIED");
        const fresh = reopened.credentials[0];
        if (fresh === undefined) throw new Error("Missing fresh credential");
        expect(
          (await requestProfileOwner(options(f), fresh, ownerFixtureTransportPolicy, "status"))
            .status?.browserPid
        ).toBe(first.status.browserPid);
        expect(versionCalls(f)).toBe(1);
        await a.call({ action: "stop" }, ExitResult);
      });
    });
  }, 60000);
  it("forged/stale/revoked callers and malformed/oversized/duplicate/pipelined messages refuse before attachment effects", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a) => {
        const booted = await boot(a, f);
        if (booted.kind !== "owner") throw new Error("Missing owner");
        const credential = booted.credentials[0];
        if (credential === undefined) throw new Error("Missing credential");
        await expect(
          requestProfileOwner(
            options(f),
            { ...credential, token: "0".repeat(64) },
            ownerFixtureTransportPolicy,
            "attach"
          )
        ).rejects.toThrow("BROWSER_TRANSPORT_AUTH_DENIED");
        using privateStore = new ProfileOwnerStore(options(f));
        const current = privateStore.read();
        const forgedClaim = {
          version: 1,
          generation: current.generation,
          requestId: "synthetic-forged",
          serverKey: current.serverKey,
          credential: credential.token,
          operation: "attach",
          attachmentId: null,
          role: "primary",
          profileId: "another-role-profile",
        };
        expect(await rawFrame(f, JSON.stringify(forgedClaim) + "\n")).toBe("");
        expect(await rawFrame(f, "{}\n")).toBe("");
        expect(await rawFrame(f, "x".repeat(4097))).toBe("");
        expect(await rawFrame(f, '{"version":1,"version":1}\n')).toBe("");
        expect(await rawFrame(f, "{}\n{}\n")).toBe("");
        expect(
          (await requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "status"))
            .attachmentId
        ).toBeNull();
        const cancellation = new AbortController();
        cancellation.abort();
        await expect(
          requestProfileOwner(
            options(f),
            credential,
            ownerFixtureTransportPolicy,
            "attach",
            null,
            cancellation.signal
          )
        ).rejects.toThrow("BROWSER_OWNER_REQUEST_CANCELLED");
        using store = new ProfileOwnerStore(options(f));
        const endpoint = store.endpoint(store.read());
        chmodSync(endpoint, 0o666);
        try {
          await expect(
            requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "attach")
          ).rejects.toThrow("BROWSER_OWNER_ENDPOINT_INVALID");
        } finally {
          chmodSync(endpoint, 0o600);
        }
        expect(
          (await requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "status"))
            .attachmentId
        ).toBeNull();
        await a.call({ action: "revoke" }, Type.Object({ revoked: Type.Boolean() }));
        await expect(
          requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "attach")
        ).rejects.toThrow("BROWSER_AUTHORITY_INVALID");
        expect(versionCalls(f)).toBe(1);
        await a.call({ action: "stop" }, ExitResult);
      });
    });
  }, 60000);
  it("admits fragmented requests only at EOF; split pipelines, cancel and no-EOF deadlines have no attachment effects", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a) => {
        const booted = await boot(a, f);
        if (booted.kind !== "owner") throw new Error("Missing owner");
        const credential = booted.credentials[0];
        if (credential === undefined) throw new Error("Missing credential");
        using store = new ProfileOwnerStore(options(f));
        const current = store.read();
        const frame =
          JSON.stringify({
            version: 1,
            generation: current.generation,
            requestId: "synthetic-split",
            serverKey: current.serverKey,
            credential: credential.token,
            operation: "attach",
            attachmentId: null,
          }) + "\n";
        const status = () =>
          requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "status");
        for (const mode of [
          "fragmented",
          "second-frame",
          "second-data",
          "cancel",
          "idle",
          "deadline",
        ] as const) {
          const socket = createConnection(store.endpoint(current));
          let response = "";
          const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));
          socket.on("error", () => {});
          socket.on("data", (data: Buffer) => {
            response += data.toString();
          });
          let trickle: ReturnType<typeof setInterval> | undefined;
          try {
            await fixtureWithin(
              new Promise<void>((resolve, reject) => {
                socket.once("connect", resolve);
                socket.once("error", reject);
              }),
              "split request connect"
            );
            // Cancellation before admission leaves an incomplete frame. Destroying a
            // fully written line can itself send EOF, so that outcome is unconfirmed,
            // just like cancellation after the real client's write-half-close.
            const input = mode === "cancel" ? frame.slice(0, -2) : frame;
            // Exercise bounded fragments, including a complete valid-looking first line.
            for (const part of [input.slice(0, 3), input.slice(3, -2), input.slice(-2)])
              await new Promise<void>((resolve, reject) =>
                socket.write(part, (error) => (error ? reject(error) : resolve()))
              );
            // Separate real round trip is a barrier, not a sleep guessing when the first chunk ran.
            expect((await status()).attachmentId).toBeNull();
            expect(response).toBe("");
            if (mode === "fragmented") socket.end();
            else if (mode === "second-frame") socket.end(frame);
            else if (mode === "second-data") socket.end("x");
            else if (mode === "cancel") socket.destroy();
            else if (mode === "deadline") trickle = setInterval(() => socket.write(" "), 100);
            await fixtureWithin(closed, `split request ${mode} close`);
            if (mode === "fragmented") {
              expect(response).toContain('"code":"OK"');
              const attached = await status();
              expect(attached.attachmentId).not.toBeNull();
              await requestProfileOwner(
                options(f),
                credential,
                ownerFixtureTransportPolicy,
                "detach",
                attached.attachmentId
              );
            } else expect(response).toBe("");
            expect((await status()).attachmentId, mode).toBeNull();
          } finally {
            if (trickle !== undefined) clearInterval(trickle);
            socket.destroy();
            await closed;
          }
        }
        await a.call({ action: "stop" }, ExitResult);
      });
    });
  }, 60000);
  it("unexpected browser death quarantines without relaunch until actual owned stop/exit reconciliation", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a, b) => {
        const first = await boot(a, f);
        if (first.kind !== "owner") throw new Error("Missing owner");
        await a.call({ action: "crash-browser" }, Type.Object({ signaled: Type.Boolean() }));
        using store = new ProfileOwnerStore(options(f));
        await waitUntil(() => store.read().phase === "quarantined");
        expect(store.read().exit).toBeNull();
        const refused = await b.call(
          { action: "boot", root: options(f).stateRoot, browserPath: f.settings.browserPath },
          Type.Object({ error: Type.String() })
        );
        expect(refused.error).toBe("BROWSER_UNEXPECTED_EXIT");
        expect(versionCalls(f)).toBe(1);
        const exit = await a.call({ action: "stop" }, ExitResult);
        expect(exit.exit.signalCode).toBe("SIGKILL");
        expect(store.read().phase).toBe("stopped");
        expect(store.read().exit?.pid).toBe(first.status.browserPid);
      });
    });
  }, 60000);
  it("owner crash retains the durable fence and unreachable status; never signals/relaunches a discovered browser", async () => {
    await persistentFixture(async (f) => {
      provision(f);
      await fixtureHosts(f, async (a, b) => {
        const first = await boot(a, f);
        if (first.kind !== "owner" || first.status.browserPid === null)
          throw new Error("Missing owner browser");
        const pid = first.status.browserPid,
          identity = processState(pid);
        if (identity === null) throw new Error("Missing browser process");
        const credential = first.credentials[0];
        if (credential === undefined) throw new Error("Missing credential");
        a.child.kill("SIGKILL");
        await waitUntil(() => a.child.signalCode !== null);
        const second = await boot(b, f);
        expect(second.kind).toBe("existing");
        await expect(
          requestProfileOwner(options(f), credential, ownerFixtureTransportPolicy, "status")
        ).rejects.toThrow("BROWSER_OWNER_UNREACHABLE_CUSTODY_RETAINED");
        using store = new ProfileOwnerStore(options(f));
        expect(store.read().phase).toBe("ready");
        expect(store.read().exit).toBeNull();
        expect(versionCalls(f)).toBe(1);
        // Fixture-only, pidfd-bound cleanup of this exact synthetic child if pipe loss didn't exit it.
        // The production owner has NO discovered-PID signal path or quarantine-clearing operation.
        execFileSync(
          "python",
          [
            "-c",
            "import os,sys,signal\npid=int(sys.argv[1]); start=sys.argv[2]; directory=sys.argv[3]\nfd=None\ndef state():\n with open(f'/proc/{pid}/stat') as source: fields=source.read().rsplit(')',1)[1].split()\n if fields[19]!=start: raise RuntimeError('Fixture custody mismatch')\n return fields[0]\ntry:\n fd=os.pidfd_open(pid)\n # Zombies have no command line and need no signal. Always check the bound start first.\n if state()!='Z':\n  with open(f'/proc/{pid}/cmdline','rb') as source: args=source.read().split(b'\\0')\n  if ('--user-data-dir='+directory).encode() not in args:\n   # Exit can race the command-line read. No exception for a live foreign process.\n   if state()!='Z': raise RuntimeError('Fixture custody mismatch')\n  else: signal.pidfd_send_signal(fd,signal.SIGKILL)\nexcept (ProcessLookupError,FileNotFoundError): pass\nfinally:\n if fd is not None: os.close(fd)\n",
            String(pid),
            identity.start,
            store.directory,
          ],
          { timeout: 5000, stdio: "pipe" }
        );
        await waitUntil(() => {
          const current = processState(pid);
          return current === null || current.state === "Z";
        });
        expect(store.read().phase).toBe("ready"); // Exit was not observed by the crashed owner; no false cleanup.
      });
    });
  }, 60000);
});
