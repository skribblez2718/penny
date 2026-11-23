import { join } from "node:path";
import { insist, readLocal } from "./files.js";

// Same byte budget as the active root in check_agents_links.py.
export const MAX_BOOTSTRAP_BYTES = 8192;
export function readActiveBootstrap(root: string) {
  return readLocal(join(root, "AGENTS.md"), MAX_BOOTSTRAP_BYTES);
}

// Map incumbent obligations to whole reviewed sections, without a second copy
// of the proposed prompt in code. A changed heading requires explicit remapping.
export function proposedSection(bootstrap: string, heading: string) {
  const lines = bootstrap.split(/\r?\n/u);
  const start = lines.indexOf(heading);
  insist(
    start >= 0 && start === lines.lastIndexOf(heading),
    `Missing or ambiguous proposed heading: ${heading}`
  );
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith("#")) end++;
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  return { path: "AGENTS.md", first: start + 1, last: end };
}
