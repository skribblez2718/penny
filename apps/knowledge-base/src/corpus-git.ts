import { execFile } from "node:child_process";
import type { FileHandle } from "node:fs/promises";
import {
  CorpusCaptureError,
  corpusPathParts,
  decodeCorpusUtf8,
  errno,
  gitCwd,
} from "./corpus-fs.js";
import { CORPUS_ROOTS, hasActiveMarkdownExtension } from "./corpus-path.js";

// Local process I/O safeguards, not service quotas. Never consume truncated Git output.
const MAX_GIT_OUTPUT_BYTES = 2 * 1024 * 1024;
const GIT_TIMEOUT_MS = 15_000;

function gitPaths(root: FileHandle, args: string[], input?: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const git = execFile(
      "git",
      [
        "--git-dir=.git",
        "--work-tree=.",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        ...args,
      ],
      {
        cwd: gitCwd(root),
        // Preserve standard global excludes, not ambient alternate indexes, Git
        // directories, command configuration, tracing, credentials, or helper paths.
        env: {
          HOME: process.env.HOME,
          XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
          LC_ALL: "C",
          GIT_TERMINAL_PROMPT: "0",
          GIT_NO_LAZY_FETCH: "1",
          GIT_OPTIONAL_LOCKS: "0",
        },
        encoding: "buffer",
        maxBuffer: MAX_GIT_OUTPUT_BYTES,
        timeout: GIT_TIMEOUT_MS,
        killSignal: "SIGKILL",
      },
      (error, stdout, stderr) => {
        // check-ignore exits 1 when no path matches. Any other failure is not evidence.
        if (error && !(input !== undefined && error.code === 1 && !error.killed)) {
          const incomplete = errno(error) === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || error.killed;
          reject(
            new CorpusCaptureError(
              incomplete ? "incomplete" : "failed",
              "Git corpus enumeration did not complete"
            )
          );
          return;
        }
        if (stderr.length !== 0) {
          reject(
            new CorpusCaptureError("incomplete", "Git reported a corpus enumeration diagnostic")
          );
          return;
        }
        try {
          const text = decodeCorpusUtf8(stdout);
          if (text && !text.endsWith("\0")) {
            throw new CorpusCaptureError("failed", "Git returned incomplete corpus paths");
          }
          resolve(text ? text.slice(0, -1).split("\0") : []);
        } catch (parseError) {
          reject(parseError);
        }
      }
    );
    if (input !== undefined) {
      git.stdin?.on("error", () => {
        reject(new CorpusCaptureError("failed", "Could not submit Git corpus paths"));
      });
      git.stdin?.end(input, "utf8");
    }
  });
}

function listFiles(
  root: FileHandle,
  selector: "--others" | "--ignored",
  roots: readonly string[]
): Promise<string[]> {
  return gitPaths(root, [
    "ls-files",
    "-z",
    "--cached",
    selector,
    "--exclude-standard",
    "--",
    ...roots,
  ]);
}

/** Check ignore rules for absent, lexically eligible paths, without opening targets. */
export async function ignoredAbsentPaths(
  root: FileHandle,
  paths: readonly string[]
): Promise<Set<string>> {
  if (!paths.length) return new Set();
  const input = `${paths.join("\0")}\0`;
  if (Buffer.byteLength(input) > MAX_GIT_OUTPUT_BYTES)
    throw new CorpusCaptureError("incomplete", "Corpus reference path limit exceeded");
  return new Set(await gitPaths(root, ["check-ignore", "--no-index", "--stdin", "-z"], input));
}

export async function listCorpusCandidates(
  root: FileHandle,
  scope: "all" | "guides" = "all"
): Promise<string[]> {
  const roots = scope === "guides" ? ["docs/agents/"] : CORPUS_ROOTS;
  const paths = await listFiles(root, "--others", roots);
  // --cached ignores the ignore rules unless --ignored is explicit. Subtract
  // these matches even when an operator force-added an otherwise ignored file.
  const ignored = new Set(await listFiles(root, "--ignored", roots));
  const candidates = new Set<string>();
  for (const path of paths) {
    if (!hasActiveMarkdownExtension(path) || ignored.has(path)) continue;
    corpusPathParts(path);
    candidates.add(path);
  }
  return [...candidates].sort();
}
