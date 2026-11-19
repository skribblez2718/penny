/** Historical SQL checkpoint packet/receipt verification only. No live callback or advisory access. */
import {
  ContentReviewDecisionReceiptSchema,
  ContentReviewGatePacketSchema,
  canonicalJson,
  sha256Hex,
  validateKbContract,
  type ContentReviewDecisionReceipt,
  type ContentReviewGatePacket,
  type KbArtifactHandle,
} from "./legacy-advisory-checkpoint-contracts.js";

const RECEIPT_BINDING_KEYS = [
  "run_id",
  "session_id",
  "challenge_id",
  "kb_profile_id",
  "kb_id",
  "action",
  "base_generation_id",
  "base_selector_sha256",
  "candidate_artifact_digests",
  "candidate_source_record_digests",
  "candidate_conflict_allocations",
  "policy_sha256",
  "expires_at",
] as const;

export class ContentReviewError extends Error {
  constructor(
    readonly code:
      | "content_review_corrupt"
      | "content_review_expired"
      | "content_review_drift"
      | "content_review_conflict"
      | "content_review_not_pending",
    message: string
  ) {
    super(message);
    this.name = "ContentReviewError";
  }
}

function jsonEqual(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function exactKeys(
  record: Readonly<Record<string, string>>,
  handles: readonly KbArtifactHandle[]
): void {
  const expected = handles.map((handle) => handle.artifact_id).sort();
  const actual = Object.keys(record).sort();
  if (!jsonEqual(actual, expected)) {
    throw new ContentReviewError(
      "content_review_corrupt",
      "candidate_artifact_digests is not the exact artifact-id projection"
    );
  }
  for (const handle of handles) {
    if (record[handle.artifact_id] !== handle.sha256) {
      throw new ContentReviewError(
        "content_review_corrupt",
        `candidate artifact '${handle.artifact_id}' has a mismatched packet digest`
      );
    }
  }
}

/** Closed-schema plus §5.1 action/order/projection refinements. */
export function validateContentReviewPacket(value: unknown): ContentReviewGatePacket {
  const packet = validateKbContract(
    ContentReviewGatePacketSchema,
    value,
    "content-review gate packet"
  );
  const kinds = packet.candidate_artifacts.map((artifact) => artifact.artifact_kind);
  if (!jsonEqual(kinds, ["page_draft", "lint_report", "verification_report"])) {
    throw new ContentReviewError(
      "content_review_corrupt",
      "content-review artifacts must be exactly page_draft, lint_report, verification_report"
    );
  }
  if (new Set(packet.candidate_artifacts.map((artifact) => artifact.artifact_id)).size !== 3) {
    throw new ContentReviewError("content_review_corrupt", "candidate artifact ids are not unique");
  }
  exactKeys(packet.candidate_artifact_digests, packet.candidate_artifacts);
  if (packet.action === "ingest") {
    if (packet.query_run_id !== undefined) {
      throw new ContentReviewError("content_review_corrupt", "ingest packet carries query_run_id");
    }
    if (Object.keys(packet.candidate_source_record_digests).length === 0) {
      throw new ContentReviewError("content_review_corrupt", "ingest packet has no source records");
    }
  } else {
    if (packet.query_run_id === undefined) {
      throw new ContentReviewError("content_review_corrupt", "save packet has no query_run_id");
    }
    if (Object.keys(packet.candidate_source_record_digests).length !== 0) {
      throw new ContentReviewError("content_review_corrupt", "save packet carries source records");
    }
  }
  const allocationIds = packet.candidate_conflict_allocations.map(
    (allocation) => allocation.candidate_conflict_id
  );
  if (new Set(allocationIds).size !== allocationIds.length) {
    throw new ContentReviewError("content_review_corrupt", "conflict allocations are not unique");
  }
  if (!jsonEqual(allocationIds, [...allocationIds].sort())) {
    throw new ContentReviewError("content_review_corrupt", "conflict allocations are not sorted");
  }
  if (packet.expires_at <= packet.issued_at) {
    throw new ContentReviewError(
      "content_review_corrupt",
      "content-review expiry is not after issue"
    );
  }
  return packet;
}

export function packetJcs(packet: ContentReviewGatePacket): string {
  return canonicalJson(validateContentReviewPacket(packet));
}

export function packetDigest(packet: ContentReviewGatePacket): string {
  return sha256Hex(packetJcs(packet));
}

/** Exact packet-to-receipt binding check used at DB and host boundaries. */
export function validateContentReviewReceipt(
  value: unknown,
  packet: ContentReviewGatePacket,
  expectedPacketSha256: string
): ContentReviewDecisionReceipt {
  const receipt = validateKbContract(
    ContentReviewDecisionReceiptSchema,
    value,
    "content-review decision receipt"
  );
  for (const key of RECEIPT_BINDING_KEYS) {
    if (!jsonEqual(receipt[key], packet[key])) {
      throw new ContentReviewError(
        "content_review_conflict",
        `decision receipt '${key}' does not match the stored packet`
      );
    }
  }
  if (receipt.packet_sha256 !== expectedPacketSha256) {
    throw new ContentReviewError(
      "content_review_conflict",
      "decision receipt packet digest does not match the stored packet"
    );
  }
  if (receipt.decided_at < packet.issued_at) {
    throw new ContentReviewError(
      "content_review_conflict",
      "decision predates the stored content-review packet"
    );
  }
  if (receipt.decided_at > receipt.expires_at) {
    throw new ContentReviewError("content_review_expired", "decision was made after packet expiry");
  }
  return receipt;
}
