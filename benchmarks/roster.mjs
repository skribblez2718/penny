// A roster names Pi models, never routes, credentials or inference options.
import { Buffer } from "node:buffer";
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";

const literal = (value, pattern) => typeof value === "string" && pattern.test(value);
const provider = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const modelId = /^[A-Za-z0-9@~][A-Za-z0-9._:@~/+-]{0,127}$/;

export function modelEntry(value) {
  if (
    !value ||
    !literal(value.provider, provider) ||
    !literal(value.id, modelId) ||
    Object.keys(value).some((k) => !["provider", "id", "responseIds"].includes(k)) ||
    (value.responseIds !== undefined &&
      (!Array.isArray(value.responseIds) ||
        !value.responseIds.every((id) => literal(id, modelId)) ||
        new Set(value.responseIds).size !== value.responseIds.length))
  )
    throw Error("Expected one model entry {provider,id,responseIds?} using literal IDs");
  return Object.freeze({
    ...value,
    ...(value.responseIds && { responseIds: Object.freeze([...value.responseIds]) }),
  });
}

export function roster(raw) {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    !Object.keys(raw).length ||
    Object.keys(raw).length > 32
  )
    throw Error("Expected a roster of 1–32 benchmark models");
  const seen = new Set();
  return Object.freeze(
    Object.fromEntries(
      Object.entries(raw).map(([alias, value]) => {
        if (!/^[a-z][a-z0-9-]{0,40}$/.test(alias) || Object.hasOwn(Object.prototype, alias))
          throw Error("Invalid roster alias");
        const entry = modelEntry(value);
        const key = `${entry.provider}/${entry.id}`.toLowerCase();
        if (seen.has(key)) throw Error("Duplicate provider/model in roster");
        seen.add(key);
        return [alias, entry];
      })
    )
  );
}

function readRoster(file) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.size > 128 * 1024)
      throw Error("Expected a regular roster file of at most 128 KiB");
    const data = Buffer.alloc(s.size + 1);
    const size = readSync(fd, data, 0, data.length, 0);
    if (size !== s.size) throw Error("Roster file changed while reading");
    const text = data.toString("utf8", 0, size);
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      throw Error("Invalid benchmark roster JSON");
    }
    const entries = roster(raw);
    // Count JSON member names in the validated two-level schema to detect last-wins keys.
    const keys = [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(([, colon]) => colon);
    if (
      keys.length !==
      Object.values(entries).reduce((n, entry) => n + 1 + Object.keys(entry).length, 0)
    )
      throw Error("Duplicate roster alias or entry field");
    return entries;
  } finally {
    closeSync(fd);
  }
}

export function selectBenchmarkModels({
  roster: file = join(import.meta.dirname, "models.json"),
  models,
} = {}) {
  const all = readRoster(file);
  if (models === undefined) return all;
  const names = models.split(",");
  if (new Set(names).size !== names.length || names.some((name) => !Object.hasOwn(all, name)))
    throw Error("Unknown or repeated model selection; choices: " + Object.keys(all).join(", "));
  return Object.freeze(Object.fromEntries(names.map((name) => [name, all[name]])));
}
