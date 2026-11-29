// Synthetic analogues only. Each pair changes one source record, not the question.
// Fixed decisive records, two [changed record, answer, independent check] tuples, distractor.
export function historical(add) {
  const f = (...args) => add("historical", ...args);
  f(
    "worker-effort",
    "bounded",
    "configuration",
    "Agent launch and catalog precedence",
    "For the *new child* return its selected thinking level. For check return the winning source: argv, role, or startup.",
    [
      "Launch merges startup -> role -> explicit argv, last defined wins. Startup=medium; role=high.",
    ],
    ["The argv builder appended --thinking low.", "low", "argv"],
    ["The argv builder omitted --thinking; the displayed parent level is low.", "high", "role"],
    "The previous child ran at xhigh."
  );
  f(
    "model-lineup",
    "bounded",
    "configuration",
    "Exact skill-local model profiles",
    'Return the exact model id for the audit worker, or "refuse". Check: return its required provider.',
    [
      "The audit phase requires provider north. A named lineup replaces the default; conflict means refuse, not fallback.",
    ],
    ["Named audit row: north pine-8. Default audit row: north pine-6.", "pine-8", "north"],
    ["Named audit row: west pine-8. Default audit row: north pine-6.", "refuse", "north"],
    "The drafter also uses pine-8."
  );
  f(
    "graph-read",
    "bounded",
    "verification",
    "Documentation graph freshness",
    "Can this query return indexed backlinks for the current edit? Answer true/false. Check: the generation digest actually published.",
    [
      "Backlinks require byte-identical working and published generation digests. The editor saved digest 9c4.",
    ],
    [
      "Publication pointer now reads 9c4; the maintenance command reported a separate warning.",
      true,
      "9c4",
    ],
    ["The index built 9c4 in staging; publication pointer still reads 14a.", false, "14a"],
    "The browser preview uses the latest working copy."
  );
  f(
    "review-revision",
    "bounded",
    "verification",
    "Same-core review receipts",
    "Return the current core id if releasable, otherwise null. Check: list the accepted verification receipt ids for the current core, sorted.",
    [
      "Only verifier receipts for the latest sealed core count; one pass suffices. Current core=R3. Renderer passed.",
    ],
    ["Verifier ledger: V7 pass R2; V8 pass R3.", "R3", ["V8"]],
    ["Verifier ledger: V7 pass R2; V8 pass R2.", null, []],
    "Writer calls R3 a cosmetic revision."
  );
  f(
    "statusline",
    "bounded",
    "artifact",
    "Terminal statusline adjustments",
    "Generate the literal status string specified by the style card. Check: return the number of filled cells after clamping.",
    [
      "Card: exactly five cells; floor(used/limit*5), clamp to [0,5]. Filled=#, empty=-. Format: [cells] followed by one space then the project label.",
    ],
    ["Active context: used=79, limit=100, label=cedar.", "[###--] cedar", 3],
    ["Active context: used=105, limit=100, label=cedar.", "[#####] cedar", 5],
    "A screenshot from yesterday shows four hearts."
  );
  f(
    "byte-range",
    "bounded",
    "data",
    "Artifact exact-range continuation",
    "Return the missing half-open interval [start,end] in bytes, or [] if fully delivered. Check: total distinct requested bytes already delivered.",
    [
      "Required [8,40). Successful reads [8,16), [12,23), [30,40). Count the union, not requested traffic.",
    ],
    ["A fourth read [23,30) failed validation.", [23, 30], 25],
    ["A fourth read [22,31) passed validation.", [], 32],
    "Archive length is 120 bytes."
  );
  f(
    "chain-profile",
    "multi-step",
    "configuration",
    "Group and step model selection",
    "Return the three executed model ids in step order. Check: count assignments that used the group selector.",
    [
      "Each step uses its own named selection when present, otherwise group blue. An explicit default selects the local default, not blue.",
    ],
    ["A: blue=a1, default=a2; B: blue=b1, default=b2; C: blue=c1, red=c3."],
    ["Step selectors: absent, default, red.", ["a1", "b2", "c3"], 1],
    ["Step selectors: absent, absent, red.", ["a1", "b1", "c3"], 2],
    "The coordinator uses model a2."
  );
  f(
    "rank-audit",
    "multi-step",
    "data",
    "Graph retrieval and reranking replay",
    "Return [baseline top-2 hits, challenger top-2 hits] counting questions, not documents. Check: number of targeted questions that newly gain a hit. Exclude unanswerables.",
    [
      "Gold: q1=S, q2=T, q3=U, q4=no answer. Baseline ranked lists: q1 A,S; q2 B,C; q3 U,C; q4 T,S.",
    ],
    ["Challenger: q1 S,A; q2 T,C; q3 C,D; q4 A,T.", [2, 2], 1],
    ["Challenger: q1 S,A; q2 B,C; q3 C,D; q4 A,T.", [2, 1], 0],
    "An analyst says the mean number of retrieved documents went up."
  );
  f(
    "ocr-export",
    "multi-step",
    "artifact",
    "PDF-to-Markdown fidelity checks",
    "Produce the exact Markdown code span and following sentence joined by one space. Check: return the winning page revision. Do not normalize protected identifiers.",
    [
      'Style: wrap the exact identifier in single backticks. Follow with the literal sentence "Starts a new batch." Use the highest *approved* revision.',
    ],
    ["Approved p4: identifier open_batch_v2. Pending p5: identifier openBatch."],
    ["Update: p5 was approved.", "`openBatch` Starts a new batch.", "p5"],
    ["Update: p5 was withdrawn.", "`open_batch_v2` Starts a new batch.", "p4"],
    "A paraphrase calls the operation restart batch."
  );
  f(
    "repair-routing",
    "multi-step",
    "diagnosis",
    "Grounded research review and repair",
    "Choose the next worker: collector, synthesizer, or none. Check: return the id of a supplied primary record that settles the disputed rate, or null.",
    [
      "Policy: acquire missing evidence with collector; if decisive evidence already in the packet contradicts the draft, send it to synthesizer. Draft: rate=8.",
    ],
    ["Packet: T1 is a table of contents; P4 is a signed measurement rate=6.", "synthesizer", "P4"],
    [
      "Packet: T1 is a table of contents; P4 is an unsigned suggestion to measure rate=6.",
      "collector",
      null,
    ],
    "The draft has already passed JSON schema validation."
  );
  f(
    "job-readiness",
    "multi-step",
    "diagnosis",
    "Capability readiness versus process liveness",
    "List the ready job types alphabetically. Check: count distinct unavailable dependencies used by either job.",
    [
      "transcribe needs audio + store; preview needs renderer + store. All listed dependencies are mandatory; no fallback.",
    ],
    ["Audio decode passed. Store write/readback passed."],
    [
      "Renderer process responds to ping, but the required frame probe timed out.",
      ["transcribe"],
      1,
    ],
    ["Renderer process and its required frame probe passed.", ["preview", "transcribe"], 0],
    "Web dashboard serves HTTP 200."
  );
  f(
    "fan-recovery",
    "multi-step",
    "planning",
    "Resume of partially completed fan-out",
    "A workflow stopped. The branch names identify parallel jobs. Rerun every job without a reusable output; reuse the other results. Return ONLY the names of jobs to rerun, in alphabetical order, as a JSON array of strings. For check, return the saved input hash of the job whose saved input differs from its required input, as a string.",
    [
      "Inputs required: ash hash H1, elm H2, oak H3. Adopt only captured outputs with verified digest and matching input.",
    ],
    ["ash captured, verified, input H1; elm captured, verified, input H0."],
    ["oak: generated text, no captured output.", ["elm", "oak"], "H0"],
    ["oak: captured, verified, input H3.", ["elm"], "H0"],
    "All workers printed DONE before shutdown."
  );
  f(
    "candidate-pool",
    "multi-step",
    "data",
    "Candidate recall versus ranking",
    "Return the first stage that excludes the required document: seed, rank, display, or none. Check: its 1-based position after reranking, or null if absent.",
    [
      "Required guide=G. UI shows only the first two reranked documents. All seeded documents are reranked.",
    ],
    [
      "Seed order D,G,M,J. Scores: D=.6 G=.5 M=.8 J=.9; display highest scores first.",
      "display",
      4,
    ],
    ["Seed order D,K,M,J. Scores: D=.6 K=.5 M=.8 J=.9.", "seed", null],
    "A reader can open G by exact path."
  );
  f(
    "lease-race",
    "coupled",
    "diagnosis",
    "Renewable inactivity leases and late events",
    "At t=27 return the state of worker W: live or expired. Check: last admissible renewal time (use start if none).",
    [
      "W starts t=0, deadline=last trusted renewal + 10. At equality expiry wins. Only generation deltas from W in this attempt renew. Once expired it cannot revive.",
    ],
    ["t=8 W delta; t=15 service ping; t=17 W delta; t=26 sibling delta."],
    ["t=26 W delta from current attempt.", "live", 26],
    ["t=26 W delta from previous attempt.", "expired", 17],
    "An outer HTTP client waits for 60 seconds."
  );
  f(
    "migration-cutover",
    "coupled",
    "planning",
    "State migration with verified rollback",
    "At the cutover gate return promote, replay, or restore. Check: return the highest contiguous verified sequence at the destination.",
    [
      "Source frozen at 85. Snapshot through 80 verified. Promote only if contiguous through freeze and readback matches; if gap, replay missing records; if contiguous but mismatch, restore.",
    ],
    [
      "Destination verified sequence receipts: 81,82,84,85. Independent destination readback differs from source.",
    ],
    ["Late receipt authenticates sequence 83 for the same destination.", "restore", 85],
    ["Late receipt authenticates sequence 83 for a different destination.", "replay", 82],
    "New binary passed unit tests."
  );
  f(
    "orphan-cleanup",
    "coupled",
    "planning",
    "Artifact retention and cleanup",
    "List deletable objects sorted. Check: list the full transitive live set sorted. Only objects older than 30 days can be deleted.",
    [
      "Objects A,B,C,D,E,F: ages 50,50,40,60,60,8 days. Edges: A -> B; B -> C; D -> C. Reachability follows arrows.",
    ],
    ["Live checkpoint pins A. Preview rows do not pin anything."],
    ["A retained export also pins D.", ["E"], ["A", "B", "C", "D"]],
    ["A preview mentions D, but there is no retained export.", ["D", "E"], ["A", "B", "C"]],
    "E was the most expensive object to generate."
  );
  f(
    "interval-bind",
    "coupled",
    "configuration",
    "Skill lineup interval binding and resume",
    "Return [retry model, next resumed worker model] for an uninterrupted retry followed by restart. Check: list the two interval generations in order.",
    [
      "Each execution interval freezes the currently published named profile. Retries stay in the interval. On eligible resume reload publication, not staged data.",
    ],
    [
      "I1 starts with publication r4: writer cedar4. During I1, staged r5: writer cedar5. Retry happens before restart.",
    ],
    ["Publish r5 atomically before restart; r6 stays staged.", ["cedar4", "cedar5"], ["r4", "r5"]],
    [
      "Publish r5 then roll back atomically to r4 before restart.",
      ["cedar4", "cedar4"],
      ["r4", "r4"],
    ],
    "The current default profile selects birch."
  );
  f(
    "graph-impact",
    "coupled",
    "verification",
    "Renamed document and impact review",
    "Return the sorted set of surviving guides whose incoming references to renamed OLD/NEW must be reviewed across the two snapshots. Include referencing guides, not the endpoints themselves. Check: count guides found only through the old snapshot.",
    [
      "Retained old graph: K->OLD, L->OLD, Q->L. Current graph: L->NEW, R->NEW, Q->L. Only direct incoming references count.",
    ],
    ["Rename was OLD to NEW. A deleted guide is not a surviving review target."],
    ["Current guide census includes K,L,Q,R.", ["K", "L", "R"], 1],
    ["Current guide census includes L,Q,R; K removed.", ["L", "R"], 0],
    "Search ranks Q first for the title."
  );
  f(
    "profile-release",
    "coupled",
    "verification",
    "Observed model identity versus preview",
    "Return the disposition of the attempted positive terminal: admit, block-mismatch, or block-unverified. Check: return [mandatory matches, mandatory mismatches] counting only actual observations.",
    [
      "Two mandatory phases. Frozen expected: write=north/oak; verify=north/ash. Absence is unverified. Any mismatch blocks ahead of absence. Preview and assignments are not observations.",
    ],
    ["write actual=north/oak. verify assigned=north/ash. Preview passed."],
    ["verify has no provider observation; only a worker self-report.", "block-unverified", [1, 0]],
    ["verify actual=west/ash; output schema passed.", "block-mismatch", [1, 1]],
    "Nonmandatory render also used north/oak."
  );
}
