import {
  chmodSync,
  existsSync,
  lstatSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import {
  HostOperationSimulatedCrashError,
  type HostOperationFaultPointV1,
} from "../dist/host-operations/owner.js";
import { FileHostOperationResultCache } from "../dist/host-operations/result-cache.js";
import {
  ImagegenExportPrePublicationError,
  StaticImagegenExportRegistry,
  type ImagegenExportFaultPointV1,
} from "../dist/imagegen/export-registry.js";
import type { ImagegenExportRegistry } from "../dist/imagegen/types.js";
import { validateSkillSchema } from "../dist/skill-contracts/common.js";
import { ImagegenExportReceiptV1Schema } from "../dist/skill-contracts/imagegen.js";
import {
  boundExportInput,
  createExportFixtureRoot,
  openExportFixture,
  prepareExportRun,
} from "./helpers/imagegen-export-fixture.js";
import { requireValue } from "./helpers/narrowing.js";

const roots: string[] = [];
function root() {
  const value = createExportFixtureRoot();
  roots.push(value);
  return value;
}
afterEach(() => {
  for (const value of roots.splice(0)) rmSync(value, { recursive: true, force: true });
});

function publishedSnapshot(directory: string) {
  expect(lstatSync(directory).isSymbolicLink()).toBe(true);
  return {
    pointer: readlinkSync(directory),
    files: readdirSync(directory)
      .sort()
      .map((filename) => ({
        filename,
        inode: lstatSync(path.join(directory, filename)).ino,
        bytes: readFileSync(path.join(directory, filename)),
      })),
  };
}

function expectPublished(directory: string, payloads: readonly Buffer[]) {
  const names = ["candidate-0.png", "selected.png", "manifest.json"];
  expect(readdirSync(directory).sort()).toEqual([...names].sort());
  for (const [index, name] of names.entries())
    expect(readFileSync(path.join(directory, name))).toEqual(payloads[index]);
}

const ownerPoints: readonly HostOperationFaultPointV1[] = [
  "before_submit",
  "after_submit_before_remote_checkpoint",
  "after_remote_checkpoint",
  "after_fetch",
  "after_raw_plan",
  "after_raw_artifacts",
  "after_persist",
  "after_receipt",
  "before_consume",
];
const exportPoints: readonly ImagegenExportFaultPointV1[] = [
  "after_intent",
  "after_file",
  "before_commit",
  "after_commit",
  "before_evidence",
];

describe.each([false, true])("imagegen complete-set export (owner cache: %s)", (cache) => {
  it.each(ownerPoints)(
    "preserves owner crash at %s and reopens exact durable evidence",
    async (point) => {
      const directory = root();
      const first = await openExportFixture(directory, {
        cache,
        ownerFault(candidate) {
          if (candidate === point) throw new HostOperationSimulatedCrashError(candidate);
        },
      });
      const { directive, payloads } = prepareExportRun(first, "owner-crash");
      const target = path.join(directory, "exports", "output");
      try {
        await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
          HostOperationSimulatedCrashError
        );
        if (point === "after_receipt" || point === "before_consume") {
          expect(first.record(directive).disposition).toMatchObject({ outcome: "completed" });
        } else expect(first.record(directive).disposition).toBeNull();
      } finally {
        first.close();
      }
      const before = existsSync(target) ? publishedSnapshot(target) : null;
      const second = await openExportFixture(directory, { cache });
      try {
        await expect(second.owner.dispatch(second.engine, directive)).resolves.toMatchObject({
          action: "await_user",
        });
        const record = second.record(directive);
        if (point === "after_submit_before_remote_checkpoint") {
          // Generic owner's guarded-but-uncheckpointed window is intentionally uncertain.
          // No filesystem publication started; do not bypass its quarantine semantics.
          expect(record.disposition).toMatchObject({
            outcome: "remote_unknown",
            lease_disposition: "quarantined",
          });
          expect(existsSync(target)).toBe(false);
        } else {
          expect(record).toMatchObject({
            lifecycle: "consumed",
            disposition: { outcome: "completed", remote_disposition: "proven_terminal" },
          });
          expectPublished(target, payloads);
          if (before !== null) expect(publishedSnapshot(target)).toEqual(before);
          const receiptRef = requireValue(record.operation_result_ref, "export receipt artifact");
          const receiptBytes = second.artifacts.readById(receiptRef.artifact_id);
          const raw: unknown = JSON.parse(receiptBytes.toString("utf8"));
          const receipt = validateSkillSchema(ImagegenExportReceiptV1Schema, raw, "export receipt");
          expect(receipt.files.map((file) => file.sha256)).toEqual(
            payloads.map((bytes) => sha256(bytes))
          );
          expect(record.fetched?.content_sha256).toBe(sha256(receiptBytes));
          const final = publishedSnapshot(target);
          await second.owner.dispatch(second.engine, directive);
          expect(publishedSnapshot(target)).toEqual(final);
        }
      } finally {
        second.close();
      }
    }
  );

  it.each(exportPoints)(
    "recovers %s without exposing a partial final set or duplicating bytes",
    async (point) => {
      const directory = root();
      const first = await openExportFixture(directory, {
        cache,
        exportFault(candidate) {
          if (candidate === point)
            throw new HostOperationSimulatedCrashError("after_remote_checkpoint");
        },
      });
      const { directive, payloads } = prepareExportRun(first, "publication-crash");
      const target = path.join(directory, "exports", "output");
      try {
        await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
          HostOperationSimulatedCrashError
        );
        expect(first.record(directive)).toMatchObject({
          lifecycle: "submitted",
          disposition: null,
        });
        if (point === "after_commit" || point === "before_evidence")
          expectPublished(target, payloads);
        else expect(existsSync(target)).toBe(false);
      } finally {
        first.close();
      }
      const backing = requireValue(
        readdirSync(path.join(directory, "exports")).find((name) =>
          name.startsWith(".imagegen-export-")
        ),
        "backing directory"
      );
      const files = path.join(directory, "exports", backing, "files");
      const priorInodes = existsSync(files)
        ? readdirSync(files).map((name) => ({ name, ino: lstatSync(path.join(files, name)).ino }))
        : [];
      const second = await openExportFixture(directory, { cache });
      try {
        await second.owner.dispatch(second.engine, directive);
        expect(second.record(directive).disposition).toMatchObject({
          outcome: "completed",
          remote_disposition: "proven_terminal",
        });
        expectPublished(target, payloads);
        for (const prior of priorInodes)
          expect(lstatSync(path.join(target, prior.name)).ino).toBe(prior.ino);
        expect(
          readdirSync(path.join(directory, "exports")).filter((name) =>
            name.startsWith(".imagegen-export-")
          )
        ).toEqual([backing]);
      } finally {
        second.close();
      }
    }
  );
});

function backingSnapshot(backing: string) {
  return [
    "intent.json",
    "receipt.json",
    ...readdirSync(path.join(backing, "files")).map((name) => `files/${name}`),
  ]
    .sort()
    .map((name) => ({
      name,
      ino: lstatSync(path.join(backing, name)).ino,
      bytes: readFileSync(path.join(backing, name)),
    }));
}

const pointerChanges = ["missing", "other_link", "equivalent_link", "file", "directory"] as const;
function changePointer(target: string, change: (typeof pointerChanges)[number]): void {
  const original = readlinkSync(target);
  unlinkSync(target);
  if (change === "other_link") symlinkSync(".", target, "dir");
  else if (change === "equivalent_link") symlinkSync(`${original}/.`, target, "dir");
  else if (change === "file") writeFileSync(target, "replacement", { mode: 0o600 });
  else if (change === "directory") mkdirSync(target, { mode: 0o700 });
}

function pointerSnapshot(target: string) {
  const stat = lstatSync(target, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  return {
    ino: stat.ino,
    mode: stat.mode,
    link: stat.isSymbolicLink() ? readlinkSync(target) : null,
    bytes: stat.isFile() ? readFileSync(target) : null,
    names: stat.isDirectory() ? readdirSync(target) : null,
  };
}

describe.each([false, true])("imagegen export use-time evidence (adoption: %s)", (adopt) => {
  it.each(pointerChanges)(
    "rejects a %s final pointer after payload verification",
    async (change) => {
      const directory = root();
      const target = path.join(directory, "exports", "output");
      let armed = false;
      let changed = false;
      let replacement: ReturnType<typeof pointerSnapshot> = null;
      let observed: ReturnType<typeof backingSnapshot> | undefined;
      const fixture = await openExportFixture(directory, {
        exportFault(point) {
          if (armed && !changed && point === (adopt ? "after_file" : "after_commit")) {
            observed = backingSnapshot(
              path.resolve(path.dirname(target), readlinkSync(target), "..")
            );
            changePointer(target, change);
            changed = true;
            replacement = pointerSnapshot(target);
          }
        },
      });
      const prepared = prepareExportRun(fixture, "pointer-use-time");
      const input = boundExportInput(fixture, prepared);
      const backing = path.join(
        directory,
        "exports",
        `.imagegen-export-${sha256(canonicalJson(input.publication))}`
      );
      try {
        // The public interface is sufficient for bound publication; no local extension is needed.
        const registry: ImagegenExportRegistry = fixture.registry;
        const publish = requireValue(registry.exportOperation, "bound export method");
        if (adopt) publish.call(registry, input);
        const before = adopt ? backingSnapshot(backing) : null;
        armed = true;
        let failure: unknown;
        try {
          publish.call(registry, { ...input, require_existing: adopt });
        } catch (error) {
          failure = error;
        }
        expect(changed).toBe(true);
        expect(failure).toBeInstanceOf(Error);
        expect(failure).not.toBeInstanceOf(ImagegenExportPrePublicationError);
        expect(pointerSnapshot(target)).toEqual(replacement);
        const after = backingSnapshot(backing);
        expect(after).toEqual(requireValue(observed, "cohort before pointer change"));
        if (before !== null) expect(after).toEqual(before);
        for (const [index, file] of prepared.request.files.entries())
          expect(readFileSync(path.join(backing, "files", file.filename))).toEqual(
            prepared.payloads[index]
          );
      } finally {
        fixture.close();
      }
    }
  );

  it.each(["root", "backing", "payload"] as const)(
    "rejects changed %s identity at the final evidence boundary",
    async (kind) => {
      const directory = root();
      const exportRoot = path.join(directory, "exports");
      const target = path.join(exportRoot, "output");
      let armed = false;
      let observed: ReturnType<typeof backingSnapshot> | undefined;
      let preservedBacking: string | undefined;
      const fixture = await openExportFixture(directory, {
        exportFault(point) {
          if (!armed || point !== "before_evidence") return;
          const backing = path.resolve(exportRoot, readlinkSync(target), "..");
          observed = backingSnapshot(backing);
          const changedPath =
            kind === "root"
              ? exportRoot
              : kind === "backing"
                ? backing
                : path.join(backing, "files");
          const moved = `${changedPath}-preserved`;
          renameSync(changedPath, moved);
          mkdirSync(changedPath, { mode: 0o700 });
          if (kind === "root") preservedBacking = path.join(moved, path.basename(backing));
          else if (kind === "backing") preservedBacking = moved;
          else preservedBacking = backing;
        },
      });
      const prepared = prepareExportRun(fixture, "identity-use-time");
      const input = boundExportInput(fixture, prepared);
      try {
        if (adopt) fixture.registry.exportOperation(input);
        armed = true;
        let failure: unknown;
        try {
          fixture.registry.exportOperation({ ...input, require_existing: adopt });
        } catch (error) {
          failure = error;
        }
        expect(failure).toBeInstanceOf(Error);
        expect(failure).not.toBeInstanceOf(ImagegenExportPrePublicationError);
        const preserved = requireValue(preservedBacking, "original backing");
        const before = requireValue(observed, "original cohort snapshot");
        if (kind === "payload") {
          for (const entry of before) {
            const name = entry.name.replace(/^files\//u, "files-preserved/");
            expect(lstatSync(path.join(preserved, name)).ino).toBe(entry.ino);
            expect(readFileSync(path.join(preserved, name))).toEqual(entry.bytes);
          }
        } else expect(backingSnapshot(preserved)).toEqual(before);
      } finally {
        fixture.close();
      }
    }
  );
});

describe.each([false, true])("imagegen export pointer recovery (owner cache: %s)", (cache) => {
  it.each(["missing", "other_link"] as const)(
    "retains uncertainty when fresh publication ends with a %s pointer",
    async (change) => {
      const directory = root();
      const target = path.join(directory, "exports", "output");
      let backing: string | undefined;
      let before: ReturnType<typeof backingSnapshot> | undefined;
      let replacement: ReturnType<typeof pointerSnapshot> = null;
      const fixture = await openExportFixture(directory, {
        cache,
        exportFault(point) {
          if (point !== "after_commit") return;
          backing = path.resolve(path.dirname(target), readlinkSync(target), "..");
          before = backingSnapshot(backing);
          changePointer(target, change);
          replacement = pointerSnapshot(target);
        },
      });
      const { directive } = prepareExportRun(fixture, "fresh-pointer-race");
      try {
        await fixture.owner.dispatch(fixture.engine, directive);
        const record = fixture.record(directive);
        expect(record.disposition).toMatchObject({
          outcome: "remote_unknown",
          remote_disposition: "may_continue",
          lease_disposition: "quarantined",
        });
        expect(record.fetched).toBeNull();
        expect(record.operation_result_ref).toBeNull();
        expect(pointerSnapshot(target)).toEqual(replacement);
        expect(backingSnapshot(requireValue(backing, "published backing"))).toEqual(
          requireValue(before, "cohort before fresh pointer change")
        );
      } finally {
        fixture.close();
      }
    }
  );

  it.each(["after_commit", "after_fetch"] as const)(
    "refuses disappeared/replaced pointers during %s recovery",
    async (milestone) => {
      // Each mutation uses independent real stores, owner state, and optional durable cache.
      for (const change of ["missing", "other_link"] as const) {
        const directory = root();
        const target = path.join(directory, "exports", "output");
        const first = await openExportFixture(directory, {
          cache,
          exportFault(point) {
            if (milestone === "after_commit" && point === "after_commit")
              throw new HostOperationSimulatedCrashError("after_remote_checkpoint");
          },
          ownerFault(point) {
            if (milestone === "after_fetch" && point === "after_fetch")
              throw new HostOperationSimulatedCrashError(point);
          },
        });
        const { directive } = prepareExportRun(first, "pointer-recovery");
        let fetched: ReturnType<typeof first.record>["fetched"];
        try {
          await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
            HostOperationSimulatedCrashError
          );
          fetched = first.record(directive).fetched;
        } finally {
          first.close();
        }
        const backing = path.resolve(path.dirname(target), readlinkSync(target), "..");
        const before = backingSnapshot(backing);
        let changed = false;
        let replacement: ReturnType<typeof pointerSnapshot> = null;
        const second = await openExportFixture(directory, {
          cache,
          exportFault(point) {
            if (!changed && point === "after_file") {
              changePointer(target, change);
              changed = true;
              replacement = pointerSnapshot(target);
            }
          },
        });
        try {
          await second.owner.dispatch(second.engine, directive);
          expect(changed).toBe(true);
          const record = second.record(directive);
          expect(record.operation_result_ref).toBeNull();
          expect(record.fetched).toEqual(fetched);
          expect(record.disposition).toMatchObject(
            milestone === "after_commit"
              ? {
                  outcome: "remote_unknown",
                  remote_disposition: "may_continue",
                  lease_disposition: "quarantined",
                }
              : {
                  outcome: "failed",
                  remote_disposition: "proven_terminal",
                  lease_disposition: "released",
                }
          );
          expect(pointerSnapshot(target)).toEqual(replacement);
          expect(backingSnapshot(backing)).toEqual(before);
        } finally {
          second.close();
        }
      }
    }
  );
});

describe("imagegen export refusal and evidence boundaries", () => {
  it.each(["empty_directory", "file", "dangling_link", "other_directory"])(
    "never overwrites an existing %s target",
    async (kind) => {
      const directory = root();
      const fixture = await openExportFixture(directory);
      const { directive } = prepareExportRun(fixture, "existing-target");
      const target = path.join(directory, "exports", "output");
      if (kind === "empty_directory") mkdirSync(target, { mode: 0o700 });
      else if (kind === "file") writeFileSync(target, "keep", { mode: 0o600 });
      else symlinkSync(kind === "dangling_link" ? "missing" : ".", target);
      const before = lstatSync(target);
      try {
        await fixture.owner.dispatch(fixture.engine, directive);
        expect(fixture.record(directive).disposition).toMatchObject({
          outcome: "failed",
          reason_code: "export_refused_before_publication",
          remote_disposition: "proven_terminal",
          lease_disposition: "released",
        });
        expect(lstatSync(target).ino).toBe(before.ino);
        expect(readdirSync(path.dirname(target))).toEqual(["output"]);
        if (kind === "file") expect(readFileSync(target, "utf8")).toBe("keep");
      } finally {
        fixture.close();
      }
    }
  );

  it.each([
    "missing_file",
    "changed_bytes",
    "unbound_extra",
    "symlink_file",
    "missing_target",
    "receipt_drift",
    "intent_drift",
  ])("does not repair or adopt %s after publication/fetch", async (kind) => {
    const directory = root();
    const first = await openExportFixture(directory, {
      ownerFault(point) {
        if (point === "after_fetch") throw new HostOperationSimulatedCrashError(point);
      },
    });
    const { directive } = prepareExportRun(first, "changed-output");
    try {
      await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
        HostOperationSimulatedCrashError
      );
    } finally {
      first.close();
    }
    const target = path.join(directory, "exports", "output");
    const backing = path.resolve(path.dirname(target), readlinkSync(target), "..");
    if (kind === "missing_target") unlinkSync(target);
    else if (kind === "missing_file") unlinkSync(path.join(target, "selected.png"));
    else if (kind === "changed_bytes") writeFileSync(path.join(target, "selected.png"), "conflict");
    else if (kind === "unbound_extra") writeFileSync(path.join(target, "extra"), "extra");
    else if (kind === "symlink_file") {
      unlinkSync(path.join(target, "selected.png"));
      symlinkSync("candidate-0.png", path.join(target, "selected.png"));
    } else if (kind === "receipt_drift") writeFileSync(path.join(backing, "receipt.json"), "{}");
    else writeFileSync(path.join(backing, "intent.json"), "{}");
    const second = await openExportFixture(directory);
    try {
      await second.owner.dispatch(second.engine, directive);
      expect(second.record(directive).disposition).toMatchObject({
        outcome: "failed",
        remote_disposition: "proven_terminal",
      });
      expect(second.record(directive).operation_result_ref).toBeNull();
      if (kind === "missing_file")
        expect(existsSync(path.join(target, "selected.png"))).toBe(false);
      if (kind === "missing_target") expect(existsSync(target)).toBe(false);
    } finally {
      second.close();
    }
  });

  it("binds adoption to both exact operation and request, not just identical file bytes", async () => {
    const directory = root();
    const fixture = await openExportFixture(directory);
    const { directive, request } = prepareExportRun(fixture, "first-operation");
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      const record = fixture.record(directive);
      const input = {
        intent: request.export,
        files: request.files,
        selected_filename: request.selected_filename,
        readArtifact: (ref: typeof directive.request_ref) =>
          fixture.artifacts.readById(ref.artifact_id),
        publication: {
          operation_record_id: record.operation_record_id,
          request_sha256: directive.request_sha256,
        },
      };
      const receipt = fixture.registry.exportOperation(input);
      expect(() =>
        fixture.registry.exportOperation({
          ...input,
          publication: { ...input.publication, request_sha256: sha256("different request") },
        })
      ).toThrow("conflicts");
      expect(() =>
        fixture.registry.exportOperation({
          ...input,
          publication: { ...input.publication, operation_record_id: "different-operation" },
        })
      ).toThrow("conflicts");
      expect(fixture.registry.exportOperation(input)).toEqual(receipt);
    } finally {
      fixture.close();
    }
  });

  it("does not overwrite a target introduced at the exclusive commit boundary", async () => {
    const directory = root();
    const target = path.join(directory, "exports", "output");
    const fixture = await openExportFixture(directory, {
      exportFault(point) {
        if (point === "before_commit") mkdirSync(target, { mode: 0o700 });
      },
    });
    const { directive } = prepareExportRun(fixture, "commit-conflict");
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      expect(lstatSync(target).isDirectory()).toBe(true);
      expect(readdirSync(target)).toEqual([]);
      expect(fixture.record(directive).disposition).toMatchObject({
        outcome: "remote_unknown",
        lease_disposition: "quarantined",
      });
    } finally {
      fixture.close();
    }
  });

  it("recovers short staging writes and the link-before-unlink crash window", async () => {
    const directory = root();
    const first = await openExportFixture(directory, {
      exportFault(point) {
        if (point === "before_commit")
          throw new HostOperationSimulatedCrashError("after_remote_checkpoint");
      },
    });
    const { directive, payloads } = prepareExportRun(first, "staging-syscall-windows");
    try {
      await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
        HostOperationSimulatedCrashError
      );
    } finally {
      first.close();
    }
    const backingName = requireValue(
      readdirSync(path.join(directory, "exports")).find((name) =>
        name.startsWith(".imagegen-export-")
      ),
      "staging backing"
    );
    const backing = path.join(directory, "exports", backingName);
    const files = path.join(backing, "files");
    linkSync(path.join(files, "candidate-0.png"), path.join(files, ".pending-candidate-0.png"));
    linkSync(path.join(backing, "receipt.json"), path.join(backing, ".pending-receipt.json"));
    unlinkSync(path.join(files, "selected.png"));
    writeFileSync(path.join(files, ".pending-selected.png"), "short", { mode: 0o600 });
    const candidateInode = lstatSync(path.join(files, "candidate-0.png")).ino;
    const second = await openExportFixture(directory);
    try {
      await second.owner.dispatch(second.engine, directive);
      expect(second.record(directive).disposition).toMatchObject({ outcome: "completed" });
      const target = path.join(directory, "exports", "output");
      expectPublished(target, payloads);
      expect(lstatSync(path.join(target, "candidate-0.png")).ino).toBe(candidateInode);
    } finally {
      second.close();
    }
  });

  it("refuses an interrupted staging entry replaced with a symlink", async () => {
    const directory = root();
    const first = await openExportFixture(directory, {
      exportFault(point) {
        if (point === "after_file")
          throw new HostOperationSimulatedCrashError("after_remote_checkpoint");
      },
    });
    const { directive } = prepareExportRun(first, "staging-write");
    try {
      await expect(first.owner.dispatch(first.engine, directive)).rejects.toBeInstanceOf(
        HostOperationSimulatedCrashError
      );
    } finally {
      first.close();
    }
    const backing = requireValue(
      readdirSync(path.join(directory, "exports")).find((name) =>
        name.startsWith(".imagegen-export-")
      ),
      "staging backing"
    );
    const pending = path.join(directory, "exports", backing, "files", ".pending-selected.png");
    const outside = path.join(directory, "keep-private");
    writeFileSync(outside, "keep", { mode: 0o600 });
    symlinkSync(outside, pending);
    const second = await openExportFixture(directory);
    try {
      await second.owner.dispatch(second.engine, directive);
      expect(second.record(directive).disposition).toMatchObject({ outcome: "remote_unknown" });
      expect(readFileSync(outside, "utf8")).toBe("keep");
      expect(lstatSync(pending).isSymbolicLink()).toBe(true);
      expect(existsSync(path.join(directory, "exports", "output"))).toBe(false);
    } finally {
      second.close();
    }
  });

  it("preserves publication truth on a post-commit exception", async () => {
    const directory = root();
    const fixture = await openExportFixture(directory, {
      exportFault(point) {
        if (point === "after_commit") throw new Error("fixture publication observation failed");
      },
    });
    const { directive, payloads } = prepareExportRun(fixture, "post-commit-failure");
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      expectPublished(path.join(directory, "exports", "output"), payloads);
      expect(fixture.record(directive).disposition).toMatchObject({
        outcome: "remote_unknown",
        remote_disposition: "may_continue",
        lease_disposition: "quarantined",
      });
    } finally {
      fixture.close();
    }
  });

  it("does not treat corrupt or unavailable configured cache as optional", async () => {
    const directory = root();
    const fixture = await openExportFixture(directory, {
      cacheOverride: {
        async read() {
          throw new Error("fixture cache corrupt");
        },
        async write() {
          throw new Error("must not write");
        },
      },
    });
    const { directive } = prepareExportRun(fixture, "cache-corrupt");
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      expect(existsSync(path.join(directory, "exports", "output"))).toBe(false);
      expect(fixture.record(directive).disposition).toMatchObject({
        outcome: "failed",
        remote_disposition: "proven_not_accepted",
      });
    } finally {
      fixture.close();
    }
  });

  it("checks durable cached bytes against publication evidence before recording fetched", async () => {
    const directory = root();
    const cache = await FileHostOperationResultCache.provision(path.join(directory, "cache"));
    const fixture = await openExportFixture(directory, { cacheOverride: cache });
    const { directive } = prepareExportRun(fixture, "cache-conflict");
    await cache.write(directive.request_sha256, Buffer.from(canonicalJson({ conflict: true })));
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      expect(fixture.record(directive).fetched).toBeNull();
      expect(fixture.record(directive).disposition).toMatchObject({
        outcome: "remote_unknown",
        lease_disposition: "quarantined",
      });
    } finally {
      fixture.close();
    }
  });

  it("keeps the registered root private and refuses replaced roots", async () => {
    const directory = root();
    const exportRoot = path.join(directory, "exports");
    chmodSync(exportRoot, 0o777);
    expect(
      () =>
        new StaticImagegenExportRegistry([
          { destination_id: "private", root: exportRoot, max_files: 3, max_bytes: 100 },
        ])
    ).toThrow("writable");
    chmodSync(exportRoot, 0o700);
    const fixture = await openExportFixture(directory);
    const { directive } = prepareExportRun(fixture, "root-replaced");
    renameSync(exportRoot, path.join(directory, "previous-export-root"));
    mkdirSync(exportRoot, { mode: 0o700 });
    try {
      await fixture.owner.dispatch(fixture.engine, directive);
      expect(fixture.record(directive).disposition).not.toMatchObject({ outcome: "completed" });
      expect(readdirSync(exportRoot)).toEqual([]);
    } finally {
      fixture.close();
    }
  });
});
