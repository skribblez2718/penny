import { execFileSync } from "node:child_process";
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import * as fsPins from "../src/corpus-fs.js";
import { captureInventory } from "../src/ingestion/capture.js";
import { captureReleaseInput } from "../src/ingestion/release-capture.js";

const sandboxes: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(sandboxes.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

async function fixture() {
  const root = await mkdtemp(join(await realpath(tmpdir()), "penny-release-capture-"));
  sandboxes.push(root);
  const projectRoot = join(root, "penny");
  const scope = join(root, "@earendil-works");
  const piPackageDir = join(scope, "pi-coding-agent");
  const pkg = join(scope, "synthetic");
  await mkdir(projectRoot);
  execFileSync("git", ["init", "--quiet", projectRoot]);
  async function write(root: string, path: string, bytes: string | Buffer) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
    return target;
  }
  const source = "\uFEFF# Guide\r\nExact Ω bytes.\r\n";
  const guide = await write(projectRoot, "docs/agents/guide.md", source);
  await write(projectRoot, "docs/agents/glossary.md", "# Glossary\n");
  await write(projectRoot, "docs/agents/vocabulary/senses.md", "# Authorized terms\n");
  await write(projectRoot, "docs/penny/protocol.md", Buffer.from([0xff]));
  await write(projectRoot, ".gitignore", "docs/agents/private.md\n");
  await write(projectRoot, "docs/agents/private.md", Buffer.from([0xff]));
  const manifestData = (name: string, version: string) => JSON.stringify({ name, version });
  await write(
    piPackageDir,
    "package.json",
    manifestData("@earendil-works/pi-coding-agent", "1.2.3")
  );
  await write(piPackageDir, "README.md", "# Pi\n");
  const piGuide = await write(piPackageDir, "docs/deep/guide.MD", "# Upstream\n");
  await write(piPackageDir, "examples/outside.md", Buffer.from([0xff]));
  await write(piPackageDir, "docs/examples/tutorial.md", Buffer.from([0xff]));
  await write(piPackageDir, "docs/src/internal.md", Buffer.from([0xff]));
  await write(piPackageDir, "docs/scripts.js", Buffer.from([0xff]));
  await write(pkg, "package.json", manifestData("@earendil-works/synthetic", "2.0.0"));
  // A package manager hardlink does not turn the installed package file into a symlink.
  const storeFile = await write(root, "package-cache.md", "# Synthetic\n");
  await link(storeFile, join(pkg, "README.md"));
  return {
    projectRoot,
    scope,
    piPackageDir,
    pkg,
    source,
    guide,
    piGuide,
    write,
    capture: () => captureReleaseInput({ projectRoot, piPackageDir }),
  };
}

it("captures the complete admitted guide and installed-package set with exact bytes and factual section IDs", async () => {
  const h = await fixture();
  const captured = await h.capture();
  expect(captured.manifest.kind).toBe("release");
  expect(captured.packages).toEqual([
    { name: "@earendil-works/pi-coding-agent", version: "1.2.3", documents: 2 },
    { name: "@earendil-works/synthetic", version: "2.0.0", documents: 1 },
  ]);
  const paired = captureInventory(captured.manifest, captured.originals);
  expect(paired.documents.map(({ path, pin }) => [path, pin.role])).toEqual([
    ["docs/agents/glossary.md", "vocabulary"],
    ["docs/agents/guide.md", "source"],
    ["docs/agents/vocabulary/senses.md", "vocabulary"],
    ["package:@earendil-works/pi-coding-agent@1.2.3/README.md", "source"],
    ["package:@earendil-works/pi-coding-agent@1.2.3/docs/deep/guide.MD", "source"],
    ["package:@earendil-works/synthetic@2.0.0/README.md", "source"],
  ]);
  const guide = paired.documents.find(({ path }) => path === "docs/agents/guide.md");
  if (!guide) throw new Error("Fixture guide missing");
  expect(paired.resolveLocator(guide.pin, guide.locator)).toEqual(Buffer.from(h.source));
  const factual = paired.documents.filter(({ pin }) => pin.role === "source");
  expect(captured.sectionIds).toEqual(factual.flatMap(({ sectionIds }) => sectionIds));
  expect(await h.capture()).toEqual(captured);
});

it("pins changes to document bytes and the installed package version without disturbing unrelated originals", async () => {
  const h = await fixture();
  const first = await h.capture();
  await writeFile(h.piGuide, "# Updated\n");
  const changed = await h.capture();
  expect(changed.revision).not.toBe(first.revision);
  const allExceptPiGuide = (items: typeof first.manifest.members) =>
    items.filter(({ key }) => key.path !== "docs/deep/guide.MD");
  expect(allExceptPiGuide(changed.manifest.members)).toEqual(
    allExceptPiGuide(first.manifest.members)
  );
  await writeFile(
    join(h.pkg, "package.json"),
    JSON.stringify({ name: "@earendil-works/synthetic", version: "2.0.1" })
  );
  const upgraded = await h.capture();
  expect(upgraded.revision).not.toBe(changed.revision);
  expect(upgraded.packages).toContainEqual({
    name: "@earendil-works/synthetic",
    version: "2.0.1",
    documents: 1,
  });
  expect(upgraded.sectionIds).not.toEqual(changed.sectionIds);
  captureInventory(first.manifest, first.originals).assertOriginalParity(first.originals);
});

it.each(["package doc", "worktree guide", "installed package root"] as const)(
  "rejects a symlink at a selected %s instead of following it or dropping the member",
  async (kind) => {
    const h = await fixture();
    if (kind === "installed package root") {
      await symlink(h.pkg, join(h.scope, "linked"));
    } else {
      const path = kind === "package doc" ? h.piGuide : h.guide;
      await rm(path);
      await symlink(join(h.pkg, "README.md"), path);
    }
    await expect(h.capture()).rejects.toMatchObject({ code: "refused" });
  }
);

it("does not accept incomplete package metadata, absent required originals, or ambiguous release roots", async () => {
  const h = await fixture();
  await expect(
    captureReleaseInput({ projectRoot: h.projectRoot, piPackageDir: h.pkg })
  ).rejects.toMatchObject({ code: "refused" });
  await writeFile(
    join(h.pkg, "package.json"),
    JSON.stringify({ name: "@earendil-works/different", version: "2.0.0" })
  );
  await expect(h.capture()).rejects.toMatchObject({ code: "refused" });
  await writeFile(
    join(h.pkg, "package.json"),
    JSON.stringify({ name: "@earendil-works/synthetic", version: "2.0.0" })
  );
  await rm(join(h.pkg, "README.md"));
  await expect(h.capture()).rejects.toMatchObject({ code: "refused" });
});

it("re-enumerates membership and refuses a complete-looking snapshot when a new package document appears", async () => {
  const h = await fixture();
  const open = fsPins.readPinnedDirectory;
  let scopeReads = 0;
  vi.spyOn(fsPins, "readPinnedDirectory").mockImplementation(async (entry) => {
    if ((await realpath(`/proc/self/fd/${entry.fd}`)) === h.scope && ++scopeReads === 2) {
      await h.write(h.piPackageDir, "docs/new.md", "# Added during capture\n");
    }
    return open(entry);
  });
  await expect(h.capture()).rejects.toMatchObject({ code: "stale" });
  expect(scopeReads).toBe(2);
});

it("bounds document bytes and coordinate complexity before constructing the manifest view", async () => {
  const h = await fixture();
  await writeFile(h.piGuide, Buffer.alloc(4 * 1024 * 1024 + 1));
  await expect(h.capture()).rejects.toMatchObject({ code: "incomplete" });
  await writeFile(h.piGuide, "\n".repeat(500_001));
  await expect(h.capture()).rejects.toMatchObject({ code: "incomplete" });
});
