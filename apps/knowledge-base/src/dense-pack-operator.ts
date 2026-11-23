import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, readFile, unlink, type FileHandle } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { captureCorpus } from "./corpus.js";
import { decodeCorpusUtf8, errno, gitCwd, pinRoot, rootPath, worktreeAnchor } from "./corpus-fs.js";
import { isEligibleMarkdownPath } from "./corpus-path.js";
import { buildProvenanceGraph } from "./provenance.js";
import { sha256 } from "./provenance-source.js";
import {
  NOMIC_RECIPE,
  PackError as ConsumerPackError,
  parseBoundedJson,
  prepareVectorPack,
} from "./prepared-vector-pack.js";
import { sourceActivation } from "./route-evidence.js";

// A review batch, not a corpus-sized job. 64 * 768 even at maximum decimal
// serialization is comfortably within the artifact and installed-file budget.
const MAX_ROWS = 64;
const MAX_REVIEW = 64 * 1024;
const MAX_ARTIFACT = 2 * 1024 * 1024;
const MAX_PASSAGE_BYTES = 4096; // Including the role prefix; never truncate.
const CLOSED = { additionalProperties: false };
const digest = Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$" });
const generation = Type.String({
  minLength: 36,
  maxLength: 36,
  pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
});
const id = Type.String({ minLength: 72, maxLength: 72, pattern: "^section:[a-f0-9]{64}$" });
const identity = {
  corpus: Type.Object({ worktreeId: digest, revision: digest }, CLOSED),
  generationId: generation,
  indexIdentity: digest,
};
const vector = Type.Array(Type.Number(), {
  minItems: NOMIC_RECIPE.dimensions,
  maxItems: NOMIC_RECIPE.dimensions,
});
const reviewedPassage = Type.Object(
  {
    id,
    path: Type.String({ minLength: 1, maxLength: 512 }),
    documentSha256: digest,
    inputSha256: digest,
    dataClass: Type.Union([Type.Literal("public"), Type.Literal("synthetic")]),
  },
  CLOSED
);
const reviewSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    ...identity,
    artifactSha256: digest,
    passages: Type.Array(reviewedPassage, { minItems: 1, maxItems: MAX_ROWS }),
  },
  CLOSED
);
const artifactSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    model: Type.Literal(NOMIC_RECIPE.model),
    modelDigest: digest,
    prefix: Type.Literal(NOMIC_RECIPE.documentPrefix),
    truncate: Type.Literal(false),
    vectors: Type.Array(Type.Object({ id, inputSha256: digest, vector }, CLOSED), {
      minItems: 1,
      maxItems: MAX_ROWS,
    }),
  },
  CLOSED
);
const pinsSchema = Type.Object(
  { reviewSha256: digest, generationId: generation, indexIdentity: digest, modelDigest: digest },
  CLOSED
);

class PackError extends Error {}
function requirePack(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new PackError(reason);
}

// Pinned parent descriptors prevent a pathname swap from redirecting I/O.
const at = (dir: FileHandle, name: string) => `/proc/self/fd/${dir.fd}/${name}`;
const PIN_ENTRY = 0o10000000 | constants.O_NOFOLLOW; // Linux O_PATH

async function mount(dir: FileHandle) {
  const info = await readFile(`/proc/self/fdinfo/${dir.fd}`, "utf8");
  const id = /^mnt_id:\s*([0-9]+)$/mu.exec(info)?.[1];
  requirePack(id, "Cannot verify the operator storage mount.");
  return id;
}

async function pinHome(path: string) {
  const parts = path.slice(1).split("/");
  let parent = await pinRoot("/");
  try {
    for (const [i, name] of parts.entries()) {
      const child = await open(at(parent, name), PIN_ENTRY | constants.O_DIRECTORY);
      const previous = parent;
      parent = child;
      await previous.close();
      const { mode, uid } = await parent.stat();
      const home = i === parts.length - 1;
      const stickyAncestor = !home && uid === 0 && (mode & 0o1000) !== 0;
      requirePack(
        (uid === process.geteuid?.() || (!home && uid === 0)) &&
          ((mode & 0o022) === 0 || stickyAncestor),
        "Unsafe account home ownership or ancestry."
      );
    }
    return parent;
  } catch (error) {
    await parent.close();
    throw error;
  }
}

function overlaps(a: string, b: string) {
  const within = (parent: string, candidate: string) => {
    const rel = relative(parent, candidate);
    return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
  };
  return within(a, b) || within(b, a);
}

async function privateDir(
  parent: FileHandle,
  name: string,
  { create = false, sharedRead = false } = {}
) {
  if (create) {
    await mkdir(at(parent, name), { mode: 0o700 }).catch((error: unknown) => {
      if (errno(error) !== "EEXIST") throw error;
    });
  }
  const dir = await open(at(parent, name), PIN_ENTRY | constants.O_DIRECTORY);
  try {
    const meta = await dir.stat();
    requirePack(
      meta.uid === process.geteuid?.() &&
        (await mount(dir)) === (await mount(parent)) &&
        (sharedRead ? (meta.mode & 0o7022) === 0 : (meta.mode & 0o7777) === 0o700),
      "Unsafe operator directory ownership or permissions."
    );
    return dir;
  } catch (error) {
    await dir.close();
    throw error;
  }
}

async function readArtifact(dir: FileHandle, name: string, limit: number, expected: string) {
  await using entry = await open(at(dir, name), PIN_ENTRY);
  const before = await entry.stat({ bigint: true });
  requirePack(
    before.isFile() &&
      before.nlink === 1n &&
      before.uid === BigInt(process.geteuid?.() ?? -1) &&
      (before.mode & 0o7777n) === 0o600n &&
      (await mount(entry)) === (await mount(dir)) &&
      before.size > 0n &&
      before.size <= BigInt(limit),
    "Inputs must be bounded, owner-only regular files without links."
  );
  await using file = await open(
    `/proc/self/fd/${entry.fd}`,
    constants.O_RDONLY | constants.O_NONBLOCK
  );
  const bytes = Buffer.alloc(Number(before.size));
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  const after = await file.stat({ bigint: true });
  requirePack(
    offset === bytes.length &&
      after.size === before.size &&
      after.ctimeNs === before.ctimeNs &&
      after.mtimeNs === before.mtimeNs,
    "An input changed while reading."
  );
  requirePack(
    createHash("sha256").update(bytes).digest("hex") === expected,
    "Input bytes do not match the reviewed SHA-256."
  );
  return bytes;
}

/** A path must be explicit, admitted and already tracked in HEAD, not just found by capture. */
async function trackedHead(root: string, paths: string[]) {
  await using directory = await pinRoot(root);
  await worktreeAnchor(directory);
  const git = (...args: string[]) =>
    execFileSync("git", ["--git-dir=.git", "--work-tree=.", "--literal-pathspecs", ...args], {
      cwd: gitCwd(directory),
      env: {
        LC_ALL: "C",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_NO_LAZY_FETCH: "1",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
      },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15_000,
      maxBuffer: 512 * 1024,
      killSignal: "SIGKILL",
    });
  const head = git("rev-parse", "--verify", "HEAD^{commit}").toString("ascii");
  requirePack(/^(?:[a-f0-9]{40}|[a-f0-9]{64})\n$/u.test(head), "Cannot verify Git HEAD.");
  const rows = decodeCorpusUtf8(git("ls-tree", "-z", head.trim(), "--", ...paths)).split("\0");
  requirePack(
    rows.pop() === "" && rows.length === paths.length,
    "Selection is not tracked in Git HEAD."
  );
  const tracked = new Set(
    rows.map((row) => /^100(?:644|755) blob [a-f0-9]+\t(.+)$/u.exec(row)?.[1])
  );
  requirePack(
    paths.every((path) => tracked.has(path)),
    "Selection is not a regular Git HEAD file."
  );
  return head;
}

async function sameDir(before: FileHandle, after: FileHandle) {
  const a = await before.stat({ bigint: true });
  const b = await after.stat({ bigint: true });
  requirePack(a.dev === b.dev && a.ino === b.ino, "An operator directory changed.");
}

interface OperatorLocation {
  worktreeRoot: string;
  accountHome: string;
}

async function install(pins: Static<typeof pinsSchema>, location: OperatorLocation) {
  const root = rootPath(location.worktreeRoot);
  const home = rootPath(location.accountHome);
  requirePack(
    home === location.accountHome &&
      home !== "/" &&
      !overlaps(root, join(home, ".penny", "kb-dense")) &&
      !overlaps(root, join(home, ".penny", "kb-dense-input")),
    "Operator storage must be outside the worktree and in the account home."
  );
  await using homeDir = await pinHome(home);
  await using penny = await privateDir(homeDir, ".penny", { sharedRead: true });
  await using input = await privateDir(penny, "kb-dense-input");
  const reviewBytes = await readArtifact(input, "review.json", MAX_REVIEW, pins.reviewSha256);
  const review = parseBoundedJson(reviewBytes, 32 + MAX_ROWS * 16);
  requirePack(Value.Check(reviewSchema, review), "Invalid review schema.");
  requirePack(
    review.generationId === pins.generationId && review.indexIdentity === pins.indexIdentity,
    "Review does not match the independently observed current generation."
  );
  const paths = [...new Set(review.passages.map(({ path }) => path))];
  requirePack(
    paths.every(
      (path) => isEligibleMarkdownPath(path) && sourceActivation(path) === "discovery-only"
    ),
    "Selection contains an excluded or gated path."
  );
  const artifactBytes = await readArtifact(
    input,
    "vectors.json",
    MAX_ARTIFACT,
    review.artifactSha256
  );
  const artifact = parseBoundedJson(artifactBytes, 32 + MAX_ROWS * (NOMIC_RECIPE.dimensions + 12));
  requirePack(Value.Check(artifactSchema, artifact), "Invalid passage-vector artifact.");
  requirePack(
    artifact.modelDigest === pins.modelDigest,
    "Artifact encoder digest does not match the independently pinned model."
  );
  const rows = new Map(artifact.vectors.map((row) => [row.id, row]));
  const reviewed = new Set(review.passages.map(({ id }) => id));
  requirePack(
    rows.size === artifact.vectors.length &&
      reviewed.size === review.passages.length &&
      rows.size === reviewed.size &&
      [...reviewed].every((id) => rows.has(id)),
    "Vectors and review must cover the same unique section IDs."
  );

  const head = await trackedHead(root, paths);
  const capture = async () => {
    const snapshot = await captureCorpus(root);
    requirePack(
      snapshot.worktreeId === review.corpus.worktreeId &&
        snapshot.revision === review.corpus.revision,
      "The current worktree or corpus revision does not match the review."
    );
    return snapshot;
  };
  const snapshot = await capture();
  const chosen = new Set(paths);
  const docs = snapshot.documents.filter(({ path }) => chosen.has(path));
  requirePack(docs.length === paths.length, "Selection is not admitted in the current corpus.");
  requirePack(
    docs.reduce((size, doc) => size + Buffer.byteLength(doc.text), 0) <= 1024 * 1024,
    "Selected source documents exceed the 1 MiB review envelope."
  );
  const sources = new Map(docs.map((doc) => [doc.path, doc]));
  const sections = new Map(
    buildProvenanceGraph(docs).sections.map(({ id, locator }) => [id, locator])
  );
  const vectors = review.passages.map((selection) => {
    const row = rows.get(selection.id);
    const doc = sources.get(selection.path);
    const locator = sections.get(selection.id);
    requirePack(
      doc &&
        locator?.path === selection.path &&
        doc.digest === selection.documentSha256 &&
        row &&
        row.inputSha256 === selection.inputSha256,
      "Section, source or reviewed vector binding does not match."
    );
    const text = doc.text.slice(locator.start, locator.end);
    const exactInput = NOMIC_RECIPE.documentPrefix + text;
    requirePack(
      text.trim() &&
        text.isWellFormed() &&
        Buffer.byteLength(exactInput) <= MAX_PASSAGE_BYTES &&
        sha256(exactInput) === selection.inputSha256,
      "The whole prefixed passage is out of bounds or differs from the review."
    );
    return { id: row.id, vector: row.vector };
  });
  const pack = {
    schemaVersion: 1,
    corpus: review.corpus,
    generationId: pins.generationId,
    indexIdentity: pins.indexIdentity,
    modelDigest: pins.modelDigest,
    vectors,
  };
  const bytes = Buffer.from(`${JSON.stringify(pack)}\n`);
  requirePack(bytes.byteLength <= MAX_ARTIFACT, "Installed pack byte bound exceeded.");
  // Validate with the actual consumer as well (e.g. zero norm and finite values).
  try {
    prepareVectorPack(bytes, {
      ...pack,
      eligibleSectionIds: () => reviewed,
      signal: new AbortController().signal,
    });
  } catch (error) {
    if (error instanceof ConsumerPackError)
      throw new PackError("Invalid passage vectors for the installed consumer.");
    throw error;
  }

  await using output = await privateDir(penny, "kb-dense", { create: true });
  const name = `${pack.corpus.worktreeId}.json`;
  const temp = at(output, `.stage-${randomUUID()}`);
  const staged = await open(temp, "wx", 0o600);
  try {
    await staged.chmod(0o600);
    await staged.writeFile(bytes);
    await staged.sync();
    await capture();
    requirePack((await trackedHead(root, paths)) === head, "Git HEAD changed during installation.");
    await using liveHome = await pinRoot(home);
    await using livePenny = await privateDir(liveHome, ".penny", { sharedRead: true });
    await using liveInput = await privateDir(livePenny, "kb-dense-input");
    await using liveOutput = await privateDir(livePenny, "kb-dense");
    await sameDir(input, liveInput);
    await sameDir(output, liveOutput);
    await readArtifact(liveInput, "review.json", MAX_REVIEW, pins.reviewSha256);
    await readArtifact(liveInput, "vectors.json", MAX_ARTIFACT, review.artifactSha256);
    await link(temp, at(liveOutput, name)).catch((error: unknown) => {
      if (errno(error) === "EEXIST")
        throw new PackError("A pack already exists; nothing was overwritten.");
      throw error;
    });
  } finally {
    try {
      await staged.close();
    } finally {
      await unlink(temp);
    }
  }
  return { worktreeId: pack.corpus.worktreeId, rows: vectors.length };
}

/** Only the CLI binds the real account home. The internal smoke/tests bind disposable directories. */
export async function densePackOperator(args: readonly string[], location: OperatorLocation) {
  const [command, reviewSha256, generationId, indexIdentity, modelDigest] = args;
  const pins = { reviewSha256, generationId, indexIdentity, modelDigest };
  requirePack(
    command === "install" && args.length === 5 && Value.Check(pinsSchema, pins),
    "Usage: dense-pack-install.ts install REVIEW_SHA256 CURRENT_GENERATION CURRENT_INDEX MODEL_DIGEST"
  );
  return install(pins, location);
}

export function packOperatorMessage(error: unknown): string {
  return error instanceof PackError
    ? error.message
    : "Offline pack install failed (input, worktree or filesystem unavailable).";
}
