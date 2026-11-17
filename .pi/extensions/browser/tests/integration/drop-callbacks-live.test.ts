import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import { runOwnerDropRefusalProbe } from "../helpers/drop-live-probe.js";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);

describe("real file-drop contract", () => {
  browserIt(
    "transfers exact bytes through native SDK callbacks, with atomic preparation and handle cleanup",
    async () => {
      const probe = new URL("../helpers/drop-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import assert from 'node:assert/strict';
      import { runDropLiveProbe } from ${JSON.stringify(probe)};
      const result = await runDropLiveProbe();
      console.log(JSON.stringify(result));
      assert.deepEqual(result.violations, []);
      assert.equal(result.modelCalls, 0);
      console.log('native-drop-contract-ok');
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 120_000,
          maxBuffer: 1_048_576,
        }
      );
      assert.match(result.stdout, /native-drop-contract-ok/);
    },
    125_000
  );

  browserIt(
    "refuses owner drop/upload before callback entry, including guarded definitions",
    async () => {
      const result = await runOwnerDropRefusalProbe();
      assert.equal(result.callbackEntries, 0);
      assert.equal(result.observations.length, 24);
      assert.deepEqual(result.violations, []);
    },
    60_000
  );
});
