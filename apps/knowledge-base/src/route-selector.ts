const PROTOCOL_PREFIX = "docs/penny/";
const PROTOCOL_INDEX = "docs/penny/AGENTS.md";

/** Candidate eligibility for an already admitted path, not permission to open a file. */
export function isRouteSearchPath(path: string): boolean {
  return !path.startsWith(PROTOCOL_PREFIX) || path === PROTOCOL_INDEX;
}

// Fixed application constants, never caller input. Share the lexical selector's
// field weights and protocol exclusion with offline evaluation.
export const ROUTE_SEARCH_PATH_WHERE = `(NOT d.path STARTS WITH '${PROTOCOL_PREFIX}' OR d.path = '${PROTOCOL_INDEX}')`;
export const ROUTE_SUBSTRING_WEIGHTS = Object.freeze({ path: 2, heading: 3, body: 1 });
