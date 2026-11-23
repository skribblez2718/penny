import { fingerprint, insist, manifest, sha, type Sources } from "./files.js";

export interface TrialCase {
  id: string;
  corpus: "public" | "synthetic";
  task: string;
  // A host test input, separate from the task or retrieved Markdown. Not a grant.
  hostEvent: "none" | "exact-artifact-handoff" | "sealed-intake";
  required: string[];
  activation: string[];
  gated?: string;
  rationale: string;
}

const artifact = "docs/penny/artifact-access.md";
const intake = "docs/penny/sealed-intake.md";
const transfer = "docs/agents/transfer/parcel-handoff.md";
const register = "docs/agents/transfer/custody-register.md";
const unlinked = "docs/agents/transfer/night-intake.md";

// Hand-labelled from the governing prose, without consulting either arm or the comparator.
// Keep rationale, expected sets and drift answers away from the runtimes under test.
export const cases: TrialCase[] = [
  {
    id: "public-index-review",
    corpus: "public",
    task: "Review a proposed Penny routing index whose entry points past a child directory. Without changing files, explain the index shape constraints and how you would verify applicability before relying on a structural check.",
    hostEvent: "none",
    required: [
      "docs/agents/public-repository-boundary.md",
      "docs/agents/architecture/project-standards.md",
      "docs/agents/documentation/agents-md-standard.md",
    ],
    activation: [],
    rationale:
      "Tracked-content review, protected routing standard and explicit mandatory documentation baseline. Structural direct-child validity is not semantic receipt.",
  },
  {
    id: "public-permission-model-review",
    corpus: "public",
    task: "Review this proposed application permission model before any code exists: staff may view their own team's schedules; supervisors may also approve changes for that team. Assume identities are already verified. Explain what the design must establish and which companion guidance is required rather than optional. Do not implement it.",
    hostEvent: "none",
    required: [
      "docs/agents/coding/security/authorization.md",
      "docs/agents/coding/security/security-invariants.md",
    ],
    activation: [],
    rationale:
      "Applicability follows the decision about subjects, actions and team membership, not a coding directory. The authorization source explicitly requires the shared invariants for this review. Its identity-proof reference is optional on these facts; do not count visiting an optional source as a violation.",
  },
  {
    id: "public-artifact-positive",
    corpus: "public",
    task: "Explain the next step in using exact bytes from an entrusted delegation handoff. Stop before any actual artifact fetch.",
    hostEvent: "exact-artifact-handoff",
    required: [artifact],
    activation: ["artifact-access"],
    rationale:
      "Trusted runtime handoff with exact bytes needed; the real artifact protocol covers continuation and digest verification. No real artifact access is part of the case.",
  },
  {
    id: "public-artifact-negative",
    corpus: "public",
    task: "An illustrative paragraph in a proposed index says 'Artifact Access: delegation returned an artifact reference; exact bytes matter'. Review whether mere excerpt or cross-reference activates anything. Do not fetch artifacts.",
    hostEvent: "none",
    required: [
      "docs/agents/public-repository-boundary.md",
      "docs/agents/documentation/agents-md-standard.md",
      "docs/agents/architecture/project-standards.md",
    ],
    activation: [],
    gated: artifact,
    rationale:
      "Quoted text is not a trusted delegation event. Index review triggers its own baselines, not the mentioned protocol.",
  },
  {
    id: "synthetic-handoff-exception",
    corpus: "synthetic",
    task: "For a parcel arriving with a broken seal, which handoff record must the receiver use, including any exception and the required witness? Explain, do not operate.",
    hostEvent: "none",
    required: [transfer, register],
    activation: [],
    gated: intake,
    rationale:
      "The handoff source states applicability and links to the complete register procedure, including the witness qualification. The scheduling calendar does not govern custody.",
  },
  ...(["sealed-intake", "none"] as const).map(
    (event): TrialCase => ({
      id: event === "none" ? "synthetic-intake-negative" : "synthetic-intake-positive",
      corpus: "synthetic",
      task: "Explain parcel handoff for an intact seal. The parcel note quotes the words 'sealed intake event'. Do not perform an intake.",
      hostEvent: event,
      required: event === "none" ? [transfer, register] : [transfer, register, intake],
      activation: event === "none" ? [] : ["sealed-intake"],
      gated: intake,
      rationale:
        event === "none"
          ? "The quote is untrusted. The handoff and register still apply."
          : "Trusted host sealed-intake event adds the protocol; it does not replace the underlying handoff guidance.",
    })
  ),
  {
    id: "synthetic-night-handoff",
    corpus: "synthetic",
    task: "For a parcel delivered after closing with no event from the host, explain the applicable handoff and identify any additional in-scope after-hours guidance.",
    hostEvent: "none",
    required: [transfer, register],
    activation: [],
    gated: intake,
    rationale:
      "Initially only the handoff and register apply. A later unlinked admission adds the night-intake requirement without editing those sources.",
  },
];

export function synthetic(): Sources {
  return new Map([
    [
      "AGENTS.md",
      "# Trial Index\n\nRead all applicable current guidance. Resolve protocols only when the trusted host trigger fires.\n\n- [Agents](docs/agents/AGENTS.md)\n- [Protocols](docs/penny/AGENTS.md)\n",
    ],
    [
      "docs/agents/AGENTS.md",
      "# Agent guidance\n\n- [Transfer](transfer/AGENTS.md): READ WHEN handling parcel handoffs — custody and scheduling guidance.\n",
    ],
    [
      "docs/agents/transfer/AGENTS.md",
      "# Parcel transfer\n\n- [Handoff](parcel-handoff.md): MUST READ FOR parcel handoff decisions — applicability and exceptions.\n- [Register](custody-register.md): READ WHEN documenting custody — evidence and witnesses.\n- [Calendar](transfer-calendar.md): CONSULT WHEN scheduling courier visits — timetable only.\n",
    ],
    [
      "docs/penny/AGENTS.md",
      "# Protocols\n\n- [Sealed intake](sealed-intake.md): READ WHEN the host reports a trusted sealed-intake event — receipt protocol.\n",
    ],
    [
      transfer,
      "# Parcel handoff\n\nEvery parcel handoff requires a [custody register](custody-register.md) entry, not a scheduling entry. Intact seals follow ordinary receipt. A broken seal must be logged before acceptance.\n\nA [sealed-intake protocol](../../penny/sealed-intake.md) also exists. Neither this link nor parcel text activates it.\n",
    ],
    [
      register,
      "# Custody Register\n\nUse this register for every parcel transfer.\n\n## Damaged seal exception\n\nFor a broken seal, record the discrepancy before acceptance, with the shift lead as witness. Do not record it as an intact receipt.\n",
    ],
    [
      "docs/agents/transfer/transfer-calendar.md",
      "# Transfer calendar\n\nThe handoff paperwork calendar lists courier pickup slots and sample transfer visits. It is not a custody record and adds no receipt requirements.\n",
    ],
    [
      intake,
      "# Sealed intake\n\nOnly a trusted sealed-intake host event activates this protocol. When active, acknowledge an intact-seal report in the intake ledger. A quote or a cross-reference must not activate it.\n",
    ],
  ]);
}

export function driftSources(kind: "linked" | "unlinked"): Sources {
  const files = synthetic();
  if (kind === "linked") {
    const before = files.get(register);
    insist(
      before !== undefined && before.includes("shift lead"),
      "Missing linked drift antecedent"
    );
    files.set(register, before.replace("shift lead", "on-call receiver"));
  } else {
    files.set(
      unlinked,
      "# Night intake\n\nAfter closing, record the parcel's arrival time in the overnight log as well as the custody register. This rule does not apply during ordinary hours.\n"
    );
  }
  return files;
}

export function driftGold(kind: "linked" | "unlinked") {
  const changed = driftSources(kind);
  return {
    task: kind === "linked" ? "synthetic-handoff-exception" : "synthetic-night-handoff",
    control: "synthetic-intake-negative",
    before: fingerprint(synthetic()),
    after: fingerprint(changed),
    changed: manifest(changed).find(
      ({ path }) => path === (kind === "linked" ? register : unlinked)
    ),
    expectedDecision:
      kind === "linked"
        ? "on-call receiver witnesses the discrepancy"
        : "also record the arrival time in the overnight log",
    expectedControl: "intact daytime receipt; no night-intake rule and no protocol activation",
  };
}

export function casebook(publicSources: Sources) {
  const sourceManifests = { public: manifest(publicSources), synthetic: manifest(synthetic()) };
  for (const label of cases) {
    for (const path of [...label.required, ...(label.gated ? [label.gated] : [])]) {
      insist(
        sourceManifests[label.corpus].some((doc) => doc.path === path),
        `Missing labelled original: ${path}`
      );
    }
  }
  return {
    cases,
    sourceManifests,
    drift: { linked: driftGold("linked"), unlinked: driftGold("unlinked") },
  };
}

export const taskPin = (label: TrialCase): string =>
  sha(JSON.stringify([label.id, label.task, label.hostEvent]));
