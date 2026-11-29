// Loaded ONLY in the network-isolated adapter rehearsal, never in the measured Pi session.
import process from "node:process";
import { appendFileSync } from "node:fs";
let calls = 0;
globalThis.fetch = async (_url, options) => {
  const { model } = JSON.parse(options.body);
  appendFileSync(process.env.REHEARSAL_CALLS, "attempt\n");
  if (++calls === 8 && process.env.REHEARSAL_INTERRUPT === "yes") process.exit(78);
  const chunk = {
    model,
    choices: [
      {
        index: 0,
        delta: { role: "assistant", content: "Synthetic recovery fixture; not a measured answer." },
        finish_reason: "stop",
      },
    ],
  };
  return new globalThis.Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
};
