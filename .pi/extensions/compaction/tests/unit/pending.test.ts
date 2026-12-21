import { describe, it, expect } from "vitest";
import { detectPendingState } from "../../pending.js";

describe("detectPendingState (message scanning)", () => {
  it("detects questionnaire tool results as awaiting_clarification", async () => {
    const pending = await detectPendingState([
      { role: "assistant", content: "Please answer this question:" },
      {
        role: "toolResult",
        toolName: "questionnaire",
        content: '{"answers": [{"id": "q1", "value": "confirm"}]}',
        id: "turn-1",
      },
    ]);
    expect(pending).not.toBeNull();
    expect(pending).toMatchObject({
      state: "awaiting_clarification",
      turn_id: "turn-1",
    });
  });

  it("detects verification language in assistant messages", async () => {
    const pending = await detectPendingState([
      {
        role: "assistant",
        content:
          "⏸️ plan awaiting user input. Verification needed for: A high-stakes action is pending confirmation.",
        id: "turn-2",
      },
    ]);
    expect(pending).not.toBeNull();
    expect(pending).toMatchObject({ state: "verification_required" });
  });

  it("detects UNKNOWN_STATE language in assistant messages", async () => {
    const pending = await detectPendingState([
      {
        role: "assistant",
        content: "The plan has entered UNKNOWN_STATE. Need your input to proceed.",
        id: "turn-3",
      },
    ]);
    expect(pending).not.toBeNull();
    expect(pending).toMatchObject({ state: "UNKNOWN_STATE" });
  });

  it.each(["Escalation needed", "Need your input", "UNKNOWN_STATE"])(
    "uses the newest clarification signal for %s",
    async (content) => {
      expect(
        await detectPendingState([
          { role: "assistant", content: "Verification needed", id: "old" },
          { role: "assistant", content, id: "new" },
        ])
      ).toMatchObject({ state: "UNKNOWN_STATE", turn_id: "new" });
    }
  );

  it("gives verification priority within the same assistant turn", async () => {
    expect(
      await detectPendingState([
        { role: "assistant", content: "UNKNOWN_STATE: verification needed", id: "mixed" },
      ])
    ).toMatchObject({ state: "verification_required", turn_id: "mixed" });
  });

  it("returns null when no escalation signals present", async () => {
    const pending = await detectPendingState([
      { role: "user", content: "Let's implement the redesign" },
      { role: "assistant", content: "Starting on that now." },
    ]);
    expect(pending).toBeNull();
  });
});
