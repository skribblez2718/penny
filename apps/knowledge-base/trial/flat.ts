import { insist, markdownPath, type Sources } from "./files.js";

const terms = (value: string) => new Set(value.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/** Diagnostic only: bag-of-words over flat sections, without links, entities or reranking. */
export function flat(files: Sources, query: string) {
  insist(
    query.trim() && query.length <= 1000,
    "Expected a nonempty diagnostic query of at most 1000 characters"
  );
  const wanted = terms(query);
  const hits = [];
  for (const [path, source] of files) {
    if (!markdownPath(path) || path.endsWith("/AGENTS.md")) continue;
    let start = 0;
    const lines = source.split(/\r?\n/);
    for (let i = 1; i <= lines.length; i++) {
      if (i < lines.length && !/^#{1,6} /.test(lines[i])) continue;
      const body = lines.slice(start, i).join("\n");
      const words = terms(body);
      const score = [...wanted].filter((word) => words.has(word)).length;
      if (score) hits.push({ path, line: start + 1, score, excerpt: body.slice(0, 240) });
      start = i;
    }
  }
  return {
    comparator: "flat-section-word-overlap",
    discoveryOnly: true,
    hits: hits
      .sort(
        (a, b) =>
          b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line)
      )
      .slice(0, 8),
  };
}
