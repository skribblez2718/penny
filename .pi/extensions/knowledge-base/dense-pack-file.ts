import { constants } from "node:fs";
import { open, readFile, statfs, type FileHandle } from "node:fs/promises";
import os from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { PACK_BYTES, PackError } from "../../../apps/knowledge-base/src/prepared-vector-pack.js";

// Linux O_PATH lets us inspect a FIFO/device/symlink without opening it for I/O.
const PIN = 0o10000000 | constants.O_NOFOLLOW;
const fd = (file: FileHandle) => `/proc/self/fd/${file.fd}`;

function unsafe(): never {
  throw new PackError("refused", "dense-pack-unsafe");
}

function within(parent: string, path: string): boolean {
  const rel = relative(parent, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}

async function mount(file: FileHandle) {
  const info = await readFile(`/proc/self/fdinfo/${file.fd}`, "utf8");
  return /^mnt_id:\s*([0-9]+)$/mu.exec(info)?.[1] ?? unsafe();
}

async function pin(parent: FileHandle, name: string, directory: boolean) {
  try {
    return await open(`${fd(parent)}/${name}`, PIN | (directory ? constants.O_DIRECTORY : 0));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return undefined;
    return unsafe();
  }
}

function stamp(info: Awaited<ReturnType<typeof fileStat>>) {
  return [
    info.dev,
    info.ino,
    info.uid,
    info.mode,
    info.nlink,
    info.size,
    info.ctimeNs,
    info.mtimeNs,
  ].join(":");
}
const fileStat = (file: FileHandle) => file.stat({ bigint: true });

async function observe(
  projectRoot: string,
  worktreeId: string,
  signal: AbortSignal,
  read: boolean
) {
  const uid = process.geteuid?.();
  if (
    process.platform !== "linux" ||
    !constants.O_NOFOLLOW ||
    !constants.O_DIRECTORY ||
    uid === undefined ||
    !/^[a-f0-9]{64}$/u.test(worktreeId) ||
    worktreeId.length !== 64 ||
    (await statfs("/proc/self/fd", { bigint: true })).type !== 0x9fa0n
  )
    return unsafe();
  // Use the account database, not HOME or a model/tool-supplied path.
  const home = os.userInfo().homedir;
  const dir = join(home, ".penny", "kb-dense");
  if (
    !isAbsolute(home) ||
    resolve(home) !== home ||
    home === "/" ||
    within(projectRoot, dir) ||
    within(dir, projectRoot)
  )
    return unsafe();
  const ancestry = home.slice(1).split("/");
  if (ancestry.length > 64 || Buffer.byteLength(home) > 4096) return unsafe();
  const dirs = [...ancestry, ".penny", "kb-dense"];
  let parent = await open("/", PIN | constants.O_DIRECTORY);
  try {
    let homeMount: string | undefined;
    const lineage: string[] = [];
    for (const [i, part] of dirs.entries()) {
      signal.throwIfAborted();
      const next = await pin(parent, part, true);
      if (!next) return i >= ancestry.length ? undefined : unsafe();
      const prior = parent;
      parent = next;
      await prior.close();
      const info = await fileStat(parent);
      const inHome = i >= ancestry.length - 1;
      // A root-owned sticky ancestor (e.g. /tmp for fixtures) cannot rename an
      // owned child. All other writable-by-others ancestors are refused.
      const sticky = !inHome && info.uid === 0n && (info.mode & 0o1000n) !== 0n;
      if (
        (info.uid !== BigInt(uid) && (inHome || info.uid !== 0n)) ||
        ((info.mode & 0o022n) !== 0n && !sticky) ||
        (i === dirs.length - 1 && (info.mode & 0o7777n) !== 0o700n)
      )
        return unsafe();
      if (inHome) {
        const current = await mount(parent);
        homeMount ??= current;
        if (current !== homeMount) return unsafe();
      }
      lineage.push(`${info.dev}:${info.ino}:${info.uid}:${info.mode}`);
    }
    const entry = await pin(parent, `${worktreeId}.json`, false);
    if (!entry) return undefined;
    try {
      const info = await fileStat(entry);
      if (
        !info.isFile() ||
        info.nlink !== 1n ||
        info.uid !== BigInt(uid) ||
        (info.mode & 0o7177n) !== 0n ||
        (info.mode & 0o400n) === 0n ||
        (await mount(entry)) !== homeMount
      )
        return unsafe();
      const signature = [...lineage, stamp(info)].join("/");
      if (!read) return { signature };
      if (info.size <= 0n || info.size > BigInt(PACK_BYTES))
        throw new PackError("incomplete", "dense-pack-byte-bound");
      signal.throwIfAborted();
      // This is the only followed procfs link: our pinned, verified regular file.
      const file = await open(fd(entry), constants.O_RDONLY | constants.O_NONBLOCK);
      try {
        const bytes = Buffer.alloc(Number(info.size));
        let offset = 0;
        while (offset < bytes.length) {
          signal.throwIfAborted();
          const { bytesRead } = await file.read(
            bytes,
            offset,
            Math.min(1024 * 1024, bytes.length - offset),
            offset
          );
          if (!bytesRead) break;
          offset += bytesRead;
        }
        if (offset !== bytes.length || stamp(await fileStat(file)) !== stamp(info))
          throw new PackError("stale", "dense-pack-changed");
        return { bytes, signature };
      } finally {
        await file.close();
      }
    } finally {
      await entry.close();
    }
  } finally {
    await parent.close();
  }
}

export async function readInstalledPack(
  projectRoot: string,
  worktreeId: string,
  signal: AbortSignal
) {
  const observed = await observe(projectRoot, worktreeId, signal, true);
  if (!observed?.bytes) return undefined;
  const { bytes, signature } = observed;
  return {
    bytes,
    async stillCurrent(dispatchSignal: AbortSignal) {
      return (
        (await observe(projectRoot, worktreeId, dispatchSignal, false))?.signature === signature
      );
    },
  };
}
