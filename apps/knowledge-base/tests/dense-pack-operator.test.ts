import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { watch, writeFileSync } from "node:fs";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { captureCorpus } from "../src/corpus.js";
import { densePackOperator, packOperatorMessage } from "../src/dense-pack-operator.js";
import { NOMIC_RECIPE, prepareVectorPack } from "../src/prepared-vector-pack.js";
import { buildProvenanceGraph } from "../src/provenance.js";
import { sha256 } from "../src/provenance-source.js";

const roots: string[] = [];
const MODEL = "d".repeat(64);
const PATH = "docs/agents/sample.md";
const PASSAGE = "## Reviewed\r\nExact café passage: 🧪\r\n";
const TEXT = `# Parent\r\nNot selected.\r\n${PASSAGE}## Another\r\nNot selected either.\r\n`;
const GATED = "docs/penny/gated.md";
const UNTRACKED = "docs/agents/untracked.md";
const IGNORED = "docs/agents/ignored.md";

async function fixture() {
  const base = await mkdtemp(join(tmpdir(), "penny-dense-pack-test-"));
  roots.push(base);
  const root = join(base, "git");
  const home = join(base, "home");
  const input = join(home, ".penny/kb-dense-input");
  const output = join(home, ".penny/kb-dense");
  const reviewPath = join(input, "review.json");
  const vectorPath = join(input, "vectors.json");
  await mkdir(join(root, "docs/agents"), { recursive: true });
  await mkdir(join(root, "docs/penny"));
  await mkdir(input, { recursive: true, mode: 0o700 });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: root,
      env: { HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
      timeout: 5_000,
      stdio: "pipe",
    });
  git("init", "--quiet", "--template=");
  await writeFile(join(root, PATH), TEXT);
  await writeFile(join(root, GATED), PASSAGE);
  await writeFile(join(root, UNTRACKED), PASSAGE);
  await writeFile(join(root, IGNORED), PASSAGE);
  await writeFile(join(root, ".gitignore"), `${IGNORED}\n`);
  git("add", "-f", "--", PATH, GATED, IGNORED, ".gitignore");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture"
  );
  const snapshot = await captureCorpus(root);
  const corpus = { worktreeId: snapshot.worktreeId, revision: snapshot.revision };
  const generationId = randomUUID();
  const indexIdentity = "c".repeat(64);
  const section = buildProvenanceGraph(snapshot.documents).sections.find(
    ({ locator, heading }) => locator.path === PATH && heading === "Reviewed"
  );
  if (!section) throw new Error("Missing fixture section");
  const inputSha256 = sha256(`search_document: ${PASSAGE}`);
  const vector = Array.from({ length: 768 }, (_, i) => i / 768);
  const row = { id: section.id, inputSha256, vector };
  const selection = {
    id: section.id,
    path: PATH,
    documentSha256: sha256(TEXT),
    inputSha256,
    dataClass: "synthetic",
  };
  const artifact = {
    schemaVersion: 1,
    model: NOMIC_RECIPE.model,
    modelDigest: MODEL,
    prefix: "search_document: ",
    truncate: false,
    vectors: [row],
  };
  const review = { schemaVersion: 1, corpus, generationId, indexIdentity, passages: [selection] };
  const outPath = join(output, `${corpus.worktreeId}.json`);
  async function stage(
    a: unknown = artifact,
    r: Omit<typeof review, "passages"> & { passages: readonly (typeof selection)[] } = review,
    raw?: string
  ) {
    const bytes = raw ?? JSON.stringify(a);
    const manifest = JSON.stringify({ ...r, artifactSha256: sha256(bytes) });
    await writeFile(vectorPath, bytes, { mode: 0o600 });
    await writeFile(reviewPath, manifest, { mode: 0o600 });
    return ["install", sha256(manifest), generationId, indexIdentity, MODEL];
  }
  const params = await stage();
  async function run(args = params, cwd = root, accountHome = home) {
    try {
      const result = await densePackOperator(args, { worktreeRoot: cwd, accountHome });
      return { code: 0, stdout: result.worktreeId, stderr: "" };
    } catch (error) {
      return { code: 1, stdout: "", stderr: packOperatorMessage(error) };
    }
  }
  return {
    root,
    home,
    input,
    output,
    outPath,
    vectorPath,
    reviewPath,
    params,
    run,
    stage,
    review,
    artifact,
    row,
    selection,
  };
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it("installs exactly the reviewed contract and a concurrent install cannot overwrite it", async () => {
  const f = await fixture();
  const results = await Promise.all([f.run(), f.run()]);
  expect(results.map(({ code }) => code).sort()).toEqual([0, 1]);
  expect(results.find(({ code }) => code === 1)?.stderr).toContain("nothing was overwritten");
  const packBytes = await readFile(f.outPath);
  const pack: unknown = JSON.parse(packBytes.toString("utf8"));
  const { corpus, generationId, indexIdentity } = f.review;
  expect(pack).toEqual({
    schemaVersion: 1,
    corpus,
    generationId,
    indexIdentity,
    modelDigest: MODEL,
    vectors: [{ id: f.row.id, vector: f.row.vector }],
  });
  expect(
    prepareVectorPack(packBytes, {
      corpus,
      generationId,
      indexIdentity,
      eligibleSectionIds: () => [f.selection.id],
      signal: new AbortController().signal,
    }).index.vectors
  ).toEqual([{ id: f.selection.id, vector: f.row.vector }]);
  expect((await stat(f.outPath)).mode & 0o777).toBe(0o600);
  expect((await stat(f.outPath)).nlink).toBe(1);
  expect((await stat(f.output)).mode & 0o777).toBe(0o700);
  expect(await readdir(f.output)).toEqual([`${corpus.worktreeId}.json`]);
  expect(packBytes.toString("utf8")).not.toContain("Exact café");
});

it("requires independently pinned review, current graph generation/index, and physical model digest", async () => {
  const f = await fixture();
  for (const [index, value, expected] of [
    [1, "f".repeat(64), "reviewed SHA-256"],
    [2, randomUUID(), "current generation"],
    [3, "f".repeat(64), "current generation"],
    [4, "f".repeat(64), "independently pinned model"],
  ] as const) {
    const result = await f.run(f.params.with(index, value));
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain(expected);
  }
  await writeFile(f.vectorPath, "\n", { flag: "a" });
  expect((await f.run()).stderr).toContain("reviewed SHA-256");
  await expect(stat(f.outPath)).rejects.toMatchObject({ code: "ENOENT" });
});

it("refuses gated, untracked, ignored, outside and unlabeled sources", async () => {
  const f = await fixture();
  for (const [path, expected] of [
    [GATED, "excluded or gated"],
    [UNTRACKED, "not tracked"],
    [IGNORED, "not admitted"],
    [".env", "excluded or gated"],
    ["docs/agents/../agents/sample.md", "excluded or gated"],
  ]) {
    const result = await f.run(
      await f.stage(f.artifact, { ...f.review, passages: [{ ...f.selection, path }] })
    );
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain(expected);
  }
  const args = await f.stage(f.artifact, {
    ...f.review,
    passages: [{ ...f.selection, dataClass: "private" }],
  });
  expect((await f.run(args)).stderr).toContain("Invalid review schema");
});

it("validates exact whole-section bytes, ID joins, role and numeric row shape", async () => {
  const f = await fixture();
  const hash = sha256(`search_document: ${TEXT}`);
  const cases = [
    [
      f.artifact,
      { ...f.review, passages: [{ ...f.selection, documentSha256: hash }] },
      "Section, source",
    ],
    [
      { ...f.artifact, vectors: [{ ...f.row, inputSha256: hash }] },
      { ...f.review, passages: [{ ...f.selection, inputSha256: hash }] },
      "whole prefixed passage",
    ],
    [
      { ...f.artifact, vectors: [{ ...f.row, id: `section:${hash}` }] },
      f.review,
      "same unique section IDs",
    ],
    [{ ...f.artifact, vectors: [f.row, f.row] }, f.review, "same unique section IDs"],
    [{ ...f.artifact, prefix: "search_query: " }, f.review, "Invalid passage-vector artifact"],
    [
      { ...f.artifact, vectors: [{ ...f.row, vector: [1] }] },
      f.review,
      "Invalid passage-vector artifact",
    ],
    [
      { ...f.artifact, vectors: [{ ...f.row, vector: f.row.vector.map(() => 0) }] },
      f.review,
      "Invalid passage vectors",
    ],
  ] as const;
  for (const [artifact, review, expected] of cases) {
    const result = await f.run(await f.stage(artifact, review));
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain(expected);
  }
  const dup = JSON.stringify(f.artifact).replace(
    '"schemaVersion":1',
    '"schemaVersion":1,"schemaVersion":1'
  );
  expect((await f.run(await f.stage(undefined, undefined, dup))).code).toBe(1);
});

it("does not follow links, read oversize or permissive inputs, or overwrite a destination symlink", async () => {
  const f = await fixture();
  await chmod(f.vectorPath, 0o644);
  expect((await f.run()).stderr).toContain("owner-only regular files");
  await chmod(f.vectorPath, 0o600);
  await link(f.vectorPath, `${f.vectorPath}.hardlink`);
  expect((await f.run()).stderr).toContain("without links");
  await rm(`${f.vectorPath}.hardlink`);
  await rename(f.vectorPath, `${f.vectorPath}.saved`);
  await symlink(`${f.vectorPath}.saved`, f.vectorPath);
  expect((await f.run()).stderr).toContain("without links");
  await rm(f.vectorPath);
  await rename(`${f.vectorPath}.saved`, f.vectorPath);
  const oversized = await f.stage(undefined, undefined, " ".repeat(2 * 1024 * 1024 + 1));
  expect((await f.run(oversized)).stderr).toContain("bounded");
  await f.stage();
  const target = join(f.home, "sentinel");
  await writeFile(target, "unchanged");
  await symlink(f.input, f.output);
  expect((await f.run()).code).toBe(1);
  await rm(f.output);
  await mkdir(f.output, { mode: 0o700 });
  await symlink(target, f.outPath);
  expect((await f.run()).stderr).toContain("nothing was overwritten");
  expect(await readFile(target, "utf8")).toBe("unchanged");
  expect(await readdir(f.output)).toEqual([`${f.review.corpus.worktreeId}.json`]);
});

it("rechecks revision after staging and removes the unpublished temporary file", async () => {
  const f = await fixture();
  await mkdir(f.output, { mode: 0o700 });
  let changed = false;
  // Staging starts after initial capture and verification. Change an unselected
  // admitted file: a check of only the selected passage would falsely publish.
  const observer = watch(f.output, (_event, filename) => {
    if (!changed && filename?.startsWith(".stage-")) {
      changed = true;
      writeFileSync(join(f.root, "docs/agents/added-late.md"), "# Added late\n");
    }
  });
  try {
    const result = await f.run();
    expect(changed).toBe(true);
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(await readdir(f.output)).toEqual([]);
  } finally {
    observer.close();
  }
});

it("refuses a stale revision even when the reviewed passage itself still matches", async () => {
  const f = await fixture();
  await writeFile(join(f.root, UNTRACKED), `${PASSAGE}\n`);
  expect((await f.run()).stderr).toContain("worktree or corpus revision");
  await expect(stat(f.outPath)).rejects.toMatchObject({ code: "ENOENT" });
});

it("rejects in-worktree storage and writable account homes", async () => {
  const f = await fixture();
  expect((await f.run(undefined, f.root, f.root)).stderr).toContain("outside the worktree");
  await chmod(f.home, 0o777);
  expect((await f.run()).stderr).toContain("Unsafe account home");
});
