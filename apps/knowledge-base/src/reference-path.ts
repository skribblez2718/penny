import { cleanComponent, isEligibleMarkdownPath } from "./corpus-path.js";
import { referenceKey, scanMarkdown } from "./provenance-markdown.js";
import { sourceCoordinates } from "./provenance-source.js";
import type { ProvenanceInput } from "./provenance-types.js";

type MarkdownScan = ReturnType<typeof scanMarkdown>;

export function authoredDestination(
  link: MarkdownScan["links"][number],
  definitions: MarkdownScan["definitions"]
) {
  const definition =
    link.syntax === "reference" ? definitions.get(referenceKey(link.target)) : undefined;
  return { definition, rawTarget: definition?.target ?? link.target };
}

export function decodeTarget(
  sourcePath: string,
  target: string
): { path: string; fragment: string | null } | "external" | "unsafe-target" {
  if (/^(?:https?:\/\/|mailto:|\/\/)/iu.test(target)) return "external";
  const hash = target.indexOf("#");
  const rawPath = hash === -1 ? target : target.slice(0, hash);
  try {
    const fragment = hash === -1 ? null : decodeURIComponent(target.slice(hash + 1)) || null;
    if (!rawPath) return { path: sourcePath, fragment };
    const parts = sourcePath.split("/").slice(0, -1);
    for (const rawPart of rawPath.split("/")) {
      const part = decodeURIComponent(rawPart.replace(/\\([()])/gu, "$1"));
      if (!cleanComponent(part)) return "unsafe-target";
      if (part === "..") {
        if (!parts.length) return "unsafe-target";
        parts.pop();
      } else if (part !== ".") parts.push(part);
    }
    return { path: parts.join("/"), fragment };
  } catch {
    return "unsafe-target";
  }
}

/** Yield only absent, lexically eligible destinations. No I/O or admission. */
export function* absentReferencePaths(documents: readonly ProvenanceInput[]): Iterable<string> {
  const admitted = new Set(documents.map(({ path }) => path));
  for (const source of documents) {
    const { links, definitions } = scanMarkdown(
      sourceCoordinates(source).lines,
      source.text.length
    );
    for (const link of links) {
      const { definition, rawTarget } = authoredDestination(link, definitions);
      if (link.syntax === "citation" || (link.syntax === "reference" && !definition)) continue;
      const target = decodeTarget(source.path, rawTarget);
      if (
        typeof target !== "string" &&
        isEligibleMarkdownPath(target.path) &&
        !admitted.has(target.path)
      )
        yield target.path;
    }
  }
}
