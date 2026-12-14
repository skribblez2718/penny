import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import {
  artifactReadContinuationStatus,
  assertArtifactReadsComplete,
  unassignedArtifactRead,
  unassignedArtifactReadFeedback,
  type ArtifactRef,
} from "../dist/index.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const id = `art_${"a".repeat(64)}`;
const digest = "b".repeat(64);
const ref: ArtifactRef = {
  schema_version: 2,
  artifact_id: id,
  run_id: "fixture",
  phase: "input",
  branch_id: null,
  kind: "agent-output",
  operation_id: "input",
  version: 1,
  producer: "fixture",
  media_type: "text/plain",
  byte_length: 12,
  content_digest: digest,
  store_ref: `artifact://sha256/${digest}`,
};
let sequence = 0;
function call(
  manager: SessionManager,
  args: Parameters<typeof fauxToolCall>[1],
  name = "artifact_read"
): string {
  const callId = `read-${sequence++}`;
  manager.appendMessage(fauxAssistantMessage(fauxToolCall(name, args, { id: callId })));
  return callId;
}
function result(
  manager: SessionManager,
  callId: string,
  body: unknown,
  isError = false,
  name = "artifact_read"
) {
  manager.appendMessage({
    role: "toolResult",
    toolCallId: callId,
    toolName: name,
    isError,
    content: [{ type: "text", text: JSON.stringify(body) }],
    timestamp: Date.now(),
  });
}
function page(start = 0, end = 4, requestedEnd = 12, text = "a".repeat(end - start)) {
  return {
    schema_version: 2,
    ok: true,
    type: "artifact_read",
    artifact_ref: ref,
    content_digest: digest,
    total_bytes: 12,
    requested_range: { start, end: requestedEnd },
    returned_range: { start, end },
    returned_bytes: end - start,
    content: text,
    truncated: end < requestedEnd,
    next_range: end < requestedEnd ? { start: end, end: requestedEnd } : null,
  };
}
function read(manager: SessionManager, start = 0, end = 4, requestedEnd = 12) {
  result(
    manager,
    call(manager, { artifact: id, range: { start, end: requestedEnd } }),
    page(start, end, requestedEnd)
  );
}
function feedback(manager: SessionManager) {
  manager.appendCustomMessageEntry("penny.artifact-read-continuation.v1", "host feedback", false);
}
const status = (manager: SessionManager) => artifactReadContinuationStatus(manager.getBranch());

describe("requested artifact byte coverage", () => {
  it("tracks gaps, overlaps, out-of-order pages and duplicates without widening scoped reads", () => {
    const manager = SessionManager.inMemory();
    read(manager, 2, 4, 10);
    read(manager, 8, 10, 10);
    read(manager, 3, 7, 7);
    read(manager, 2, 4, 10);
    expect(status(manager).pending.map((gap) => gap.range)).toEqual([{ start: 7, end: 8 }]);
    read(manager, 7, 8, 8);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("keeps independent IDs with identical content digests separate", () => {
    const manager = SessionManager.inMemory();
    const ids = [id, `art_${"c".repeat(64)}`, `art_${"d".repeat(64)}`, `art_${"e".repeat(64)}`];
    for (const artifact of ids) {
      result(manager, call(manager, { artifact }), {
        ...page(),
        artifact_ref: { ...ref, artifact_id: artifact },
      });
    }
    expect(status(manager).pending.map((gap) => gap.artifact)).toEqual(ids);
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 12 } }), page(4, 12));
    expect(status(manager).pending.map((gap) => gap.artifact)).toEqual(ids.slice(1));
  });

  it("whole and open-ended requests retain their actual requested ends", () => {
    const manager = SessionManager.inMemory();
    result(manager, call(manager, { artifact: id }), page());
    expect(status(manager).pending.map((gap) => gap.range)).toEqual([{ start: 4, end: 12 }]);
    result(manager, call(manager, { artifact: id, range: { start: 4 } }), page(4, 12));
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("never opens optional inputs or forces completed subranges to artifact EOF", () => {
    const manager = SessionManager.inMemory();
    manager.appendMessage({
      role: "user",
      content: `Optional input: ${id}; next_range: {start: 1}`,
      timestamp: Date.now(),
    });
    expect(status(manager).pending).toEqual([]);
    read(manager, 3, 5, 5);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
    result(
      manager,
      call(manager, { artifact: id, range: { start: 12, end: 12 } }),
      page(12, 12, 12)
    );
    expect(status(manager).pending).toEqual([]);
  });

  it("counts UTF-8 bytes, not characters, and rejects a fabricated byte length", () => {
    const manager = SessionManager.inMemory();
    result(manager, call(manager, { artifact: id }), page(0, 6, 12, "é🙂"));
    expect(status(manager).pending.map((gap) => gap.range)).toEqual([{ start: 6, end: 12 }]);
    result(
      manager,
      call(manager, { artifact: id, range: { start: 6, end: 12 } }),
      page(6, 8, 12, "🙂")
    );
    expect(status(manager).invalidObservation).toBe(true);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_OBSERVATION_INVALID");
  });

  it("does not trust source prose, unrelated tools, unpaired results, or nested metadata", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    manager.appendMessage(fauxAssistantMessage(JSON.stringify(page(4, 12))));
    result(
      manager,
      call(manager, { artifact: id }, "other_tool"),
      page(0, 12),
      false,
      "other_tool"
    );
    result(manager, "not-an-actual-call", page(4, 12));
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 12 } }), {
      next_range: null,
      nested: page(4, 12),
    });
    expect(status(manager).pending.map((gap) => gap.range)).toEqual([{ start: 4, end: 12 }]);
  });

  it.each([
    { artifact_ref: { ...ref, artifact_id: `art_${"c".repeat(64)}` } },
    { content_digest: "c".repeat(64) },
    { total_bytes: 20 },
    { requested_range: { start: 4, end: 11 } },
    { returned_range: { start: 5, end: 12 } },
    { next_range: { start: 99, end: 12 } },
    { content: "\ud800" },
  ])("rejects mismatched successful observation %j without clearing pending work", (patch) => {
    const manager = SessionManager.inMemory();
    read(manager);
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 12 } }), {
      ...page(4, 12),
      ...patch,
    });
    expect(status(manager).invalidObservation).toBe(true);
    expect(status(manager).pending).toHaveLength(1);
  });

  it.each([
    JSON.stringify({ ...page(), schema_version: 99 }),
    JSON.stringify({ ...page(), type: "unrecognized" }),
    JSON.stringify({ ...page(), ok: false }),
    "malformed JSON",
    "null",
  ])("fails closed on the first malformed successful read: %s", (text) => {
    const manager = SessionManager.inMemory();
    const toolCallId = call(manager, { artifact: id });
    manager.appendMessage({
      role: "toolResult",
      toolCallId,
      toolName: "artifact_read",
      isError: false,
      content: [{ type: "text", text }],
      timestamp: Date.now(),
    });
    expect(status(manager).invalidObservation).toBe(true);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_OBSERVATION_INVALID");
  });

  it("does not paginate images", () => {
    const manager = SessionManager.inMemory();
    result(manager, call(manager, { artifact: id }), {
      schema_version: 2,
      ok: true,
      type: "artifact_image",
      artifact_ref: { ...ref, media_type: "image/png" },
      content_digest: digest,
      total_bytes: 12,
    });
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("stalls on repeated settlement without new previously missing coverage", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    feedback(manager);
    read(manager); // Duplicate delivered bytes do not renew the read guard.
    read(manager, 0, 2, 2);
    manager.appendMessage(fauxAssistantMessage("UNVERIFIABLE or PASS: neither is read progress"));
    expect(status(manager).stalled).toBe(true);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_STALLED");
  });

  it("allows productive continuation without an attempt cap, then detects recurrence", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    for (let start = 4; start < 11; start++) {
      feedback(manager);
      read(manager, start, start + 1, 12);
      expect(status(manager).stalled).toBe(false);
    }
    feedback(manager);
    read(manager, 4, 5, 12);
    expect(status(manager).stalled).toBe(true);
  });

  it("ignores irrelevant new artifact bytes when measuring pending-read progress", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    feedback(manager);
    const other = `art_${"c".repeat(64)}`;
    result(manager, call(manager, { artifact: other }), {
      ...page(0, 12),
      artifact_ref: { ...ref, artifact_id: other },
    });
    expect(status(manager).stalled).toBe(true);
  });

  it("preserves genuine observed unavailability but not invalid arguments or fake error metadata", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    const error = {
      schema_version: 2,
      ok: false,
      type: "artifact_error",
      error: { code: "ARTIFACT_MISSING", message: "Unavailable", retryable: false },
    };
    result(
      manager,
      call(manager, { artifact: id, range: { start: 4, end: 12 } }),
      { ...error, error: { ...error.error, code: "ARTIFACT_RANGE_INVALID" } },
      true
    );
    result(manager, "unpaired", error, true);
    result(
      manager,
      call(manager, { artifact: id, range: { start: 4, end: 12 } }),
      { ...error, error: { code: "ARTIFACT_MISSING" } },
      true
    );
    expect(status(manager).pending).toHaveLength(1);
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 12 } }), error, true);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("allows an observed blocker with other pending inputs, but not an unrelated failed range", () => {
    const manager = SessionManager.inMemory();
    read(manager, 2, 4, 10);
    const other = `art_${"c".repeat(64)}`;
    result(manager, call(manager, { artifact: other }), {
      ...page(),
      artifact_ref: { ...ref, artifact_id: other },
    });
    feedback(manager);
    const error = {
      schema_version: 2,
      ok: false,
      type: "artifact_error",
      error: { code: "ARTIFACT_MISSING", message: "Unavailable", retryable: false },
    };
    result(manager, call(manager, { artifact: id, range: { start: 0, end: 2 } }), error, true);
    expect(status(manager).blocked).toBe(false);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_STALLED");
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 10 } }), error, true);
    expect(status(manager).blocked).toBe(true);
    expect(status(manager).pending).toHaveLength(1);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
    // Recovery can deliver the unavailable bytes; other pending work still must finish.
    read(manager, 4, 10, 10);
    expect(status(manager).blocked).toBe(false);
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_INCOMPLETE");
  });

  it("accepts completed reads after a previously recorded stall without erasing history", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    feedback(manager);
    manager.appendCustomEntry("penny.artifact-read-stalled.v1");
    expect(() => assertArtifactReadsComplete(manager)).toThrow("ARTIFACT_READ_STALLED");
    read(manager, 4, 12, 12);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
    expect(
      manager
        .getBranch()
        .some(
          (entry) =>
            entry.type === "custom" && entry.customType === "penny.artifact-read-stalled.v1"
        )
    ).toBe(true);
  });

  it("recognizes only the exact native minimal budget-error fallback", () => {
    const manager = SessionManager.inMemory();
    read(manager);
    const error = { ok: false, error: { code: "ARTIFACT_RESULT_BUDGET_EXCEEDED" } };
    result(
      manager,
      call(manager, { artifact: id, range: { start: 4, end: 12 } }),
      { ...error, untrusted: true },
      true
    );
    expect(status(manager).pending).toHaveLength(1);
    result(manager, call(manager, { artifact: id, range: { start: 4, end: 12 } }), error, true);
    expect(() => assertArtifactReadsComplete(manager)).not.toThrow();
  });

  it("reconstructs unfinished reads and feedback after retain-none compaction and reopen, branch-locally", () => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-read-recovery-"));
    roots.push(root);
    const manager = SessionManager.create(root, root);
    read(manager);
    const fork = manager.getLeafId();
    if (fork === null) throw new Error("missing fixture leaf");
    feedback(manager);
    manager.appendCompaction("No read details survive this summary.", null, 100);
    const file = manager.getSessionFile();
    if (file === undefined) throw new Error("missing fixture session file");
    const reopened = SessionManager.open(file);
    expect(status(reopened).pending.map((gap) => gap.range)).toEqual([{ start: 4, end: 12 }]);
    expect(status(reopened).stalled).toBe(true);
    reopened.branch(fork);
    expect(status(reopened).stalled).toBe(false);
    read(reopened, 4, 12, 12);
    expect(() => assertArtifactReadsComplete(reopened)).not.toThrow();
  });
});

describe("unassigned artifact ID reads", () => {
  // Reproduces the observed failure: one hex character of an assigned ID was mistyped
  // (`…e5bba8f…` read as `…e5bfa8f…`), the store answered ARTIFACT_MISSING and the worker
  // escalated a copying error as a missing input.
  const assigned = "art_1c0d9e9bbfc77fe778e5bba8f5f1952c7d46b440fc56bd4564b1ea436feb20b2";
  const typo = "art_1c0d9e9bbfc77fe778e5bfa8f5f1952c7d46b440fc56bd4564b1ea436feb20b2";
  const other = `art_${"c".repeat(64)}`;
  const missing = {
    schema_version: 2,
    ok: false,
    type: "artifact_error",
    error: {
      code: "ARTIFACT_MISSING",
      message: "Artifact is absent from the manifest",
      retryable: false,
    },
  };
  function opening(manager: SessionManager, ...ids: string[]) {
    manager.appendMessage({
      role: "user",
      content: `TASK: read the request.\nINPUT ARTIFACTS:\n${ids.map((entry) => JSON.stringify({ artifact_id: entry })).join("\n")}`,
      timestamp: Date.now(),
    });
  }
  const detect = (manager: SessionManager) => unassignedArtifactRead(manager.getBranch());

  it("detects a mistyped assigned ID and restates the assigned IDs closest first", () => {
    const manager = SessionManager.inMemory();
    opening(manager, other, assigned);
    result(manager, call(manager, { artifact: typo }), missing, true);
    const found = detect(manager);
    expect(found).toEqual({ requested: typo, assigned: [assigned, other] });
    if (found === undefined) throw new Error("mistyped read was not detected");
    const text = unassignedArtifactReadFeedback(found);
    expect(text).toContain(`ARTIFACT_ID_NOT_ASSIGNED: ${typo}`);
    expect(text).toContain(`- ${assigned}`);
  });

  it("leaves a genuinely unavailable assigned ID to the worker's honest report", () => {
    const manager = SessionManager.inMemory();
    opening(manager, assigned);
    result(manager, call(manager, { artifact: assigned }), missing, true);
    expect(detect(manager)).toBeUndefined();
  });

  it("corrects at most once per session and not after the worker corrected itself", () => {
    const corrected = SessionManager.inMemory();
    opening(corrected, assigned);
    result(corrected, call(corrected, { artifact: typo }), missing, true);
    result(corrected, call(corrected, { artifact: assigned }), {
      ...page(),
      artifact_ref: { ...ref, artifact_id: assigned },
    });
    expect(detect(corrected)).toBeUndefined();

    const repeated = SessionManager.inMemory();
    opening(repeated, assigned);
    result(repeated, call(repeated, { artifact: typo }), missing, true);
    repeated.appendCustomMessageEntry(
      "penny.artifact-read-unassigned-id.v1",
      "host feedback",
      false
    );
    result(repeated, call(repeated, { artifact: typo }), missing, true);
    expect(detect(repeated)).toBeUndefined();
  });

  it("ignores non-missing errors and sessions without host-assigned IDs", () => {
    const manager = SessionManager.inMemory();
    result(manager, call(manager, { artifact: typo }), missing, true);
    expect(detect(manager)).toBeUndefined();
    opening(manager, assigned);
    const invalid = { ...missing, error: { ...missing.error, code: "ARTIFACT_RANGE_INVALID" } };
    const other2 = SessionManager.inMemory();
    opening(other2, assigned);
    result(other2, call(other2, { artifact: typo }), invalid, true);
    expect(detect(other2)).toBeUndefined();
  });
});
