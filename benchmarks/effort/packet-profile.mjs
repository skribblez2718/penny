// This is the only model-callable implementation in a packet session. It has
// no data source, path parameter, executor, or reference to the grader.
import { lookup, redirect, lookupDescription, matchesPacketRequest } from "./packet-wire.mjs";
import process from "node:process";
export const packetProtocol = "packet-only-v1";
export const packetExit = Object.freeze({ profile: 78, lookups: 79, cutoff: 80 });
export const maxRedirectTurns = 2;
export { lookup, redirect };
export const packetPrompt =
  "Solve the supplied ticket using only its records. No other workspace, previous answer, or external information is available. An unavailable lookup is not a failure; continue from the packet.";

export default function (pi) {
  pi.registerTool({
    name: lookup,
    label: "Packet boundary",
    description: lookupDescription,
    parameters: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      return { content: [{ type: "text", text: redirect }] };
    },
  });
  let task,
    observedWire = false;
  pi.on("before_agent_start", (event, ctx) => {
    // Extension handler exceptions can be nonfatal in Pi. Abort the process
    // before transport rather than submitting under an unexpected profile.
    const tools = pi.getActiveTools();
    if (task !== undefined) process.exit(packetExit.profile);
    task = event.prompt;
    if (
      event.messageType !== "user" ||
      ctx.mode !== "tui" ||
      tools.length !== 1 ||
      tools[0] !== lookup ||
      ctx.model?.provider !== process.env.EFFORT_PROVIDER ||
      ctx.model?.id !== process.env.EFFORT_MODEL ||
      (process.env.EFFORT_LEVEL !== "default" && pi.getThinkingLevel() !== process.env.EFFORT_LEVEL)
    )
      process.exit(packetExit.profile);
    pi.appendEntry(packetProtocol, { tools });
    return { systemPrompt: packetPrompt };
  });
  pi.on("before_provider_request", (event, ctx) => {
    const level = pi.getThinkingLevel();
    const expected =
      level === "off" && process.env.EFFORT_LEVEL === "default"
        ? undefined
        : (ctx.model.thinkingLevelMap?.[level] ?? level);
    try {
      if (
        !matchesPacketRequest(event.payload, {
          model: ctx.model.id,
          task,
          instruction: packetPrompt,
          effort: expected,
          initial: !observedWire,
        })
      )
        process.exit(packetExit.profile);
      if (!observedWire) pi.appendEntry("packet-wire-v1", { level });
      observedWire = true;
    } catch {
      process.exit(packetExit.profile);
    }
  });
  // Defense in depth: an unexpected tool must never run its implementation.
  pi.on("tool_call", (event) =>
    event.toolName === lookup ? undefined : { block: true, reason: redirect }
  );
  // A lookup gets a corrective turn, not a new scored attempt. Do not let a
  // model that only requests tools spend indefinitely while remaining active.
  let lookupTurns = 0;
  pi.on("turn_end", (event) => {
    // Pi can otherwise omit a length stop and request a compaction/retry. A
    // benchmark output cutoff is not a transient transport failure.
    if (event.message?.stopReason === "length") process.exit(packetExit.cutoff);
    if (event.message?.stopReason === "toolUse" && ++lookupTurns > maxRedirectTurns)
      process.exit(packetExit.lookups);
  });
}
