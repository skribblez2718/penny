import { randomUUID } from "node:crypto";
import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  writeFileSync,
  readSync,
  unlinkSync,
  rmdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Type, type Static } from "typebox";
import { ownerData, ProfileOwnerError } from "./owner-state.js";
import { runWithOwnedPageOutput } from "./page-operations.js";

const Budget = Type.Integer({ minimum: 1, maximum: 2147483647 });
export const OwnerOutputPolicySchema = Type.Object(
  { maxFileBytes: Budget, maxRetainedBytes: Budget, chunkBytes: Budget },
  { additionalProperties: false }
);
export type OwnerOutputPolicy = Static<typeof OwnerOutputPolicySchema>;
interface Output {
  readonly id: string;
  readonly owner: object;
  readonly actionId: string;
  readonly directory: string;
  readonly path: string;
  readonly bytes: number;
  readonly device: number;
  readonly inode: number;
}
/** Only files created by this object are ever read/deleted. No path-based worker file service. */
export class OwnerOutputCustody {
  private readonly files = new Map<string, Output>();
  private readonly revoked = new WeakSet<object>();
  private readonly directories = new Map<
    string,
    { owner: object; device: number; inode: number }
  >();
  private bytes = 0;
  constructor(private readonly policy: OwnerOutputPolicy) {
    if (
      !ownerData(OwnerOutputPolicySchema, policy) ||
      policy.maxFileBytes > policy.maxRetainedBytes ||
      policy.chunkBytes > policy.maxFileBytes
    )
      throw new ProfileOwnerError("BROWSER_OUTPUT_POLICY_INVALID");
  }
  run<T>(owner: object, actionId: string, operation: () => T): T {
    return runWithOwnedPageOutput((data, filename) => {
      try {
        if (this.revoked.has(owner)) throw new ProfileOwnerError("BROWSER_OUTPUT_REVOKED");
        if (
          data.byteLength > this.policy.maxFileBytes ||
          this.bytes + data.byteLength > this.policy.maxRetainedBytes
        )
          throw new ProfileOwnerError("BROWSER_OUTPUT_BUDGET_EXCEEDED");
        const directory = mkdtempSync(join(tmpdir(), "penny-browser-output-"));
        const directoryStat = lstatSync(directory);
        this.directories.set(directory, {
          owner,
          device: directoryStat.dev,
          inode: directoryStat.ino,
        });
        const path = join(directory, filename);
        const id = randomUUID();
        // Record custody before writing so a failed write/response cannot orphan our file.
        const fd = openSync(
          path,
          constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW,
          0o600
        );
        try {
          const stat = fstatSync(fd);
          const output: Output = {
            id,
            owner,
            actionId,
            directory,
            path,
            bytes: data.byteLength,
            device: stat.dev,
            inode: stat.ino,
          };
          this.files.set(id, output);
          this.bytes += output.bytes;
          writeFileSync(fd, data);
        } finally {
          closeSync(fd);
        }
        return path;
      } catch (error) {
        throw error instanceof ProfileOwnerError
          ? error
          : new ProfileOwnerError("BROWSER_OUTPUT_UNCONFIRMED");
      }
    }, operation);
  }
  descriptors(owner: object, actionId: string): readonly { id: string; bytes: number }[] {
    return [...this.files.values()]
      .filter((file) => file.owner === owner && file.actionId === actionId)
      .map((file) => ({ id: file.id, bytes: file.bytes }));
  }
  private owned(owner: object, id: string): Output {
    const file = this.files.get(id);
    if (file === undefined || file.owner !== owner || this.revoked.has(owner))
      throw new ProfileOwnerError("BROWSER_OUTPUT_DENIED");
    return file;
  }
  read(
    owner: object,
    id: string,
    offset: number,
    length: number
  ): { data: string; nextOffset: number; complete: boolean } {
    const file = this.owned(owner, id);
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > file.bytes ||
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > this.policy.chunkBytes
    )
      throw new ProfileOwnerError("BROWSER_OUTPUT_RANGE_INVALID");
    const fd = openSync(file.path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = fstatSync(fd);
      if (
        !stat.isFile() ||
        stat.dev !== file.device ||
        stat.ino !== file.inode ||
        stat.size !== file.bytes ||
        stat.nlink !== 1 ||
        (stat.mode & 0o777) !== 0o600
      )
        throw new ProfileOwnerError("BROWSER_OUTPUT_CUSTODY_CHANGED");
      const data = Buffer.alloc(Math.min(length, file.bytes - offset));
      const count = readSync(fd, data, 0, data.length, offset);
      if (count !== data.length) throw new ProfileOwnerError("BROWSER_OUTPUT_CUSTODY_CHANGED");
      return {
        data: data.toString("base64"),
        nextOffset: offset + count,
        complete: offset + count === file.bytes,
      };
    } finally {
      closeSync(fd);
    }
  }
  /** Authenticated local delivery of this exact derived output only. Custody/retention
   * stays with the host, so caller SIGKILL/disconnect also cleans delivered temp files. */
  delivery(owner: object, id: string): { filePath: string; bytes: number } {
    const file = this.owned(owner, id);
    this.read(owner, id, 0, Math.min(this.policy.chunkBytes, file.bytes));
    return { filePath: file.path, bytes: file.bytes };
  }
  release(owner: object, id: string): void {
    this.remove(this.owned(owner, id));
  }
  private remove(file: Output): void {
    // Validate exact identity before unlink; no recursive deletion of unrelated artifacts.
    const fd = openSync(file.path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.dev !== file.device || stat.ino !== file.inode || stat.nlink !== 1)
        throw new ProfileOwnerError("BROWSER_OUTPUT_CUSTODY_CHANGED");
    } finally {
      closeSync(fd);
    }
    unlinkSync(file.path);
    this.files.delete(file.id);
    this.bytes -= file.bytes;
    this.removeDirectory(file.directory);
  }
  private removeDirectory(directory: string): void {
    const identity = this.directories.get(directory);
    const stat = lstatSync(directory);
    if (
      identity === undefined ||
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      stat.dev !== identity.device ||
      stat.ino !== identity.inode ||
      (stat.mode & 0o777) !== 0o700
    )
      throw new ProfileOwnerError("BROWSER_OUTPUT_CUSTODY_CHANGED");
    rmdirSync(directory);
    this.directories.delete(directory);
  }
  retire(owner: object): boolean {
    this.revoked.add(owner);
    let confirmed = true;
    for (const file of this.files.values())
      if (file.owner === owner) {
        try {
          this.remove(file);
        } catch {
          confirmed = false;
        }
      }
    for (const [directory, identity] of this.directories)
      if (
        identity.owner === owner &&
        ![...this.files.values()].some((file) => file.directory === directory)
      ) {
        try {
          this.removeDirectory(directory);
        } catch {
          confirmed = false;
        }
      }
    return confirmed;
  }
}
