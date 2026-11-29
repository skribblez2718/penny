// Longer reconstruction tickets: order, competing sources and boundary cases matter.
export function investigations(f) {
  f(
    "historical",
    "archive-replay",
    "investigation",
    "diagnosis",
    "Crash-safe cleanup and restored checkpoints",
    "Reconstruct the safe restart queue at 12:10. Return sorted ids of deletions to *issue* (not merely consider). Check: object ids to reconcile before reissuing deletion for that same object, sorted.",
    [
      "Reconcile an unresolved intent before reissuing that same deletion; it does not block unrelated deletions. A confirmed deletion is never issued twice. Only unpinned objects older than 30 days can be newly deleted. Include transitive dependencies of every live root when computing pins.",
      "Census: A=50d, B=60d, C=40d, D=41d, E=45d, F=12d, G=55d. Edges A->B, B->C. A is a live root. G was deleted with confirmed receipt. D has an intent but no terminal receipt.",
      "D reconciler at 12:05: remote status unknown. E has neither intent nor receipt. An old snapshot retained E, but only the active pointer determines retention now.",
    ],
    ["12:09 current pointer verified: roots A only.", ["E"], ["D"]],
    ["12:09 current pointer verified: roots A and E.", [], ["D"]],
    "An advisory cleanup plan called D and E orphans before the crash."
  );
  f(
    "historical",
    "release-regression",
    "investigation",
    "verification",
    "Release evidence and behavioral regression qualification",
    "Identify the narrowest defensible release disposition for build Z: ship, hold-gap or hold-regression (regression takes priority). Check: sorted ids of currently required checks not yet passing *for build Z*.",
    [
      "The release requires storage, resume, cancel and routing. A passing fixture may cover routing only. Storage/resume/cancel each need a live pass against the current build. A live failure is a regression; missing or inconclusive evidence is a gap.",
      "Z: storage live pass; resume fixture pass; cancel live inconclusive (interrupted harness); routing fixture pass. Prior build Y: all four live pass.",
      "Rerun Z: resume live pass after confirmed cold restart. A source edit was proposed after this run but not included in Z.",
    ],
    [
      "Final live cancellation test on build Z: owner confirmed wrong terminal on cancellation.",
      "hold-regression",
      ["cancel"],
    ],
    [
      "Final live cancellation test on build Z: owner verified the required cancellation terminal.",
      "ship",
      [],
    ],
    "A release coordinator already drafted an announcement for Z."
  );
  f(
    "historical",
    "matched-replay",
    "investigation",
    "data",
    "Matched model evaluation and missing evidence",
    "Compute the challenger-minus-baseline change in first-attempt *delivered correct answers*, including every scheduled targeted case. Answer as integer percentage points. Check: [wins, losses, ties] for targeted cases using the same scoring. Unscored or failed delivery is a zero; exclude control C.",
    [
      "Schedule T1..T5 and no-answer control C. Evidence gate: correct semantic verdict AND complete source match on the same first attempt. Later repaired answers never count.",
      "Baseline: T1 correct/match, T2 correct/mismatch, T3 failed transport, T4 correct/match, T5 incorrect/match. Control C passed.",
      "Challenger firsts: T1 correct/match, T2 correct/match, T3 correct/match, T4 incorrect/match; C failed. T4 second try correct/match.",
    ],
    ["T5 correct with a first-attempt match.", 40, [3, 1, 1]],
    ["T5 correct but matched the source only after a retry.", 20, [2, 1, 2]],
    "Among successful deliveries the source gateway is usually fast."
  );
  f(
    "historical",
    "chain-revision",
    "investigation",
    "planning",
    "Exact artifact lineage and child-workflow repair",
    "After the change, return the ordered list of stages that must execute before a release, using the given stage labels. Check: the reusable, still-current upstream artifact ids sorted. Count only declared outputs Q, S, P, V, R.",
    [
      "Pipeline collect->Q, synth->S from Q + rubric, plan->P from S, verify->V bound to P, release->R from P and V. Cache key includes exact upstream ids, not display names. Re-execution after input change produces a new output id.",
    ],
    [
      "All five artifacts captured. Operator explicitly changes only the noted input. No new human approval or side effects are needed in this simulation. Include release itself.",
    ],
    [
      "The rubric changed; raw observations behind Q did not.",
      ["synth", "plan", "verify", "release"],
      ["Q"],
    ],
    [
      "The collector corrected a raw observation included in Q.",
      ["collect", "synth", "plan", "verify", "release"],
      [],
    ],
    "The old and new rubrics have the same filename."
  );
  f(
    "prospective",
    "depot-transfer",
    "investigation",
    "data",
    "Two-site inventory with in-transit and cancellation",
    "Close the books at 17:00 inclusive. Answer [North available, South available, in transit]. Check: distinct transfer ids still partly or wholly in transit, sorted. Available means physical stock minus customer reservations. A canceled *unshipped* transfer has no stock effect.",
    [
      "Opening physical balances North 80, South 35; reservations North 9, South 5. Goods leave physical stock when shipped; move into destination physical stock only on receipt. Count unique event ids.",
      "Before 16:55: N->S: T1 ship 18, receipt 12 (id a), duplicate receipt 12 (id a). S->N: T2 ship 8, receipt 8. T3 planned N->S 10 then canceled unshipped.",
      "At 16:55 North customer collects 4 reserved units: physical and reservations both fall by 4. South receives 3 new reservations.",
    ],
    ["T1 final 6 received at 17:00, id b.", [61, 37, 0], []],
    ["T1 final 6 received at 17:01, id b.", [61, 31, 6], ["T1"]],
    "Carrier T1 sent two identical tracking notifications."
  );
  f(
    "prospective",
    "print-deadline",
    "investigation",
    "planning",
    "Critical-path scheduling with a shared press",
    "Return earliest dispatch time in HH:MM. Use the earliest feasible start for every operation. Check: the finish times [booklet press, insert press, packing] in HH:MM. Booklet must use press before inserts; setup starts only when the respective proof is approved.",
    [
      "Day starts 09:00. Design booklet 32 min then proof it 8 min. Insert design takes 12 min then proof it 9 min; teams separate. One press: booklet setup+print takes 25 min, insert setup+print 14 min. Packing takes 11 min after both prints; dispatch slots 10:30, 10:45, 11:00, 11:15. Can dispatch exactly at pack finish.",
      "Press maintenance [10:05,10:15) cannot overlap either press job; jobs are nonpreemptive. At a shared boundary a job may end when maintenance starts.",
    ],
    ["Booklet proof approved on schedule.", "10:45", ["10:05", "10:29", "10:40"]],
    ["Booklet proof approved two minutes late.", "11:15", ["10:40", "10:54", "11:05"]],
    "Truck travel after dispatch takes 18 minutes."
  );
  f(
    "prospective",
    "benefit-review",
    "investigation",
    "verification",
    "Grant reconciliation with category caps",
    "Return allowable reimbursement in cents. Check: sorted ids whose payable amount is positive, including partially capped items. No duplicated claim. Group expenses by category, apply exclusions first, then cap the category, paying earlier items first.",
    [
      "Caps: travel 10000; materials 6000. Travel: T1 7500 approved; T2 5000 approved later. Materials: M1 4000 approved; M2 2500 approved later. Same M2 scanned twice. Unapproved items are excluded.",
      "Signed correction supersedes the original. Sponsor-paid portion cannot be reimbursed. T1 sponsor paid 2500.",
    ],
    ["M1 correction: approved 4000, sponsor paid 0.", 16000, ["M1", "M2", "T1", "T2"]],
    ["M1 correction: sponsor paid full 4000.", 12500, ["M2", "T1", "T2"]],
    "An unsigned worksheet still totals every scanned receipt."
  );
  f(
    "prospective",
    "cohort-diagnosis",
    "investigation",
    "diagnosis",
    "Matched quality-control trial with an interrupted run",
    "Does the pilot meet the adoption rule? Return adopt or hold. Check: return three integer counts [matched pairs where candidate alone passed, matched pairs where baseline alone passed, excluded pairs]. Do not infer missing trial outcomes.",
    [
      "Only count first trials with matching input lot, machine calibration and a completed measurement in both arms. Adopt if gains exceed losses by at least two and there are at least four valid pairs.",
      "Pairs (baseline,candidate): A fail/pass same lot+cal; B fail/pass same; C pass/fail same; D fail/pass changed lot; E pass/pass same. All completed except as explicitly noted.",
    ],
    ["F fail/pass same lot+cal, completed.", "adopt", [3, 1, 1]],
    [
      "F fail/pass marks are provisional; candidate measurement was interrupted.",
      "hold",
      [2, 1, 2],
    ],
    "A later rerun of C passed in the candidate arm."
  );
}
