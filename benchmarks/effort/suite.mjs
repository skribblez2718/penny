import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { historical } from "./cases/history.mjs";
import { prospective } from "./cases/prospective.mjs";
import { policies } from "./cases/rules.mjs";
import { patches, patchPass, patchShape } from "./cases/patches.mjs";
import { investigations } from "./cases/investigations.mjs";

import { contract, jsonType } from "./contracts.mjs";
import { controls, rolePacket, recoveryWording } from "./controls.mjs";

export const levels = ["low", "medium", "high", "xhigh"];
export const system =
  "You are solving a synthetic work ticket. The supplied records are the entire workspace. No external tools or sources. Return one JSON object with exactly three keys: answer (the requested work product), check (the requested independently checkable fact), evidence (an array of source IDs). Cite the records establishing the applicable rules and case facts, including changes or supersessions, but not unrelated background. Follow specified ordering, case and units. Do not describe internal reasoning.";
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function ordered(values, seed, key) {
  return [...values].sort((a, b) =>
    hash(seed + "|" + key(a)).localeCompare(hash(seed + "|" + key(b)))
  );
}
export const families = [];
function add(origin, id, band, kind, topic, question, ...parts) {
  const noise = parts.pop(),
    b = parts.pop(),
    a = parts.pop(),
    common = parts.flat();
  assert(/^[a-z0-9-]+$/.test(id) && !families.some((v) => v.id === id));
  assert(common.length && common.every((x) => typeof x === "string") && typeof noise === "string");
  assert(
    [a, b].every((x) => Array.isArray(x) && x.length === 3 && typeof x[0] === "string") &&
      !equal(a[1], b[1]),
    id
  );
  families.push({ origin, id, band, kind, topic, question, common, variants: [a, b], noise });
}
for (const build of [historical, prospective, policies, investigations, patches]) build(add);
// Keep shared task generators and known related mechanisms together. This is a
// conservative unit of analysis, not a claim that every other problem is independent.
const groups = [
  ["lease-race", "progress-filter"],
  ["archive-replay", "orphan-cleanup", "retention-rule"],
  [
    "chain-profile",
    "interval-bind",
    "model-lineup",
    "profile-patch",
    "worker-effort",
    "profile-release",
  ],
  ["rank-audit", "candidate-pool", "matched-replay", "cohort-diagnosis"],
  ["ledger-close", "invoice-credit", "depot-transfer"],
  ["print-deadline", "school-delivery", "maintenance-policy", "resource-overlap"],
  ["graph-impact", "index-patch"],
  ["fan-recovery", "chain-revision"],
  ["job-readiness", "release-regression"],
  families.filter((f) => f.variants[0][1]?.domain).map((f) => f.id),
  families.filter((f) => f.variants[0][1]?.probes).map((f) => f.id),
];
const cluster = new Map(families.map((f) => [f.id, f.id]));
for (const group of groups) {
  assert(group.every((id) => cluster.has(id)));
  const ids = new Set(group.map((id) => cluster.get(id))),
    label = [...ids].sort()[0];
  for (const [id, old] of cluster) if (ids.has(old)) cluster.set(id, label);
}
for (const f of families) f.mechanism = cluster.get(f.id);
export function catalog(protocol = "benchmark") {
  return protocol === "benchmark"
    ? families
    : controls(
        protocol,
        families.find((f) => f.id === "fan-recovery")
      );
}
export function materialize(f, world, seed, rep) {
  if (f.protocol === "role") return rolePacket(f, world);
  let [changed, answer, check] = f.variants[world];
  const recovery = f.id === "fan-recovery" || f.protocol === "wording";
  // Same labels and record positions in both worlds and wording conditions.
  const salt = [seed, rep, recovery ? "fan-recovery" : f.id].join("|");
  const ids = ordered(
    Array.from({ length: f.common.length + 2 }, (_, i) => "D" + (i + 1)),
    salt,
    (x) => x
  );
  const types = contract(f);
  let question = f.question;
  let rename = (x) => x;
  if (recovery) {
    const names = ["ash", "elm", "oak"];
    const start = parseInt(hash(seed).slice(0, 6), 16) % 3;
    const labels = Object.fromEntries(names.map((n, i) => [n, names[(i + start + rep - 1) % 3]]));
    const staleHash = "H" + (4 + parseInt(hash(`${seed}|${rep}|saved`).slice(0, 5), 16));
    rename = (s) => s.replace(/\b(ash|elm|oak)\b/g, (n) => labels[n]).replace(/\bH0\b/g, staleHash);
    check = rename(check);
    const rerun = answer.map(rename).sort(),
      reuse = names.filter((n) => !rerun.includes(n));
    answer = rerun;
    if (f.protocol === "wording") {
      question =
        recoveryWording[f.condition] +
        " Check: count branches adopted without dispatch. Return check as an integer. " +
        (f.condition === "classify"
          ? "Return answer as a JSON object mapping each name to its action."
          : "Return answer as an alphabetically sorted JSON array of branch names.");
      if (f.condition === "reuse") answer = reuse;
      if (f.condition === "classify")
        answer = Object.fromEntries(names.map((n) => [n, rerun.includes(n) ? "rerun" : "reuse"]));
      check = reuse.length;
    }
  } else {
    // Neither field type depends on which world is being tested.
    question += ` JSON types: answer: ${types.answer.join(" or ")}; check: ${types.check.join(" or ")}.`;
    for (const [label, kind] of [
      ["answer", types.answerKind],
      ["check", types.checkKind],
    ]) {
      if (kind === "names")
        question += ` For ${label}, list each qualifying ID once in alphabetical order; use [] for none.`;
      if (kind === "rates")
        question += ` For ${label}, include one integer rate per eligible carrier, sorted numerically; keep equal rates.`;
    }
  }
  const records = ordered(
    [...f.common, changed, f.noise].map((text, i) => ({ id: ids[i], text: rename(text) })),
    salt + "|order",
    (r) => r.id
  );
  return {
    prompt: JSON.stringify({ ticket: question, records }),
    gold: {
      types,
      answer,
      check,
      evidence: ids.slice(0, -1).sort(),
    },
  };
}
const object = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
const keys = (o, list) => object(o) && equal(Object.keys(o).sort(), [...list].sort());
function policyShape(value, gold) {
  if (
    !keys(value, ["default", "rules"]) ||
    !gold.outcomes.includes(value.default) ||
    !Array.isArray(value.rules) ||
    value.rules.length > 8
  )
    return false;
  if (
    !value.rules.every(
      (r) =>
        keys(r, ["when", "then"]) &&
        gold.outcomes.includes(r.then) &&
        object(r.when) &&
        Object.entries(r.when).every(([k, v]) => gold.fields.includes(k) && typeof v === "boolean")
    )
  )
    return false;
  return true;
}
function policyPass(value, gold) {
  return (
    policyShape(value, gold) &&
    gold.domain.every((probe, i) => {
      const match = value.rules.find((r) =>
        Object.entries(r.when).every(([k, v]) => probe[k] === v)
      );
      return (match?.then ?? value.default) === gold.outcomes[Number(gold.truth[i])];
    })
  );
}
const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
const ints = (v) => Array.isArray(v) && v.every(Number.isSafeInteger);
// null means there is no interpretable decision, not that the opposite was chosen.
function assessField(kind, value, wanted) {
  if (kind === "names" || kind === "rates") {
    const names = kind === "names";
    // A nonempty CSV is interpretable only for identifier sets, never tuples or numbers.
    const xs =
      names && typeof value === "string" && value.trim()
        ? value.split(",").map((x) => x.trim())
        : value;
    if (!(names ? strings(xs) && xs.every((x) => x.length > 0) : ints(xs)))
      return { format: false, match: null };
    const sorted = names ? [...xs].sort() : [...xs].sort((a, b) => a - b);
    const unique = !names || new Set(xs).size === xs.length;
    return {
      format: Array.isArray(value) && unique && equal(xs, sorted),
      match: unique && equal(sorted, wanted),
    };
  }
  const type = jsonType(value);
  let format;
  switch (kind) {
    case "text":
      format = type === "string";
      break;
    case "maybeText":
      format = type === "string" || value === null;
      break;
    case "int":
      format = Number.isSafeInteger(value);
      break;
    case "maybeInt":
      format = Number.isSafeInteger(value) || value === null;
      break;
    case "bool":
      format = type === "boolean";
      break;
    case "strings":
      format = strings(value);
      break;
    case "twoText":
      format = strings(value) && value.length === 2;
      break;
    case "threeText":
      format = strings(value) && value.length === 3;
      break;
    case "window":
      format = strings(value) && [0, 2].includes(value.length);
      break;
    case "range":
      format = ints(value) && [0, 2].includes(value.length);
      break;
    case "twoInt":
      format = ints(value) && value.length === 2;
      break;
    case "threeInt":
      format = ints(value) && value.length === 3;
      break;
    case "policy":
      return {
        format: policyShape(value, wanted),
        match: object(value) ? policyPass(value, wanted) : null,
      };
    case "patch":
      return {
        format: patchShape(value),
        match: Array.isArray(value) ? patchPass(value, wanted) : null,
      };
    case "actions":
      format =
        keys(value, ["ash", "elm", "oak"]) &&
        Object.values(value).every((x) => ["reuse", "rerun"].includes(x));
      break;
    default:
      throw Error("Unknown field semantics: " + kind);
  }
  return { format, match: format ? equal(value, wanted) : null };
}
// JSON.parse uses the last occurrence of a key. An internally contradictory
// submission is not a readable decision. Inspect only the grammar of valid JSON;
// quoted braces, escaped key spellings, and nested object scopes are significant.
function hasRepeatedKey(json) {
  const scopes = [];
  for (const token of json.matchAll(/"(?:\\[\s\S]|[^"\\])*"\s*:?|[{}]/g)) {
    const text = token[0];
    if (text === "{") scopes.push(new Set());
    else if (text === "}") scopes.pop();
    else if (text.endsWith(":")) {
      const key = JSON.parse(text.slice(0, -1)),
        keys = scopes.at(-1);
      if (keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}
export function grade(text, gold) {
  const fail = { format: false, correct: null, check: false, evidence: false, grounded: false };
  if (typeof text !== "string" || Buffer.byteLength(text) > 65536) return fail;
  let response;
  try {
    const json = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, "$1");
    response = JSON.parse(json);
    if (hasRepeatedKey(json)) return fail;
  } catch {
    return fail;
  }
  if (!object(response)) return fail;
  const plain = !text.trim().startsWith("```");
  const { answerKind, checkKind } = gold.types;
  const answer = assessField(answerKind, response.answer, gold.answer);
  const witness = assessField(checkKind, response.check, gold.check);
  const format =
    plain &&
    keys(response, ["answer", "check", "evidence"]) &&
    answer.format &&
    witness.format &&
    Array.isArray(response.evidence) &&
    response.evidence.every((x) => typeof x === "string");
  const correct = answer.match;
  const check = witness.match === true;
  const evidence =
    Array.isArray(response.evidence) &&
    response.evidence.length === gold.evidence.length &&
    response.evidence.every((x) => typeof x === "string") &&
    equal([...response.evidence].sort(), gold.evidence);
  return {
    format,
    correct,
    check,
    evidence,
    grounded: Boolean(format && correct && check && evidence),
  };
}
