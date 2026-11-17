import { canonicalJson, sha256 } from "../canonical-json.js";
import { validateSkillSchema } from "../skill-contracts/common.js";
import { VoicePrivateClient } from "./voice-private-client.js";
import {
  WorkbenchVersionRefSchema,
  type WorkbenchAsset,
  type WorkbenchVersionRef,
} from "./voice-workbench-contracts.js";
import {
  WorkbenchRecoveryCredentialSchema,
  type WorkbenchRecoveryCredential,
} from "./voice-workbench-recovery-wire.js";

/** Implemented by the private maintenance caller, not by the artifact/result cache.
 * load must be bounded and confidential; replace must atomically durably retain the full
 * record before resolving, without logging it. Keep overlapping records: backend rotation
 * decides which grants remain valid. A failed issuance/store write is NOT safe to replay.
 * No generic tool, browser, environment variable or public file may carry these records. */
export interface WorkbenchRecoveryCredentialStore {
  load(backend_binding_id: string, selected: WorkbenchVersionRef): Promise<unknown>;
  replace(credential: WorkbenchRecoveryCredential): Promise<void>;
}
export interface WorkbenchRecoveryPolicy {
  readonly max_members: number;
  readonly max_wav_bytes: number;
  readonly command_timeout_ms: number;
}
export interface WorkbenchSavedSelection {
  readonly selected: WorkbenchVersionRef;
  readonly members: WorkbenchVersionRef[];
  readonly asset: WorkbenchAsset;
}

const exact = (a: WorkbenchVersionRef, b: WorkbenchVersionRef) =>
  canonicalJson(a) === canonicalJson(b);
function pin(value: WorkbenchVersionRef): WorkbenchVersionRef {
  return structuredClone(validateSkillSchema(WorkbenchVersionRefSchema, value, "recovery pin"));
}
function saved(asset: WorkbenchAsset, selected: WorkbenchVersionRef): void {
  if (
    !exact(asset.version, selected) ||
    asset.state !== "saved" ||
    asset.retention.mode !== "explicit_save" ||
    asset.audio.sha256 !== selected.sha256
  )
    throw new Error("saved pin mismatch");
}
/** Explicit no-compute maintenance on a CURRENT verified owner connection. The caller owns
 * acquisition, renewal, release and any existing capacity binding; this class never acquires
 * a lease, manufactures capacity/transfer authority, restarts services or retries mutations.
 * The backend remains authoritative for possession, closure, rotation and operation IDs.
 * A lost recover reply can be reclaimed on a new lease with the retained proof and a NEW ID;
 * an old ID only observes its original destination. Neither failure triggers synthesis.
 */
export class WorkbenchSavedAssetMaintenance {
  readonly #client: VoicePrivateClient;
  readonly #store: WorkbenchRecoveryCredentialStore;
  readonly #policy: WorkbenchRecoveryPolicy;
  #tail: Promise<void> = Promise.resolve();
  constructor(
    client: VoicePrivateClient,
    store: WorkbenchRecoveryCredentialStore,
    policy: WorkbenchRecoveryPolicy
  ) {
    if (
      !(client instanceof VoicePrivateClient) ||
      !Number.isSafeInteger(policy.max_members) ||
      policy.max_members < 1 ||
      !Number.isSafeInteger(policy.max_wav_bytes) ||
      policy.max_wav_bytes < 1 ||
      policy.max_wav_bytes > 12_000_000 ||
      !Number.isSafeInteger(policy.command_timeout_ms) ||
      policy.command_timeout_ms < 1 ||
      policy.command_timeout_ms > 1_800_000
    )
      throw new Error("Workbench private recovery binding/limits required");
    this.#client = client;
    this.#store = store;
    this.#policy = { ...policy };
  }
  // Serialize issuance and retention too, so concurrent rotations cannot persist an older
  // response after the newer credential. Do not retain resolved secret-bearing promises.
  private run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(action).catch(() => {
      // Storage, parser and transport errors may contain secrets. Never forward their cause.
      throw new Error("Workbench private recovery unavailable; mutation outcome may be committed");
    });
    this.#tail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }
  private members(members: WorkbenchVersionRef[], selected: WorkbenchVersionRef): void {
    if (
      members.length < 1 ||
      members.length > this.#policy.max_members ||
      new Set(members.map((p) => `${p.id}:${p.version}`)).size !== members.length ||
      !members.some((p) => exact(p, selected))
    )
      throw new Error("recovery membership mismatch");
  }
  private async credential(selected: WorkbenchVersionRef): Promise<WorkbenchRecoveryCredential> {
    const record = structuredClone(
      validateSkillSchema(
        WorkbenchRecoveryCredentialSchema,
        await this.#store.load(this.#client.hello.backend_binding_id, selected),
        "private recovery credential"
      )
    );
    if (
      record.backend_binding_id !== this.#client.hello.backend_binding_id ||
      !exact(record.selected, selected)
    )
      throw new Error("recovery binding mismatch");
    this.members(record.members, selected);
    return record;
  }
  save(
    selected: WorkbenchVersionRef,
    roots: WorkbenchVersionRef[],
    signal: AbortSignal
  ): Promise<WorkbenchSavedSelection> {
    return this.run(async () => {
      signal.throwIfAborted();
      const selectedPin = pin(selected);
      if (roots.length > this.#policy.max_members) throw new Error("recovery roots bound");
      const rootPins = roots.map(pin);
      const reply = await this.#client.workbenchRecovery(
        { schema_version: 1, kind: "save_recoverable", selected: selectedPin, roots: rootPins },
        this.#policy.command_timeout_ms
      );
      if (reply.kind !== "saved_recovery") throw new Error("recovery issuance refused");
      saved(reply.asset, selectedPin);
      this.members(reply.members, selectedPin);
      if (rootPins.some((root) => !reply.members.some((member) => exact(member, root))))
        throw new Error("recovery roots missing");
      // Even if the signal expired while receiving, retain an issued proof before reporting
      // cancellation. Abandoning it would revoke the old grant without retaining the new one.
      await this.#store.replace(
        structuredClone({
          schema_version: 1,
          backend_binding_id: this.#client.hello.backend_binding_id,
          selected: selectedPin,
          members: reply.members,
          recovery_token: reply.recovery_token,
        })
      );
      signal.throwIfAborted();
      return { selected: selectedPin, members: reply.members, asset: reply.asset };
    });
  }
  recover(
    selected: WorkbenchVersionRef,
    operation_id: string,
    signal: AbortSignal
  ): Promise<WorkbenchSavedSelection> {
    return this.run(async () => {
      signal.throwIfAborted();
      const selectedPin = pin(selected);
      const record = await this.credential(selectedPin);
      signal.throwIfAborted();
      const reply = await this.#client.workbenchRecovery(
        {
          schema_version: 1,
          kind: "recover_saved",
          selected: selectedPin,
          operation_id,
          recovery_token: record.recovery_token,
        },
        this.#policy.command_timeout_ms
      );
      signal.throwIfAborted();
      if (reply.kind !== "asset") throw new Error("recovery refused");
      saved(reply, selectedPin);
      return { selected: selectedPin, members: record.members, asset: reply };
    });
  }
  /** Reads only an exact retained member, never inventory, jobs, siblings or another graph.
   * A saved receipt is not access authority: every read goes back to the live owner service. */
  read(
    selected: WorkbenchVersionRef,
    member: WorkbenchVersionRef,
    signal: AbortSignal
  ): Promise<{ asset: WorkbenchAsset; wav: Buffer }> {
    return this.run(async () => {
      signal.throwIfAborted();
      const selectedPin = pin(selected),
        memberPin = pin(member);
      const record = await this.credential(selectedPin);
      if (!record.members.some((p) => exact(p, memberPin)))
        throw new Error("unselected recovery member");
      signal.throwIfAborted();
      const reply = await this.#client.command(
        {
          op: "workbench",
          request: {
            schema_version: 1,
            command: {
              schema_version: 1,
              kind: "audio",
              asset_id: memberPin.id,
              version: memberPin.version,
              purpose: "export",
            },
          },
        },
        this.#policy.command_timeout_ms
      );
      signal.throwIfAborted();
      if (reply.kind !== "workbench" || reply.value.kind !== "audio")
        throw new Error("saved audio unavailable");
      const value = reply.value;
      saved(value.asset, memberPin);
      if (value.wav_base64.length > 4 * Math.ceil(this.#policy.max_wav_bytes / 3))
        throw new Error("saved audio bound");
      const wav = Buffer.from(value.wav_base64, "base64");
      if (
        wav.length > this.#policy.max_wav_bytes ||
        wav.length !== value.asset.audio.byte_length ||
        wav.toString("base64") !== value.wav_base64 ||
        sha256(wav) !== memberPin.sha256 ||
        value.asset.audio.completeness !== "complete"
      )
        throw new Error("saved audio integrity");
      return { asset: value.asset, wav };
    });
  }
}
