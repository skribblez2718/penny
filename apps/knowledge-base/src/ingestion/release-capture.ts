import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { captureIngestionGuideCorpus } from "../corpus.js";
import {
  CorpusCaptureError,
  decodeCorpusUtf8,
  inodeIdentity,
  mountId,
  pinChild,
  pinRoot,
  readPinned,
  readPinnedDirectory,
  rootPath,
} from "../corpus-fs.js";
import { hasActiveMarkdownExtension, cleanComponent } from "../corpus-path.js";
import { compareText, identity } from "../provenance-source.js";
import { captureInventory, type CaptureManifest, type CaptureOriginal } from "./capture.js";
import {
  eligibleKey,
  isCapturePin,
  isPackageExampleOrCodeDirectory,
  isVocabularyPath,
  type CaptureSourceKey,
} from "./capture-contract.js";

const PACKAGE_SCOPE = "@earendil-works";
const PI_ENTRY_PACKAGE = "pi-coding-agent";
// Local input/descriptor bounds, not a model allowance. Refuse rather than truncate.
const MAX_TREE_ENTRIES = 16_384;
const MAX_PACKAGES = 128;
const MAX_DOCUMENTS = 4_096;
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_RELEASE_BYTES = 32 * 1024 * 1024;
// Coordinate construction allocates per line and non-ASCII code point.
const MAX_COORDINATE_MARKERS = 500_000;
const MAX_PACKAGE_METADATA_BYTES = 256 * 1024;
const MAX_PATH_COMPONENTS = 64;

export interface ReleaseCaptureInput {
  /** Trusted canonical Penny worktree root. */
  readonly projectRoot: string;
  /** Trusted PI_PACKAGE_DIR: the real installed pi-coding-agent directory. */
  readonly piPackageDir: string;
  readonly signal?: AbortSignal;
}

export interface InstalledReleasePackage {
  readonly name: string;
  readonly version: string;
  readonly documents: number;
}

export interface CapturedReleaseInput {
  readonly worktreeId: string;
  /** Content/installation precondition for this complete optimistic local observation. */
  readonly revision: string;
  readonly manifest: CaptureManifest;
  readonly originals: readonly CaptureOriginal[];
  readonly packages: readonly InstalledReleasePackage[];
  /** Ordered factual sections only. Vocabulary remains separately pinned, not submitted. */
  readonly sectionIds: readonly string[];
}

class ReadBudget {
  private entries = 0;
  private files = 0;
  private bytes = 0;
  private markers = 0;

  visit() {
    if (++this.entries > MAX_TREE_ENTRIES) this.exhausted();
  }

  documentLimit() {
    if (++this.files > MAX_DOCUMENTS) this.exhausted();
    return Math.min(MAX_DOCUMENT_BYTES, MAX_RELEASE_BYTES - this.bytes);
  }

  documentRead(bytes: Buffer) {
    this.bytes += bytes.length;
    if (this.bytes > MAX_RELEASE_BYTES) this.exhausted();
    for (const byte of bytes) {
      // Count non-ASCII UTF-8 leading bytes and newline bytes before allocating
      // coordinates. CRLF counts twice here; this is a conservative budget.
      if ((byte === 13 || byte === 10 || byte >= 0xc0) && ++this.markers > MAX_COORDINATE_MARKERS)
        this.exhausted();
    }
  }

  private exhausted(): never {
    throw new CorpusCaptureError("incomplete", "Release capture input limit exceeded");
  }
}

function requireActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new CorpusCaptureError("refused", "Release capture cancelled");
}

function refused(message: string): never {
  throw new CorpusCaptureError("refused", message);
}

function makeOriginal(
  key: CaptureSourceKey,
  bytes: Buffer,
  role: CaptureOriginal["role"] = "source"
): CaptureOriginal {
  const digest = createHash("sha256").update(bytes).digest("hex");
  // The package version is in the source key. Use byte identity for the file
  // revision so changing one file does not change every other document ID.
  const pin = { key, revision: digest, digest, byteLength: bytes.length, role };
  if (!eligibleKey("release", key) || !isCapturePin(pin)) {
    return refused("Release original has an unsupported source identity");
  }
  return { ...pin, bytes };
}

function representable(name: string) {
  // The directory iterator decodes names as UTF-8. Refuse ambiguous replacement
  // characters before any subsequent open, instead of guessing the original bytes.
  return cleanComponent(name) && !/[%\uFFFD]/u.test(name) && name.isWellFormed();
}

async function mountedChild(parent: FileHandle, name: string, mount: string) {
  const entry = await pinChild(parent, name);
  if (!entry) return;
  try {
    if ((await mountId(entry)) !== mount) refused("Release path crosses an installation mount");
    return entry;
  } catch (error) {
    await entry.close();
    throw error;
  }
}

async function ordinaryFile(parent: FileHandle, name: string, mount: string, limit: number) {
  const entry = await mountedChild(parent, name, mount);
  if (!entry) return refused("Installed package is missing required metadata or README");
  try {
    // Real package managers can hard-link files to their content store. These
    // files are admitted only under the trusted installation, then pinned by bytes.
    return await readPinned(entry, await entry.stat({ bigint: true }), limit);
  } finally {
    await entry.close();
  }
}

function packageVersion(bytes: Buffer, name: string) {
  const metadata: unknown = JSON.parse(decodeCorpusUtf8(bytes));
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    !("name" in metadata) ||
    metadata.name !== name ||
    !("version" in metadata) ||
    typeof metadata.version !== "string"
  )
    return refused("Installed package metadata does not match its package name or version");
  return metadata.version;
}

async function packages(scopePath: string, budget: ReadBudget, signal?: AbortSignal) {
  const root = await pinRoot(scopePath);
  const originals: CaptureOriginal[] = [];
  const installed: InstalledReleasePackage[] = [];
  try {
    const rootId = inodeIdentity(await root.stat({ bigint: true }));
    const mount = await mountId(root);
    let foundEntry = false;
    for await (const { name: entryName } of await readPinnedDirectory(root)) {
      requireActive(signal);
      budget.visit();
      if (installed.length >= MAX_PACKAGES) {
        throw new CorpusCaptureError(
          "incomplete",
          "Installed package count exceeds capture limits"
        );
      }
      if (!/^[a-z0-9][a-z0-9._-]*$/u.test(entryName)) {
        refused("Installed package scope has an unrecognized entry");
      }
      if (entryName === PI_ENTRY_PACKAGE) foundEntry = true;
      const entry = await mountedChild(root, entryName, mount);
      if (!entry) return refused("Installed package moved during capture");
      try {
        if (!(await entry.stat({ bigint: true })).isDirectory()) {
          refused("Installed package is not a real directory");
        }
        const name = `${PACKAGE_SCOPE}/${entryName}`;
        const version = packageVersion(
          await ordinaryFile(entry, "package.json", mount, MAX_PACKAGE_METADATA_BYTES),
          name
        );
        const before = originals.length;
        const key = (path: string): CaptureSourceKey => ({
          namespace: "package",
          packageName: name,
          packageVersion: version,
          path,
        });
        const readme = await ordinaryFile(entry, "README.md", mount, budget.documentLimit());
        budget.documentRead(readme);
        originals.push(makeOriginal(key("README.md"), readme));
        const docs = await mountedChild(entry, "docs", mount);
        if (docs) {
          try {
            await readDocs(docs, "docs", 1, key, mount, budget, originals, signal);
          } finally {
            await docs.close();
          }
        }
        installed.push({ name, version, documents: originals.length - before });
      } finally {
        await entry.close();
      }
    }
    if (!foundEntry) refused("Installed package scope does not contain Pi's entry package");
    installed.sort((a, b) => compareText(a.name, b.name));
    return { rootId, installed, originals };
  } finally {
    await root.close();
  }
}

async function readDocs(
  parent: FileHandle,
  prefix: string,
  depth: number,
  key: (path: string) => CaptureSourceKey,
  mount: string,
  budget: ReadBudget,
  originals: CaptureOriginal[],
  signal?: AbortSignal
): Promise<void> {
  for await (const dirent of await readPinnedDirectory(parent)) {
    requireActive(signal);
    budget.visit();
    const { name } = dirent;
    if (isPackageExampleOrCodeDirectory(name) || name === ".git") continue;
    if (!representable(name)) refused("Installed documentation path is ambiguous");
    const path = `${prefix}/${name}`;
    if (depth >= MAX_PATH_COMPONENTS || Buffer.byteLength(path) > 4096) {
      refused("Installed documentation path exceeds capture limits");
    }
    if (!(dirent.isDirectory() || dirent.isSymbolicLink() || hasActiveMarkdownExtension(name)))
      continue;
    const child = await mountedChild(parent, name, mount);
    if (!child) return refused("Installed documentation moved during capture");
    try {
      const info = await child.stat({ bigint: true });
      if (info.isDirectory() && dirent.isDirectory()) {
        await readDocs(child, path, depth + 1, key, mount, budget, originals, signal);
      } else if (info.isFile() && dirent.isFile() && hasActiveMarkdownExtension(name)) {
        const bytes = await readPinned(child, info, budget.documentLimit());
        budget.documentRead(bytes);
        originals.push(makeOriginal(key(path), bytes));
      } else {
        refused("Installed documentation has an unsafe or changed path");
      }
    } finally {
      await child.close();
    }
  }
}

async function observe(project: string, scope: string, signal?: AbortSignal) {
  requireActive(signal);
  const budget = new ReadBudget();
  const guides = await captureIngestionGuideCorpus(project);
  if (!guides.documents.some(({ path }) => path === "docs/agents/glossary.md")) {
    refused("Penny's source glossary is missing from the guide corpus");
  }
  const originals = guides.documents.map(({ path, text }) => {
    requireActive(signal);
    const bytes = Buffer.from(text, "utf8");
    budget.documentLimit();
    budget.documentRead(bytes);
    return makeOriginal(
      { namespace: "penny", path },
      bytes,
      isVocabularyPath(path) ? "vocabulary" : "source"
    );
  });
  const pi = await packages(scope, budget, signal);
  originals.push(...pi.originals);
  originals.sort((a, b) => compareText(JSON.stringify(a.key), JSON.stringify(b.key)));
  const manifest: CaptureManifest = {
    kind: "release",
    members: originals.map(({ bytes: _bytes, ...pin }) => pin),
  };
  const revision = identity(
    "ingestion-release-input-v1",
    guides.revision,
    pi.rootId,
    pi.installed,
    manifest
  );
  return { worktreeId: guides.worktreeId, revision, manifest, originals, packages: pi.installed };
}

/** Local capture only; no archive, provider, credential, review, or graph access. */
export async function captureReleaseInput(
  input: ReleaseCaptureInput
): Promise<CapturedReleaseInput> {
  try {
    const project = rootPath(input.projectRoot);
    const pi = rootPath(input.piPackageDir);
    const scope = dirname(pi);
    if (
      project !== input.projectRoot ||
      pi !== input.piPackageDir ||
      basename(pi) !== PI_ENTRY_PACKAGE ||
      basename(scope) !== PACKAGE_SCOPE
    ) {
      refused("Expected canonical Penny and installed Pi roots");
    }
    const captured = await observe(project, scope, input.signal);
    const confirmed = await observe(project, scope, input.signal);
    requireActive(input.signal);
    if (captured.revision !== confirmed.revision) {
      throw new CorpusCaptureError("stale", "Release inventory changed during capture");
    }
    const validated = captureInventory(captured.manifest, captured.originals);
    const factual = new Set(
      validated.documents.filter(({ pin }) => pin.role === "source").map(({ id }) => id)
    );
    return {
      ...captured,
      sectionIds: validated.sections
        .filter(({ documentId }) => factual.has(documentId))
        .map(({ id }) => id),
    };
  } catch (error) {
    if (error instanceof CorpusCaptureError) throw error;
    // Native and parser errors can expose protected paths or raw input.
    throw new CorpusCaptureError("failed", "Release documentation could not be captured");
  }
}
