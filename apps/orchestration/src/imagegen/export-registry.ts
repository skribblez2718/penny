import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fsyncSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import path from "node:path";

import { canonicalJson, sha256 } from "../canonical-json.js";
import {
  ImagegenExportReceiptV1Schema,
  ImagegenExportRequestV1Schema,
  type ImagegenExportReceiptV1,
} from "../skill-contracts/imagegen.js";
import { assertOpaqueId, validateSkillSchema } from "../skill-contracts/common.js";
import type { ImagegenExportDestinationV1, ImagegenExportRegistry } from "./types.js";

export type ImagegenBoundExportInputV1 = Parameters<
  NonNullable<ImagegenExportRegistry["exportOperation"]>
>[0];

/** Raised only by the read-only preparation boundary, never by a publication write. */
export class ImagegenExportPrePublicationError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "imagegen export refused before publication", {
      cause,
    });
    this.name = "ImagegenExportPrePublicationError";
  }
}

export type ImagegenExportFaultPointV1 =
  | "after_intent"
  | "after_file"
  | "before_commit"
  | "after_commit"
  | "before_evidence";

interface StoredDestinationV1 extends ImagegenExportDestinationV1 {
  readonly root: string;
  readonly root_dev: bigint | number;
  readonly root_ino: bigint | number;
}

function safeLeaf(value: string, label: string): void {
  if (
    value === "." ||
    value === ".." ||
    value.includes("..") ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u.test(value)
  )
    throw new Error(`${label} must be a bounded safe leaf name`);
}

function assertDirectory(candidate: string, label: string) {
  const stat = lstatSync(candidate);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`${label} must be a non-symlink directory`);
  }
  if (typeof process.geteuid === "function" && stat.uid !== process.geteuid()) {
    throw new Error(`${label} has the wrong owner`);
  }
  if ((stat.mode & 0o022) !== 0) throw new Error(`${label} must not be group/world writable`);
  return stat;
}

function assertRootIdentity(destination: StoredDestinationV1): void {
  const stat = assertDirectory(destination.root, "registered imagegen export root");
  if (stat.dev !== destination.root_dev || stat.ino !== destination.root_ino) {
    throw new Error("registered imagegen export root changed after admission");
  }
}

function syncDirectory(directory: string): void {
  const descriptor = openSync(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  );
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function absent(candidate: string): boolean {
  return lstatSync(candidate, { throwIfNoEntry: false }) === undefined;
}

/** Never follows an existing entry, and bounds the read by the exact expected byte count. */
function verifyFile(candidate: string, expected: Uint8Array): void {
  const descriptor = openSync(
    candidate,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  );
  try {
    const stat = fstatSync(descriptor);
    if (
      !stat.isFile() ||
      stat.size !== expected.byteLength ||
      stat.nlink !== 1 ||
      (stat.mode & 0o077) !== 0 ||
      (typeof process.geteuid === "function" && stat.uid !== process.geteuid())
    )
      throw new Error("imagegen export entry is not an exact private regular file");
    if (!readFileSync(descriptor).equals(Buffer.from(expected))) {
      throw new Error("imagegen export entry conflicts with exact expected bytes");
    }
  } finally {
    closeSync(descriptor);
  }
}

function publishFile(directory: string, filename: string, bytes: Uint8Array): void {
  const target = path.join(directory, filename);
  const temporary = path.join(directory, `.pending-${filename}`);
  // A killed write can leave only this uncommitted, private staging entry. It is never
  // a published filename; do not follow it or recursively delete an unexpected object.
  if (!absent(temporary)) {
    const stat = lstatSync(temporary);
    const targetStat = lstatSync(target, { throwIfNoEntry: false });
    const linked =
      targetStat !== undefined && targetStat.dev === stat.dev && targetStat.ino === stat.ino;
    if (
      !stat.isFile() ||
      stat.nlink !== (linked ? 2 : 1) ||
      (stat.mode & 0o077) !== 0 ||
      (typeof process.geteuid === "function" && stat.uid !== process.geteuid())
    ) {
      throw new Error("imagegen export staging entry is unsafe");
    }
    unlinkSync(temporary);
  }
  if (!absent(target)) {
    verifyFile(target, bytes);
    return;
  }
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      temporary,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600
    );
    let offset = 0;
    while (offset < bytes.byteLength) {
      const written = writeSync(descriptor, bytes, offset, bytes.byteLength - offset);
      if (written === 0) throw new Error("imagegen export write made no progress");
      offset += written;
    }
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    linkSync(temporary, target);
    unlinkSync(temporary);
    verifyFile(target, bytes);
    syncDirectory(directory);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    rmSync(temporary, { force: true });
  }
}

/**
 * Host-registered authority. The commit is an exclusive relative directory symlink,
 * not a rename that could replace an existing empty directory. Payloads live in a
 * private backing directory; only after exact readback and durable receipt publication
 * does the final name appear. Registry verification never follows the final symlink:
 * it checks its exact link text and separately verifies the no-follow backing files.
 * Ordinary filesystem consumers see the complete file set through the final name.
 */
export class StaticImagegenExportRegistry implements ImagegenExportRegistry {
  private readonly destinations = new Map<string, StoredDestinationV1>();

  constructor(
    destinations: readonly {
      readonly destination_id: string;
      readonly root: string;
      readonly max_files: number;
      readonly max_bytes: number;
    }[],
    private readonly options: {
      readonly fault?: (point: ImagegenExportFaultPointV1) => void;
    } = {}
  ) {
    for (const destination of destinations) {
      assertOpaqueId(destination.destination_id, "imagegen export destination ID");
      if (this.destinations.has(destination.destination_id)) {
        throw new Error(`duplicate imagegen export destination '${destination.destination_id}'`);
      }
      if (
        !Number.isSafeInteger(destination.max_files) ||
        destination.max_files < 2 ||
        destination.max_files > 128 ||
        !Number.isSafeInteger(destination.max_bytes) ||
        destination.max_bytes < 1
      )
        throw new Error("imagegen export destination limits are invalid");
      // Validate the supplied entry before canonicalization, rather than accepting a root symlink.
      assertDirectory(destination.root, "imagegen export root");
      const root = realpathSync(destination.root);
      const stat = assertDirectory(root, "imagegen export root");
      this.destinations.set(destination.destination_id, {
        destination_id: destination.destination_id,
        root,
        max_files: destination.max_files,
        max_bytes: destination.max_bytes,
        root_dev: stat.dev,
        root_ino: stat.ino,
      });
    }
  }

  resolve(
    intentValue: Parameters<ImagegenExportRegistry["resolve"]>[0]
  ): ImagegenExportDestinationV1 {
    const intent = validateSkillSchema(
      ImagegenExportRequestV1Schema,
      intentValue,
      "ImagegenExportRequestV1"
    );
    safeLeaf(intent.directory_name, "imagegen export directory_name");
    const destination = this.destinations.get(intent.destination_id);
    if (destination === undefined)
      throw new Error(`imagegen export destination '${intent.destination_id}' is not registered`);
    assertRootIdentity(destination);
    return {
      destination_id: destination.destination_id,
      max_files: destination.max_files,
      max_bytes: destination.max_bytes,
    };
  }

  /** Legacy direct calls remain non-adopting; restart adoption requires owner binding. */
  export(input: Parameters<ImagegenExportRegistry["export"]>[0]): ImagegenExportReceiptV1 {
    return this.exportOperation({
      ...input,
      publication: {
        operation_record_id: `direct-${randomUUID()}`,
        request_sha256: sha256(randomUUID()),
      },
    });
  }

  private prepareOperation(input: ImagegenBoundExportInputV1) {
    try {
      assertOpaqueId(input.publication.operation_record_id, "imagegen export operation record ID");
      if (!/^[a-f0-9]{64}$/u.test(input.publication.request_sha256))
        throw new Error("imagegen export request digest is invalid");
      const intent = validateSkillSchema(
        ImagegenExportRequestV1Schema,
        input.intent,
        "ImagegenExportRequestV1"
      );
      this.resolve(intent);
      const destination = this.destinations.get(intent.destination_id);
      if (destination === undefined)
        throw new Error("registered imagegen export destination vanished");
      safeLeaf(input.selected_filename, "imagegen selected export filename");
      if (input.files.length < 2 || input.files.length > destination.max_files)
        throw new Error("imagegen export file count exceeds the destination policy");
      const names = input.files.map((file) => file.filename);
      for (const name of names) safeLeaf(name, "imagegen export filename");
      if (new Set(names).size !== names.length) throw new Error("imagegen export filenames repeat");
      if (!names.includes(input.selected_filename))
        throw new Error("imagegen selected export filename is not in the complete file set");
      let declaredBytes = 0;
      for (const file of input.files) {
        declaredBytes += file.source_ref.byte_length;
        if (
          !Number.isSafeInteger(file.source_ref.byte_length) ||
          file.source_ref.byte_length < 0 ||
          !Number.isSafeInteger(declaredBytes) ||
          declaredBytes > destination.max_bytes
        ) {
          throw new Error("imagegen export bytes exceed the destination policy");
        }
      }
      const payloads = input.files.map((file) => {
        const bytes = Buffer.from(input.readArtifact(file.source_ref));
        if (
          bytes.byteLength !== file.source_ref.byte_length ||
          sha256(bytes) !== file.source_ref.content_digest
        )
          throw new Error("imagegen export source failed exact artifact verification");
        return { file, bytes };
      });
      const plan = canonicalJson({
        schema_version: 1,
        publication: input.publication,
        intent,
        files: input.files,
        selected_filename: input.selected_filename,
      });
      const backingLeaf = `.imagegen-export-${sha256(canonicalJson(input.publication))}`;
      const backing = path.join(destination.root, backingLeaf);
      const filesDirectory = path.join(backing, "files");
      const target = path.join(destination.root, intent.directory_name);
      const linkText = `${backingLeaf}/files`;
      const targetPresent = !absent(target);
      if (input.require_existing === true && !targetPresent)
        throw new Error("imagegen export published target is absent");
      if (targetPresent) {
        const stat = lstatSync(target);
        if (!stat.isSymbolicLink() || readlinkSync(target) !== linkText)
          throw new Error("imagegen export target already exists and conflicts");
        // A matching pointer is not proof: the original plan, receipt and every byte must match.
        if (absent(backing)) throw new Error("imagegen export published backing is absent");
      }
      assertRootIdentity(destination);
      return {
        intent,
        destination,
        payloads,
        names,
        plan,
        backing,
        filesDirectory,
        target,
        linkText,
        targetPresent,
      };
    } catch (error) {
      throw new ImagegenExportPrePublicationError(error);
    }
  }

  exportOperation(input: ImagegenBoundExportInputV1): ImagegenExportReceiptV1 {
    const {
      intent,
      destination,
      payloads,
      names,
      plan,
      backing,
      filesDirectory,
      target,
      linkText,
      targetPresent,
    } = this.prepareOperation(input);
    if (absent(backing)) mkdirSync(backing, { mode: 0o700 });
    const backingStat = assertDirectory(backing, "imagegen export backing directory");
    const checkIdentity = () => {
      assertRootIdentity(destination);
      const current = assertDirectory(backing, "imagegen export backing directory");
      if (current.dev !== backingStat.dev || current.ino !== backingStat.ino)
        throw new Error("imagegen export backing directory changed");
    };
    if (targetPresent) verifyFile(path.join(backing, "intent.json"), Buffer.from(plan));
    else publishFile(backing, "intent.json", Buffer.from(plan));
    this.options.fault?.("after_intent");
    if (!targetPresent && absent(filesDirectory)) mkdirSync(filesDirectory, { mode: 0o700 });
    const filesStat = assertDirectory(filesDirectory, "imagegen export payload directory");
    const checkFilesIdentity = () => {
      checkIdentity();
      const current = assertDirectory(filesDirectory, "imagegen export payload directory");
      if (current.dev !== filesStat.dev || current.ino !== filesStat.ino)
        throw new Error("imagegen export payload directory changed");
    };
    for (const payload of payloads) {
      checkFilesIdentity();
      if (targetPresent)
        verifyFile(path.join(filesDirectory, payload.file.filename), payload.bytes);
      else publishFile(filesDirectory, payload.file.filename, payload.bytes);
      this.options.fault?.("after_file");
    }
    if (canonicalJson(readdirSync(filesDirectory).sort()) !== canonicalJson([...names].sort()))
      throw new Error("imagegen export payload directory has unexpected entries");
    const receiptPath = path.join(backing, "receipt.json");
    const receiptFiles = payloads.map(({ file, bytes }) => ({
      filename: file.filename,
      source_artifact_id: file.source_ref.artifact_id,
      byte_length: bytes.byteLength,
      sha256: sha256(bytes),
    }));
    let receipt: ImagegenExportReceiptV1;
    if (!absent(receiptPath)) {
      // Receipt is bounded by file count and schema, including the timestamp. Never read
      // a symlink or an unbounded filesystem value to recover a prior completion time.
      const fd = openSync(
        receiptPath,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
      let bytes: Buffer;
      try {
        const stat = fstatSync(fd);
        const maxReceiptBytes = Buffer.byteLength(canonicalJson(receiptFiles)) + 2048;
        if (!stat.isFile() || stat.size > maxReceiptBytes)
          throw new Error("imagegen export receipt is invalid");
        bytes = readFileSync(fd);
      } finally {
        closeSync(fd);
      }
      const parsed: unknown = JSON.parse(bytes.toString("utf8"));
      receipt = validateSkillSchema(
        ImagegenExportReceiptV1Schema,
        parsed,
        "ImagegenExportReceiptV1"
      );
      if (canonicalJson(receipt) !== bytes.toString("utf8"))
        throw new Error("imagegen export receipt is not canonical");
    } else {
      if (targetPresent) throw new Error("imagegen export published receipt is absent");
      receipt = validateSkillSchema(
        ImagegenExportReceiptV1Schema,
        {
          schema_id: "penny.image-export-receipt.v1",
          schema_version: 1,
          destination_id: intent.destination_id,
          directory_name: intent.directory_name,
          files: receiptFiles,
          selected_filename: input.selected_filename,
          completed_at: new Date().toISOString(),
        },
        "ImagegenExportReceiptV1"
      );
    }
    if (
      receipt.destination_id !== intent.destination_id ||
      receipt.directory_name !== intent.directory_name ||
      receipt.selected_filename !== input.selected_filename ||
      canonicalJson(receipt.files) !== canonicalJson(receiptFiles)
    )
      throw new Error("imagegen export receipt conflicts with exact request");
    checkFilesIdentity();
    if (targetPresent) verifyFile(receiptPath, Buffer.from(canonicalJson(receipt)));
    else publishFile(backing, "receipt.json", Buffer.from(canonicalJson(receipt)));
    if (!targetPresent) {
      syncDirectory(filesDirectory);
      syncDirectory(backing);
      syncDirectory(destination.root);
      this.options.fault?.("before_commit");
      checkFilesIdentity();
      // symlink creation is exclusive even for an existing empty directory or dangling link.
      // No catch removes backing bytes: they are the exact restart evidence.
      symlinkSync(linkText, target, "dir");
      syncDirectory(destination.root);
      this.options.fault?.("after_commit");
    } else {
      // A process may have died between exclusive pointer creation and its parent fsync.
      // Adoption must make that exact existing commit durable before returning evidence.
      syncDirectory(filesDirectory);
      syncDirectory(backing);
      syncDirectory(destination.root);
    }
    this.options.fault?.("before_evidence");
    // Both fresh publication and adoption must observe the same root/backing cohort
    // and exact relative pointer immediately before returning evidence. This is not
    // a promise that another writer cannot change the name after this observation.
    // Keep failures outside preparation: publication may already have taken effect.
    checkFilesIdentity();
    const finalStat = lstatSync(target, { throwIfNoEntry: false });
    if (finalStat === undefined || !finalStat.isSymbolicLink() || readlinkSync(target) !== linkText)
      throw new Error("imagegen export published target disappeared or conflicts");
    return receipt;
  }
}

export function imagegenExportReceiptSha256(receipt: ImagegenExportReceiptV1): string {
  return sha256(canonicalJson(receipt));
}
