export function prospective(add) {
  const f = (...args) => add("prospective", ...args);
  f(
    "invoice-credit",
    "bounded",
    "data",
    "Billing reconciliation",
    "Determine the remaining invoice in cents. Check: net posted credits in cents (refunds of credits reduce the credits).",
    [
      "Invoice L62 totals 12400 cents; pending entries do not affect its balance. Posted credit 2400 on L62.",
    ],
    ["Adjustment: 600 of L62 credit reversed and posted.", 10600, 1800],
    ["Adjustment: 600 of L62 credit reversed but pending.", 10000, 2400],
    "Another invoice received a 1200 credit."
  );
  f(
    "waiting-list",
    "bounded",
    "planning",
    "Service appointment scheduling",
    "Return the next eligible appointment id or null. Check: how many candidates are eligible? Order eligible appointments by booking time.",
    [
      "Slot needs an accessible van; only confirmed bookings accepting a 10:30 departure qualify. A booked 09:00 needs noon; B booked 09:02 accepts 10:30 and needs accessible service.",
    ],
    ["C booked 08:59 accepts 10:30, needs accessible service, confirmed; B confirmed.", "C", 2],
    ["C booked 08:59 accepts 10:30, needs accessible service, waitlisted; B confirmed.", "B", 1],
    "The non-accessible van has a free seat."
  );
  f(
    "dispatch-label",
    "bounded",
    "artifact",
    "Cold-storage label rendering",
    "Return the exact two-line dispatch label. Check: the winning lot number as a string.",
    [
      "Print item on line one, then LOT: plus a space and the lot. Use the scanned lot unless a signed correction for that shipment exists. Scan H3: item Orchard Jam, lot 007.",
    ],
    ["Signed correction for H3: lot 070.", "Orchard Jam\nLOT: 070", "070"],
    ["Signed correction for H8: lot 070.", "Orchard Jam\nLOT: 007", "007"],
    "Packing team usually drops leading zeros on handwritten notes."
  );
  f(
    "warranty-window",
    "bounded",
    "verification",
    "Warranty adjudication",
    "Return covered or expired and check the last covered date in YYYY-MM-DD. The calendar here has 30 days in September.",
    ["Coverage through day 10 inclusive, delivery day is day 1. Claim received 2025-10-03."],
    ["Carrier signed delivery 2025-09-24.", "covered", "2025-10-03"],
    ["Carrier signed delivery 2025-09-23.", "expired", "2025-10-02"],
    "Order was placed on September 18."
  );
  f(
    "stock-reorder",
    "bounded",
    "configuration",
    "Inventory threshold review",
    "Return the integer number of cartons to order now. Check: projected available units before ordering.",
    [
      "Target 95 units; include only confirmed inbound; subtract reserved units. Each carton has 12 units. Buy minimum whole cartons reaching target.",
    ],
    ["On hand 87, reserved 12, confirmed inbound 9.", 1, 84],
    ["On hand 87, reserved 12, inbound 9 awaiting confirmation.", 2, 75],
    "Supplier offers a discount for 10 cartons."
  );
  f(
    "sensor-triage",
    "bounded",
    "diagnosis",
    "Environmental telemetry triage",
    "Return drift or reference-fault using the calibration rule. Check: absolute difference between the two independent reference probes.",
    [
      "If the references differ by more than 2 degrees they fail agreement: reference-fault. Otherwise if both differ from monitor by at least 3, classify drift.",
    ],
    ["Monitor=30; reference probes=24,25.", "drift", 1],
    ["Monitor=30; reference probes=24,28.", "reference-fault", 4],
    "Outside temperature is 22."
  );
  f(
    "capacity-plan",
    "multi-step",
    "planning",
    "Workshop capacity with staff ratios",
    "Return the maximum bookings and, for check, the resource limiting that value: staff, benches, or supplies. Each booking uses one kit.",
    [
      "Two rooms have 11 and 9 benches. Kits available 25. Each qualified instructor covers up to 7 bookings; trainees cannot cover alone.",
    ],
    ["Roster: two qualified instructors plus one trainee.", 14, "staff"],
    ["Roster: three qualified instructors.", 20, "benches"],
    "Fire marshal allows 28 visitors."
  );
  f(
    "basket-median",
    "multi-step",
    "data",
    "Operational KPI correction",
    "Return the median order value in cents, keeping duplicated values. Check: the count after filtering settled orders only.",
    [
      "Orders in cents: 900 settled, 900 settled, 700 settled, 400 settled. For even count average the middle two.",
    ],
    ["One further order: 600, pending.", 800, 4],
    ["One further order: 600, settled.", 700, 5],
    "A chart bins values in $5 bands."
  );
  f(
    "paged-inventory",
    "multi-step",
    "diagnosis",
    "Accounting for missing inventory rows at page boundaries",
    "During a read-only export the reader resumed using only received_at > last_time. Return the sorted ids skipped by the continuation, and for check the final exported count. Page size is two; order by time then id, both ascending.",
    [
      "Snapshot page one: K at 10:00, L at 10:05. The export stopped to checkpoint after these two. No rows were deleted.",
    ],
    ["Remaining snapshot: M at 10:05, N at 10:06, P at 10:09.", ["M"], 4],
    ["Remaining snapshot: M at 10:06, N at 10:07, P at 10:09.", [], 5],
    "The inventory UI counts time buckets rather than rows."
  );
  f(
    "notice-template",
    "multi-step",
    "artifact",
    "Audience-specific service notice",
    'Render the exact template: "{line}: use {stop} until {time}." Check: return the source bulletin number as an integer. Select highest effective bulletin for this line, not a draft.',
    ["Line Fern. Bulletin 32 effective: East Gate, 17:00. Bulletin 33 draft: Hill Road, 19:00."],
    [
      "Control: bulletin 34 now effective on Fern: West Gate, 18:30.",
      "Fern: use West Gate until 18:30.",
      34,
    ],
    [
      "Control: bulletin 34 now effective on Pine: West Gate, 18:30.",
      "Fern: use East Gate until 17:00.",
      32,
    ],
    "Notice board was last photographed at noon."
  );
  f(
    "batch-source",
    "multi-step",
    "diagnosis",
    "Quality investigation with split batches",
    "Which factor is isolated by a matched comparison: packaging, oven, or neither? Check: sorted sample ids of the matched pair, or [] if none. A match holds all logged factors fixed except one and changes the failure outcome.",
    [
      "S1: batch A, oven X, paper, passes. S2: batch B, oven Y, foil, fails. Batch itself is a factor, not an eligible diagnosis.",
    ],
    ["S3: batch A, oven X, foil, fails.", "packaging", ["S1", "S3"]],
    ["S3: batch A, oven Y, paper, fails.", "oven", ["S1", "S3"]],
    "Night staff suspect cleaning supplies."
  );
  f(
    "shipping-rule",
    "multi-step",
    "configuration",
    "Carrier rate selection",
    "Return the cheapest eligible carrier label. Check: return the eligible total rates in cents sorted ascending. Reject missed delivery windows.",
    [
      "Deliver within 2 days inclusive. Bay costs 810 plus 40 fuel, ETA 2. Vale costs 760 plus 20 fuel, ETA 3. Ridge costs 820 plus 20 fuel.",
    ],
    ["Ridge ETA is 2 days.", "Ridge", [840, 850]],
    ["Ridge ETA is 3 days.", "Bay", [850]],
    "Vale won the annual carrier survey."
  );
  f(
    "survey-claim",
    "multi-step",
    "verification",
    "Validating a comparative survey claim",
    "Can we claim a majority of *all invited* respondents favor the change? Answer true only if demonstrated; check: minimum possible number of favorable responses among all invitees, given returned forms.",
    [
      "100 invitations, one response per invitee. Nonresponse is unknown. Majority means strictly more than half.",
    ],
    ["Among 72 returned forms, 51 favorable, 21 unfavorable.", true, 51],
    ["Among 72 returned forms, 50 favorable, 22 unfavorable.", false, 50],
    "The favorable percentage among respondents exceeds 65%."
  );
  f(
    "school-delivery",
    "coupled",
    "planning",
    "Constrained dispatch window",
    "Return the earliest feasible delivery time in HH:MM or null. Check: earliest arrival before applying receiving windows. No fractional minutes.",
    [
      "Starts 08:10. Prep (22 min) and documents (14 min) in parallel; load (8 min) after both; outbound travel 27 min. Receiving admits arrivals 09:00–09:05 and 09:20–09:25 inclusive, waiting allowed.",
    ],
    ["Road crew shortens outbound travel by 3 min.", "09:04", "09:04"],
    ["Road crew adds 3 min to outbound travel.", "09:20", "09:10"],
    "Return travel takes 18 minutes."
  );
  f(
    "ledger-close",
    "coupled",
    "data",
    "End-of-month clearing ledger",
    "Return the closing available cents. Check: sorted ids of distinct postings actually applied before cutoff, including reversals. Start at 10000. Cutoff 18:00 exclusive; ignore duplicate posting ids.",
    [
      "17:40 M1 debit 900; 17:41 M1 debit 900 redelivery; 17:42 M2 credit 300; 18:00 M3 debit 700. Reversals affect balance only when posted.",
    ],
    ["17:58 M4 posted reversal of M1 for 900.", 10300, ["M1", "M2", "M4"]],
    ["17:58 M4 pending reversal of M1 for 900.", 9400, ["M1", "M2"]],
    "A screenshot at 16:00 shows 10100."
  );
  f(
    "resource-overlap",
    "coupled",
    "diagnosis",
    "Shared room contention",
    "Return the first start time HH:MM when requests exceed licensed capacity or null. Check: maximum simultaneous seats needed. Intervals are half open.",
    [
      "Capacity 8. Red needs 4 seats [09:00,10:00); blue needs 3 [09:30,10:30); gold needs 4 [10:00,11:00).",
    ],
    ["A pop-up needs 2 [09:45,10:15).", "09:45", 9],
    ["A pop-up needs 1 [09:45,10:15).", null, 8],
    "The calendar day has 13 distinct attendees."
  );
  f(
    "edition-merge",
    "coupled",
    "artifact",
    "Editorial correction with scoped precedence",
    "Return the final ordered hours array [weekday, saturday, sunday] exactly as displayed. Check: count distinct signed bulletins whose values survive in at least one slot.",
    [
      'Signed B1 sets all slots: "09–17", "10–16", "closed". Later signed bulletins replace only the named slot. Drafts never apply.',
    ],
    ['Signed B2 Saturday="11–15". Draft B3 Sunday="12–14".'],
    ['Signed B4 weekday="08–16".', ["08–16", "11–15", "closed"], 3],
    ['Signed B4 Saturday="08–16".', ["09–17", "08–16", "closed"], 2],
    "A listing aggregator still shows seven-day opening."
  );
  f(
    "tender-score",
    "coupled",
    "verification",
    "Bid adjudication under noncompensable criteria",
    "Return the winning supplier or null if none. Check: numeric score of the highest-scoring eligible supplier or null. Score=3*quality + 2*service - price penalty; ties prefer lower penalty.",
    [
      "Only certified suppliers with a signed delivery commitment qualify. Alder: quality 9, service 5, penalty 4, certified, signed. Cedar: quality 8, service 7, penalty 4, certified.",
    ],
    ["Cedar signed. Birch: quality 10, service 10, penalty 2, not certified, signed.", "Cedar", 34],
    [
      "Cedar did not sign. Birch: quality 10, service 10, penalty 2, not certified, signed.",
      "Alder",
      33,
    ],
    "Lowest initial quote belonged to Birch."
  );
  f(
    "maintenance-policy",
    "coupled",
    "configuration",
    "Resolving layered maintenance windows",
    "Return [permitted start, permitted finish] in HH:MM or [] if the 25-minute uninterrupted job cannot fit. Choose earliest start. Check: longest continuous permitted interval in minutes.",
    [
      "Local policy allows 01:00–02:10. Regional embargo removes 01:25–01:40. Facility only staffed from 01:05. No job may pause mid-window; boundaries may abut.",
    ],
    ["Staff end at 02:10.", ["01:40", "02:05"], 30],
    ["Staff end at 02:00.", [], 20],
    "An older run lasted just 16 minutes."
  );
}
