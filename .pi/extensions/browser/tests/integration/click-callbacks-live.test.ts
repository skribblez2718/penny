import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);

describe("native SDK click-family callbacks with installed Chromium", () => {
  browserIt(
    "reports actions independently of optional metadata, with no replay and real errors",
    async () => {
      const probe = new URL("../helpers/click-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import assert from "node:assert/strict";
      import { runClickLiveProbe } from ${JSON.stringify(probe)};
      const result = await runClickLiveProbe();
      process.stdout.write(JSON.stringify(result) + "\\n");
      assert.deepEqual(result.violations, []);
      process.stdout.write("native-click-contract-ok\\n");
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 180_000,
          maxBuffer: 1_048_576,
        }
      );
      assert.match(result.stdout, /native-click-contract-ok/);
    },
    185_000
  );
});
