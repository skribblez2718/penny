import { headingSlug } from "./provenance-markdown.js";

interface HeadingAnchor {
  heading: string | null;
  anchor: string | null;
}

/** Exact graph anchors win. Only a unique repository-style separator alias may fall back. */
export function fragmentLookup<T extends HeadingAnchor>(sections: Iterable<T>) {
  const headings = [...sections];
  const exact = new Map<string, T>();
  const aliases = new Map<string, T | null>();
  const occurrences = new Map<string, number>();
  // Do not guess how inline links or HTML entities could affect alias collisions.
  const plainAliases = headings.every(
    ({ heading }) => !heading || (!heading.includes("](") && !/&(?:#|[a-z])/iu.test(heading))
  );
  for (const section of headings) {
    if (section.anchor === null || section.heading === null) continue;
    exact.set(section.anchor, section);
    if (!plainAliases) continue;
    // Compare against the repository link checker's heading convention. Only
    // bridge separator differences, not changes from markup or entity rendering.
    const base = section.heading
      .toLowerCase()
      .replace(/[`*_~]/gu, "")
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .replace(/[\s-]+/gu, "-")
      .replace(/^-|-$/gu, "");
    const separatorAlias = headingSlug(section.heading.replace(/\s/gu, " "))
      .replace(/-+/gu, "-")
      .replace(/^-|-$/gu, "");
    if (!base) continue;
    const ordinal = occurrences.get(base) ?? 0;
    occurrences.set(base, ordinal + 1);
    aliases.set(base, aliases.has(base) || base !== separatorAlias ? null : section);
    // A duplicate cannot gain a fallback by guessing its normalized suffix; that
    // spelling also makes a different heading's matching alias ambiguous.
    if (ordinal > 0) aliases.set(`${base}-${ordinal}`, null);
  }
  return (fragment: string): T | undefined =>
    exact.get(fragment) ?? aliases.get(fragment) ?? undefined;
}
