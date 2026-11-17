import { describe, expect, it } from "vitest";
import {
  validateImagegenReviewSet,
  type ImageCandidateRevisionV1,
} from "../dist/skill-contracts/imagegen.js";
import {
  corruptImagegenReview,
  imagegenReviewReports,
} from "./helpers/imagegen-review-fixtures.js";

const candidates: ImageCandidateRevisionV1[] = [0, 1].map((slot) => ({
  slot,
  revision: 2,
  image_artifact_id: `art_${String(slot + 1).repeat(64)}`,
  image_sha256: String(slot + 1).repeat(64),
}));

describe("imagegen exact bidirectional review ownership", () => {
  for (const critic of ["vera", "carren"] as const) {
    it.each([
      "orphan_blocking",
      "orphan_nonblocking",
      "wrong_slot",
      "stale_finding",
      "stale_candidate",
      "contradictory_approval",
      "unknown_finding",
      "duplicate_link",
      "stale_epoch",
    ] as const)(`${critic} rejects %s`, (defect) => {
      const reports = corruptImagegenReview(imagegenReviewReports(candidates, 3), critic, defect);
      expect(() => validateImagegenReviewSet({ expected: candidates, ...reports })).toThrow();
    });
    it(`${critic} rejects cross-slot links even when the true owner cites the finding`, () => {
      const pair = imagegenReviewReports(candidates, 3, { critic, slot: 1 });
      const key = critic === "vera" ? "validity" : "quality";
      const entries = pair[key].candidates.map((entry) =>
        entry.candidate.slot === 0
          ? { ...entry, approved: false, finding_ids: ["visual-gap"] }
          : entry
      );
      const reports =
        critic === "vera"
          ? { ...pair, validity: { ...pair.validity, candidates: entries } }
          : { ...pair, quality: { ...pair.quality, candidates: entries } };
      expect(() => validateImagegenReviewSet({ expected: candidates, ...reports })).toThrow(
        /candidate findings/u
      );
    });
    it(`${critic} rejects a disapproval without any current blocking finding`, () => {
      const pair = imagegenReviewReports(candidates, 3);
      const entries = pair.validity.candidates.map((entry) => ({ ...entry, approved: false }));
      const reports =
        critic === "vera"
          ? { ...pair, validity: { ...pair.validity, candidates: entries } }
          : { ...pair, quality: { ...pair.quality, candidates: entries } };
      expect(() => validateImagegenReviewSet({ expected: candidates, ...reports })).toThrow(
        /approval/u
      );
    });
    it(`${critic} accepts exactly owned nonblocking findings without requiring repair`, () => {
      const pair = imagegenReviewReports(candidates, 3, { critic, slot: 0 });
      const key = critic === "vera" ? "validity" : "quality";
      const report = pair[key];
      const patch = {
        candidates: report.candidates.map((entry) => ({ ...entry, approved: true })),
        findings: report.findings.map((finding) => ({ ...finding, blocking: false })),
      };
      const reports =
        critic === "vera"
          ? { ...pair, validity: { ...pair.validity, ...patch } }
          : { ...pair, quality: { ...pair.quality, ...patch } };
      expect(validateImagegenReviewSet({ expected: candidates, ...reports })).toEqual(reports);
    });
    it(`${critic} supports correctly linked current blocking rejection`, () => {
      const reports = imagegenReviewReports(candidates, 3, { critic, slot: 1 });
      expect(validateImagegenReviewSet({ expected: candidates, ...reports })).toEqual(reports);
    });
  }
  it("rejects mismatched critic epochs and duplicate/partial ranking", () => {
    const reports = imagegenReviewReports(candidates, 3);
    expect(() =>
      validateImagegenReviewSet({
        expected: candidates,
        ...reports,
        quality: { ...reports.quality, review_epoch: 2 },
      })
    ).toThrow(/epoch/u);
    expect(() =>
      validateImagegenReviewSet({
        expected: candidates,
        ...reports,
        quality: { ...reports.quality, ranking: [candidates[0], candidates[0]] },
      })
    ).toThrow(/candidate set/u);
  });
});
