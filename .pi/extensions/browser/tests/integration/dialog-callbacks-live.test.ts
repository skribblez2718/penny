import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import {
  runPersistentDialogOwnerProbe,
  runPrimaryDialogProbe,
} from "../helpers/persistent-dialog-live-probe.js";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);

describe("sequential dialog contract", () => {
  browserIt(
    "arms then triggers serial native SDK callbacks with real acknowledgments and lifetime isolation",
    async () => {
      const probe = new URL("../helpers/dialog-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import assert from 'node:assert/strict';
      import {runDialogLiveProbe} from ${JSON.stringify(probe)};
      const result = await runDialogLiveProbe();
      console.log(JSON.stringify(result));
      assert.deepEqual(result.violations, []);
      assert.equal(result.modelCalls, 0);
      console.log('native-dialog-contract-ok');
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 120_000,
          maxBuffer: 1_048_576,
        }
      );
      assert.match(result.stdout, /native-dialog-contract-ok/);
    },
    125_000
  );

  browserIt(
    "integrates real owner policies with live grants, exact custody and native acknowledgment retirement",
    async () => {
      const result = await runPersistentDialogOwnerProbe();
      assert(result.observations.length > 0);
      assert.deepEqual(result.violations, []);
    },
    60_000
  );

  browserIt(
    "accepts sequential dialogs through fresh native SDK PRIMARY callbacks and preserves siblings on reload/close",
    async () => {
      const result = await runPrimaryDialogProbe();
      assert.equal(result.modelCalls, 0);
      assert.deepEqual(result.violations, []);
    },
    120_000
  );
});
