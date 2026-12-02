import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import test from "node:test";
import { parseOsRelease, provisioningOverride, smokeCheck } from "./browser-setup.mjs";

const ubuntuArm = { platform: "linux", arch: "arm64", id: "ubuntu", version: "26.04" };

test("os-release parsing is data-only and accepts quoted identifiers", () => {
  assert.deepEqual(parseOsRelease('ID=ubuntu\nVERSION_ID="26.04"\n'), {
    id: "ubuntu",
    version: "26.04",
  });
  assert.deepEqual(parseOsRelease("ID='ubuntu'\nVERSION_ID='24.04'\n"), {
    id: "ubuntu",
    version: "24.04",
  });
  assert.deepEqual(parseOsRelease('ID=$(touch /tmp/unwanted)\nVERSION_ID="26.04"; echo bad\n'), {
    id: "",
    version: "",
  });
});

test("only the tested Playwright/Ubuntu combinations gets an automatic override", () => {
  assert.equal(provisioningOverride(ubuntuArm, "1.60.0"), "ubuntu24.04-arm64");
  assert.equal(provisioningOverride({ ...ubuntuArm, arch: "x64" }, "1.60.0"), "ubuntu24.04-x64");
  for (const patch of [
    { version: "24.04" },
    { version: "28.04" },
    { id: "debian" },
    { platform: "darwin" },
    { arch: "riscv64" },
  ]) {
    assert.equal(provisioningOverride({ ...ubuntuArm, ...patch }, "1.60.0"), undefined);
  }
  assert.equal(provisioningOverride(ubuntuArm, "1.61.0"), undefined);
  assert.equal(provisioningOverride(ubuntuArm, "1.60.0", "debian13-arm64"), "debian13-arm64");
  assert.equal(provisioningOverride(ubuntuArm, "1.60.0", ""), "ubuntu24.04-arm64");
});

function fixture(t, { installed = true, exit = 0, override = "debian13-arm64" } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "penny browser 'setup'-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const setup = path.join(root, "scripts/setup");
  mkdirSync(setup, { recursive: true });
  for (const file of ["browser-setup.mjs", "init-external-tools.sh"]) {
    copyFileSync(path.join(import.meta.dirname, file), path.join(setup, file));
  }
  const marker = path.join(root, "called.json");
  if (installed) {
    const pkg = path.join(root, ".pi/extensions/browser/node_modules/playwright");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({ name: "playwright", version: "1.60.0", bin: { playwright: "cli.js" } })
    );
    writeFileSync(
      path.join(pkg, "cli.js"),
      `require('fs').writeFileSync(${JSON.stringify(marker)}, JSON.stringify({args:process.argv.slice(2), override:process.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE})); process.exit(${exit});`
    );
  }
  return {
    marker,
    run: (...args) =>
      spawnSync("bash", [path.join(setup, "init-external-tools.sh"), ...args], {
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: override },
      }),
  };
}

test("shell entrypoint uses workspace package without root bin or dynamic package fetching", (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(f.marker, "utf8")), {
    args: ["install", "chromium"],
    override: "debian13-arm64",
  });
  assert.match(result.stdout, /verification has NOT RUN/);
});

test("dry-run reports command and override without executing CLI", (t) => {
  const f = fixture(t);
  const result = f.run("--dry-run");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /install chromium/);
  assert.match(result.stderr, /debian13-arm64/);
  assert.equal(existsSync(f.marker), false);
});

test("installation failures propagate without a success claim", (t) => {
  const f = fixture(t, { exit: 7 });
  const result = f.run();
  assert.equal(result.status, 7);
  assert.match(result.stderr, /installation failed/);
  assert.doesNotMatch(result.stdout, /provisioning completed/);
});

test("missing workspace dependency and invalid arguments fail before invocation", (t) => {
  const f = fixture(t, { installed: false });
  assert.match(f.run().stderr, /frozen JavaScript install/);
  assert.equal(f.run().status, 1);
  assert.equal(f.run("--invalid").status, 1);
  assert.equal(f.run("--check", "--dry-run").status, 1);
  assert.equal(f.run("--help").status, 0);
  assert.equal(existsSync(f.marker), false);
});

test("smoke check closes its browser on successful and failed content checks", async () => {
  for (const title of ["Penny browser check", "wrong title"]) {
    let closed = false;
    const chromium = {
      launch: async (options) => {
        assert.deepEqual(options, { headless: true, timeout: 15_000 });
        return {
          version: () => "test-version",
          close: async () => {
            closed = true;
          },
          newContext: async () => ({
            route: async () => {},
            newPage: async () => ({
              setDefaultTimeout: () => {},
              setContent: async () => {},
              title: async () => title,
              locator: () => ({ innerText: async () => "Browser ready" }),
            }),
          }),
        };
      },
    };
    if (title === "wrong title") await assert.rejects(smokeCheck(chromium));
    else assert.equal(await smokeCheck(chromium), "test-version");
    assert.equal(closed, true);
  }
});

test("automatic platform selection reaches the installer without changing parent environment", (t) => {
  const f = fixture(t, { override: "" });
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  const record = JSON.parse(readFileSync(f.marker, "utf8"));
  const os =
    process.platform === "linux" ? parseOsRelease(readFileSync("/etc/os-release", "utf8")) : {};
  const expected = provisioningOverride(
    { platform: process.platform, arch: process.arch, ...os },
    "1.60.0"
  );
  assert.equal(record.override, expected ?? "");
  assert.deepEqual(record.args, ["install", "chromium"]);
});
