import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium, type Page } from "playwright";
import { isRecord, requireArray } from "../../../../lib/tests/test-narrowers.js";
import { BrowserManager } from "../../browser.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import { OwnerOutputCustody } from "../../owner-output.js";
import {
  BROWSER_CORE_TOOLS,
  BROWSER_TOOL_GROUPS,
  BROWSER_LOADER_TOOL,
} from "../../tool-loading.js";
import { createNativeBrowserSession } from "./native-browser-session.js";
import { persistentFixture } from "./persistent-fixture.js";
import { targetOwnerFixture } from "./owner-target-fixture.js";

type Call = (name: string, params?: unknown) => Promise<unknown>;
function text(value: unknown): string {
  assert(
    isRecord(value) && value.isError !== true && value.error === undefined,
    JSON.stringify(value)
  );
  return requireArray(value.content)
    .map((item) => {
      assert(isRecord(item) && typeof item.text === "string");
      return item.text;
    })
    .join("\n");
}
function json(value: unknown): unknown {
  const result: unknown = JSON.parse(text(value));
  return result;
}
const markup = `<!doctype html><title>Encoded screenshot fixture</title><style>
html{overflow-y:scroll}body{margin:0;background:#def}#tall{height:1789px;width:100%;background:linear-gradient(#acf,#fca)}
#element{position:absolute;left:13.25px;top:23.5px;width:137.5px;height:83.25px;background:#384;color:white}
#edge{position:absolute;left:-19.5px;top:415.25px;width:123.75px;height:67.5px;background:#938}
</style><div id="tall"><button id="element">Encoded pixels</button><div id="edge">Clipped edge</div></div>`;

async function exercise(
  call: Call,
  files: Set<string>,
  native?: Page,
  baseline = false,
  deliveryOnly = false
) {
  text(await call("resize", { width: 640, height: 480 }));
  text(
    await call("evaluate", {
      expression: `() => {document.open();document.write(${JSON.stringify(markup)});document.close();}`,
    })
  );
  const scale = native === undefined ? 1 : await native.evaluate(() => devicePixelRatio);
  const evidence: unknown[] = [];
  const capture = async (
    type: "png" | "jpeg",
    label: string,
    params: Record<string, unknown> = {}
  ) => {
    const options = {
      type,
      ...(type === "jpeg" ? { quality: 73 } : {}),
      ...params,
    };
    let raw: unknown;
    try {
      raw = await call("screenshot", options);
    } catch (error) {
      // Failure-only, synchronous observations: no extra browser calls or timing
      // barrier on the successful path. Keep the original exception and no retry.
      process.stderr.write(
        `Screenshot fixture capture failed: ${JSON.stringify({
          phase: "capture",
          type,
          label,
          options,
          expectedDeviceScaleFactor: scale,
          viewport: native?.viewportSize(),
          pageClosed: native?.isClosed(),
          connected: native?.context().browser()?.isConnected(),
          completedCaptures: evidence.length,
        })}\n`
      );
      throw error;
    }
    const result = json(raw);
    assert(isRecord(result) && typeof result.filePath === "string");
    files.add(result.filePath);
    const data = readFileSync(result.filePath),
      stat = statSync(result.filePath);
    assert.equal(data.length, stat.size);
    assert.equal(result.fileSizeBytes, stat.size);
    if (deliveryOnly) {
      assert.equal(result.format, type);
      assert.deepEqual(Object.keys(result).sort(), ["filePath", "fileSizeBytes", "format"]);
    } else assert.equal(result.mimeType, `image/${type}`);
    if (type === "png") assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    else {
      assert.equal(data.subarray(0, 3).toString("hex"), "ffd8ff");
      assert.equal(data.subarray(-2).toString("hex"), "ffd9");
    }
    // Independent full image decode in Chromium, NOT the production metadata parser.
    const decoded = json(
      await call("evaluate", {
        expression: `async () => {
      const bytes=Uint8Array.from(atob(${JSON.stringify(data.toString("base64"))}), c=>c.charCodeAt(0));
      const blob=new Blob([bytes],{type:${JSON.stringify(`image/${type}`)}});
      const bitmap=await createImageBitmap(blob);
      const url=URL.createObjectURL(blob);
      try { const image=new Image();image.src=url;await image.decode();return {width:bitmap.width,height:bitmap.height,naturalWidth:image.naturalWidth,naturalHeight:image.naturalHeight,dpr:devicePixelRatio}; }
      finally {bitmap.close();URL.revokeObjectURL(url);}
    }`,
      })
    );
    assert(
      isRecord(decoded) && typeof decoded.width === "number" && typeof decoded.height === "number"
    );
    assert.equal(decoded.width, decoded.naturalWidth);
    assert.equal(decoded.height, decoded.naturalHeight);
    if (baseline)
      assert.notDeepEqual([result.width, result.height], [decoded.width, decoded.height]);
    else {
      if (!deliveryOnly) {
        assert.deepEqual([result.width, result.height], [decoded.width, decoded.height]);
        assert(
          typeof result.summary === "string" &&
            result.summary.includes(`${decoded.width}x${decoded.height}`)
        );
      }
      assert(isRecord(raw));
      // The persistent adapter intentionally omits generic details. Ordinary/owner callbacks retain them.
      if (raw.details !== undefined) {
        assert(isRecord(raw.details));
        const { summary: _summary, ...expected } = result;
        assert.deepEqual(raw.details, expected);
      }
      assert.equal(decoded.dpr, scale);
      if (label === "viewport")
        assert.deepEqual([decoded.width, decoded.height], [640 * scale, 480 * scale]);
      if (label === "full") assert(decoded.height > 480 * scale);
      if (label === "element") assert(decoded.width < 640 * scale && decoded.height < 480 * scale);
    }
    evidence.push({
      type,
      label,
      result,
      decoded,
      header: data.subarray(0, 8).toString("hex"),
      bytes: stat.size,
    });
  };
  if (baseline) {
    await capture("png", "full", { fullPage: true });
    return evidence;
  }
  for (const type of ["png", "jpeg"] as const) {
    await capture(type, "viewport");
    await capture(type, "full", { fullPage: true });
    await capture(type, "element", { selector: "#element" });
    await capture(type, "edge", { selector: "#edge" });
  }
  return evidence;
}
function removeOutputs(files: Set<string>) {
  for (const file of files) if (existsSync(file)) unlinkSync(file);
}

/** Fresh native SDK registrations; no model prompt/provider request. */
export async function runScreenshotLiveProbe(baseline = false, deviceScaleFactor: 1 | 2 = 1) {
  // Configure the actual newly created context through public Playwright APIs.
  // A CDP-only scale override is not sufficient: screenshot restores configured metrics.
  const launch = chromium.launch;
  chromium.launch = async (...args) => {
    const browser = await launch.call(chromium, ...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = (options) => newContext({ ...options, deviceScaleFactor });
    return browser;
  };
  const env = { ...process.env },
    cwd = process.cwd(),
    files = new Set<string>();
  let evidence: unknown, browserVersion: string | undefined;
  try {
    await persistentFixture(async (f) => {
      for (const key of Object.keys(process.env))
        if (
          Object.hasOwn(LEGACY_BROWSER_KEYS, key) ||
          Object.values<string>(LEGACY_BROWSER_KEYS).includes(key) ||
          key.startsWith("PENNY_")
        )
          delete process.env[key];
      Object.assign(process.env, {
        BROWSER_EXECUTABLE_PATH: f.settings.browserPath,
        BROWSER_HEADLESS: "true",
        BROWSER_NETWORK_ALLOWLIST: f.origin,
        BROWSER_OUTPUT_DIR: join(f.root, "out"),
        BROWSER_DOWNLOAD_DIR: join(f.root, "downloads"),
      });
      process.chdir(f.root);
      const sdk = await createNativeBrowserSession(
        f.root,
        ["navigate", "resize", "evaluate", "screenshot", "get_title"].map((n) => `browser_${n}`)
      );
      try {
        const call: Call = (name, params = {}) => sdk.call(`browser_${name}`, params);
        text(await call("navigate", { url: f.origin }));
        const original = BrowserManager.prototype.getPage;
        let page: Page | undefined;
        BrowserManager.prototype.getPage = async function () {
          const result = await original.call(this);
          page = result;
          return result;
        };
        try {
          await call("get_title");
        } finally {
          BrowserManager.prototype.getPage = original;
        }
        assert(page !== undefined);
        browserVersion = page.context().browser()?.version();
        evidence = await exercise(call, files, page, baseline);
        if (!baseline) {
          const screenshot = page.screenshot.bind(page);
          let captures = 0;
          page.screenshot = async () => {
            captures++;
            return Buffer.from("not an encoded image");
          };
          try {
            await assert.rejects(call("screenshot"), /SCREENSHOT_IMAGE_INVALID/);
            assert.equal(captures, 1, "failure must not trigger recapture");
          } finally {
            page.screenshot = screenshot;
          }
        }
      } finally {
        try {
          removeOutputs(files);
        } finally {
          try {
            await sdk.close();
          } finally {
            await BrowserManager.resetForTesting();
          }
        }
      }
    });
  } finally {
    chromium.launch = launch;
    process.chdir(cwd);
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  }
  return { evidence, browserVersion, deviceScaleFactor, modelCalls: 0, cleanup: "confirmed" };
}

export async function runOwnerScreenshotProbe() {
  let evidence: unknown;
  const refusals: unknown[] = [];
  await persistentFixture(async (f) => {
    const host = await targetOwnerFixture(f, 2, [f.origin]),
      files = new Set<string>();
    const first = host.authorities[0],
      second = host.authorities[1],
      lease = host.leases[0],
      sibling = host.leases[1];
    assert(first && second && lease && sibling);
    const custody = new OwnerOutputCustody({
      maxFileBytes: 1048576,
      maxRetainedBytes: 16777216,
      chunkBytes: 65536,
    });
    let sequence = 0;
    const request = (operation: string, targetId: string, attachmentId = lease.attachmentId) => ({
      operation: `browser_${operation}`,
      targetId,
      attachmentId,
      correlationId: `screenshot-${++sequence}`,
    });
    try {
      await host.registry.initialize(first, lease.attachmentId);
      await host.registry.initialize(second, sibling.attachmentId);
      const own = host.registry.activeTarget(first, lease.attachmentId),
        foreign = host.registry.activeTarget(second, sibling.attachmentId);
      assert(own && foreign);
      const call: Call = async (name, params = {}) => {
        const action = `shot-${sequence}`;
        const result = await custody.run(first, action, () =>
          host.executor.execute(first, request(name, own), params)
        );
        assert.equal(result.code, "OK", JSON.stringify(result));
        for (const descriptor of custody.descriptors(first, action)) {
          const delivery = custody.delivery(first, descriptor.id);
          assert.equal(statSync(delivery.filePath).mode & 0o777, 0o600);
          assert.equal(statSync(dirname(delivery.filePath)).mode & 0o777, 0o700);
          assert.throws(() => custody.delivery(second, descriptor.id));
        }
        return result.result;
      };
      await call("navigate", { url: f.origin });
      const page = await host.registry.run(first, request("get_title", own), () =>
        host.registry.view(host.config.outputDir, "unrestricted").getPage()
      );
      evidence = await exercise(call, files, page);
      const screenshot = page.screenshot.bind(page);
      const action = `invalid-${sequence}`;
      let captures = 0;
      page.screenshot = async () => {
        captures++;
        return Buffer.from([255, 216, 255]);
      };
      try {
        const failed = await custody.run(first, action, () =>
          host.executor.execute(first, request("screenshot", own), { type: "jpeg" })
        );
        assert.equal(failed.code, "BROWSER_OWNER_ACTION_FAILED");
        assert.equal(failed.outcome, "ambiguous");
        assert.equal(captures, 1);
        assert.deepEqual(
          custody.descriptors(first, action),
          [],
          "invalid image must not reach the owned sink"
        );
      } finally {
        page.screenshot = screenshot;
      }
      for (const [target, attachment] of [
        [foreign, lease.attachmentId],
        [foreign, sibling.attachmentId],
      ]) {
        const denied = await host.executor.execute(
          first,
          request("screenshot", target, attachment),
          {}
        );
        assert.equal(denied.outcome, "known-not-applied");
        assert.notEqual(denied.code, "OK");
        refusals.push(denied);
      }
      const sentinel = join(f.root, "sentinel");
      writeFileSync(sentinel, "untouched");
      for (const path of [sentinel, "", "../arbitrary.png"]) {
        const denied = await host.executor.execute(first, request("screenshot", own), { path });
        assert.equal(denied.code, "BROWSER_OWNER_OUTPUT_PATH_DENIED");
        assert.equal(denied.outcome, "known-not-applied");
        refusals.push(denied);
      }
      assert.equal(readFileSync(sentinel, "utf8"), "untouched");
      assert.equal((await lease.retire("complete")).cleanup, "confirmed");
      const stale = await host.executor.execute(first, request("screenshot", own), {});
      assert.equal(stale.outcome, "known-not-applied");
      assert.notEqual(stale.code, "OK");
      refusals.push(stale);
    } finally {
      try {
        assert(custody.retire(first));
        for (const file of files) assert(!existsSync(file));
      } finally {
        await host.dispose();
      }
    }
  });
  return { evidence, refusals, cleanup: "confirmed" };
}

export async function runPrimaryScreenshotProbe() {
  const { provisionAdmissionFixture } = await import("./owner-admission-fixture.js");
  const { spawnPrimarySdk } = await import("./primary-sdk-driver.js");
  let evidence: unknown;
  const refusals: unknown[] = [],
    files = new Set<string>();
  await persistentFixture(async (f) => {
    const config = provisionAdmissionFixture(f, "primary");
    config.primaryTools = [
      ...BROWSER_CORE_TOOLS,
      ...Object.values(BROWSER_TOOL_GROUPS).flat(),
      BROWSER_LOADER_TOOL,
    ];
    writeFileSync(
      join(config.catalogCwd, ".env"),
      Object.entries({
        BROWSER_EXECUTABLE_PATH: config.config.browserPath,
        BROWSER_HEADLESS: true,
        BROWSER_TIMEOUT: config.config.timeout,
        BROWSER_NETWORK_ALLOWLIST: f.origin,
        BROWSER_ENABLE_VISION: true,
        BROWSER_ENABLE_DEVTOOLS: true,
        BROWSER_ENABLE_NETWORK: true,
        BROWSER_ENABLE_STORAGE: true,
        BROWSER_ALLOW_UNSAFE: false,
        BROWSER_IGNORE_HTTPS_ERRORS: false,
        BROWSER_DOWNLOAD_DIR: config.config.downloadDir,
        BROWSER_OUTPUT_DIR: config.config.outputDir,
      })
        .map(([k, v]) => `${k}=${v}`)
        .join("\n")
    );
    using management = new BrowserOwnerManagement(config.stateRoot, "provision");
    management.provision("screenshot", config, config.catalogCwd);
    const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot),
      sibling = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
    let started = false;
    const callFor =
      (who: typeof sdk): Call =>
      (name, params = {}) =>
        who.call({ command: "execute", operation: `browser_${name}`, params });
    const call = callFor(sdk),
      other = callFor(sibling);
    try {
      await sdk.ready;
      await sdk.call({ command: "start", binding: "screenshot" });
      started = true;
      await sdk.call({ command: "bind", binding: "screenshot" });
      await sibling.ready;
      await sibling.call({ command: "bind", binding: "screenshot" });
      for (const invoke of [call, other]) {
        text(await invoke("navigate", { url: f.origin }));
        text(await invoke("load_tools", { groups: ["interact", "diagnose"] }));
      }
      // PRIMARY intentionally delivers only path/size/format, not callback details.
      // Preserve that pre-existing transport contract; do not invent metadata fields.
      evidence = await exercise(call, files, undefined, false, true);
      const active = async (invoke: Call) => {
        const tabs = json(await invoke("list_tabs"));
        assert(isRecord(tabs) && typeof tabs.activePageId === "string");
        return tabs.activePageId;
      };
      const own = await active(call),
        foreign = await active(other);
      const refuse = async (name: string, params: unknown) => {
        const denied = await call(name, params);
        assert(
          isRecord(denied) && (denied.isError === true || typeof denied.error === "string"),
          JSON.stringify(denied)
        );
        assert.equal(
          denied.code,
          name === "screenshot" ? "BROWSER_OWNER_OUTPUT_PATH_DENIED" : "BROWSER_TARGET_DENIED"
        );
        assert.equal(denied.outcome, "known-not-applied");
        refusals.push(denied);
        assert.equal(
          json(await call("evaluate", { expression: "document.title" })),
          "Encoded screenshot fixture"
        );
      };
      await refuse("switch_tab", { pageId: foreign });
      text(await call("new_page"));
      const stale = await active(call);
      text(await call("switch_tab", { pageId: own }));
      text(await call("close_page", { pageId: stale }));
      await refuse("switch_tab", { pageId: stale });
      const sentinel = join(f.root, "sentinel");
      writeFileSync(sentinel, "untouched");
      await refuse("screenshot", { path: sentinel });
      assert.equal(readFileSync(sentinel, "utf8"), "untouched");
      const siblingResult = json(await other("screenshot", { type: "jpeg" }));
      assert(isRecord(siblingResult) && typeof siblingResult.filePath === "string");
      const siblingFile = siblingResult.filePath;
      for (const file of files) {
        assert(existsSync(file));
        assert.equal(statSync(file).mode & 0o777, 0o600);
      }
      assert.deepEqual(await sdk.call({ command: "shutdown" }), { shutdown: true, modelCalls: 0 });
      for (const file of files) assert(!existsSync(file), "host must retire delivered outputs");
      assert(existsSync(siblingFile));
      text(await other("get_title"));
      assert.deepEqual(await sibling.call({ command: "shutdown" }), {
        shutdown: true,
        modelCalls: 0,
      });
      assert(!existsSync(siblingFile));
    } finally {
      await sdk.dispose();
      await sibling.dispose();
      if (started) {
        await management.reconcile("screenshot");
        await management.stop("screenshot");
      }
    }
  });
  return { evidence, refusals, modelCalls: 0, cleanup: "confirmed" };
}
