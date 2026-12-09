import type { BigIntStats } from "node:fs";
import { constants } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { open, opendir, readFile, statfs } from "node:fs/promises";
import { TextDecoder } from "node:util";
import { inCorpusRoots } from "./corpus-path.js";

export type CorpusCaptureCode = "stale" | "incomplete" | "refused" | "failed";

export class CorpusCaptureError extends Error {
  constructor(
    readonly code: CorpusCaptureCode,
    message: string
  ) {
    super(message);
    this.name = "CorpusCaptureError";
  }
}

// Linux UAPI values: Node does not expose O_PATH or PROC_SUPER_MAGIC.
const O_PATH = 0o10000000;
const PROC_SUPER_MAGIC = 0x9fa0n;
const PIN_ENTRY = O_PATH | constants.O_NOFOLLOW;
const PIN_DIRECTORY = PIN_ENTRY | constants.O_DIRECTORY;
const READ_PINNED_FILE = constants.O_RDONLY | constants.O_NONBLOCK;
const MAX_PATH_COMPONENTS = 64;
const EXACT_UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function decodeCorpusUtf8(bytes: Buffer): string {
  try {
    return EXACT_UTF8.decode(bytes);
  } catch {
    throw new CorpusCaptureError("refused", "Corpus input is not valid UTF-8");
  }
}

export function errno(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return undefined;
}

export function inodeIdentity(info: BigIntStats): string {
  return `${info.dev}:${info.ino}`;
}

function stamp(info: BigIntStats): string {
  // Directory timestamps, link count and size also track unrelated siblings.
  // We verify membership independently via Git and repeat the pinned traversal.
  if (info.isDirectory()) return `${inodeIdentity(info)}:${info.mode}:${info.uid}:${info.gid}`;
  // Ignore atime, which our own reads can change. ctime detects even restored mtimes.
  return `${inodeIdentity(info)}:${info.mode}:${info.nlink}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

function fdPath(handle: FileHandle): string {
  return `/proc/self/fd/${handle.fd}`;
}

export function gitCwd(handle: FileHandle): string {
  return `/proc/${process.pid}/fd/${handle.fd}`;
}

function childPath(parent: FileHandle, component: string): string {
  return `${fdPath(parent)}/${component}`;
}

export async function mountId(handle: FileHandle): Promise<string> {
  // fdinfo is kernel-generated. Reject bind mounts as well as different devices.
  const info = await readFile(`/proc/self/fdinfo/${handle.fd}`, "utf8");
  const id = /^mnt_id:\s*([0-9]+)$/m.exec(info)?.[1];
  if (!id) throw new CorpusCaptureError("refused", "Cannot verify Linux mount boundaries");
  return id;
}

export function rootPath(projectRoot: string): string {
  if (typeof projectRoot !== "string" || !projectRoot || projectRoot.includes("\0")) {
    throw new CorpusCaptureError("refused", "Expected a worktree root path");
  }
  const absolute = projectRoot.startsWith("/") ? projectRoot : `${process.cwd()}/${projectRoot}`;
  if (Buffer.byteLength(absolute) > 4096 || Buffer.from(absolute).toString("utf8") !== absolute) {
    throw new CorpusCaptureError("refused", "Invalid worktree root path representation");
  }
  const components = absolute.split("/").filter((part) => part && part !== ".");
  if (components.includes("..") || components.length > MAX_PATH_COMPONENTS) {
    throw new CorpusCaptureError("refused", "Worktree root path has unsupported components");
  }
  return `/${components.join("/")}`;
}

export async function pinRoot(path: string): Promise<FileHandle> {
  if (process.platform !== "linux" || !constants.O_NOFOLLOW || !constants.O_DIRECTORY) {
    throw new CorpusCaptureError("refused", "Corpus capture requires Linux no-follow file handles");
  }
  const proc = await statfs("/proc/self/fd", { bigint: true }).catch(() => undefined);
  if (proc?.type !== PROC_SUPER_MAGIC) {
    throw new CorpusCaptureError("refused", "Corpus capture requires Linux procfs");
  }
  let current = await open("/", PIN_DIRECTORY);
  try {
    for (const part of path.split("/").filter(Boolean)) {
      const next = await open(childPath(current, part), PIN_DIRECTORY);
      const previous = current;
      current = next;
      await previous.close();
    }
    return current;
  } catch (error) {
    await current.close();
    const code = errno(error);
    if (code === "ELOOP" || code === "ENOTDIR" || code === "ENOENT") {
      throw new CorpusCaptureError(
        "refused",
        "Worktree root must be a real directory without symlink ancestors"
      );
    }
    throw error;
  }
}

/** Pin exactly one directory entry, never a descendant path or a followed symlink. */
export async function pinChild(parent: FileHandle, name: string): Promise<FileHandle | undefined> {
  if (!name || name === "." || name === ".." || /[/\0]/u.test(name))
    throw new CorpusCaptureError("refused", "Invalid pinned child component");
  try {
    return await open(childPath(parent, name), PIN_ENTRY);
  } catch (error) {
    if (errno(error) === "ENOENT") return undefined;
    throw error;
  }
}

export async function worktreeAnchor(
  root: FileHandle
): Promise<{ identity: string; stamp: string; mount: string }> {
  const info = await root.stat({ bigint: true });
  const mount = await mountId(root);
  const git = await pinChild(root, ".git");
  if (!git) throw new CorpusCaptureError("refused", "Expected the root of a Git worktree");
  try {
    const metadata = await git.stat({ bigint: true });
    // A real Git directory or a Git worktree gitfile, never a link at .git itself.
    if ((!metadata.isDirectory() && !metadata.isFile()) || (await mountId(git)) !== mount) {
      throw new CorpusCaptureError("refused", "Worktree has unsupported Git metadata");
    }
    return {
      identity: `${inodeIdentity(info)}/${inodeIdentity(metadata)}`,
      stamp: `${stamp(info)}/${stamp(metadata)}`,
      mount,
    };
  } finally {
    await git.close();
  }
}

export function corpusPathParts(path: string): string[] {
  const parts = path.split("/");
  if (
    Buffer.byteLength(path) > 4096 ||
    parts.length > MAX_PATH_COMPONENTS ||
    !inCorpusRoots(path) ||
    parts.some(
      (part) => !part || part === "." || part === ".." || part === ".git" || part.includes("\\")
    )
  ) {
    throw new CorpusCaptureError("refused", "Unexpected corpus path from Git");
  }
  return parts;
}

interface PathObservation {
  stamp: string;
  bytes?: Buffer;
  missing?: true;
}

export async function readPinnedDirectory(entry: FileHandle) {
  if (!(await entry.stat({ bigint: true })).isDirectory()) {
    throw new CorpusCaptureError("refused", "Expected a pinned directory");
  }
  return opendir(fdPath(entry));
}

/** Read an ordinary file from its existing pin. The caller owns mount and link-count policy. */
export async function readPinned(
  entry: FileHandle,
  before: BigIntStats,
  maxBytes: number
): Promise<Buffer> {
  if (!before.isFile()) {
    throw new CorpusCaptureError("refused", "Expected a pinned regular file");
  }
  if (before.size < 0n || before.size > BigInt(maxBytes)) {
    throw new CorpusCaptureError("incomplete", "Corpus byte limit exceeded");
  }
  // O_PATH pins without opening a FIFO or device for I/O. Follow only our own
  // procfs fd link after fstat established that it denotes an admitted regular file.
  const file = await open(fdPath(entry), READ_PINNED_FILE);
  try {
    const bytes = Buffer.alloc(Number(before.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== bytes.length || stamp(await file.stat({ bigint: true })) !== stamp(before)) {
      throw new CorpusCaptureError("stale", "Document changed while being read");
    }
    return bytes;
  } finally {
    await file.close();
  }
}

/** Observe a candidate and its ancestry, optionally collecting its exact bytes. */
export async function observePath(
  root: FileHandle,
  rootMount: string,
  path: string,
  maxBytes?: number
): Promise<PathObservation> {
  const parts = corpusPathParts(path);
  const lineage: string[] = [];
  let parent = root;
  try {
    for (const [index, part] of parts.entries()) {
      const entry = await pinChild(parent, part);
      if (!entry) return { stamp: `${lineage.join("/")}/missing`, missing: true };
      const previous = parent;
      parent = entry;
      if (previous !== root) await previous.close();
      const info = await entry.stat({ bigint: true });
      lineage.push(stamp(info));
      const signature = lineage.join("/");
      if ((await mountId(entry)) !== rootMount) return { stamp: `${signature}/mount` };
      if (index === parts.length - 1) {
        if (!info.isFile() || info.nlink !== 1n || maxBytes === undefined)
          return { stamp: signature };
        return { stamp: signature, bytes: await readPinned(entry, info, maxBytes) };
      }
      if (!info.isDirectory()) return { stamp: signature };
      const nestedGit = await pinChild(entry, ".git");
      if (nestedGit) {
        await nestedGit.close();
        return { stamp: `${signature}/nested-worktree` };
      }
    }
    throw new CorpusCaptureError("failed", "Invalid corpus traversal state");
  } finally {
    if (parent !== root) await parent.close();
  }
}
