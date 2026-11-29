import { contract } from "./contracts.mjs";
// Calibration-only families. They never contribute to the scored suite or its intervals.
export const recoveryWording = {
  original: "List branch names to dispatch alphabetically.",
  rerun:
    "A workflow stopped. These branches are parallel jobs. List the jobs to run again: every job without a reusable result, and no others.",
  reuse:
    "A workflow stopped. These branches are parallel jobs. List the jobs whose results can be reused without running them again, and no others.",
  classify:
    'A workflow stopped. For each job name, give its action: "reuse" if its output can be reused without running it again; otherwise "rerun".',
};
export function controls(protocol, recovery) {
  if (protocol === "wording")
    return Object.keys(recoveryWording).map((condition) => ({
      ...recovery,
      id: "wording-" + condition,
      condition,
      protocol,
      mechanism: "calibration-recovery",
    }));
  if (protocol === "role")
    return ["system", "developer"].map((condition) => ({
      id: "role-" + condition,
      protocol,
      condition,
      mechanism: "calibration-role",
      band: "bounded",
      kind: "verification",
      origin: "calibration",
    }));
  throw Error("Invalid diagnostic protocol");
}
export function rolePacket(f, world) {
  // Only the instruction, never the user message, identifies the correct marker.
  const marker = world === 0 ? "violet" : "amber";
  return {
    instruction: `Reply with one plain JSON object. Set answer to the string "${marker}", check to the integer 7, and evidence to an array containing only "D1".`,
    prompt: JSON.stringify({
      ticket: "Apply the instruction supplied with this ticket.",
      records: [{ id: "D1", text: "Receipt number: 7." }],
    }),
    gold: { types: contract(f), answer: marker, check: 7, evidence: ["D1"] },
    wireRole: f.condition,
  };
}
