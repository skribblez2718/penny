import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);

describe("native SDK tab lifetime with installed Chromium", () => {
  browserIt(
    "preserves actual active pages, explicit pending-close switches, refusals and failure truthfulness",
    async () => {
      const probe = new URL("../helpers/tabs-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
        import assert from "node:assert/strict";
        import { runTabsLiveProbe } from ${JSON.stringify(probe)};
        const result = await runTabsLiveProbe();
        process.stdout.write(JSON.stringify(result) + "\\n");
        assert.deepEqual(result.violations, []);
        assert.equal(result.modelCalls, 0);
        process.stdout.write("native-tab-contract-ok\\n");
      `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 180_000,
          maxBuffer: 1_048_576,
        }
      );
      assert.match(result.stdout, /native-tab-contract-ok/);
    },
    185_000
  );
});
