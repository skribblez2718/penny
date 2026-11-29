import { isDeepStrictEqual as equal } from "node:util";

// Apply a data-only JSON Patch subset to a private object; never execute returned code.
export function patchShape(ops) {
  if (!Array.isArray(ops) || ops.length > 12) return false;
  return ops.every((item) => {
    if (
      !item ||
      !["add", "remove", "replace"].includes(item.op) ||
      typeof item.path !== "string" ||
      !/^\/(?:[a-z][a-zA-Z0-9]{0,31})(?:\/[a-z][a-zA-Z0-9]{0,31}){0,5}$/.test(item.path)
    )
      return false;
    const keys = item.path.slice(1).split("/");
    if (keys.some((k) => ["prototype", "constructor", "__proto__"].includes(k))) return false;
    if (
      !equal(
        Object.keys(item).sort(),
        item.op === "remove" ? ["op", "path"] : ["op", "path", "value"]
      )
    )
      return false;
    return true;
  });
}
function apply(source, ops) {
  if (!patchShape(ops)) throw Error("Invalid patch");
  const doc = globalThis.structuredClone(source);
  for (const item of ops) {
    const keys = item.path.slice(1).split("/");
    let parent = doc;
    const key = keys.pop();
    for (const k of keys) {
      if (!Object.hasOwn(parent, k)) throw Error("missing parent");
      parent = parent[k];
      if (parent === null || typeof parent !== "object" || Array.isArray(parent))
        throw Error("not an object");
    }
    if (item.op !== "add" && !Object.hasOwn(parent, key)) throw Error("missing target");
    if (item.op === "remove") delete parent[key];
    else parent[key] = globalThis.structuredClone(item.value);
  }
  return doc;
}
export function patchPass(value, gold) {
  try {
    return gold.probes.every((p) => equal(apply(p.before, value), p.after));
  } catch {
    return false;
  }
}
export function patches(f) {
  function add(origin, id, topic, doc, common, check, a, b, noise) {
    const prompt = `Return an executable configuration patch as a JSON array of up to 12 RFC 6902 add/replace/remove operations using plain object-key paths only. Preserve every unrelated field, including unlisted site extensions. Check: ${check}.`;
    const variant = ([text, ops, witness]) => {
      const shadow = globalThis.structuredClone(doc);
      for (const [i, v] of Object.values(shadow).entries())
        if (v && typeof v === "object") v.siteExtension = "keep-" + i;
      const probes = [doc, shadow].map((before) => ({ before, after: apply(before, ops) }));
      return [text, { probes, referencePatch: ops }, witness];
    };
    f(
      origin,
      id,
      "coupled",
      "implementation",
      topic,
      prompt,
      [common, "Current base document: " + JSON.stringify(doc)],
      variant(a),
      variant(b),
      noise
    );
  }
  const set = (path, value) => ({ op: "replace", path, value }),
    del = (path) => ({ op: "remove", path });
  add(
    "historical",
    "profile-patch",
    "Narrow skill profile publication",
    {
      writer: { model: "elm", effort: "high" },
      reviewer: { model: "ash", effort: "xhigh" },
      primary: { model: "elm", effort: "high" },
    },
    "The amendment affects only the named worker, not other users of the same model. Apply both fields.",
    "give the unchanged primary model id",
    [
      "Writer trial: select birch at medium.",
      [set("/writer/model", "birch"), set("/writer/effort", "medium")],
      "elm",
    ],
    [
      "Reviewer trial: select birch at high.",
      [set("/reviewer/model", "birch"), set("/reviewer/effort", "high")],
      "elm",
    ],
    "A retired fleet-wide proposal suggested replacing elm everywhere."
  );
  add(
    "historical",
    "index-patch",
    "Repairing documentation routes after a rename",
    {
      index: { owner: "manual/owner", reader: "manual/reader" },
      guide: { target: "manual/owner", example: "manual/owner" },
    },
    "Change live routes (index entries and guide.target) pointing to the renamed document. The literal example is quoted historical text and must not change.",
    "number of live pointers requiring edits",
    [
      "The owner document moved from manual/owner to manual/custody.",
      [set("/index/owner", "manual/custody"), set("/guide/target", "manual/custody")],
      2,
    ],
    [
      "The reader document moved from manual/reader to manual/client.",
      [set("/index/reader", "manual/client")],
      1,
    ],
    "The search index can redirect old titles."
  );
  add(
    "historical",
    "scope-patch",
    "Removing unused runtime configuration",
    {
      active: { legacyPort: 8764, port: 8765 },
      template: { legacyPort: 8764, port: 8765 },
      archive: { legacyPort: 8764 },
    },
    "Remove a retired key from the specified *live scope* only. An archive is not live. Do not materialize new keys.",
    "the surviving active port number",
    [
      "Retire legacyPort in both runtime and setup template.",
      [del("/active/legacyPort"), del("/template/legacyPort")],
      8765,
    ],
    [
      "Retire legacyPort only in setup template; old runtime readers still need it.",
      [del("/template/legacyPort")],
      8765,
    ],
    "A disposal proposal mentions deleting the entire archive."
  );
  add(
    "prospective",
    "notification-patch",
    "Correcting a subscription routing rule",
    {
      urgent: { channel: "pager", delay: 0 },
      ordinary: { channel: "mail", delay: 30 },
      audit: { channel: "mail", delay: 60 },
    },
    "Apply only the signed routing amendment. Delay is in seconds; convert minutes exactly. Do not change channels unless specified.",
    "the old delay in seconds of the amended route",
    [
      "Ordinary alerts now use digest with a two-minute delay.",
      [set("/ordinary/channel", "digest"), set("/ordinary/delay", 120)],
      30,
    ],
    ["Audits still use mail but now wait two minutes.", [set("/audit/delay", 120)], 60],
    "The pager vendor recommends batched delivery."
  );
  add(
    "prospective",
    "tariff-patch",
    "Publishing a dated tariff correction",
    { bike: { base: 300, perHour: 100 }, van: { base: 900, perHour: 500 }, legacy: { base: 300 } },
    "All stored tariffs are integer cents. Update base charges only for the class in the effective notice; leave hourly charges and history untouched.",
    "the amended class’s charge for two hours after the correction, in cents",
    ["Bike base rises to $3.50.", [set("/bike/base", 350)], 550],
    ["Van base is reduced to $8.50.", [set("/van/base", 850)], 1850],
    "A draft had proposed a new hourly rate."
  );
  add(
    "prospective",
    "depot-patch",
    "Regional dispatch override",
    {
      east: { cutoff: "16:00", fallback: "west" },
      west: { cutoff: "17:00", fallback: "east" },
      calendar: { holiday: false },
    },
    "Replace the specified local cutoff. On a holiday disable that depot’s fallback by removing its key and mark the calendar holiday; otherwise preserve it. Do not edit the other depot.",
    "the name of the unaffected depot",
    [
      "Holiday at east: cutoff noon (use 12:00).",
      [set("/east/cutoff", "12:00"), del("/east/fallback"), set("/calendar/holiday", true)],
      "west",
    ],
    ["Ordinary day at west: cutoff noon (use 12:00).", [set("/west/cutoff", "12:00")], "east"],
    "Dispatchers sometimes close both depots early."
  );
}
