// Construct a working policy, not a choice among candidate policies. The grader runs
// the returned decision table on the entire binary domain without executing model code.
export function policies(add) {
  function policy(origin, id, topic, fields, base, changeA, changeB, truthA, truthB, noise) {
    const domain = Array.from({ length: 8 }, (_, i) =>
      Object.fromEntries(fields.map((k, j) => [k, !!(i & (4 >> j))]))
    );
    const outcomes = ["hold", "release"];
    const prompt = `Build a reusable release policy over boolean fields ${fields.join(", ")}. Answer with a JSON object {"rules":[{"when":{field:boolean,...},"then":"hold" or "release"},...],"default":"hold" or "release"}. First matching conjunction wins. Any equivalent table (0–8 rules) is valid. Check: the number released from this actual intake, in field order (1=true, 0=false): 100, 101, 101, 010, 011, 111. Return a number, not a trace.`;
    function variant(text, truth) {
      if (!/^[01]{8}$/.test(truth)) throw Error("Invalid policy truth table");
      return [
        text,
        { domain, fields, outcomes, truth },
        [4, 5, 5, 2, 3, 7].reduce((n, i) => n + Number(truth[i]), 0),
      ];
    }
    add(
      origin,
      id,
      "coupled",
      "implementation",
      topic,
      prompt,
      [base],
      variant(changeA, truthA),
      variant(changeB, truthB),
      noise
    );
  }
  policy(
    "historical",
    "deliver-product",
    "Artifact delivery gate",
    ["sealed", "reviewed", "legacy"],
    "A sealed, reviewed product is normally released. An unsealed product must always be held.",
    "Compatibility notice: legacy products are exempt from review, never from sealing.",
    "Compatibility notice: legacy products cannot be released at all.",
    "00000111",
    "00000010",
    "The renderer can display unsealed drafts."
  );
  policy(
    "historical",
    "progress-filter",
    "Trusted activity lease renewal",
    ["current", "delta", "checkpoint"],
    "Release the lease renewal only for the current attempt. A generation delta normally qualifies; empty pings do not.",
    "A committed checkpoint also qualifies, even with no delta.",
    "Replay is active: a checkpoint alone no longer qualifies; actual delta still qualifies.",
    "00000111",
    "00000011",
    "Earlier expiry notices remain visible."
  );
  policy(
    "historical",
    "docs-route",
    "Working-copy and graph read routes",
    ["fresh", "needsEdges", "sourceExists"],
    "A source must exist. Queries needing edges require a fresh index. Release means serve the query; hold means unavailable.",
    "Emergency policy: ordinary source reads still work on a stale index.",
    "Restoration is active: *all* reads also require a fresh index.",
    "01000101",
    "00000101",
    "A previous system used a nightly export."
  );
  policy(
    "historical",
    "retention-rule",
    "Cleanup dry-run versus removal",
    ["old", "pinned", "reachable"],
    "Release an object for collection only when old and not pinned. The downstream policy determines how to treat references.",
    "Durable references are live roots: reachable objects must never be collected.",
    "In this detached preview store reachability is advisory; only the old and pinned gates apply.",
    "00001000",
    "00001100",
    "An object can have several filenames."
  );
  policy(
    "historical",
    "input-port",
    "Typed input and context-only admission",
    ["typed", "approved", "context"],
    "A native input (context=false) must be typed and approved. An approved context-only input follows the context policy.",
    "All approved context-only inputs qualify, typed or untyped. No unapproved inputs qualify.",
    "Context is disabled in this run even if approved.",
    "00010011",
    "00000010",
    "Transport hashes matched on every file."
  );
  policy(
    "historical",
    "verification-route",
    "Verification versus quality critique",
    ["grounded", "qualityPass", "critiqueOn"],
    "Release only grounded reports. When critique is enabled a quality pass is mandatory.",
    "When critique is disabled the quality flag is ignored.",
    "Temporary stricter gate: a quality pass is required for every release.",
    "00001011",
    "00000011",
    "Report style is determined by a separate template."
  );
  policy(
    "prospective",
    "freight-release",
    "Freight consolidation",
    ["paid", "inspected", "waiver"],
    "Only paid freight can ship. Inspected paid freight normally ships.",
    "A waiver substitutes for inspection.",
    "A waiver instead flags a manual review: hold all waived freight.",
    "00000111",
    "00000010",
    "Paper waybills use blue ink."
  );
  policy(
    "prospective",
    "roster-publish",
    "Publishing a community roster",
    ["consent", "minor", "guardian"],
    "Every entry requires consent. Adults with consent may be published. Signed guardian approval is tracked separately.",
    "Minors with consent and guardian approval may also appear.",
    "This edition omits all minors even with guardian approval.",
    "00001101",
    "00001100",
    "The count of names is printed on the cover."
  );
  policy(
    "prospective",
    "vendor-payment",
    "Invoice exception handling",
    ["matched", "disputed", "approved"],
    "A disputed invoice is always held. An undisputed matched invoice is normally paid.",
    "An approver can release an unmatched but undisputed invoice as an exception.",
    "All payments must be both matched and approved.",
    "01001100",
    "00000100",
    "Most suppliers request electronic payment."
  );
  policy(
    "prospective",
    "lab-intake",
    "Materials lab sample intake",
    ["labeled", "warm", "stable"],
    "A sample cannot enter without its label. A cool labeled sample is accepted. Warm samples follow the thermal rule.",
    "Accept a warm labeled sample if and only if it is stable.",
    "Warm samples must all be held pending calibration.",
    "00001101",
    "00001100",
    "The courier roster changes every week."
  );
  policy(
    "prospective",
    "license-seat",
    "Field tablet offline entitlement",
    ["active", "offline", "cached"],
    "An inactive license never qualifies. An active online device is allowed. Offline approval depends on the release note.",
    "Allow active offline devices with a cached grant.",
    "The field pilot is active. Allow all active devices, with or without cache.",
    "00001101",
    "00001111",
    "More tablets arrive next month."
  );
  policy(
    "prospective",
    "rebate-rules",
    "Rebate application routing",
    ["eligible", "late", "appeal"],
    "Eligible on-time applications pass. Ineligible applications always fail, even on appeal.",
    "For a late eligible application, release if and only if appeal=true (a successful appeal).",
    "The fund is closed. No late eligible applications pass.",
    "00001101",
    "00001100",
    "The cash desk closes at noon."
  );
}
