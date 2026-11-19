import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, mkdtemp, open, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { captureCorpus } from "../src/corpus.js";
import { decodeCorpusUtf8, errno, pinRoot, rootPath } from "../src/corpus-fs.js";

export const MAX_TEXT = 4 * 1024 * 1024;
export const MAX_PACKET = 32 * 1024 * 1024;

export class TrialError extends Error {}

export function insist(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TrialError(message);
}

export const sha = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");

export function markdownPath(path: string): boolean {
  return (
    path.length <= 1024 &&
    /^(?:docs\/(?:agents|penny)\/)(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.md$/.test(path) &&
    !/\.(?:bak|backup)\.md$/i.test(path) &&
    !path.split("/").some((part) => part.startsWith("."))
  );
}

export type Sources = Map<string, string>;

export function manifest(files: Sources) {
  return [...files.keys()].sort().map((path) => {
    const text = files.get(path);
    insist(text !== undefined, "Source inventory changed");
    return { path, digest: sha(text), bytes: Buffer.byteLength(text) };
  });
}

export const fingerprint = (files: Sources): string => sha(JSON.stringify(manifest(files)));

// Linux UAPI (also used by corpus-fs): pin without opening devices or FIFOs for I/O.
const O_PATH = 0o10000000;

// Input is an explicit operator-selected regular file, not a model-provided path.
export async function readLocal(input: string, maxBytes = MAX_TEXT): Promise<string> {
  const path = rootPath(input);
  const parent = await pinRoot(dirname(path));
  try {
    const entry = await open(
      `/proc/self/fd/${parent.fd}/${basename(path)}`,
      O_PATH | constants.O_NOFOLLOW
    );
    try {
      const before = await entry.stat({ bigint: true });
      insist(
        before.isFile() && before.nlink === 1n && before.size <= BigInt(maxBytes),
        "Input must be bounded, regular and unlinked from other names"
      );
      const file = await open(
        `/proc/self/fd/${entry.fd}`,
        constants.O_RDONLY | constants.O_NONBLOCK
      );
      try {
        const bytes = Buffer.alloc(Number(before.size));
        let offset = 0;
        while (offset < bytes.length) {
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
          insist(bytesRead > 0, "Input changed while reading");
          offset += bytesRead;
        }
        const after = await file.stat({ bigint: true });
        insist(
          before.ctimeNs === after.ctimeNs && before.size === after.size && after.nlink === 1n,
          "Input changed while reading"
        );
        return decodeCorpusUtf8(bytes);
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

export async function jsonInput(path: string): Promise<unknown> {
  const text = await readLocal(path, MAX_PACKET);
  try {
    return JSON.parse(text);
  } catch {
    throw new TrialError("Expected a valid JSON packet");
  }
}

export async function snapshot(root: string): Promise<Sources> {
  const path = rootPath(root);
  const bootstrap = await readLocal(join(path, "AGENTS.md"));
  const capture = await captureCorpus(path);
  insist(
    bootstrap === (await readLocal(join(path, "AGENTS.md"))),
    "Bootstrap changed during capture"
  );
  const files = new Map([["AGENTS.md", bootstrap]]);
  for (const doc of capture.documents) {
    insist(markdownPath(doc.path), "Trial cannot represent an admitted Markdown path");
    insist(sha(doc.text) === doc.digest, "Trial cannot reproduce admitted source bytes");
    files.set(doc.path, doc.text);
  }
  return files;
}

function within(parent: string, child: string): boolean {
  const suffix = relative(parent, child);
  return suffix === "" || (suffix !== ".." && !suffix.startsWith("../"));
}

// No existing directory is a write target. No checkout is initialized, edited,
// launched or deleted here. The completion receipt is written last.
export async function materialize(
  parentInput: string,
  protectedRoots: string[],
  files: Sources,
  receipt: unknown,
  verify?: (directory: string) => Promise<void>
): Promise<string> {
  const parent = rootPath(parentInput);
  insist(
    parent !== "/" && protectedRoots.every((root) => !within(rootPath(root), parent)),
    "Output parent must be outside the protected checkouts"
  );
  const handle = await pinRoot(parent);
  try {
    const info = await handle.stat();
    insist(
      info.uid === process.getuid?.() && (info.mode & 0o022) === 0,
      "Use an operator-owned output parent that other users cannot write"
    );
    for (let dir = parent; dir !== "/"; dir = dirname(dir)) {
      const git = await lstat(join(dir, ".git")).catch((error: unknown) => {
        if (errno(error) !== "ENOENT") throw error;
        return undefined;
      });
      insist(!git, "Output inside a Git checkout is not allowed");
    }
    for (const path of files.keys()) {
      insist(
        path.split("/").every((p) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(p)) &&
          path !== "receipt.json",
        "Unsafe fixture output name"
      );
    }
    const directory = await mkdtemp(`/proc/self/fd/${handle.fd}/penny-routing-`);
    for (const [path, text] of files) {
      const target = join(directory, path);
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await writeFile(target, text, { flag: "wx", mode: 0o600 });
    }
    const publishedPath = join(parent, basename(directory));
    await verify?.(publishedPath);
    const pending = join(directory, ".receipt.tmp");
    await writeFile(pending, `${JSON.stringify(receipt, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    await rename(pending, join(directory, "receipt.json"));
    return publishedPath;
  } finally {
    await handle.close();
  }
}
