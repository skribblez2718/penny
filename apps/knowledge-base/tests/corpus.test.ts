import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  truncate,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureCorpus, recheckCorpus } from "../src/corpus.js";

const io = vi.hoisted((): { beforeOpen: ((path: string) => Promise<void>) | undefined } => ({
  beforeOpen: undefined,
}));

vi.mock(import("node:fs/promises"), async (importOriginal) => {
  const real = await importOriginal();
  const open: typeof real.open = async (path, flags, mode) => {
    if (typeof path === "string") await io.beforeOpen?.(path);
    return real.open(path, flags, mode);
  };
  return { ...real, open };
});

let fixture: string;
let root: string;
let home: string;

function git(worktree: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: worktree,
    encoding: "utf8",
    env: {
      HOME: home,
      XDG_CONFIG_HOME: join(home, "config"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
    },
  }).trim();
}

async function put(
  worktree: string,
  path: string,
  content: string | Buffer = "fixture\n"
): Promise<void> {
  await mkdir(dirname(join(worktree, path)), { recursive: true });
  await writeFile(join(worktree, path), content);
}

function paths(capture: Awaited<ReturnType<typeof captureCorpus>>): string[] {
  return capture.documents.map(({ path }) => path);
}

function onFirstPin(name: string, action: () => Promise<void>): void {
  io.beforeOpen = async (path) => {
    if (!path.endsWith(`/${name}`)) return;
    io.beforeOpen = undefined;
    await action();
  };
}

if (process.platform !== "linux") {
  it("refuses capture without a supported no-follow implementation", async () => {
    await expect(captureCorpus(".")).rejects.toMatchObject({ code: "refused" });
  });
}

describe.skipIf(process.platform !== "linux")("Linux working-copy corpus", () => {
  beforeEach(async () => {
    fixture = await mkdtemp(join(await realpath(tmpdir()), "penny-corpus-"));
    root = join(fixture, "repo");
    home = join(fixture, "home");
    await mkdir(root);
    await mkdir(home);
    vi.stubEnv("HOME", home);
    vi.stubEnv("XDG_CONFIG_HOME", join(home, "config"));
    git(root, "init", "-q", "--template=");
  });

  afterEach(async () => {
    io.beforeOpen = undefined;
    vi.unstubAllEnvs();
    await rm(fixture, { recursive: true, force: true });
  });

  it("uses actual bytes and independent, sorted membership in two linked worktrees", async () => {
    const direct = "docs/agents/direct.md";
    const nested = "docs/agents/nested/AGENTS.md";
    const protocol = "docs/penny/plain.md";
    await put(root, direct, "index version\n");
    await put(root, nested);
    await put(root, protocol);
    git(root, "add", "--", direct, nested, protocol);
    const commit = git(root, "commit-tree", git(root, "write-tree"), "-m", "fixture");
    git(root, "update-ref", "HEAD", commit);
    const sibling = join(fixture, "linked worktree");
    git(root, "worktree", "add", "-q", "--detach", sibling, commit);

    const [initialLeft, initialRight] = await Promise.all([
      captureCorpus(root),
      captureCorpus(sibling),
    ]);
    expect(paths(initialLeft)).toEqual([direct, nested, protocol]);
    expect(initialLeft.documents).toEqual(initialRight.documents);
    expect(initialLeft.worktreeId).not.toBe(initialRight.worktreeId);
    expect(initialLeft.revision).not.toBe(initialRight.revision);

    await put(root, direct, "\uFEFF# Actual working text 😀\r\nno final newline");
    const added = "docs/agents/nested/space \tand\nnewline.MD";
    await put(root, added, "");
    await put(sibling, "docs/penny/only-here.md");
    const [left, right] = await Promise.all([captureCorpus(root), captureCorpus(sibling)]);
    expect(paths(left)).toEqual([direct, nested, added, protocol]);
    expect(paths(right)).toEqual([direct, nested, "docs/penny/only-here.md", protocol]);
    for (const document of left.documents) {
      const bytes = await readFile(join(root, document.path));
      expect(Buffer.from(document.text)).toEqual(bytes);
      expect(document.digest).toBe(createHash("sha256").update(bytes).digest("hex"));
    }
    expect(await recheckCorpus(root, left)).toBe(true);
    expect(await recheckCorpus(sibling, left)).toBe(false);
    vi.stubEnv("GIT_DIR", join(root, ".git"));
    vi.stubEnv("GIT_WORK_TREE", root);
    vi.stubEnv("GIT_INDEX_FILE", join(root, ".git/index"));
    expect(await captureCorpus(sibling)).toEqual(right);
  });

  it("excludes ignored files even if force-added, backups, links, embedded repos, and outside roots", async () => {
    const accepted = "docs/agents/nested/accept.md";
    const outside = join(fixture, "external");
    for (const path of [
      accepted,
      "AGENTS.md",
      "docs/humans/not-corpus.md",
      "docs/agents/ignored.md",
      "docs/penny/also-ignored.md",
      "docs/penny/info.md",
      "docs/penny/global.md",
      "docs/penny/AGENTS.md.bak",
      "docs/penny/AGENTS.backup.md",
      "docs/agents/suffix.md\n",
      "docs/penny/embedded/old.md",
    ])
      await put(root, path);
    await put(outside, "only.md");
    await symlink(join(outside, "only.md"), join(root, "docs/agents/link.md"));
    await link(join(outside, "only.md"), join(root, "docs/agents/hard.md"));
    await put(root, "docs/agents/redirect/old.md");
    git(root, "add", "-f", "--", ".");
    await put(root, ".gitignore", "docs/penny/also-ignored.md\n");
    await put(root, "docs/agents/.gitignore", "/ignored.md\nnew-ignored.md\n");
    await put(root, "docs/agents/new-ignored.md");
    await put(root, ".git/info/exclude", "docs/penny/info.md\n");
    await put(home, "config/git/ignore", "docs/penny/global.md\n");
    await rm(join(root, "docs/agents/redirect"), { recursive: true });
    await symlink(outside, join(root, "docs/agents/redirect"));
    git(join(root, "docs/penny/embedded"), "init", "-q", "--template=");
    expect(paths(await captureCorpus(root))).toEqual([accepted]);

    // A linked admission root is excluded even for paths still in the index.
    await rename(join(root, "docs/agents"), join(root, "former-agents"));
    await symlink(outside, join(root, "docs/agents"));
    expect(paths(await captureCorpus(root))).toEqual([]);
  });

  it("refuses symlink roots and ancestors, lexical traversal, and a Git subdirectory", async () => {
    const linkRoot = join(fixture, "alias");
    await symlink(root, linkRoot);
    await put(root, "child/.keep");
    for (const path of [
      linkRoot,
      join(linkRoot, "child"),
      `${linkRoot}/../repo`,
      join(root, "child"),
    ]) {
      await expect(captureCorpus(path)).rejects.toMatchObject({ code: "refused" });
    }
  });

  it("invalidates a prior revision on additions, renames, and ignore eligibility without prior byte changes", async () => {
    const earlier = "docs/penny/early.md";
    const addition = "docs/penny/new.md";
    await put(root, earlier);
    git(root, "add", "--", earlier);
    const start = await captureCorpus(root);
    await put(root, addition);
    expect(await recheckCorpus(root, start)).toBe(false);
    const added = await captureCorpus(root);
    expect(paths(added)).toEqual([earlier, addition]);
    expect(added.documents[0]).toEqual(start.documents[0]);

    await put(root, "docs/penny/.gitignore", "/early.md\n");
    expect(await recheckCorpus(root, added)).toBe(false);
    const ignored = await captureCorpus(root);
    expect(paths(ignored)).toEqual([addition]);
    await rename(join(root, addition), join(root, "docs/penny/renamed.md"));
    expect(await recheckCorpus(root, ignored)).toBe(false);
    expect(paths(await captureCorpus(root))).toEqual(["docs/penny/renamed.md"]);
  });

  it("does not confuse unrelated directory churn with a changed corpus", async () => {
    await put(root, "docs/agents/keep.md");
    const before = await captureCorpus(root);
    onFirstPin("keep.md", async () => {
      await put(root, ".git/unrelated-scratch", "unrelated");
      await put(root, "unrelated-output.txt");
      await put(root, "docs/agents/unindexed.txt");
    });
    expect(await captureCorpus(root)).toEqual(before);
  });

  it("blocks an edit after an earlier file was read, even when its size and mtime match", async () => {
    const first = "docs/agents/a.md";
    const file = join(root, first);
    await put(root, first, "old\n");
    await put(root, "docs/penny/z.md");
    const before = await stat(file);
    onFirstPin("z.md", async () => {
      await put(root, first, "new\n");
      await utimes(file, before.atime, before.mtime);
    });
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "stale" });
    expect((await captureCorpus(root)).documents[0]?.text).toBe("new\n");
  });

  it.each(["addition", "ignore change"])(
    "blocks in-flight %s before recheck can report current",
    async (change) => {
      const file = "docs/agents/keep.md";
      await put(root, file);
      git(root, "add", "--", file);
      await put(root, "docs/penny/unseen/.keep");
      const start = await captureCorpus(root);
      onFirstPin("keep.md", async () => {
        if (change === "addition") await put(root, "docs/penny/unseen/new.md");
        else await put(root, ".git/info/exclude", "docs/agents/keep.md\n");
      });
      await expect(recheckCorpus(root, start)).rejects.toMatchObject({ code: "stale" });
      expect(await recheckCorpus(root, start)).toBe(false);
    }
  );

  it("blocks an ancestor swap between pinning the directory and opening its document", async () => {
    await put(root, "docs/agents/leaf/internal.md", "inside");
    const outside = join(fixture, "external");
    await put(outside, "internal.md", "outside");
    git(root, "add", "--", "docs/agents/leaf/internal.md");
    const dir = join(root, "docs/agents/leaf");
    onFirstPin("internal.md", async () => {
      await rename(dir, join(fixture, "former-leaf"));
      await symlink(outside, dir);
    });
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "stale" });
    expect(paths(await captureCorpus(root))).toEqual([]);
  });

  it("refuses a stale result if the worktree root is moved mid-capture", async () => {
    await put(root, "docs/agents/only.md");
    const moved = join(fixture, "moved");
    onFirstPin("only.md", async () => {
      await rename(root, moved);
      await symlink(moved, root);
    });
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "stale" });
    expect(paths(await captureCorpus(moved))).toEqual(["docs/agents/only.md"]);
  });

  it("does not publish partial data after invalid UTF-8, oversize input, or Git failure", async () => {
    await put(root, "docs/agents/good.md");
    const path = "docs/penny/problem.md";
    await put(root, path, Buffer.from([0xc0, 0x80]));
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "refused" });
    await truncate(join(root, path), 5 * 1024 * 1024);
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "incomplete" });
    await put(root, path);
    git(root, "add", "--", path);
    await put(root, ".git/index", "invalid index");
    await expect(captureCorpus(root)).rejects.toMatchObject({ code: "failed" });
    await rm(join(root, ".git/index"));
    expect(paths(await captureCorpus(root))).toEqual(["docs/agents/good.md", path]);
  });
});
