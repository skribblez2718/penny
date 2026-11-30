import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, normalize } from "node:path";
import { decodeSemanticJson } from "./semantics-schema.js";

export function requireOwnerDirectory(directory: string): void {
  if (
    !isAbsolute(directory) ||
    realpathSync(directory) !== directory ||
    typeof process.geteuid !== "function" ||
    !constants.O_NOFOLLOW
  )
    throw new Error("A canonical owner directory is required");
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== process.geteuid() || (stat.mode & 0o7777) !== 0o700)
    throw new Error("An owner-only (0700) directory is required");
}

function ownerParent(path: string): string {
  if (!isAbsolute(path) || normalize(path) !== path || path.endsWith("/"))
    throw new Error("A canonical owner file path is required");
  const parent = dirname(path);
  requireOwnerDirectory(parent);
  return parent;
}

/** The only path selectors are explicit owner command arguments. Document keys in JSON are
 * never filesystem paths. Trust the ancestry of the owner directory, as the run store does. */
export function readPilotJson(path: string, limit: number): unknown {
  ownerParent(path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.uid !== process.geteuid?.() ||
      (stat.mode & 0o7777) !== 0o600 ||
      stat.size < 1 ||
      stat.size > limit
    )
      throw new Error("A bounded owner-only (0600) input file is required");
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length; ) {
      const read = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (read === 0) throw new Error("Owner input changed while reading");
      offset += read;
    }
    const end = fstatSync(fd);
    if (
      readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0 ||
      stat.ctimeMs !== end.ctimeMs ||
      stat.size !== end.size
    )
      throw new Error("Owner input changed while reading");
    return decodeSemanticJson(bytes);
  } finally {
    closeSync(fd);
  }
}

/** Publish a complete file to the named private destination, never overwrite an existing name. */
export function writeNewPilotFile(path: string, content: string, limit: number): void {
  const parent = ownerParent(path);
  if (Buffer.byteLength(content) > limit) throw new Error("Pilot output exceeds the byte limit");
  const temp = join(parent, `.pilot-${randomUUID()}`);
  const fd = openSync(
    temp,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o600
  );
  try {
    try {
      fchmodSync(fd, 0o600);
      writeFileSync(fd, content, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    linkSync(temp, path);
  } finally {
    unlinkSync(temp);
  }
}
