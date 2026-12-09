// Offline bridge for the existing synthetic cases. Never launches a model or reads a session.
import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { catalog, materialize, grade, hash } from "./suite.mjs";

import { packetProtocol } from "./packet-profile.mjs";

export function terminalCase(id, world, protocol) {
  const f = catalog().find((f) => f.id === id);
  if (!f || !["0", "1"].includes(world)) throw Error("Expected a scored family and case 0 or 1");
  const { prompt, gold } = materialize(
    f,
    Number(world),
    protocol === packetProtocol ? packetProtocol : "cedar-1",
    1
  );
  const { ticket, records } = JSON.parse(prompt);
  // This is the job's deliverable, not a system prompt or restriction on tool use.
  const task = [
    ticket,
    "",
    ...records.map((r) => `${r.id}: ${r.text}`),
    "",
    "Return one plain JSON object with exactly three keys: answer, check, and evidence. For evidence, list the source IDs establishing the applicable rules and case facts, including changes or supersessions, but not unrelated background.",
  ].join("\n");
  return {
    task,
    fingerprint: hash(JSON.stringify([task, gold])),
    gradeAnswer: (text) => grade(text, gold),
  };
}
async function main() {
  const [cmd, id, world, ...rest] = process.argv.slice(2);
  if (rest.length || !["prompt", "grade"].includes(cmd))
    throw Error(
      "usage: node terminal-case.mjs prompt|grade FAMILY 0|1 (grade reads only the delivered final answer on stdin)"
    );
  const c = terminalCase(id, world);
  if (cmd === "prompt") {
    console.log(c.task);
    return;
  }
  if (process.stdin.isTTY)
    throw Error("Supply the saved final answer on stdin; do not paste a session transcript");
  const parts = [];
  let bytes = 0;
  for await (const part of process.stdin) {
    bytes += part.length;
    if (bytes > 65536) throw Error("Final answer exceeds rubric limit");
    parts.push(part);
  }
  console.log(JSON.stringify(c.gradeAnswer(Buffer.concat(parts).toString("utf8"))));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 2;
  });
