import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import { runOwnerSnapshotProbe, runPrimarySnapshotProbe } from "../helpers/snapshot-live-probe.js";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);
describe("native snapshot contract", () => {
  browserIt(
    "reports native query/validation/detach errors, once-only navigation and bounded snapshots through SDK callbacks",
    async () => {
      const probe = new URL("../helpers/snapshot-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import {runSnapshotLiveProbe} from ${JSON.stringify(probe)};
      const result = await runSnapshotLiveProbe();
      console.log(JSON.stringify(result));
      console.log('native-snapshot-ok');
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 60000,
          maxBuffer: 1048576,
        }
      );
      assert.match(result.stdout, /native-snapshot-ok/);
    },
    65000
  );
  browserIt(
    "preserves snapshot error outcomes and navigation status under real owner custody with foreign/stale refusal",
    async () => {
      const result = await runOwnerSnapshotProbe();
      assert.deepEqual(result.refusals, ["foreign-target", "foreign-attachment", "stale-target"]);
      assert.equal(result.cleanup, "confirmed");
    },
    60000
  );
  browserIt(
    "preserves truncation and explicit validation errors through PRIMARY SDK/owner IPC with sibling isolation",
    async () => {
      const result = await runPrimarySnapshotProbe();
      assert.equal(result.modelCalls, 0);
      assert.equal(result.refusals.length, 2);
      assert.equal(result.cleanup, "confirmed");
    },
    120000
  );
});
