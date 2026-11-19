import { join, posix } from "node:path";
import { Type, type Static } from "typebox";
import { Check } from "typebox/value";
import {
  fingerprint,
  insist,
  manifest,
  markdownPath,
  MAX_TEXT,
  readLocal,
  sha,
  type Sources,
} from "./files.js";

export const text = Type.String({ minLength: 1, maxLength: 2048, pattern: "\\S" });
export const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
export const pathText = Type.String({ minLength: 1, maxLength: 1024 });
export const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const lines = Type.Object(
  { path: pathText, first: positive, last: positive },
  { additionalProperties: false }
);
const closed = { additionalProperties: false };
const doc = Type.Object(
  { path: pathText, text: Type.String({ minLength: 1, maxLength: MAX_TEXT }) },
  closed
);
export const overlaySchema = Type.Object(
  {
    baseline: digest,
    review: text,
    bootstrap: doc.properties.text,
    routingDocuments: Type.Array(doc, { maxItems: 128 }),
    mappings: Type.Array(Type.Object({ from: lines, to: lines, scope: text }, closed), {
      maxItems: 16000,
    }),
  },
  closed
);
export type Overlay = Static<typeof overlaySchema>;

const routeEntry = /^- \[[^\]]+\]\(([^)]+)\): (MUST READ FOR|READ WHEN|CONSULT WHEN) .+ — .+$/;
const isRouting = (path: string) => posix.basename(path) === "AGENTS.md";
const split = (value: string) => value.split(/\r?\n/);
const spanKey = ({ path, first, last }: Static<typeof lines>) => `${path}:${first}-${last}`;

/** Route entries and remaining prose are surfaced separately, not converted into always-on rules. */
export function obligations(files: Sources) {
  const result: Array<Static<typeof lines> & { original: string }> = [];
  for (const [path, source] of files) {
    if (!isRouting(path)) continue;
    const contents = split(source);
    for (let i = 0; i < contents.length; ) {
      const line = contents[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      const start = i++;
      if (!(routeEntry.test(line) || /^\s*[-#]/.test(line))) {
        while (i < contents.length && contents[i].trim() && !/^\s*[-#]/.test(contents[i])) i++;
      }
      result.push({
        path,
        first: start + 1,
        last: i,
        original: contents.slice(start, i).join("\n"),
      });
    }
  }
  return result;
}

/** Conservative checker, not a semantic oracle or a substitute for the repository checker. */
export function incumbentBlockers(files: Sources): string[] {
  const problems: string[] = [];
  for (const [path, source] of files) {
    if (!isRouting(path) || path === "AGENTS.md") continue;
    const dir = posix.dirname(path);
    const expected = new Set(
      [...files.keys()].filter((p) => {
        if (p === path) return false;
        return (
          posix.dirname(p) === dir || (isRouting(p) && posix.dirname(posix.dirname(p)) === dir)
        );
      })
    );
    const nonblank = split(source).filter((line) => line.trim());
    if (!/^# [^#]/.test(nonblank.shift() ?? "")) problems.push(`${path}: missing H1`);
    for (const line of nonblank) {
      const link = routeEntry.exec(line)?.[1];
      if (
        !link ||
        !/^[a-zA-Z0-9_.-]+\.md$|^[a-zA-Z0-9_-]+\/AGENTS\.md$/.test(link) ||
        !expected.delete(`${dir}/${link}`)
      ) {
        problems.push(`${path}: unrecognized, missing-target or duplicate route entry`);
      }
    }
    for (const missing of expected) problems.push(`${path}: missing route for ${missing}`);
  }
  const bootstrap = files.get("AGENTS.md");
  if (!bootstrap?.trim()) problems.push("AGENTS.md: missing bootstrap");
  const topIndexes = new Set(
    [...files.keys()].filter((p) => /^docs\/(agents|penny)\/AGENTS\.md$/.test(p))
  );
  for (const match of bootstrap?.matchAll(/\[[^\]]+\]\(([^)]+)\)/g) ?? []) {
    if (!topIndexes.delete(match[1])) problems.push("AGENTS.md: invalid or duplicate index link");
  }
  for (const missing of topIndexes) problems.push(`AGENTS.md: missing route for ${missing}`);
  for (const path of files.keys()) {
    if (path === "AGENTS.md") continue;
    const dir = posix.dirname(path);
    if (!isRouting(path) && !files.has(`${dir}/AGENTS.md`))
      problems.push(`${path}: no incumbent index`);
    if (
      isRouting(path) &&
      dir !== "docs/agents" &&
      dir !== "docs/penny" &&
      !files.has(`${posix.dirname(dir)}/AGENTS.md`)
    ) {
      problems.push(`${path}: no parent index`);
    }
  }
  return problems;
}

export function inspect(files: Sources) {
  return {
    baseline: fingerprint(files),
    sources: manifest(files),
    incumbentBlockers: incumbentBlockers(files),
    obligations: obligations(files),
  };
}

const filePin = Type.Object(
  { path: pathText, digest, bytes: Type.Integer({ minimum: 0, maximum: MAX_TEXT }) },
  closed
);
const custodySchema = Type.Object({
  format: Type.Literal("penny-routing-stage-v1"),
  payload: digest,
  candidateBootstrap: digest,
  overlays: Type.Array(filePin, { maxItems: 128 }),
  routingBackups: Type.Array(filePin, { minItems: 1, maxItems: 4097 }),
});
type Custody = Static<typeof custodySchema>;

// This review aid only sees ordinary relative inline links. References inside
// examples may be intentional; other link syntax and prose still need review.
export function inactiveIndexReferences(candidate: Sources, oldRouting: Sources) {
  const references = [];
  for (const [path, source] of candidate) {
    for (const [i, line] of split(source).entries()) {
      for (const match of line.matchAll(/\]\(([a-zA-Z0-9_./-]*AGENTS\.md)(?:#[^)]*)?\)/g)) {
        if (match[1].startsWith("/")) continue;
        const target = posix.join(posix.dirname(path), match[1]);
        if (oldRouting.has(target) && !candidate.has(target))
          references.push({ path, line: i + 1, target });
      }
    }
  }
  return references;
}

export function stage(files: Sources, input: unknown) {
  insist(Check(overlaySchema, input), "Invalid transition overlay");
  const baseline = fingerprint(files);
  insist(input.baseline === baseline, "Transition overlay does not bind the current baseline");
  insist(
    input.bootstrap.trim() && input.bootstrap !== files.get("AGENTS.md"),
    "Candidate must supply a distinct active bootstrap; the original belongs in custody"
  );
  const payload = new Map([...files].filter(([path]) => !isRouting(path)));
  const legacyRouting = new Map([...files].filter(([path]) => isRouting(path)));
  const candidate = new Map([["AGENTS.md", input.bootstrap], ...payload]);
  const overlays: Sources = new Map();
  for (const { path, text: value } of input.routingDocuments) {
    insist(
      markdownPath(path) && !isRouting(path) && !candidate.has(path),
      "Routing-only documents must use new admitted non-index paths"
    );
    insist(
      Buffer.byteLength(value) <= MAX_TEXT && Buffer.from(value).toString() === value,
      "Routing overlay is too large or not exact UTF-8"
    );
    candidate.set(path, value);
    overlays.set(path, value);
  }
  insist(
    Buffer.byteLength(input.bootstrap) <= MAX_TEXT &&
      Buffer.from(input.bootstrap).toString() === input.bootstrap,
    "Invalid candidate bootstrap bytes"
  );
  const pending = new Set(obligations(files).map(spanKey));
  for (const { from, to } of input.mappings) {
    insist(pending.delete(spanKey(from)), "Duplicate or unknown original obligation span");
    const target = candidate.get(to.path);
    const contents = target ? split(target) : [];
    insist(
      to.last >= to.first &&
        to.last <= contents.length &&
        contents.slice(to.first - 1, to.last).some((s) => s.trim()),
      "Mapping target must cite a nonempty span in an active source"
    );
  }
  insist(!pending.size, `Unmapped obligations: ${[...pending].join(", ")}`);
  const custody: Custody = {
    format: "penny-routing-stage-v1",
    payload: fingerprint(payload),
    candidateBootstrap: sha(input.bootstrap),
    overlays: manifest(overlays),
    routingBackups: manifest(legacyRouting),
  };
  const output = new Map<string, string>();
  for (const [path, value] of files) output.set(`incumbent/${path}`, value);
  for (const [path, value] of candidate) output.set(`challenger/${path}`, value);
  for (const [path, value] of legacyRouting) output.set(`custody/${path}.bak`, value);
  const challenger = fingerprint(candidate);
  return {
    output,
    receipt: {
      ...custody,
      transitionReview: input.review,
      incumbent: baseline,
      challenger,
      incumbentBlockers: incumbentBlockers(files),
      inactiveIndexReferences: inactiveIndexReferences(candidate, legacyRouting),
      mappings: input.mappings,
      identicalActiveCorpus: baseline === challenger,
      conditionsEstablished: false,
    },
  };
}

/** Build a fresh rollback fixture. Never overwrite the staged or current checkout. */
export async function rollback(
  current: Sources,
  stagedBundle: string,
  input: unknown,
  reviewed?: { files: Sources; review: string }
) {
  insist(Check(custodySchema, input), "Invalid stage receipt");
  const bootstrap = current.get("AGENTS.md");
  insist(
    bootstrap !== undefined && sha(bootstrap) === input.candidateBootstrap,
    "Candidate bootstrap has drifted; manual transition review required"
  );
  const payload = new Map(current);
  payload.delete("AGENTS.md");
  const seen = new Set<string>();
  for (const pin of input.overlays) {
    insist(
      markdownPath(pin.path) && !isRouting(pin.path) && !seen.has(pin.path),
      "Invalid overlay pin"
    );
    const source = payload.get(pin.path);
    insist(
      source !== undefined && sha(source) === pin.digest && Buffer.byteLength(source) === pin.bytes,
      "Candidate routing overlay has drifted; manual transition review required"
    );
    seen.add(pin.path);
    payload.delete(pin.path);
  }
  insist(
    [...payload.keys()].every((p) => !isRouting(p)),
    "Unexpected active index on candidate; manual transition review required"
  );
  const currentPayload = fingerprint(payload);
  let result: Sources;
  if (reviewed) {
    insist(Check(text, reviewed.review), "A current-source routing review reference is required");
    insist(
      fingerprint(new Map([...reviewed.files].filter(([p]) => !isRouting(p)))) === currentPayload,
      "Reviewed incumbent must match all current source bytes and membership"
    );
    result = reviewed.files;
  } else {
    insist(
      currentPayload === input.payload,
      "Old routing backup is stale; supply a current-source reviewed incumbent"
    );
    result = new Map(payload);
    for (const pin of input.routingBackups) {
      insist(
        isRouting(pin.path) &&
          (pin.path === "AGENTS.md" || markdownPath(pin.path)) &&
          !result.has(pin.path),
        "Invalid backup pin"
      );
      const source = await readLocal(join(stagedBundle, "custody", `${pin.path}.bak`));
      insist(
        sha(source) === pin.digest && Buffer.byteLength(source) === pin.bytes,
        "Routing backup integrity mismatch"
      );
      result.set(pin.path, source);
    }
  }
  const problems = incumbentBlockers(result);
  insist(!problems.length, `Rollback routing blocked: ${problems.join("; ")}`);
  return {
    output: result,
    receipt: {
      format: "penny-routing-rollback-v1",
      method: reviewed ? "reviewed-current-source" : "unchanged-payload-backup",
      review: reviewed?.review,
      currentPayload,
      restored: fingerprint(result),
      conditionsEstablished: false,
    },
  };
}
