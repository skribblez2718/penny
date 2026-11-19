export const CORPUS_ROOTS = ["docs/agents/", "docs/penny/"];
const MAX_PATH_COMPONENTS = 64;

export function inCorpusRoots(path: string): boolean {
  return CORPUS_ROOTS.some((root) => path.startsWith(root) && path.length > root.length);
}

export function hasActiveMarkdownExtension(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".md") && !lower.endsWith(".bak.md") && !lower.endsWith(".backup.md");
}

export function cleanComponent(part: string): boolean {
  return part.length > 0 && !/[\\/:?#\p{Cc}]/u.test(part);
}

/** Lexical eligibility only. Never grants access to a working-copy path. */
export function isEligibleMarkdownPath(path: unknown): path is string {
  if (
    typeof path !== "string" ||
    !path.isWellFormed() ||
    !inCorpusRoots(path) ||
    !hasActiveMarkdownExtension(path) ||
    Buffer.byteLength(path) > 4096
  )
    return false;
  const parts = path.split("/");
  return (
    parts.length <= MAX_PATH_COMPONENTS &&
    parts.every((part) => cleanComponent(part) && part !== "." && part !== ".." && part !== ".git")
  );
}
