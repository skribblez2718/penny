import type {
  ImageCandidateRevisionV1,
  ImageQualityReportV1,
  ImageValidityReportV1,
} from "../../dist/skill-contracts/imagegen.js";

export type ReviewPair = {
  validity: ImageValidityReportV1;
  quality: ImageQualityReportV1;
};
export type ReviewCritic = "vera" | "carren";
export type ReviewDefect =
  | "orphan_blocking"
  | "orphan_nonblocking"
  | "wrong_slot"
  | "stale_finding"
  | "stale_candidate"
  | "stale_epoch"
  | "contradictory_approval"
  | "unknown_finding"
  | "duplicate_link";

export function imagegenReviewReports(
  candidates: readonly ImageCandidateRevisionV1[],
  epoch: number,
  rejected?: { critic: ReviewCritic; slot: number }
): ReviewPair {
  const entries = candidates.map((candidate) => ({ candidate, approved: true, finding_ids: [] }));
  const pair: ReviewPair = {
    validity: {
      schema_id: "penny.image-validity-report.v1",
      schema_version: 1,
      review_epoch: epoch,
      candidates: entries,
      findings: [],
    },
    quality: {
      schema_id: "penny.image-quality-report.v1",
      schema_version: 1,
      review_epoch: epoch,
      candidates: entries,
      findings: [],
      ranking: [...candidates].reverse(),
    },
  };
  if (rejected === undefined) return pair;
  const key = rejected.critic === "vera" ? "validity" : "quality";
  const report = pair[key];
  const candidate = candidates.find((candidate) => candidate.slot === rejected.slot);
  if (candidate === undefined) throw new Error("fixture rejection lacks a current candidate");
  const patch = {
    candidates: report.candidates.map((entry) =>
      entry.candidate.slot === rejected.slot
        ? { ...entry, approved: false, finding_ids: ["visual-gap"] }
        : entry
    ),
    findings: [
      {
        finding_id: "visual-gap",
        slot: candidate.slot,
        revision: candidate.revision,
        code: "brief_noncompliance",
        detail: "Current image violates a visual requirement",
        blocking: true,
      },
    ],
  };
  return rejected.critic === "vera"
    ? { ...pair, validity: { ...pair.validity, ...patch } }
    : { ...pair, quality: { ...pair.quality, ...patch } };
}

export function corruptImagegenReview(
  reports: ReviewPair,
  critic: ReviewCritic,
  defect: ReviewDefect
): ReviewPair {
  const key = critic === "vera" ? "validity" : "quality";
  const report = reports[key];
  if (defect === "stale_epoch")
    return critic === "vera"
      ? { ...reports, validity: { ...reports.validity, review_epoch: report.review_epoch + 1 } }
      : { ...reports, quality: { ...reports.quality, review_epoch: report.review_epoch + 1 } };
  const first =
    report.candidates.find((entry) => entry.candidate.revision > 0) ?? report.candidates[0];
  if (first === undefined) throw new Error("fixture requires a candidate");
  const finding = {
    finding_id: "visual-gap",
    slot: first.candidate.slot,
    revision: first.candidate.revision,
    code: "brief_noncompliance",
    detail: "Current image violates a visual requirement",
    blocking: defect !== "orphan_nonblocking",
  };
  const candidates = report.candidates.map((entry) => {
    if (entry.candidate.slot !== first.candidate.slot) return entry;
    if (defect === "stale_candidate")
      return {
        ...entry,
        candidate: {
          ...entry.candidate,
          revision: entry.candidate.revision === 0 ? 1 : entry.candidate.revision - 1,
        },
      };
    const ids = defect.startsWith("orphan")
      ? []
      : defect === "unknown_finding"
        ? ["unknown"]
        : defect === "duplicate_link"
          ? [finding.finding_id, finding.finding_id]
          : [finding.finding_id];
    return {
      ...entry,
      approved:
        defect !== "wrong_slot" && defect !== "stale_finding" && defect !== "duplicate_link",
      finding_ids: ids,
    };
  });
  const changed = {
    candidates,
    findings:
      defect === "stale_candidate" || defect === "unknown_finding"
        ? []
        : [
            {
              ...finding,
              ...(defect === "wrong_slot" ? { slot: first.candidate.slot + 1 } : {}),
              ...(defect === "stale_finding"
                ? { revision: first.candidate.revision === 0 ? 1 : first.candidate.revision - 1 }
                : {}),
            },
          ],
  };
  return critic === "vera"
    ? { ...reports, validity: { ...reports.validity, ...changed } }
    : { ...reports, quality: { ...reports.quality, ...changed } };
}
