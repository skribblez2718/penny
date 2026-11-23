import { join } from "node:path";
import { Type } from "typebox";
import { Check } from "typebox/value";
import { readActiveBootstrap } from "./bootstrap.js";
import { checkDraftProjection } from "./draft-evidence.js";
import { makeDraft } from "./draft.js";
import {
  insist,
  materialize,
  MAX_PACKET,
  readLocal,
  sha,
  snapshot,
  type Sources,
} from "./files.js";
import { digest, stage, text } from "./transition.js";

export const reviewSchema = Type.Object(
  {
    decision: Type.Literal("scratch-only"),
    draftSha256: digest,
    reviewRef: text,
    checked: Type.Object(
      {
        rootAndAllRouteScopes: Type.Literal(true),
        exceptionsAndSubstantiveDependencies: Type.Literal(true),
        trustedTriggersAndTransports: Type.Literal(true),
        inactiveIndexReferencesAndLimits: Type.Literal(true),
        offlineProjectionAndFixtureOnly: Type.Literal(true),
      },
      { additionalProperties: false }
    ),
  },
  { additionalProperties: false }
);

export async function publicDraft(root: string, candidateRoot: string) {
  const files = await snapshot(root);
  const bootstrap = await readActiveBootstrap(candidateRoot);
  return { files, draft: makeDraft(files, bootstrap) };
}

export async function prepareDraft(
  root: string,
  candidateRoot: string,
  draftPath: string,
  review?: { packet: unknown }
) {
  const { files, draft } = await publicDraft(root, candidateRoot);
  const raw = await readLocal(draftPath, MAX_PACKET);
  const draftSha256 = sha(raw);
  insist(
    raw === `${JSON.stringify(draft, null, 2)}\n`,
    "Draft does not match the current generated overlay and source baseline; keep the exact emitted bytes"
  );
  let reviewRef: string | undefined;
  if (review) {
    insist(
      Check(reviewSchema, review.packet),
      "A separate complete scratch-only review packet is required"
    );
    insist(review.packet.draftSha256 === draftSha256, "Review does not bind the exact draft bytes");
    reviewRef = review.packet.reviewRef;
  }
  return { files, draft, draftSha256, reviewRef };
}

export async function draftBundle(
  prepared: Awaited<ReturnType<typeof prepareDraft>>,
  parent: string,
  protectedRoots: string[]
) {
  const { files, draft, draftSha256, reviewRef } = prepared;
  const { output, receipt } = stage(files, {
    ...draft.overlay,
    review: reviewRef ?? "No approval: offline rehearsal only",
  });
  const challenger: Sources = new Map();
  for (const [path, source] of output) {
    if (path.startsWith("challenger/")) challenger.set(path.slice("challenger/".length), source);
  }
  const projection = checkDraftProjection(challenger, draft.claims);
  const report = {
    ...receipt,
    format: reviewRef === undefined ? "penny-routing-preflight-v1" : receipt.format,
    purpose: reviewRef === undefined ? "offline-rehearsal-not-reviewed" : "reviewed-scratch-only",
    draftSha256,
    projection,
    referenceReview: draft.referenceReview,
    runtimeQualified: false,
  };
  const directory = await materialize(parent, protectedRoots, output, report, async (dir) => {
    for (const [path, source] of output) {
      insist((await readLocal(join(dir, path))) === source, `Scratch readback differs: ${path}`);
    }
  });
  return { directory, receipt: report };
}
