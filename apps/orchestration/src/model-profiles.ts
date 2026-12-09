import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import {
  localModelInventory,
  resolveModelIdentity,
  type ModelInventoryLoader,
  type ModelSelector,
} from "./model-resolution.js";
import { sha256 } from "./canonical-json.js";
import {
  validateModelSelector,
  validateProfileName,
  type ModelProfileSelector,
} from "./model-profile-selector.js";
import type { PlaybookRegistration } from "./playbooks/registry.js";
import type { ResolvedModelIdentityV1 } from "./required-model.js";

// Bounded data-only format: one role, explicit provider and exact model ID or name alias per line.
const MAX_BYTES = 64 * 1024;
const rowPattern =
  /^([a-z][a-z0-9_-]{0,63})[ \t]+([A-Za-z0-9][A-Za-z0-9_.-]{0,127})[ \t]+([A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,511})$/u;

export interface ProfileRow extends ResolvedModelIdentityV1 {
  readonly agent: string;
}
export type ProfileInventory = ModelInventoryLoader;

export type ModelSelectionInterval = Readonly<
  {
    id: string;
    selector: ModelProfileSelector;
  } & (
    | { source: "ordinary" }
    | { source: "legacy"; override: string }
    | { source: "profile"; name: string; digest: string; rows: readonly ProfileRow[] }
  )
>;

export class ModelProfileError extends Error {
  constructor(skill: string, selection: string, reason: string, correction: string) {
    super(`MODEL_PROFILE_REFUSED: ${skill} / ${selection}: ${reason}. ${correction}.`);
    this.name = "ModelProfileError";
  }
}

function fail(
  registration: PlaybookRegistration,
  name: string,
  reason: string,
  correction = "Publish a complete, valid lineup"
) {
  return new ModelProfileError(registration.name, name, reason, correction);
}

export function profileRoster(registration: PlaybookRegistration): string[] {
  return registration.worker.kind === "catalog-agent"
    ? [...new Set([...registration.worker.phases.values()].map((phase) => phase.agent))].sort()
    : [];
}

export function parseModelProfile(
  registration: PlaybookRegistration,
  name: string,
  text: string
): ProfileRow[] {
  if (Buffer.byteLength(text) > MAX_BYTES) throw fail(registration, name, "lineup is too large");
  const roster = new Set(profileRoster(registration));
  const rows = new Map<string, ProfileRow>();
  const obsolete: number[] = [];
  for (const [index, line] of text.split(/\r?\n/u).entries()) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    const match = rowPattern.exec(line);
    const agent = match?.[1];
    const provider = match?.[2];
    const model = match?.[3];
    if (agent === undefined || provider === undefined || model === undefined) {
      throw fail(registration, name, `invalid role/provider/model fields on row ${index + 1}`);
    }
    if (!roster.has(agent)) {
      obsolete.push(index + 1);
      continue;
    }
    if (rows.has(agent)) throw fail(registration, name, `duplicate entry for ${agent}`);
    rows.set(agent, { agent, provider, model });
  }
  const missing = [...roster].filter((agent) => !rows.has(agent));
  const defects = [
    ...(missing.length === 0 ? [] : [`missing agents: ${missing.join(", ")}`]),
    ...(obsolete.length === 0 ? [] : [`obsolete or out-of-team rows: ${obsolete.join(", ")}`]),
  ];
  if (defects.length > 0) throw fail(registration, name, defects.join("; "));
  return [...rows.values()].sort((a, b) => a.agent.localeCompare(b.agent));
}

function absent(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function descriptorPath(fd: number): string {
  for (const candidate of [`/proc/self/fd/${fd}`, `/dev/fd/${fd}`]) {
    try {
      lstatSync(`${candidate}/.`);
      return candidate;
    } catch {
      /* Try the other descriptor filesystem. */
    }
  }
  throw new Error("directory descriptors unavailable");
}

function openProfileDirectory<T>(
  root: string,
  registration: PlaybookRegistration,
  use: (directory: string) => T
): T | undefined {
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
  const handles: number[] = [];
  try {
    // The Penny root is host-owned. Walk every lower component via its opened parent.
    let directory = realpathSync.native(root);
    handles.push(openSync(directory, flags));
    for (const component of [
      ".pi",
      "skills",
      validateProfileName(registration.name, true),
      "resources",
      "profiles",
    ]) {
      const parent = handles.at(-1);
      if (parent === undefined) throw new Error("profile root unavailable");
      directory = `${descriptorPath(parent)}/${component}`;
      try {
        handles.push(openSync(directory, flags));
      } catch (error) {
        if (!absent(error)) throw error;
        return undefined;
      }
    }
    const fd = handles.at(-1);
    if (fd === undefined) throw new Error("profile directory unavailable");
    return use(descriptorPath(fd));
  } finally {
    for (const fd of handles.reverse()) closeSync(fd);
  }
}

function readProfile(directory: string, name: string): string | undefined {
  let fd: number;
  try {
    fd = openSync(
      `${directory}/${name}.profile`,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
  } catch (error) {
    if (absent(error)) return undefined;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > MAX_BYTES)
      throw new Error("unsafe profile file");
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const read = readSync(fd, bytes, used, bytes.length - used, null);
      if (read === 0) break;
      used += read;
    }
    if (used > MAX_BYTES) throw new Error("profile too large");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, used));
  } finally {
    closeSync(fd);
  }
}

export const localProfileInventory: ProfileInventory = localModelInventory;

export class SkillModelProfiles {
  constructor(
    private readonly pennyRoot: string,
    private readonly inventory: ProfileInventory = localProfileInventory
  ) {}

  private read(registration: PlaybookRegistration, name: string): string | undefined {
    try {
      return openProfileDirectory(this.pennyRoot, registration, (directory) =>
        readProfile(directory, name)
      );
    } catch {
      throw fail(
        registration,
        name,
        "cannot safely read the publication",
        "Check the skill directory, file type, permissions and size"
      );
    }
  }

  list(registration: PlaybookRegistration): string[] {
    try {
      return (
        openProfileDirectory(this.pennyRoot, registration, (directory) =>
          readdirSync(directory)
            .flatMap((file) => {
              if (!file.endsWith(".profile")) return [];
              const name = file.slice(0, -".profile".length);
              try {
                return [validateProfileName(name, true)];
              } catch {
                return [];
              }
            })
            .sort()
        ) ?? []
      );
    } catch {
      throw fail(
        registration,
        "list",
        "cannot safely read the profile directory",
        "Check the skill directory and permissions"
      );
    }
  }

  async validateCandidate(
    registration: PlaybookRegistration,
    name: string,
    text: string,
    signal?: AbortSignal
  ): Promise<ProfileRow[]> {
    validateProfileName(name);
    const rows = parseModelProfile(registration, name, text);
    let configured;
    try {
      configured = await this.inventory(signal);
    } catch {
      throw fail(
        registration,
        name,
        "cannot inspect the local configured-model inventory",
        "Check local model configuration and retry explicitly"
      );
    }
    signal?.throwIfAborted();
    return rows.map((row) => {
      try {
        return Object.freeze({ agent: row.agent, ...resolveModelIdentity(row, configured) });
      } catch {
        throw fail(
          registration,
          name,
          `unrecognized provider/model for ${row.agent}`,
          "Use a unique exact configured model ID or name within the explicit provider"
        );
      }
    });
  }

  /** Snapshot once; resolve only chosen selectors, including later phase overrides, against it. */
  async intervalResolver(
    signal?: AbortSignal
  ): Promise<(selector: ModelSelector) => ResolvedModelIdentityV1> {
    const inventory = (await this.inventory(signal)).map((entry) => Object.freeze({ ...entry }));
    signal?.throwIfAborted();
    const cache = new Map<string, ResolvedModelIdentityV1>();
    return (selector) => {
      const key = JSON.stringify([selector.provider, selector.model]);
      const prior = cache.get(key);
      if (prior !== undefined) return prior;
      const identity = resolveModelIdentity(selector, inventory);
      cache.set(key, identity);
      return identity;
    };
  }

  /** Freeze explicitly supplied catalog selectors using one inventory snapshot. */
  async bindCatalog(
    selectors: ReadonlyMap<string, ModelSelector>,
    signal?: AbortSignal
  ): Promise<ReadonlyMap<string, ResolvedModelIdentityV1>> {
    const inventory = await this.inventory(signal);
    signal?.throwIfAborted();
    return new Map(
      [...selectors].map(([agent, selector]) => [agent, resolveModelIdentity(selector, inventory)])
    );
  }

  async resolve(
    registration: PlaybookRegistration,
    selector: ModelProfileSelector,
    signal?: AbortSignal
  ): Promise<ModelSelectionInterval> {
    validateModelSelector(selector);
    const interval = { id: randomUUID(), selector };
    if (selector.model !== undefined)
      return { ...interval, source: "legacy", override: selector.model };
    const name = selector.model_profile ?? "default";
    const text = this.read(registration, name);
    if (text === undefined) {
      if (name === "default") return { ...interval, source: "ordinary" };
      throw fail(
        registration,
        name,
        "named publication is missing",
        "Publish it or choose 'default'"
      );
    }
    const rows = await this.validateCandidate(registration, name, text, signal);
    return { ...interval, source: "profile", name, digest: sha256(text), rows };
  }

  async show(registration: PlaybookRegistration, name: string): Promise<ProfileRow[]> {
    validateProfileName(name, true);
    const text = this.read(registration, name);
    if (text === undefined) throw fail(registration, name, "publication is missing");
    if (name !== "example") await this.validateCandidate(registration, name, text);
    return parseModelProfile(registration, name, text);
  }

  async publish(
    registration: PlaybookRegistration,
    name: string,
    text: string,
    signal?: AbortSignal
  ): Promise<void> {
    validateProfileName(name);
    await this.validateCandidate(registration, name, text, signal);
    signal?.throwIfAborted();
    try {
      const published = openProfileDirectory(this.pennyRoot, registration, (directory) => {
        const target = `${directory}/${name}.profile`;
        try {
          const stat = lstatSync(target);
          if (!stat.isFile() || stat.nlink !== 1) throw new Error("unsafe target");
        } catch (error) {
          if (!absent(error)) throw error;
        }
        const staging = `${directory}/.lineup-${randomUUID()}.tmp`;
        const fd = openSync(
          staging,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600
        );
        try {
          try {
            writeFileSync(fd, text, "utf8");
            fsyncSync(fd);
          } finally {
            closeSync(fd);
          }
          renameSync(staging, target);
        } catch (error) {
          unlinkSync(staging);
          throw error;
        }
        return true;
      });
      if (published !== true) throw new Error("missing package directory");
    } catch {
      throw fail(
        registration,
        name,
        "cannot safely publish the lineup",
        "Check the shipped profile directory, target type and permissions"
      );
    }
  }
}
