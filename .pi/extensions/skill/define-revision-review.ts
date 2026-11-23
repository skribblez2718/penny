import { randomUUID } from "node:crypto";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { DefineRevisionReview } from "@penny/orchestration";
import { presentTrustedNativeQuestionnaire } from "../questionnaire/index.js";
import {
  registerTrustedQuestionnaireTransport,
  renderedQuestionsDigest,
  type TrustedQuestionnaireQuestion,
} from "./execution-receipts.js";

/** Terminal-safe bounded display; the owner binds the full, untruncated request. */
function display(text: string, limit: number): string {
  const plain = text.replace(/[\p{C}\p{Z}]/gu, " ").trim();
  return `${plain.slice(0, limit)}${plain.length > limit ? "…" : ""}`;
}

export class DefineRevisionInquiry extends Error {
  constructor(text: string) {
    super(
      `User inquiry (not approval; no revision started): ${JSON.stringify(display(text, 512))}`
    );
  }
}

export async function confirmDefineRevision(
  review: DefineRevisionReview,
  ctx: ExtensionContext,
  signal?: AbortSignal
): Promise<boolean> {
  signal?.throwIfAborted();
  if (!ctx.hasUI || ctx.mode !== "tui" || !ctx.isProjectTrusted()) return false;
  const gateId = "define-new-revision";
  const selections = review.request.input_artifacts?.artifacts.length ?? 0;
  const questions: TrustedQuestionnaireQuestion[] = [
    {
      id: gateId,
      label: "New Define revision",
      type: "single",
      prompt: [
        "The prior Specification passed review under a different runtime registration. Its original review evidence verified against the supported Define contract. The digests do not identify what changed.",
        `Prior: ${review.specification.artifact_id.slice(0, 20)}…; producer: ${review.producerRegistration.slice(0, 12)}…; current: ${review.currentRegistration.slice(0, 12)}….`,
        `New run: ${display(review.request.identity.run_id, 72)}; model: ${review.model === null ? "registered defaults" : display(review.model, 72)}; exact artifact selections: ${selections}.`,
        `Goal: ${display(review.request.goal, 200)}. Request binding: ${review.bindingSha256.slice(0, 12)}….`,
        "Continue starts only this exact new revision with fresh reviews. If you need more details, choose Type something; it cannot approve the start.",
      ].join(" "),
      options: [
        { value: "stop", label: "Stop" },
        { value: "continue", label: "Continue for this exact new revision" },
      ],
      allowOther: true,
    },
  ];
  const capability = registerTrustedQuestionnaireTransport(questions, {
    runId: review.request.identity.run_id,
    gateId,
    challenge: randomUUID(),
    artifactRef: { ...review.specification },
    transportRef: { binding_sha256: review.bindingSha256 },
    renderedQuestionsDigest: renderedQuestionsDigest(questions),
  });
  if (capability === undefined) return false;
  const result = await presentTrustedNativeQuestionnaire(capability, ctx, signal);
  if (result?.answers.length !== 1) return false;
  const answer = result.answers[0];
  if (answer?.id !== gateId) return false;
  if (answer.wasCustom) throw new DefineRevisionInquiry(answer.value);
  return answer.index === 2 && answer.value === "continue" && ctx.isProjectTrusted();
}
