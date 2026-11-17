import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { WorkbenchHttpFixture } from "./helpers/voice-workbench-http-fixture.js";
import { capability, request } from "./helpers/voice-workbench-fixture.js";
import { MEDIA_POLICY } from "./helpers/videogen-media-fixtures.js";

// Fixed Node-only lifecycle fixture. No downstream, model, worker or operator configuration.
const server = `
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { createServer } = require("node:http");
const [bootPath, mode, root] = process.argv.slice(1);
const boot = JSON.parse(readFileSync(bootPath, "utf8"));
const http = createServer((_request, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(boot.capabilities));
});
process.on("SIGTERM", () => {
  if (mode === "ignore-term") return;
  if (mode !== "missing") writeFileSync(join(root, "shutdown.json"), JSON.stringify({
    schema_version: 1, work_pending: mode === "invalid", scratch_entries: 0, live_child_groups: 0
  }));
  http.close();
});
http.listen(0, "127.0.0.1", () => {
  const address = http.address();
  if (address === null || typeof address === "string") throw new Error("loopback port required");
  const { capabilities, ...fixture } = boot;
  fixture.origin = "http://127.0.0.1:" + address.port;
  writeFileSync(join(root, "server-pid.txt"), String(process.pid));
  writeFileSync(join(root, "fixture.json"), JSON.stringify(fixture));
});
`;

function absent(pid: number) {
  expect(existsSync(`/proc/${pid}`)).toBe(false);
  expect(() => process.kill(-pid, 0)).toThrow("kill ESRCH");
}

async function fixture(mode: "valid" | "invalid" | "missing" | "ignore-term") {
  const configRoot = mkdtempSync(join(tmpdir(), "penny-http-cleanup-config-"));
  try {
    const bootPath = join(configRoot, "boot.json");
    writeFileSync(
      bootPath,
      JSON.stringify({
        schema_version: 1,
        origin: "http://127.0.0.1:1",
        token: "synthetic-cleanup-token",
        request,
        pins: [],
        limits: {
          max_text_bytes: 10000,
          max_chunks: 10,
          max_json_bytes: 1000000,
          max_wav_bytes: 100000,
          max_sample_bytes: 100000,
          max_request_bytes: 100000,
          connect_ms: 1000,
          silence_ms: 1000,
          poll_ms: 10,
          cancel_observations: 5,
        },
        media_policy: MEDIA_POLICY,
        delivery_parameter: { feature: "delivery", name: "instruction" },
        expected_wavs: [],
        capabilities: {
          schema_version: 1,
          kind: "capabilities",
          enabled: true,
          execution: "test_fixture",
          families: [{ family: "qwen", readiness: capability.readiness, operations: [capability] }],
          temporary_disclosure: "Synthetic cleanup fixture",
          max_json_bytes: 1000000,
          max_upload_bytes: 100000,
        },
      }),
      { mode: 0o600 }
    );
    const config = join(configRoot, "config.json");
    writeFileSync(
      config,
      JSON.stringify({
        executable: process.execPath,
        args: ["-e", server, bootPath, mode],
        cwd: configRoot,
        env: {},
        startup_ms: 5000,
        cleanup_ms: 200,
        poll_ms: 10,
      }),
      { mode: 0o600 }
    );
    return await WorkbenchHttpFixture.start(config);
  } finally {
    rmSync(configRoot, { recursive: true, force: true });
  }
}

it("removes the owned HTTP root only after server-group exit and valid shutdown proof", async () => {
  const http = await fixture("valid");
  const pid = Number(readFileSync(join(http.root, "server-pid.txt"), "utf8"));
  expect(Number.isSafeInteger(pid) && pid > 0).toBe(true);
  expect(existsSync(http.root)).toBe(true);
  await http[Symbol.asyncDispose]();
  absent(pid);
  expect(existsSync(http.root)).toBe(false);
  console.info(
    JSON.stringify({
      fixture_cleanup_regression: { mode: "valid", root: http.root, pid, retained: false },
    })
  );
});

it.each(["invalid", "missing", "ignore-term"] as const)(
  "preserves the owned HTTP root on %s shutdown proof while still stopping the server group",
  async (mode) => {
    const http = await fixture(mode);
    const pid = Number(readFileSync(join(http.root, "server-pid.txt"), "utf8"));
    expect(Number.isSafeInteger(pid) && pid > 0).toBe(true);
    const marker = join(http.root, "uncertain-evidence.txt");
    writeFileSync(marker, "retain this owned evidence", { mode: 0o600 });
    await expect(http[Symbol.asyncDispose]()).rejects.toThrow(
      mode === "invalid" ? "HTTP fixture clean shutdown" : "ENOENT"
    );
    absent(pid);
    expect(existsSync(http.root)).toBe(true);
    expect(readFileSync(marker, "utf8")).toBe("retain this owned evidence");
    if (mode === "invalid")
      expect(JSON.parse(readFileSync(join(http.root, "shutdown.json"), "utf8"))).toEqual({
        schema_version: 1,
        work_pending: true,
        scratch_entries: 0,
        live_child_groups: 0,
      });
    else expect(existsSync(join(http.root, "shutdown.json"))).toBe(false);
    // Intentionally retain the root: invalid/missing proof is not cleanup permission.
    console.info(
      JSON.stringify({ fixture_cleanup_regression: { mode, root: http.root, pid, retained: true } })
    );
  }
);
