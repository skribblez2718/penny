import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";
import {
  runOwnerScreenshotProbe,
  runPrimaryScreenshotProbe,
} from "../helpers/screenshot-live-probe.js";

const browserIt = isBrowserTestEnabled(process.env) ? it : it.skip;
const runFile = promisify(execFile);
describe("encoded screenshot contract", () => {
  browserIt(
    "matches independently decoded PNG/JPEG pixels through fresh SDK callbacks at scales 1 and 2",
    async () => {
      const probe = new URL("../helpers/screenshot-live-probe.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import {runScreenshotLiveProbe} from ${JSON.stringify(probe)};
      const result = await runScreenshotLiveProbe();
      const scaled = await runScreenshotLiveProbe(false, 2);
      console.log(JSON.stringify({result, scaled}));
      console.log('encoded-screenshot-ok');
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 60000,
          maxBuffer: 1048576,
        }
      );
      assert.match(result.stdout, /encoded-screenshot-ok/);
    },
    65000
  );
  browserIt(
    "retains capture phase diagnostics and the original injected failure without retry",
    async () => {
      const probe = new URL("../helpers/screenshot-live-probe.ts", import.meta.url).href;
      const manager = new URL("../../browser.ts", import.meta.url).href;
      const result = await runFile(
        "bun",
        [
          "--eval",
          `
      import assert from 'node:assert/strict';
      import {rmSync} from 'node:fs';
      import {basename} from 'node:path';
      import {BrowserManager} from ${JSON.stringify(manager)};
      import {runScreenshotLiveProbe} from ${JSON.stringify(probe)};
      const original = BrowserManager.prototype.screenshot;
      const injected = new Error('synthetic capture diagnostic failure');
      let attempts = 0;
      let fixtureRoot;
      let cleanupConfirmed = false;
      BrowserManager.prototype.screenshot = async function() {
        attempts++;
        fixtureRoot = process.cwd();
        throw injected;
      };
      try {
        await assert.rejects(runScreenshotLiveProbe(false, 2), error => error === injected);
        cleanupConfirmed = true;
        assert.equal(attempts, 1);
        console.log('capture-diagnostic-contract-ok');
      } finally {
        BrowserManager.prototype.screenshot = original;
        if (fixtureRoot !== undefined && cleanupConfirmed) {
          assert(basename(fixtureRoot).startsWith('persistent-launch-browser-'));
          // This exact fixture was created by this invocation and has completed teardown.
          rmSync(fixtureRoot, {recursive: true, force: true});
        }
      }
    `,
        ],
        {
          cwd: fileURLToPath(new URL("../../", import.meta.url)),
          encoding: "utf8",
          timeout: 60000,
          maxBuffer: 1048576,
        }
      );
      assert.match(result.stdout, /capture-diagnostic-contract-ok/);
      assert.match(result.stderr, /"phase":"capture"/);
      assert.match(result.stderr, /"type":"png","label":"viewport"/);
      assert.match(result.stderr, /"expectedDeviceScaleFactor":2/);
      assert.match(result.stderr, /"pageClosed":false,"connected":true,"completedCaptures":0/);
      assert.match(result.stderr, /cleanupFailed=false/);
    },
    65000
  );
  browserIt(
    "preserves owner screenshot custody and rejects malformed output, foreign/stale targets and paths",
    async () => {
      const result = await runOwnerScreenshotProbe();
      assert.equal(result.refusals.length, 6);
      assert.equal(result.cleanup, "confirmed");
    },
    60000
  );
  browserIt(
    "delivers PNG/JPEG files through PRIMARY IPC and retires only owned outputs",
    async () => {
      const result = await runPrimaryScreenshotProbe();
      assert.equal(result.modelCalls, 0);
      assert.equal(result.refusals.length, 3);
      assert.equal(result.cleanup, "confirmed");
    },
    120000
  );
});
