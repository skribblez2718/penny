// Every public field has an explicit meaning independent of which world is selected.
// Sets sort for presentation only; tuples and sequences use positions for meaning.
const fields = {
  text: ["string"],
  maybeText: ["string", "null"],
  int: ["number"],
  maybeInt: ["number", "null"],
  bool: ["boolean"],
  names: ["array"],
  rates: ["array"],
  strings: ["array"],
  twoText: ["array"],
  threeText: ["array"],
  window: ["array"],
  range: ["array"],
  twoInt: ["array"],
  threeInt: ["array"],
  patch: ["array"],
  policy: ["object"],
  actions: ["object"],
};
const schemas = new Map();
function register(answer, check, ids) {
  if (!fields[answer] || !fields[check]) throw Error("Unknown field semantics");
  for (const id of ids.split(" ")) {
    if (schemas.has(id)) throw Error("Duplicate contract: " + id);
    schemas.set(id, {
      answer: fields[answer],
      check: fields[check],
      answerKind: answer,
      checkKind: check,
    });
  }
}
register("text", "text", "worker-effort model-lineup ocr-export dispatch-label warranty-window");
register("bool", "text", "graph-read");
register("maybeText", "names", "review-revision");
register(
  "text",
  "int",
  "statusline lease-race migration-cutover sensor-triage notice-template role-system role-developer"
);
register("range", "int", "byte-range");
register("threeText", "int", "chain-profile edition-merge");
register("twoInt", "int", "rank-audit");
register(
  "names",
  "int",
  "job-readiness graph-impact paged-inventory wording-original wording-rerun wording-reuse"
);
register("window", "int", "maintenance-policy");
register("text", "maybeText", "repair-routing");
register("names", "text", "fan-recovery");
register("patch", "text", "profile-patch depot-patch");
register("text", "maybeInt", "candidate-pool");
register("names", "names", "orphan-cleanup archive-replay");
register("twoText", "twoText", "interval-bind");
register("strings", "names", "chain-revision");
register("threeInt", "names", "depot-transfer");
register("text", "twoInt", "profile-release");
register("text", "names", "batch-source release-regression");
register("text", "rates", "shipping-rule");
register("text", "threeText", "print-deadline");
register("text", "threeInt", "cohort-diagnosis");
register("int", "int", "invoice-credit stock-reorder basket-median");
register("maybeText", "int", "waiting-list resource-overlap");
register("int", "text", "capacity-plan");
register("bool", "int", "survey-claim");
register("maybeText", "text", "school-delivery");
register("int", "names", "ledger-close benefit-review");
register("int", "threeInt", "matched-replay");
register("maybeText", "maybeInt", "tender-score");
register("patch", "int", "index-patch scope-patch notification-patch tariff-patch");
register(
  "policy",
  "int",
  "deliver-product progress-filter docs-route retention-rule input-port verification-route freight-release roster-publish vendor-payment lab-intake license-seat rebate-rules"
);
register("actions", "int", "wording-classify");
export function contract(f) {
  const shape = schemas.get(f.id);
  if (!shape) throw Error("Missing public contract: " + f.id);
  return shape;
}
export const jsonType = (x) => (Array.isArray(x) ? "array" : x === null ? "null" : typeof x);
