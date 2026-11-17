import { describe, expect, it } from "vitest";
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  WorkbenchSavedAssetMaintenance,
  type WorkbenchRecoveryCredentialStore,
} from "../dist/videogen/voice-workbench-recovery.js";
import { WorkbenchRecoveryCredentialSchema } from "../dist/videogen/voice-workbench-recovery-wire.js";
import {
  WorkbenchCommandSchema,
  WorkbenchReplySchema,
} from "../dist/videogen/voice-workbench-contracts.js";
import {
  VoicePrivateCommandSchema,
  type VoicePrivateClient,
} from "../dist/videogen/voice-private-client.js";
import { canonicalJson } from "../dist/canonical-json.js";
import { validateContract } from "../dist/contracts.js";
import {
  RecoveryMemoryStore,
  RecoveryPeerFixture,
} from "./helpers/voice-workbench-recovery-fixture.js";

import { WorkbenchFixture } from "./helpers/voice-workbench-fixture.js";
import { FileHostOperationResultCache } from "../dist/host-operations/result-cache.js";
import { recoveryOwnerBinding } from "./helpers/voice-workbench-recovery-owner-fixture.js";

const python = process.env.PENNY_VOICE_RECOVERY_TEST_PYTHON;
const signal = () => new AbortController().signal;
const policy = { max_members: 8, max_wav_bytes: 65536, command_timeout_ms: 10000 };
function required<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error("Missing explicit test input");
  return value;
}
const maintenance = (c: VoicePrivateClient, s: WorkbenchRecoveryCredentialStore) =>
  new WorkbenchSavedAssetMaintenance(c, s, policy);

describe.skipIf(python === undefined)(
  "private saved-selection maintenance (CPU protocol double, NOT downstream/native qualification)",
  () => {
    it("joins the real Penny owner/catalog/relay private save to replacement-lease recovery without leaking into capture or replaying generation", async () => {
      await using peer = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore();
      const managed = recoveryOwnerBinding(peer, store);
      using f = new WorkbenchFixture(false, 100000, managed.binding);
      try {
        await (await f.wbOwner()).dispatch(f.engine, f.directive, signal());
        expect(f.record().disposition?.outcome).toBe("completed");
        expect(f.capacity.check(f.record())?.state).toBe("settled");
        expect(managed.rejectedUnselected()).toBe(true);
        expect(store.writes).toBe(1);
        const receipt = managed.receipt();
        const record = validateContract(
          WorkbenchRecoveryCredentialSchema,
          await store.load("synthetic-backend", receipt.selected),
          "private test credential"
        );
        const captured = required(f.record().operation_result_ref);
        const cache = await FileHostOperationResultCache.openExisting(join(f.root, "cache"));
        const cached = required(await cache.read(f.directive.request_sha256));
        const ordinary = [
          Buffer.from(cached.bytes).toString("utf8"),
          canonicalJson(f.record()),
          f.store.read(captured).toString("utf8"),
          ...f.record().output_artifacts.map((ref) => f.store.read(ref).toString("base64")),
        ].join("\n");
        expect(ordinary.includes(record.recovery_token)).toBe(false);
        expect(ordinary.includes("recovery_token")).toBe(false);
        expect(peer.executions).toBe(1);
        const count = peer.commands.length;
        managed.relay().close();
        f.reopenWorkbench();
        await (await f.wbOwner()).dispatch(f.engine, f.directive, signal());
        expect(peer.commands).toHaveLength(count);
        const client = await peer.connect();
        const replacement = maintenance(client, store);
        await expect(
          replacement.read(receipt.selected, receipt.selected, signal())
        ).rejects.toThrow("unavailable");
        expect(
          await replacement.recover(receipt.selected, "actual-owner-replacement", signal())
        ).toEqual(receipt);
        const read = await replacement.read(receipt.selected, receipt.selected, signal());
        expect(read.asset).toEqual(receipt.asset);
        const selectedOutput = f
          .record()
          .output_artifacts.find((ref) => ref.content_digest === receipt.selected.sha256);
        expect(read.wav).toEqual(f.store.read(required(selectedOutput)));
        expect(peer.executions).toBe(1);
        await expect(
          managed.relay().saveWorkbenchSelection(receipt.selected, [], store, policy, signal())
        ).rejects.toThrow();
      } finally {
        managed.relay().close();
      }
    });
    it("retains privately, replaces the lease, restores exact pins/audio/recipes and excludes old/unrelated custody without compute", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const first = await f.connect();
      const selected = required(f.pins[3]);
      const file = join(f.root, "credential.private");
      // Caller-owned durable store: never the artifact store or a generation profile.
      const store: WorkbenchRecoveryCredentialStore = {
        async load() {
          const result: unknown = JSON.parse(readFileSync(file, "utf8"));
          return result;
        },
        async replace(record) {
          const next = file + ".new";
          const fd = openSync(next, "wx", 0o600);
          try {
            writeFileSync(fd, canonicalJson(record));
            fsyncSync(fd);
          } finally {
            closeSync(fd);
          }
          renameSync(next, file);
          const directory = openSync(f.root, "r");
          try {
            fsyncSync(directory);
          } finally {
            closeSync(directory);
          }
        },
      };
      const old = maintenance(first, store);
      const issued = await old.save(selected, [], signal());
      expect(issued.members).toEqual(f.pins.slice(0, 4));
      const before = await Promise.all(issued.members.map((p) => old.read(selected, p, signal())));
      await first.command({ op: "release" });
      const second = await f.connect();
      const fresh = maintenance(second, store); // fresh caller instance; credential read from disk
      await expect(fresh.read(selected, selected, signal())).rejects.toThrow("unavailable");
      const recovered = await fresh.recover(selected, "recovery-1", signal());
      expect(recovered).toEqual(issued);
      for (const [i, member] of recovered.members.entries())
        expect(await fresh.read(selected, member, signal())).toEqual(before[i]);
      await expect(old.read(selected, selected, signal())).rejects.toThrow("unavailable");
      const count = f.commands.length;
      await expect(fresh.read(selected, required(f.pins[4]), signal())).rejects.toThrow(
        "unavailable"
      );
      expect(f.commands).toHaveLength(count); // no inventory or broad read
      const credential = validateContract(
        WorkbenchRecoveryCredentialSchema,
        await store.load("synthetic-backend", selected),
        "test private credential"
      );
      expect(
        canonicalJson({ issued, recovered, commands: f.commands }).includes(
          credential.recovery_token
        )
      ).toBe(false);
      expect(
        f.commands.every((c) => ["save_recoverable", "recover_saved", "audio"].includes(c.kind))
      ).toBe(true);
    });
    it("serializes issuance through private retention, preserves explicit extra roots and isolates returned metadata from stored proof", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        client = await f.connect();
      const selected = required(f.pins[3]),
        extra = required(f.pins[4]);
      let entered: (() => void) | undefined, release: (() => void) | undefined;
      const writing = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      let count = 0;
      const delayed: WorkbenchRecoveryCredentialStore = {
        load: (backend, pin) => store.load(backend, pin),
        async replace(record) {
          if (++count === 1) {
            required(entered)();
            await barrier;
          }
          await store.replace(record);
        },
      };
      const m = maintenance(client, delayed);
      const first = m.save(selected, [extra], signal());
      const second = m.save(selected, [extra], signal());
      await writing;
      try {
        expect(f.commands).toEqual([{ kind: "save_recoverable" }]);
      } finally {
        required(release)();
      }
      const receipts = await Promise.all([first, second]);
      expect(count).toBe(2);
      expect(required(receipts[1]).members).toEqual(f.pins);
      required(receipts[1]).members.pop();
      const retained = validateContract(
        WorkbenchRecoveryCredentialSchema,
        await store.load("synthetic-backend", selected),
        "private test credential"
      );
      expect(retained.members).toEqual(f.pins);
      await expect(
        new WorkbenchSavedAssetMaintenance(client, store, { ...policy, max_members: 1 }).save(
          selected,
          f.pins,
          signal()
        )
      ).rejects.toThrow("unavailable");
      expect(f.commands).toHaveLength(2);
    });
    it("keeps backend idempotency: old IDs observe only the original destination; new leases require a new ID", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        first = await f.connect();
      const selected = required(f.pins[3]);
      await maintenance(first, store).save(selected, [], signal());
      await first.command({ op: "release" });
      const second = await f.connect(),
        current = maintenance(second, store);
      await current.recover(selected, "move-1", signal());
      const before = canonicalJson([...f.operations]);
      await current.recover(selected, "move-1", signal());
      await current.recover(selected, "already-current", signal());
      expect(canonicalJson([...f.operations])).toBe(before);
      await second.command({ op: "release" });
      const third = maintenance(await f.connect(), store);
      await expect(third.recover(selected, "move-1", signal())).rejects.toThrow("unavailable");
      await expect(third.read(selected, selected, signal())).rejects.toThrow("unavailable");
      await third.recover(selected, "move-2", signal());
      expect(f.operations.size).toBe(2);
      expect(store.writes).toBe(1); // recover never changes or consumes the retained proof
    });
    it("does not retry a lost successful transfer; retained proof reclaims through a replacement lease and new operation", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        first = await f.connect();
      const selected = required(f.pins[3]);
      await maintenance(first, store).save(selected, [], signal());
      await first.command({ op: "release" });
      f.dropRecoveryReply = true;
      await expect(
        maintenance(await f.connect(), store).recover(selected, "lost-reply", signal())
      ).rejects.toThrow("unavailable");
      expect(f.operations.size).toBe(1);
      expect(f.commands.filter((c) => c.kind === "recover_saved")).toHaveLength(1);
      const fresh = maintenance(await f.connect(), store);
      await expect(fresh.recover(selected, "lost-reply", signal())).rejects.toThrow("unavailable");
      await fresh.recover(selected, "reclaim-after-loss", signal());
      await fresh.read(selected, selected, signal());
      expect(store.writes).toBe(1);
      expect(f.commands.some((c) => c.kind === "submit")).toBe(false);
    });
    it("rotation invalidates older overlapping grants, including subset roots, without reissuing or deleting history locally", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        client = await f.connect();
      const root = required(f.pins[3]),
        subset = required(f.pins[1]);
      const m = maintenance(client, store);
      await m.save(subset, [], signal());
      await m.save(root, [], signal());
      await client.command({ op: "release" });
      const fresh = maintenance(await f.connect(), store);
      await expect(fresh.recover(subset, "stale-subset", signal())).rejects.toThrow("unavailable");
      await fresh.recover(root, "current-root", signal());
      expect(store.records.size).toBe(2);
      expect(store.writes).toBe(2);
      expect(f.commands.filter((c) => c.kind === "save_recoverable")).toHaveLength(2);
    });
    it.each(["missing", "malformed", "backend", "members", "wrong-proof", "changed-pin"] as const)(
      "refuses %s without fallback or proof exposure",
      async (mode) => {
        await using f = await RecoveryPeerFixture.start(required(python));
        const store = new RecoveryMemoryStore(),
          client = await f.connect(),
          selected = required(f.pins[3]);
        await maintenance(client, store).save(selected, [], signal());
        const record = validateContract(
          WorkbenchRecoveryCredentialSchema,
          await store.load("synthetic-backend", selected),
          "test credential"
        );
        await client.command({ op: "release" });
        let value: unknown = record;
        if (mode === "missing") value = undefined;
        if (mode === "malformed") value = { ...record, recovery_token: "invalid" };
        if (mode === "backend") value = { ...record, backend_binding_id: "another-backend" };
        if (mode === "members")
          value = { ...record, members: [record.members[0], record.members[0]] };
        if (mode === "wrong-proof") value = { ...record, recovery_token: "f".repeat(64) };
        const broken: WorkbenchRecoveryCredentialStore = {
          async load() {
            return value;
          },
          async replace() {
            throw new Error("must not issue");
          },
        };
        const fresh = maintenance(await f.connect(), broken),
          before = f.commands.length;
        let message = "";
        try {
          await fresh.recover(
            mode === "changed-pin" ? { ...selected, sha256: "0".repeat(64) } : selected,
            "negative",
            signal()
          );
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          message = error.message;
        }
        expect(message).toContain("unavailable");
        expect(message.includes(record.recovery_token)).toBe(false);
        expect(f.commands.length - before).toBe(mode === "wrong-proof" ? 1 : 0);
        expect(f.operations.size).toBe(0);
      }
    );
    it("refuses corrupt bytes and faulted service without reinference", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        selected = required(f.pins[3]),
        c = await f.connect();
      const m = maintenance(c, store);
      await m.save(selected, [], signal());
      f.corruptAudio = true;
      await expect(m.read(selected, selected, signal())).rejects.toThrow("unavailable");
      f.corruptAudio = false;
      f.fault = true;
      await expect(m.recover(selected, "faulted", signal())).rejects.toThrow("unavailable");
      expect(f.operations.size).toBe(0);
      expect(f.commands.filter((c) => c.kind === "save_recoverable")).toHaveLength(1);
    });
    it("retains an issued token even when cancellation wins during storage; exposes no store exception", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        selected = required(f.pins[3]),
        c = await f.connect(),
        stop = new AbortController();
      const cancelling: WorkbenchRecoveryCredentialStore = {
        load: (backend, pin) => store.load(backend, pin),
        async replace(record) {
          stop.abort();
          await store.replace(record);
        },
      };
      await expect(maintenance(c, cancelling).save(selected, [], stop.signal)).rejects.toThrow(
        "unavailable"
      );
      expect(store.writes).toBe(1);
      await c.command({ op: "release" });
      await maintenance(await f.connect(), store).recover(selected, "after-abort", signal());
      const throwing: WorkbenchRecoveryCredentialStore = {
        load: (backend, pin) => store.load(backend, pin),
        async replace(record) {
          throw new Error(record.recovery_token);
        },
      };
      const m = maintenance(required(f.clients.at(-1)), throwing);
      await expect(m.save(selected, [], signal())).rejects.toThrow(
        /^Workbench private recovery unavailable; mutation outcome may be committed$/u
      );
      expect(store.writes).toBe(1);
    });
    it.each(["lost", "members"] as const)(
      "does not retry or retain invalid %s issuance",
      async (mode) => {
        await using f = await RecoveryPeerFixture.start(required(python));
        const store = new RecoveryMemoryStore(),
          selected = required(f.pins[3]);
        f.dropIssuanceReply = mode === "lost";
        f.corruptMembers = mode === "members";
        await expect(
          maintenance(await f.connect(), store).save(selected, [], signal())
        ).rejects.toThrow("unavailable");
        expect(store.writes).toBe(0);
        expect(f.commands).toEqual([{ kind: "save_recoverable" }]);
      }
    );
    it("refuses unacquired owner and ordinary-schema recovery; private sequence continues after safe maintenance", async () => {
      await using f = await RecoveryPeerFixture.start(required(python));
      const store = new RecoveryMemoryStore(),
        selected = required(f.pins[3]);
      const unowned = await f.connect(false);
      await expect(maintenance(unowned, store).save(selected, [], signal())).rejects.toThrow(
        "unavailable"
      );
      const client = await f.connect();
      const command = { schema_version: 1, kind: "save_recoverable", selected, roots: [] } as const;
      expect(() => validateContract(WorkbenchCommandSchema, command, "ordinary")).toThrow();
      expect(() =>
        validateContract(
          VoicePrivateCommandSchema,
          { op: "workbench", request: { schema_version: 1, command } },
          "ordinary private"
        )
      ).toThrow();
      await expect(
        client.command({
          op: "workbench",
          request: {
            schema_version: 1,
            // @ts-expect-error negative compile contract: ordinary private commands cannot carry recovery issuance
            command,
          },
        })
      ).rejects.toThrow();
      const receipt = await maintenance(client, store).save(selected, [], signal());
      expect(() =>
        validateContract(
          WorkbenchReplySchema,
          { ...receipt, schema_version: 1, kind: "saved_recovery" },
          "ordinary result"
        )
      ).toThrow();
      await client.command({ op: "release" });
      expect(f.commands.filter((c) => c.kind === "save_recoverable")).toHaveLength(2); // unowned + explicit private, never generic
    });
  }
);
