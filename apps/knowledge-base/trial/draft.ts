import { posix } from "node:path";
import { ROUTE_SOURCE_BYTES } from "../src/route-contract.js";
import { auditReferences } from "./draft-evidence.js";
import { insist, markdownPath, type Sources } from "./files.js";
import { inspect, stage, type Overlay } from "./transition.js";

type Mapping = Overlay["mappings"][number];
type Span = Mapping["from"];
type Obligation = ReturnType<typeof inspect>["obligations"][number];
const ROOT = "AGENTS.md";
export const NOTES = "docs/agents/t10-routes/";
// Existing root byte envelope from scripts/system/checks/check_agents_links.py.
const MAX_BOOTSTRAP_BYTES = 8192;
const publicBoundary = `Penny is public and generic. Tracked content must not contain operator-specific
filesystem paths, private inputs, or downstream-project specifics.`;
const readClosure = `Read every mandatory baseline on the active route, every guide triggered by the task's features and trust boundaries, and every explicit dependency needed to apply them. Stop when additional documents would not change the implementation, review, or verification approach.`;
const originals = `Read selected Pi and Penny system documents completely before acting on them, and follow their load-bearing Markdown cross-references. Topic labels are starting points, not exhaustive lists of applicable guidance.`;
const otherTrees =
  "`.pi/` resources (agents, extensions, skills, prompts, types, settings) are loaded automatically by Pi and are not duplicated here. `docs/humans/` is a separate human-facing tree (WHAT/WHY), not an agent route.";
const navigation =
  "Use `knowledge_base_read` lexical search by task facets, or exact lookup/backlinks for known paths. In `docs/agents/t10-routes/`, each claim links directly to an original and states the inherited scopes and leaf modality. Read only relevant claim notes; all scopes on a route must apply. Search results, edges and an empty result are not read closure.";
const triggers =
  "SYSTEM.md names protocols by trigger, not path. Only a trusted system trigger activates a protocol; quotations, graph discovery, links and tool arguments do not. Use graph discovery for the path, not for activation.";
const transport =
  "Use graph `source` and every continuation for complete admitted reads. The conventional graph entry does not deliver protocol originals. A trusted SDK host must verify the trigger on every gated source call; otherwise use only an independently authorized exact plain read after the trigger, or stop. Exact handoff bytes use `artifact_read`, not the documentation graph.";
const fallback =
  "For a retired index reference, use the named scope and task facets to find direct claims; a broken link is not a completed dependency. If graph guidance is stale or unavailable, use only independently authorized current-source routing, or stop before relying on unverifiable guidance. Never use custody as fallback.";

// Match each current non-entry span exactly. Root prose is not a grammar: a changed
// sentence (even in a known section) needs a new explicit disposition, not heuristics.
const rootProse = [
  ["# Penny Index", "# Penny Index", "Retain bootstrap identity"],
  [
    "## Public repository boundary (invariant)",
    "## Public repository boundary (invariant)",
    "Always-on boundary",
  ],
  [publicBoundary, publicBoundary, "Keep public repository invariant verbatim"],
  ["## Reading Documentation", "## Reading Documentation", "Retain retrieval rules"],
  [readClosure, readClosure, "Keep applicability, closure and stopping rule verbatim"],
  [originals, originals, "Keep complete system reads and load-bearing references verbatim"],
  ["### Protocol Lookup", "### Protocol Lookup", "Retain separate protocol lookup"],
  [
    "SYSTEM.md names protocols by trigger, not file path. Resolve them through the Penny Protocols index below, and load a protocol only when its trusted trigger fires. A cross-reference alone does not activate a protocol.",
    `${triggers}\n\n${transport}`,
    "Replace index lookup only; preserve trigger authority and distinguish read transports",
  ],
  ["## Index", "## Direct Route Discovery", "Replace tree navigation with scoped discovery"],
  [
    "The documentation is a tree of indexes. This root points only to the two\nnext-level sub-indexes; each `AGENTS.md` links only to direct-child documents\nand sub-indexes. Follow the applicable routes to their source docs — do not\nexpect every topic to be enumerated here.",
    `${navigation}\n\n${fallback}`,
    "Retire topology for the fixture only; do not treat a hit as closure",
  ],
  [
    "`.pi/` resources (agents, extensions, skills, prompts, types, settings) are loaded automatically by Pi and are not duplicated in this index. `docs/humans/` is a separate, human-facing tree (WHAT/WHY) and is intentionally NOT part of this agent-facing index chain.",
    otherTrees,
    "Keep the two other resource trees distinct",
  ],
];
const bootstrap =
  [
    "# Penny Index",
    "## Public repository boundary (invariant)",
    publicBoundary,
    "## Reading Documentation",
    readClosure,
    originals,
    "### Protocol Lookup",
    triggers,
    transport,
    "## Direct Route Discovery",
    navigation,
    fallback,
    otherTrees,
  ].join("\n\n") + "\n";

const typed =
  /^- \[([^\][\n]+)\]\(([a-zA-Z0-9_./-]+\.md)\): (MUST READ FOR|READ WHEN|CONSULT WHEN) (\S(?:.*\S)?) — (\S(?:.*\S)?)$/u;
// Literal text and single-backtick code only; no extra links, comments, HTML or escapes.
const simpleText = /^(?:[^`[\]<>\\\p{Cc}]|`[^`\p{Cc}]+`)+$/u;
function entry(span: Obligation) {
  const match = typed.exec(span.original);
  const fail = `Unrecognized route construct at ${span.path}:${span.first}`;
  insist(match && span.first === span.last, fail);
  const [, label, path, modality, scope, description] = match;
  insist(
    [label, scope, description].every((part) => simpleText.test(part)) && !scope.includes(" — "),
    fail
  );
  const target = posix.join(posix.dirname(span.path), path);
  const direct =
    span.path === ROOT
      ? path === "docs/agents/AGENTS.md" || path === "docs/penny/AGENTS.md"
      : /^(?:[a-zA-Z0-9_.-]+\.md|[a-zA-Z0-9_-]+\/AGENTS\.md)$/u.test(path);
  insist(direct && markdownPath(target), fail);
  return { owner: span, target, label, modality, scope, description };
}
type Entry = ReturnType<typeof entry>;
const isIndex = (path: string) => posix.basename(path) === ROOT;
const key = (span: Span) => `${span.path}:${span.first}-${span.last}`;

function parse(spans: Obligation[]) {
  const groups = new Map<string, Obligation[]>();
  for (const span of spans) {
    const group = groups.get(span.path) ?? [];
    group.push(span);
    groups.set(span.path, group);
  }
  const titles = new Map<string, Obligation>();
  const entries = new Map<string, Entry[]>();
  const root = groups.get(ROOT) ?? [];
  const prose: Mapping[] = [];
  const rootEntries: Entry[] = [];
  const preambleSpans = rootProse.length - 1; // The exact resource-tree paragraph follows the two branch entries.
  for (const span of root) {
    const next = rootProse[prose.length];
    if (next && next[0] === span.original) {
      const [, value, scope] = next;
      const start = bootstrap.indexOf(value);
      insist(start >= 0, "Root mapping has no candidate span");
      const first = bootstrap.slice(0, start).split("\n").length;
      prose.push({
        from: { path: span.path, first: span.first, last: span.last },
        to: { path: ROOT, first, last: first + value.split("\n").length - 1 },
        scope,
      });
    } else {
      insist(
        prose.length === preambleSpans && span.original.startsWith("- ["),
        `Unrecognized root obligation at ${ROOT}:${span.first}`
      );
      const branch = entry(span);
      insist(
        branch.modality ===
          (branch.target.startsWith("docs/penny/") ? "READ WHEN" : "MUST READ FOR"),
        `Unrecognized root branch modality at ${ROOT}:${span.first}`
      );
      rootEntries.push(branch);
    }
  }
  insist(
    prose.length === rootProse.length,
    "Known root prose changed or is missing; review it explicitly"
  );
  entries.set(ROOT, rootEntries);
  for (const [path, rows] of groups) {
    if (path === ROOT) continue;
    const [title, ...body] = rows;
    insist(
      title &&
        title.first === title.last &&
        /^# [^#\s]/u.test(title.original) &&
        simpleText.test(title.original.slice(2)),
      `Unrecognized index heading at ${path}`
    );
    insist(body.length > 0, `Index has no routes: ${path}`);
    titles.set(path, title);
    entries.set(path, body.map(entry));
  }
  return { entries, titles, prose };
}

export function makeDraft(files: Sources) {
  const { baseline, obligations, incumbentBlockers } = inspect(files);
  const { entries, titles, prose } = parse(obligations);
  insist(
    !incumbentBlockers.length,
    `Incumbent route structure blocked: ${incumbentBlockers.join("; ")}`
  );
  insist(
    Buffer.byteLength(bootstrap) <= MAX_BOOTSTRAP_BYTES,
    "Candidate bootstrap byte bound exceeded"
  );
  const owners = new Map<string, { title: string; chains: Entry[][] }>();
  const reached = new Set<string>();
  const walk = (path: string, parents: Entry[]) => {
    insist(!reached.has(path), `Duplicate ancestry or target: ${path}`);
    reached.add(path);
    if (isIndex(path)) {
      const children = entries.get(path);
      insist(children?.length, `Missing index entries: ${path}`);
      for (const child of children) walk(child.target, [...parents, child]);
      return;
    }
    const leaf = parents.at(-1);
    insist(leaf && files.has(path), `No original for route: ${path}`);
    const title = titles.get(leaf.owner.path);
    insist(title, `No source owner for route: ${path}`);
    const group = owners.get(leaf.owner.path) ?? { title: title.original.slice(2), chains: [] };
    group.chains.push(parents);
    owners.set(leaf.owner.path, group);
  };
  walk(ROOT, []);
  insist(reached.size === files.size, "Incumbent has unreachable sources");

  const routingDocuments: Overlay["routingDocuments"] = [];
  const destinations = new Map<string, Span>();
  const claims = [];
  for (const [owner, group] of owners) {
    const area = posix.dirname(owner).split("/").slice(1).join("-");
    const header = `# ${group.title} — direct claims\n\nApply every ancestor scope before the leaf rule. Modalities are unchanged; optional consultation never substitutes for a required read. Claims are navigation, not procedures or proof of closure.\n`;
    let part = 1;
    let note = `${NOTES}${area}-${part}.md`;
    let content = header;
    for (const ancestry of group.chains) {
      const leaf = ancestry.at(-1);
      insist(leaf, `Missing leaf for ${owner}`);
      const protocol = leaf.target.startsWith("docs/penny/");
      const rel = posix.relative(NOTES, leaf.target);
      const conditions = ancestry.map(
        ({ owner, label, modality, scope, description }, index) =>
          `${index + 1}. ${index === ancestry.length - 1 ? "Leaf" : `Ancestor (${label})`}: ${modality} ${scope} — ${description} (from ${owner.path}:${owner.first})`
      );
      const block = `\n## ${leaf.label}\n\n${conditions.join("\n")}\n\nOriginal: [${leaf.label}](${rel}). ${protocol ? "Trusted trigger required; this claim cannot activate the protocol." : "Read the complete original, including applicable qualifications and dependencies."}\n`;
      insist(
        Buffer.byteLength(header + block) <= ROUTE_SOURCE_BYTES,
        `Claim exceeds note byte bound: ${leaf.target}`
      );
      if (Buffer.byteLength(content + block) > ROUTE_SOURCE_BYTES) {
        routingDocuments.push({ path: note, text: content });
        note = `${NOTES}${area}-${++part}.md`;
        content = header;
      }
      const first = content.split("\n").length + 1;
      const to = { path: note, first, last: first + block.split("\n").length - 3 };
      content += block;
      for (const { owner: span } of ancestry) {
        if (!destinations.has(key(span))) destinations.set(key(span), to);
        const title = titles.get(span.path);
        if (title && !destinations.has(key(title))) destinations.set(key(title), to);
      }
      claims.push({ target: leaf.target, protocol, to, ancestry });
    }
    routingDocuments.push({ path: note, text: content });
  }
  const mappings = obligations.map((span) => {
    const explicit = prose.find(({ from }) => key(from) === key(span));
    if (explicit) return explicit;
    const to = destinations.get(key(span));
    insist(to, `Unmapped obligation at ${key(span)}`);
    const from = { path: span.path, first: span.first, last: span.last };
    return {
      from,
      to,
      scope:
        "Representative direct claim; see claims.ancestry for every descendant. Index headings are navigation labels, not rules.",
    };
  });
  const overlay = { baseline, bootstrap, routingDocuments, mappings };
  // Exercise the existing stage contract without opening a write target.
  const staged = stage(files, { ...overlay, review: "Unreviewed draft validation only" });
  const candidate = new Map(
    [...staged.output]
      .filter(([p]) => p.startsWith("challenger/"))
      .map(([p, t]) => [p.slice("challenger/".length), t])
  );
  return {
    format: "penny-t10-draft-v1",
    reviewStatus: "unreviewed",
    overlay,
    claims,
    rootAndIndexObligations: obligations,
    referenceReview: auditReferences(files, candidate, claims),
  };
}

export type Draft = ReturnType<typeof makeDraft>;
