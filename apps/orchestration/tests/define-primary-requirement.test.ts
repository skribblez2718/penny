import { describe, expect, it } from "vitest";
import {
  definitionRequestSha256,
  persistedSpecificationDraft,
  sealSpecification,
  validateSpecification,
} from "../dist/index.js";
import { renderSpecificationMarkdown } from "../dist/skill-contracts/render-markdown.js";
import {
  DEFINE_DRAFT_ARTIFACT_ID,
  DEFINE_REQUEST_ARTIFACT_ID,
} from "./fixtures/define-fixtures.js";
import { markdownFixtures } from "./fixtures/render-markdown-fixtures.js";

type Keyed = ReturnType<typeof markdownFixtures>["keyed"];
type DraftSpec = Keyed["specification"];

/** Re-seal the fixture draft after a change to its specification core. */
function reseal(change: (spec: DraftSpec) => Partial<DraftSpec>) {
  const { keyed, request, frame } = markdownFixtures();
  const draft = {
    ...keyed,
    specification: { ...keyed.specification, ...change(keyed.specification) },
  };
  return sealSpecification({
    request,
    frame,
    draft,
    draftBytes: persistedSpecificationDraft(draft),
    requestSha256: definitionRequestSha256(request),
    sourceRequestArtifactId: DEFINE_REQUEST_ARTIFACT_ID,
    sourceDraftArtifactId: DEFINE_DRAFT_ARTIFACT_ID,
    exactInputArtifactIds: [],
  });
}

const placed = (spec: DraftSpec): Partial<DraftSpec> => ({
  design_decisions: (spec.design_decisions ?? []).map((decision) => ({
    ...decision,
    requirement_keys: ["req-1", "req-3"],
    primary_requirement_key: "req-3",
  })),
  risks: spec.risks.map((risk) => ({ ...risk, primary_requirement_key: "req-2" })),
});

describe("primary requirement placement", () => {
  it("seals placement without changing stable item IDs", () => {
    const linkedOnly = reseal((spec) => ({
      design_decisions: (spec.design_decisions ?? []).map((decision) => ({
        ...decision,
        requirement_keys: ["req-1", "req-3"],
      })),
    }));
    const withPlacement = reseal(placed);
    const decision = withPlacement.design_decisions?.[0];
    const risk = withPlacement.risks[0];
    expect(decision?.item_id).toBe(linkedOnly.design_decisions?.[0]?.item_id);
    expect(risk?.item_id).toBe(linkedOnly.risks[0]?.item_id);
    const ids = new Set(withPlacement.requirements.map((item) => item.item_id));
    expect(decision?.primary_requirement_id).toBeDefined();
    expect(decision?.requirement_ids).toContain(decision?.primary_requirement_id);
    expect(ids.has(risk?.primary_requirement_id ?? "")).toBe(true);
    expect(() => validateSpecification(withPlacement)).not.toThrow();
  });

  it("rejects an unknown primary key and a primary the item does not link", () => {
    expect(() =>
      reseal((spec) => ({
        risks: spec.risks.map((risk) => ({ ...risk, primary_requirement_key: "req-404" })),
      }))
    ).toThrow(/UNKNOWN_REQUIREMENT_KEY|primary requirement/u);
    expect(() =>
      reseal((spec) => ({
        design_decisions: (spec.design_decisions ?? []).map((decision) => ({
          ...decision,
          primary_requirement_key: "req-2",
        })),
      }))
    ).toThrow(/PRIMARY_REQUIREMENT_NOT_LINKED|must also appear/u);
  });

  it("rejects a sealed primary that is not a linked requirement", () => {
    const spec = reseal(placed);
    const decision = spec.design_decisions?.[0];
    if (decision === undefined) throw new Error("fixture has a decision");
    const unlinked = spec.requirements.find(
      (item) => !decision.requirement_ids.includes(item.item_id)
    );
    if (unlinked === undefined) throw new Error("fixture has an unlinked requirement");
    expect(() =>
      validateSpecification({
        ...spec,
        design_decisions: [{ ...decision, primary_requirement_id: unlinked.item_id }],
      })
    ).toThrow(/primary requirement/u);
  });

  it("renders placed items with their primary requirement and indexes them in the global section", () => {
    const spec = reseal(placed);
    const view = renderSpecificationMarkdown(spec);
    const position = (needle: string) => {
      const at = view.indexOf(needle);
      expect(at, needle).toBeGreaterThan(-1);
      return at;
    };
    // The requirement whose block contains a position in a rendered document.
    const ownerIn = (doc: string, at: number) =>
      [...doc.matchAll(/^#### (R\d+)\b/gmu)].filter((match) => (match.index ?? 0) < at).at(-1)?.[1];
    const ownerOf = (at: number) => ownerIn(view, at);
    const decisionAt = position("##### Decision D01");
    const riskAt = position("##### Risk K01");
    const statement = (key: string) =>
      markdownFixtures().keyed.specification.requirements.find((item) => item.draft_key === key)
        ?.statement ?? "missing";
    // Each placed item renders inside the block of the requirement it names.
    expect(ownerOf(decisionAt)).toBe(ownerOf(position(statement("req-3"))));
    expect(ownerOf(riskAt)).toBe(ownerOf(position(statement("req-2"))));
    expect(riskAt).toBeLessThan(position("## Assumptions"));
    const risks = view.slice(position("## Risks"), position("## Open questions"));
    expect(risks).toContain("Shown with the requirement they concern: [K01](#k01) under [R");
    expect(risks).not.toContain("### K01");
    // Without placement, the decision nests under its first linked requirement as before.
    const unplaced = renderSpecificationMarkdown(
      reseal((draft) => ({
        design_decisions: (draft.design_decisions ?? []).map((decision) => ({
          ...decision,
          requirement_keys: ["req-1", "req-3"],
        })),
      }))
    );
    expect(unplaced).toMatch(/## Risks\n\n(?:<a id="k01"><\/a>\n\n)?### K01/u);
    expect(ownerIn(unplaced, unplaced.indexOf("##### Decision D01"))).toBe(
      ownerIn(unplaced, unplaced.indexOf(statement("req-1")))
    );
  });
});
