// Loaded explicitly only by a measured unattended session. No tools, prompt changes or input.
import { closeSync, futimesSync, openSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";

// Only the ordinary questions form is a clarification. The same tool also carries
// one-time approval capabilities; neither those nor malformed/mixed forms qualify.
export function ordinaryQuestions(input) {
  return (
    input &&
    Object.keys(input).length === 1 &&
    Array.isArray(input.questions) &&
    input.questions.length > 0 &&
    input.questions.every(
      (q) =>
        q &&
        typeof q.id === "string" &&
        typeof q.prompt === "string" &&
        q.prompt.trim() &&
        Array.isArray(q.options) &&
        q.options.every((o) => o && typeof o.value === "string" && typeof o.label === "string")
    )
  );
}
export const callDigest = (id) => createHash("sha256").update(id).digest("hex");

export default function (pi) {
  const dir = process.env.PI_CODING_AGENT_SESSION_DIR;
  let fd;
  let last = -Infinity;
  pi.on("session_start", () => {
    fd = openSync(join(dir, ".activity"), "wx", 0o600);
  });
  const progress = () => {
    const now = performance.now();
    if (fd !== undefined && now - last >= 250) {
      const time = new Date();
      futimesSync(fd, time, time);
      last = now;
    }
  };
  for (const event of [
    "agent_start",
    "message_update",
    "tool_execution_start",
    "tool_execution_update",
    "tool_execution_end",
    "turn_end",
  ])
    pi.on(event, progress);
  // A measured ticket ends at the request itself. Hold the call until the PTY
  // supervisor closes this session; never run the tool or send a synthetic answer.
  if (process.env.EFFORT_STOP_AT_QUESTION === "1")
    pi.on("tool_call", async (event, ctx) => {
      if (event.toolName !== "questionnaire" || !ordinaryQuestions(event.input)) return;
      writeFileSync(join(dir, ".clarification"), callDigest(event.toolCallId), {
        flag: "wx",
        mode: 0o600,
      });
      const signal = ctx.signal;
      if (!signal?.aborted)
        await new Promise((resolve) => signal?.addEventListener("abort", resolve, { once: true }));
      return { block: true, reason: "Session interrupted; questionnaire not answered." };
    });
  pi.on("ui_prompt_start", () => {
    // Never answer, dismiss or pretend to approve. The supervisor stops the attempt.
    writeFileSync(join(dir, ".needs-input"), "", { flag: "wx", mode: 0o600 });
  });
  pi.on("agent_settled", (_event, ctx) => ctx.shutdown());
  pi.on("session_shutdown", () => {
    if (fd !== undefined) closeSync(fd);
    fd = undefined;
  });
}
