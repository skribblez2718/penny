import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { IsObject, IsUnion, type TSchema } from "typebox";

import { canonicalJson } from "./checkpointer.js";
import { PLAYBOOK_REGISTRY, resolvePlaybook } from "./playbooks/registry.js";

const START = "<!-- PENNY:GENERATED-INVOCATION:START -->";
const END = "<!-- PENNY:GENERATED-INVOCATION:END -->";

export interface InvocationManifestOptions {
  readonly projectRoot: string;
  readonly check?: boolean;
}

function packageDocument(
  projectRoot: string,
  skill: string,
  file: "SKILL.md" | "resources/reference.md"
): string {
  const root = realpathSync(projectRoot);
  const skillsRoot = path.join(root, ".pi", "skills");
  const skillRoot = path.join(skillsRoot, skill);
  const target = path.join(skillRoot, file);
  const stat = existsSync(target) ? lstatSync(target) : undefined;
  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync(target) !== target) {
    throw new Error(`unsafe or missing ${file} for '${skill}'`);
  }
  return target;
}

function renderInvocation(skill: string): string {
  const registration = resolvePlaybook(skill);
  if (registration?.ingress !== "skill" || registration.caller_documentation === undefined) {
    throw new Error(`generic skill '${skill}' lacks caller-documentation registration`);
  }
  const doc = registration.caller_documentation;
  const request = registration.contract.io.request;
  const ports = [
    request,
    ...registration.contract.io.input_ports,
    ...registration.contract.io.active_output_ports,
  ];
  const portLines = ports.map(
    (port) =>
      `- \`${port.name}\` — ${port.direction}/${port.transport}; schema \`${port.schema_id}\` v${port.schema_version_required}; ${port.min_items}..${port.max_items} item(s)${port.artifact_kind === null ? "" : `; artifact kind ${port.artifact_kind}`}.`
  );
  return [
    START,
    "",
    "## Invocation",
    "",
    "This block is generated from the active runtime registration, its real caller constraints schema, and contract I/O. Do not edit it by hand.",
    "",
    "<!-- prettier-ignore -->",
    "```ts",
    "skill({",
    `  skill_name: ${JSON.stringify(skill)},`,
    `  goal: ${JSON.stringify(doc.example.goal)},`,
    `  constraints: ${canonicalJson(doc.example.constraints)},`,
    "});",
    "```",
    "",
    `The request port is \`${request.schema_id}\` v${request.schema_version_required}. ${doc.semantic_caveat}`,
    "",
    "### Contract I/O",
    "",
    ...portLines,
    "",
    "See [Worker contract names](resources/reference.md#worker-contract-names) for phase result schemas. These are separate from caller constraints and product ports.",
    "",
    "### Runtime constraints schema",
    "",
    "<!-- prettier-ignore -->",
    "```json",
    JSON.stringify(doc.constraints_schema, null, 2),
    "```",
    "",
    END,
  ].join("\n");
}

function replaceInvocationBlock(source: string, rendered: string): string {
  const starts = source.split(START).length - 1;
  const ends = source.split(END).length - 1;
  if (starts === 1 && ends === 1) {
    const begin = source.indexOf(START);
    const end = source.indexOf(END, begin);
    if (end < begin) throw new Error("invocation generation markers are reversed");
    const finish = end + END.length;
    return `${source.slice(0, begin)}${rendered}${source.slice(finish)}`;
  }
  if (starts !== 0 || ends !== 0)
    throw new Error("invocation generation markers must be paired exactly once");

  // One-time migration of an old handwritten Invocation section. "Invocation Boundary" is
  // intentionally excluded: it is policy prose, not a callable contract.
  const heading = /^## Invocation\s*$/m.exec(source);
  if (heading?.index !== undefined) {
    const begin = heading.index;
    const next = /^##\s+/gm;
    next.lastIndex = begin + heading[0].length;
    const match = next.exec(source);
    const finish = match?.index ?? source.length;
    return `${source.slice(0, begin)}${rendered}\n\n${source.slice(finish)}`;
  }
  const boundary = /^## Invocation Boundary\s*$/m.exec(source);
  if (boundary?.index === undefined)
    throw new Error("skill manifest has no Invocation heading or boundary");
  const next = /^##\s+/gm;
  next.lastIndex = boundary.index + boundary[0].length;
  const following = next.exec(source);
  const insertAt = following?.index ?? source.length;
  return `${source.slice(0, insertAt)}${rendered}\n\n${source.slice(insertAt)}`;
}

// Documentation follows skill ingress, not child-workflow eligibility or model visibility.
export const DOCUMENTED_SKILL_INGRESS_NAMES = [...PLAYBOOK_REGISTRY.values()]
  .filter((registration) => registration.ingress === "skill")
  .map((registration) => registration.name)
  .sort();

function phaseDetailFields(schema: TSchema): string[] {
  if (IsUnion(schema)) return [...new Set(schema.anyOf.flatMap(phaseDetailFields))].sort();
  if (IsObject(schema)) return Object.keys(schema.properties).sort();
  throw new Error("unsupported phase details schema in worker vocabulary");
}

const WORKER_START = "<!-- PENNY:GENERATED-WORKER-VOCABULARY:START -->";
const WORKER_END = "<!-- PENNY:GENERATED-WORKER-VOCABULARY:END -->";

/** Write the executable phase names beside each skill's semantic contract, not into worker prompts. */
export function generateSkillWorkerReferences(options: InvocationManifestOptions): void {
  for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
    const registration = resolvePlaybook(skill);
    if (registration?.worker.kind !== "catalog-agent")
      throw new Error(`missing worker phases: ${skill}`);
    const rows = [...registration.worker.phases].map(([phase, entry]) => {
      const guidance = `${entry.agent}-${entry.guidance_state_id ?? phase}.md`;
      const keys = phaseDetailFields(entry.schema)
        .map((key) => `\`${key}\``)
        .join(", ");
      const projection = entry.result_projection?.declaration.schema_id;
      return `- [\`${phase}\`](../assets/prompts/${guidance}) · ${entry.agent} · \`${entry.result_schema_id}\` (version ${entry.result_schema_version})${projection === undefined ? "" : `; host projection \`${projection}\``}: ${keys}.`;
    });
    const block = [
      WORKER_START,
      "",
      "## Worker contract names",
      "",
      "Generated from the active registration. Each row names a worker phase, agent, result schema ID, and its top-level detail keys across all branches. These are not caller parameters or a template: the linked prompt and closed schema determine which keys apply together. `confidence` travels alongside the details. See [Invocation](../SKILL.md#invocation) for request and product ports.",
      "",
      ...rows,
      "",
      WORKER_END,
    ].join("\n");
    const target = packageDocument(options.projectRoot, skill, "resources/reference.md");
    const current = readFileSync(target, "utf8");
    const start = current.indexOf(WORKER_START),
      end = current.indexOf(WORKER_END);
    const hasBothMarkers = start !== -1 && end !== -1;
    if (
      (!hasBothMarkers && (start !== -1 || end !== -1)) ||
      end < start ||
      start !== current.lastIndexOf(WORKER_START) ||
      end !== current.lastIndexOf(WORKER_END)
    )
      throw new Error(`invalid worker vocabulary markers for '${skill}'`);
    const next =
      start === -1
        ? `${current.trimEnd()}\n\n${block}\n`
        : current.slice(0, start) + block + current.slice(end + WORKER_END.length);
    if (next === current) continue;
    if (options.check) throw new Error(`generated worker vocabulary drifted for '${skill}'`);
    writeFileSync(target, next, "utf8");
  }
}

/** Generate or check every skill-ingress invocation, independent of discovery visibility. */
export function generateSkillInvocationManifests(options: InvocationManifestOptions): void {
  for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
    const target = packageDocument(options.projectRoot, skill, "SKILL.md");
    const current = readFileSync(target, "utf8");
    const next = replaceInvocationBlock(current, renderInvocation(skill));
    if (options.check === true) {
      if (next !== current) throw new Error(`generated Invocation block drifted for '${skill}'`);
    } else if (next !== current) {
      writeFileSync(target, next, "utf8");
    }
  }
}
