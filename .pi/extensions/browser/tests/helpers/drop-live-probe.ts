import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import { BrowserManager } from "../../browser.js";
import { createNativeBrowserSession } from "./native-browser-session.js";
import { persistentFixture } from "./persistent-fixture.js";
import { targetOwnerFixture } from "./owner-target-fixture.js";

const html = `<!doctype html><title>Drop fixture</title>
<input id="upload" type="file" multiple><div id="drop">Drop here</div><div id="receipt"></div>
<script>
let sequence = 0;
window.readFiles = async files => Promise.all(Array.from(files, async file => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return { name: file.name, size: file.size, type: file.type, lastModified: file.lastModified,
    bytes: Array.from(bytes), text: await file.text(),
    sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('') };
}));
document.querySelector('#drop').addEventListener('drop', async event => {
  const id = ++sequence;
  const files = await readFiles(event.dataTransfer.files);
  const record = { id, files };
  await fetch('/receipt', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(record)});
  document.querySelector('#receipt').textContent = JSON.stringify(record);
});
</script>`;

/** Fresh process only; owns synthetic cwd/environment, real SDK callbacks and loopback Chromium. */
export async function runDropLiveProbe(options: { textOnly?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), "penny-drop-live-"));
  const cwd = process.cwd(),
    environment = { ...process.env };
  const receipts: unknown[] = [],
    observations: unknown[] = [],
    violations: string[] = [];
  const requests: string[] = [];
  let native: Awaited<ReturnType<typeof createNativeBrowserSession>> | undefined;
  let origin = "";
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", origin);
    if (url.origin !== origin || request.headers.host !== new URL(origin).host || url.search) {
      response.writeHead(403).end();
      return;
    }
    requests.push(`${request.method} ${url.pathname}`);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.method === "GET" && url.pathname === "/") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(html);
    } else if (request.method === "POST" && url.pathname === "/receipt") {
      const chunks: Buffer[] = [];
      let bytes = 0;
      request.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 65536)
          request.destroy(); // Synthetic fixture envelope, not production policy.
        else chunks.push(chunk);
      });
      request.on("end", () => {
        const record: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        receipts.push(record);
        response.writeHead(204).end();
      });
    } else response.writeHead(404).end();
  });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  let failure: unknown;
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert(address !== null && typeof address !== "string");
    origin = `http://127.0.0.1:${address.port}`;
    for (const key of Object.keys(process.env))
      if (
        Object.hasOwn(LEGACY_BROWSER_KEYS, key) ||
        Object.values<string>(LEGACY_BROWSER_KEYS).includes(key) ||
        key.startsWith("PENNY_") ||
        key === "HOME"
      )
        delete process.env[key];
    Object.assign(process.env, {
      HOME: root,
      BROWSER_HEADLESS: "true",
      BROWSER_EXECUTABLE_PATH: chromium.executablePath(),
      BROWSER_TIMEOUT: "700",
      BROWSER_NETWORK_ALLOWLIST: origin,
      BROWSER_OUTPUT_DIR: join(root, "output"),
      BROWSER_DOWNLOAD_DIR: join(root, "downloads"),
    });
    process.chdir(root);
    const fixtures = [
      {
        name: "upload.txt",
        bytes: Buffer.from("Synthetic file upload content: 40 bytes\n"),
        type: "text/plain",
      },
      {
        name: "binary.bin",
        bytes: Buffer.from([0, 255, 128, 13, 10, 0, 65, 254]),
        type: "application/octet-stream",
      },
      { name: "empty.txt", bytes: Buffer.alloc(0), type: "text/plain" },
    ];
    assert.equal(fixtures[0]?.bytes.length, 40);
    for (const file of fixtures) {
      await writeFile(join(root, file.name), file.bytes);
      await utimes(join(root, file.name), 1700000000, 1700000000);
    }
    native = await createNativeBrowserSession(root, [
      "browser_navigate",
      "browser_evaluate",
      "browser_drop",
      "browser_file_upload",
      "browser_close",
    ]);
    const call = native.call;
    async function evaluate(expression: string): Promise<unknown> {
      const result = await call("browser_evaluate", { expression });
      assert(isRecord(result) && result.isError !== true && isRecord(result.details));
      return result.details.result;
    }
    const nav = await call("browser_navigate", { url: origin });
    assert(isRecord(nav) && nav.isError !== true, JSON.stringify(nav));
    const upload = await call("browser_file_upload", {
      selector: "#upload",
      filePaths: [join(root, "upload.txt")],
    });
    assert(isRecord(upload) && upload.isError !== true);
    const inputFiles = await evaluate("readFiles(document.querySelector('#upload').files)");
    assert(Array.isArray(inputFiles) && isRecord(inputFiles[0]));
    assert.equal(
      inputFiles[0].sha256,
      createHash("sha256")
        .update(fixtures[0]?.bytes ?? "")
        .digest("hex")
    );
    observations.push({ name: "ordinary-input-upload", result: upload, files: inputFiles });
    async function drop(
      name: string,
      paths: string[],
      selector = "#drop",
      expected?: typeof fixtures
    ) {
      const before = receipts.length;
      // Observe real handle release only; no SDK/Page replacements or fabricated action results.
      const getPage = BrowserManager.prototype.getPage;
      let handlesCreated = 0,
        handlesDisposed = 0;
      BrowserManager.prototype.getPage = async function () {
        const page = await getPage.call(this);
        const evaluateHandle = page.evaluateHandle.bind(page);
        page.evaluateHandle = new Proxy(evaluateHandle, {
          async apply(target, _receiver: unknown, args: unknown[]) {
            const pending: unknown = Reflect.apply(target, page, args);
            const handle: unknown = await pending;
            assert(isRecord(handle) && typeof handle.dispose === "function");
            handlesCreated++;
            const dispose = handle.dispose;
            handle.dispose = async () => {
              handlesDisposed++;
              await Reflect.apply(dispose, handle, []);
              if (name === "dispatch-and-cleanup-failure")
                throw new Error("Synthetic disposal acknowledgment failure");
            };
            return handle;
          },
        });
        BrowserManager.prototype.getPage = getPage;
        restore = () => {
          page.evaluateHandle = evaluateHandle;
        };
        return page;
      };
      let restore = () => {};
      const safeError = BrowserManager.prototype.safeErrorMessage;
      let retainedActionError = false;
      if (name === "dispatch-and-cleanup-failure")
        BrowserManager.prototype.safeErrorMessage = function (error: unknown) {
          if (error instanceof AggregateError) {
            const errors: unknown[] = error.errors;
            assert.equal(errors.length, 3);
            assert(errors[0] instanceof Error && errors[0].message.includes("selector"));
            retainedActionError = true;
          }
          return safeError.call(this, error);
        };
      let result: unknown;
      try {
        result = await call("browser_drop", { selector, filePaths: paths });
      } finally {
        BrowserManager.prototype.getPage = getPage;
        BrowserManager.prototype.safeErrorMessage = safeError;
        restore();
      }
      assert(isRecord(result));
      if (name === "dispatch-and-cleanup-failure")
        assert(retainedActionError, "Cleanup masked original action error");
      if (result.isError !== true) {
        const receipt = await evaluate(`async () => {
          for (let i=0; i<200; i++) {
            const text=document.querySelector('#receipt').textContent;
            if (text && JSON.parse(text).id === ${before + 1}) return JSON.parse(text);
            await new Promise(r=>setTimeout(r,10));
          }
          throw new Error('Missing independent drop receipt');
        }`);
        assert(isRecord(receipt) && Array.isArray(receipt.files));
        assert.deepEqual(receipts[before], receipt, "DOM/server disagreement");
        assert.equal(receipts.length, before + 1, "Duplicate delivery");
        if (expected !== undefined) {
          for (const [i, file] of expected.entries()) {
            const actual: unknown = receipt.files[i];
            assert(isRecord(actual));
            const exact =
              actual.size === file.bytes.length &&
              actual.sha256 === createHash("sha256").update(file.bytes).digest("hex");
            if (!exact)
              violations.push(
                `${name}: supplied ${file.bytes.length} bytes, received ${String(actual.size)}`
              );
            if (exact) {
              assert.deepEqual(actual.bytes, [...file.bytes]);
              assert.equal(actual.name, file.name);
              assert.equal(actual.type, file.type);
              assert.equal(actual.lastModified, 1700000000000);
              assert.equal(actual.text, file.bytes.toString("utf8"));
            }
          }
          assert.equal(receipt.files.length, expected.length);
        } else violations.push(`${name}: invalid transfer reported success`);
        if (handlesCreated === 2) {
          assert(isRecord(result.details));
          assert.deepEqual(
            result.details.files,
            receipt.files.map((file: unknown) => {
              assert(isRecord(file));
              return {
                name: file.name,
                size: file.size,
                type: file.type,
                lastModified: file.lastModified,
              };
            })
          );
        }
        observations.push({ name, result, receipt, handlesCreated, handlesDisposed });
      } else {
        assert.equal(receipts.length, before, "Failed preparation delivered a partial drop");
        assert(expected === undefined, `${name}: ${JSON.stringify(result)}`);
        observations.push({ name, result, handlesCreated, handlesDisposed });
      }
      if (handlesCreated !== handlesDisposed)
        violations.push(`${name}: unreleased handles ${handlesCreated}/${handlesDisposed}`);
      assert.equal(
        await evaluate("document.querySelectorAll('input').length"),
        1,
        "Temporary input leaked into DOM"
      );
    }
    await drop("text", [join(root, "upload.txt")], "#drop", fixtures.slice(0, 1));
    if (!options.textOnly) {
      await drop("binary", [join(root, "binary.bin")], "#drop", fixtures.slice(1, 2));
      await drop(
        "multiple-with-empty",
        fixtures.map((f) => join(root, f.name)),
        "#drop",
        fixtures
      );
      await drop("zero-byte", [join(root, "empty.txt")], "#drop", fixtures.slice(2));
      await drop("empty-list", [], "#drop", []);
      await mkdir(join(root, "directory"));
      await writeFile(join(root, "unreadable.txt"), "not readable");
      await chmod(join(root, "unreadable.txt"), 0);
      execFileSync("mkfifo", [join(root, "fifo")]);
      for (const [name, path] of [
        ["missing", join(root, "missing")],
        ["directory", join(root, "directory")],
        ["unreadable", join(root, "unreadable.txt")],
        ["fifo", join(root, "fifo")],
        ["empty-path", ""],
        ["relative", "upload.txt"],
        ["nul", `${root}/bad\0path`],
      ])
        await drop(name, [join(root, "upload.txt"), path]);
      await drop("missing-target", [join(root, "upload.txt")], "#absent");
      await drop("invalid-target", [join(root, "upload.txt")], "[");
      await drop("dispatch-and-cleanup-failure", [join(root, "upload.txt")], "[");
      await evaluate(`() => {
        window.originalFileStream = File.prototype.stream;
        File.prototype.stream = function() {
          if (this.name === 'binary.bin') throw new Error('Synthetic second-file read failure');
          return window.originalFileStream.call(this);
        };
      }`);
      try {
        await drop("second-native-read-failure", [
          join(root, "upload.txt"),
          join(root, "binary.bin"),
        ]);
      } finally {
        await evaluate(
          "() => { File.prototype.stream = window.originalFileStream; delete window.originalFileStream; }"
        );
      }
      await symlink(join(root, "upload.txt"), join(root, "alias.txt"));
      await drop("symlink", [join(root, "alias.txt")], "#drop", [
        {
          ...fixtures[0],
          name: "alias.txt",
          bytes: fixtures[0]?.bytes ?? Buffer.alloc(0),
          type: "text/plain",
        },
      ]);
      const afterUpload = await evaluate("readFiles(document.querySelector('#upload').files)");
      assert.deepEqual(afterUpload, inputFiles, "Drop changed ordinary file input");
      await assert.rejects(
        call("browser_navigate", { url: "http://127.0.0.1:1/forbidden" }),
        /network policy denied/
      );
    }
  } catch (error) {
    failure = error;
  }
  const cleanupErrors: unknown[] = [];
  for (const release of [
    async () => {
      await native?.close();
    },
    async () => {
      await BrowserManager.getBrowser().cleanup();
    },
    async () => {
      if (server.listening)
        await new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          server.closeAllConnections();
        });
      assert(!server.listening);
    },
    async () => {
      process.chdir(cwd);
      for (const key of Object.keys(process.env))
        if (!(key in environment)) delete process.env[key];
      Object.assign(process.env, environment);
      await rm(root, { recursive: true, force: true });
      assert(!existsSync(root));
    },
  ])
    try {
      await release();
    } catch (error) {
      cleanupErrors.push(error);
    }
  if (cleanupErrors.length)
    throw new AggregateError([failure, ...cleanupErrors], "Drop probe cleanup failed");
  if (failure !== undefined) throw failure;
  return { observations, receipts, requests, violations, modelCalls: 0, cleanup: "confirmed" };
}

/** Actual synthetic persistent owner/executor; refusal must precede registry.run/callback entry. */
export async function runOwnerDropRefusalProbe() {
  const observations: unknown[] = [];
  await persistentFixture(async (f) => {
    const host = await targetOwnerFixture(f, 1, [f.origin]);
    const authority = host.authorities[0],
      lease = host.leases[0];
    assert(authority !== undefined && lease !== undefined);
    const request = (operation: string, targetId: string | null) => ({
      operation,
      correlationId: randomUUID(),
      attachmentId: lease.attachmentId,
      targetId,
    });
    try {
      const created = await host.executor.execute(authority, request("browser_new_page", null), {
        url: f.origin,
      });
      const details: unknown = created.result?.details;
      assert(isRecord(details) && typeof details.pageId === "string");
      const targetId = details.pageId;
      const secret = join(f.root, "synthetic-private.txt"),
        link = join(f.root, "link");
      await writeFile(secret, "owner-private-synthetic", { mode: 0o600 });
      await symlink(secret, link);
      const before = await stat(secret);
      const run = host.registry.run.bind(host.registry);
      let callbackEntries = 0;
      host.registry.run = <T>(authority: object, request: unknown, operation: () => Promise<T>) => {
        callbackEntries++;
        return run<T>(authority, request, operation);
      };
      try {
        for (const operation of ["browser_drop", "browser_file_upload"]) {
          const definition = host.executor.definitions.find((d) => d.name === operation);
          assert(definition !== undefined);
          for (const path of [
            secret,
            link,
            join(f.root, "missing"),
            "../private",
            "",
            "bad\0path",
          ]) {
            for (const direct of [false, true]) {
              const result: Awaited<ReturnType<typeof definition.execute>> = await (direct
                ? definition.execute(authority, request(operation, targetId), {
                    selector: "#drop",
                    filePaths: [path],
                  })
                : host.executor.execute(authority, request(operation, targetId), {
                    selector: "#drop",
                    filePaths: [path],
                  }));
              assert.equal(result.code, "BROWSER_OWNER_FILE_GRANT_REQUIRED");
              assert.equal(result.outcome, "known-not-applied");
              assert(!JSON.stringify(result).includes(f.root));
              observations.push({ operation, direct, code: result.code, outcome: result.outcome });
            }
          }
        }
        assert.equal(callbackEntries, 0, "Owner entered callback before file refusal");
      } finally {
        host.registry.run = run;
      }
      const after = await stat(secret);
      assert.equal(after.atimeMs, before.atimeMs);
      const usable = await host.executor.execute(
        authority,
        request("browser_get_title", targetId),
        {}
      );
      assert.equal(usable.code, "OK");
    } finally {
      await host.dispose();
    }
  });
  return { observations, callbackEntries: 0, violations: [], modelCalls: 0, cleanup: "confirmed" };
}
