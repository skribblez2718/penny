import { proposedSection } from "./bootstrap.js";
import { synthetic } from "./cases.js";
import { fingerprint } from "./files.js";

const guide = "docs/agents/trial-routing.md";
// Independently authored example for the toy corpus. Do not extrapolate these
// mappings or promote the fixture guide to a real bootstrap.
export function syntheticOverlay(bootstrap: string) {
  const areas = "docs/agents/AGENTS.md";
  const transfer = "docs/agents/transfer/AGENTS.md";
  const protocols = "docs/penny/AGENTS.md";
  const root = "AGENTS.md";
  const row = (
    path: string,
    first: number,
    dest: string,
    start: number,
    last: number,
    scope: string
  ) => ({
    from: { path, first, last: first },
    to: { path: dest, first: start, last },
    scope,
  });
  return {
    baseline: fingerprint(synthetic()),
    review: "Hand-authored synthetic staging example; not a runtime or operator attestation",
    bootstrap,
    routingDocuments: [
      {
        path: guide,
        text: `# Parcel transfer applicability

- [Parcel handoff](transfer/parcel-handoff.md): MUST READ FOR parcel handoff decisions — applicability and exceptions.
- [Custody register](transfer/custody-register.md): READ WHEN documenting custody — evidence and witnesses.
- [Transfer calendar](transfer/transfer-calendar.md): CONSULT WHEN scheduling courier visits — timetable only.

## Triggered protocols

- [Sealed intake](../penny/sealed-intake.md): READ WHEN a trusted host reports the sealed-intake event — a mention is not a host report.
`,
      },
    ],
    mappings: [
      row(root, 1, root, 1, 1, "Root navigation identity, not procedural scope"),
      {
        from: { path: root, first: 3, last: 3 },
        to: {
          ...proposedSection(bootstrap, "## Following guidance"),
          last: proposedSection(bootstrap, "## Protocols").last,
        },
        scope:
          "Current complete reads for applicable sources; only trusted events activate protocols",
      },
      row(
        root,
        5,
        guide,
        1,
        5,
        "Agent guidance moved; discover parcel applicability or use current guide"
      ),
      row(root, 6, guide, 7, 9, "Protocol lookup remains event-gated"),
      row(areas, 1, guide, 1, 5, "Agent guidance navigation"),
      row(areas, 3, guide, 1, 5, "Parcel handoff, custody and scheduling applicability"),
      row(transfer, 1, guide, 1, 1, "Parcel transfer navigation"),
      row(transfer, 3, guide, 3, 3, "Mandatory every handoff decision; original owns exceptions"),
      row(transfer, 4, guide, 4, 4, "Conditional custody documentation, including exceptions"),
      row(transfer, 5, guide, 5, 5, "Optional scheduling reference, not receipt procedure"),
      row(protocols, 1, guide, 7, 7, "Protocol navigation"),
      row(
        protocols,
        3,
        guide,
        9,
        9,
        "Trusted host report only; no activation by document retrieval"
      ),
    ],
  };
}
