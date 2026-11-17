import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Dialog, type Page } from "playwright";
import { BrowserManager } from "../../browser.js";
import { PageDialogs } from "../../page-dialogs.js";
import { isRecord, requireArray } from "../../../../lib/tests/test-narrowers.js";
import { createNativeBrowserSession } from "./native-browser-session.js";
import { fixtureWithin } from "./persistent-fixture.js";

function details(result: unknown): Record<string, unknown> {
  assert(isRecord(result) && result.isError !== true && isRecord(result.details));
  return result.details;
}
function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function isDialogEmitter(value: unknown): value is { listeners(event: "dialog"): unknown[] } {
  return isRecord(value) && typeof value.listeners === "function";
}
function isDialogListener(value: unknown): value is (dialog: Dialog) => void {
  return typeof value === "function";
}

/** Fresh native SDK callbacks, real Chromium, serial arm/trigger/status calls. No prompts.
 * Fault injection wraps only one real listener/acknowledgment, not Page/SDK implementations.
 */
export async function runDialogLiveProbe() {
  const directory = await mkdtemp(join(tmpdir(), "penny-dialog-live-"));
  const cwd = process.cwd(),
    environment = { ...process.env };
  const observations: Array<{ name: string; result: unknown; dom?: unknown }> = [];
  const receipts: unknown[] = [];
  const natives: Array<Awaited<ReturnType<typeof createNativeBrowserSession>>> = [];
  let origin = "";
  const server = createServer((request, response) => {
    if (request.headers.host !== new URL(origin).host) {
      response.writeHead(403).end();
      return;
    }
    response.setHeader("Cache-Control", "no-store");
    if (request.method === "POST" && request.url === "/receipt") {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: unknown) => {
        assert(typeof chunk === "string");
        body += chunk;
        assert(body.length < 4096);
      });
      request.on("end", () => {
        const value: unknown = JSON.parse(body);
        receipts.push(value);
        response.writeHead(204).end();
      });
    } else if (request.method === "GET" && request.url === "/") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(`<!doctype html><title>Dialog fixture</title><body>
        <script>
        const values=[];
        function record(kind,value){const entry={kind,value};values.push(entry);document.body.dataset.values=JSON.stringify(values);fetch('/receipt',{method:'POST',body:JSON.stringify(entry)});}
        </script>
        <button id="prompt" onclick="record('prompt',prompt('fixture prompt','default'))">Prompt</button>
        <button id="confirm" onclick="record('confirm',confirm('fixture confirm'))">Confirm</button>
        <button id="alert" onclick="alert('fixture alert');record('alert','returned')">Alert</button>
        <button id="none" onclick="record('none','no dialog')">None</button>
        <button id="double" ondblclick="record('double',prompt('double prompt'))">Double</button>
        <button id="chain" onclick="record('chain',[prompt('first'),prompt('second')])">Chain</button>
        <button id="delayed" onclick="setTimeout(()=>record('delayed',prompt('late')),100)">Delayed</button>
      </body>`);
    } else response.writeHead(204).end();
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
      HOME: directory,
      BROWSER_HEADLESS: "true",
      BROWSER_EXECUTABLE_PATH: chromium.executablePath(),
      BROWSER_NETWORK_ALLOWLIST: origin,
      BROWSER_OUTPUT_DIR: join(directory, "output"),
      BROWSER_DOWNLOAD_DIR: join(directory, "downloads"),
    });
    process.chdir(directory);
    const tools = [
      "navigate",
      "click",
      "double_click",
      "press_key",
      "evaluate",
      "handle_dialog",
      "new_page",
      "switch_tab",
      "close_page",
      "reload",
      "get_title",
    ].map((name) => `browser_${name}`);
    const native = await createNativeBrowserSession(directory, tools);
    natives.push(native);
    const call = (name: string, params: unknown = {}, signal?: AbortSignal) =>
      native.call(`browser_${name}`, params, signal);
    const control = async (action: string, promptText?: string, signal?: AbortSignal) =>
      details(
        await call(
          "handle_dialog",
          { action, ...(promptText === undefined ? {} : { promptText }) },
          signal
        )
      );
    async function values() {
      return details(
        await call("evaluate", { expression: "JSON.parse(document.body.dataset.values||'[]')" })
      ).result;
    }
    async function click(selector: string, expected: unknown) {
      const before = receipts.length;
      details(await call("click", { selector }));
      await fixtureWithin(
        (async () => {
          while (receipts.length === before)
            await new Promise((resolve) => setTimeout(resolve, 10));
        })(),
        "dialog receipt"
      );
      assert.equal(receipts.length, before + 1, "Trigger replay or duplicate receipt");
      assert.deepEqual(receipts[before], expected);
      const dom = requireArray(await values());
      assert.deepEqual(dom.at(-1), expected, "Independent DOM and HTTP receipts disagree");
      return dom;
    }
    details(await call("navigate", { url: origin }));
    // Historical order: real default dismissal; arming afterward cannot recover it.
    const historical = await click("#prompt", { kind: "prompt", value: null });
    const start = performance.now();
    const arm = await control("accept", "too late");
    assert.equal(arm.handled, false);
    assert.equal(arm.armed, true);
    assert(performance.now() - start < 1000, "Arming waited for a future dialog");
    observations.push({ name: "click-then-arm-is-not-recovery", result: arm, dom: historical });
    await control("cancel");

    for (const test of [
      {
        selector: "#prompt",
        action: "accept",
        expected: { kind: "prompt", value: "" },
      },
      {
        selector: "#prompt",
        action: "accept",
        prompt: "accepted-fixture",
        expected: { kind: "prompt", value: "accepted-fixture" },
      },
      { selector: "#prompt", action: "dismiss", expected: { kind: "prompt", value: null } },
      { selector: "#confirm", action: "accept", expected: { kind: "confirm", value: true } },
      { selector: "#confirm", action: "dismiss", expected: { kind: "confirm", value: false } },
      { selector: "#alert", action: "accept", expected: { kind: "alert", value: "returned" } },
      { selector: "#alert", action: "dismiss", expected: { kind: "alert", value: "returned" } },
    ]) {
      assert.equal((await control(test.action, test.prompt)).handled, false);
      // No intervening browser read: this is the advertised serial workflow.
      const before = receipts.length;
      details(await call("click", { selector: test.selector }));
      const status = await control("status");
      assert.equal(status.handled, true);
      assert.equal(status.source, "policy");
      assert.equal(status.action, test.action);
      await fixtureWithin(
        (async () => {
          while (receipts.length === before)
            await new Promise((resolve) => setTimeout(resolve, 10));
        })(),
        "serial receipt"
      );
      assert.equal(receipts.length, before + 1);
      assert.deepEqual(receipts[before], test.expected);
      observations.push({
        name: `serial-${test.selector}-${test.action}`,
        result: status,
        dom: await values(),
      });
    }
    for (const test of [
      {
        name: "evaluate",
        params: { expression: "record('evaluate',prompt('evaluate prompt'))" },
        expected: { kind: "evaluate", value: "other-trigger" },
      },
      {
        name: "press_key",
        params: { selector: "#prompt", key: "Enter" },
        expected: { kind: "prompt", value: "other-trigger" },
      },
      {
        name: "double_click",
        params: { selector: "#double" },
        expected: { kind: "double", value: "other-trigger" },
      },
    ]) {
      const before = receipts.length;
      await control("accept", "other-trigger");
      details(await call(test.name, test.params));
      const status = await control("status");
      assert.equal(status.handled, true);
      assert.equal(status.source, "policy");
      await fixtureWithin(
        (async () => {
          while (receipts.length === before)
            await new Promise((resolve) => setTimeout(resolve, 10));
        })(),
        "other trigger receipt"
      );
      assert.equal(receipts.length, before + 1);
      assert.deepEqual(receipts[before], test.expected);
      observations.push({ name: `serial-${test.name}`, result: status });
    }
    await control("accept", "unused");
    details(await call("click", { selector: "#none" }));
    const absent = await control("status");
    assert.deepEqual(absent, { state: "not-observed", armed: false, handled: false });
    await fixtureWithin(
      (async () => {
        for (;;) {
          const last = receipts.at(-1);
          if (isRecord(last) && last.kind === "none") return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      })(),
      "no-dialog receipt"
    );
    observations.push({ name: "no-dialog-consumes-policy", result: absent });
    await click("#prompt", { kind: "prompt", value: null });
    await control("accept", "old");
    const replaced = await control("dismiss");
    assert.equal(replaced.replaced, true);
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({ name: "replacement", result: await control("status") });
    await control("accept", "first-only");
    await click("#chain", { kind: "chain", value: ["first-only", null] });
    observations.push({ name: "once-only-chained", result: await control("status") });
    await control("accept", "cancelled");
    await control("cancel");
    await click("#prompt", { kind: "prompt", value: null });
    const abort = new AbortController();
    await control("accept", "aborted", abort.signal);
    abort.abort();
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({ name: "arm-signal-abort", result: await control("status") });
    await control("accept", "late-must-not-accept");
    await click("#delayed", { kind: "delayed", value: null });
    observations.push({ name: "post-callback-dialog-defaults", result: await control("status") });
    await control("accept", "read-cancels");
    details(await call("get_title"));
    assert.equal((await control("status")).state, "not-observed");
    await click("#prompt", { kind: "prompt", value: null });
    await control("accept", "reload-cancels");
    details(await call("reload"));
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({ name: "read-and-reload-cancel", result: await control("status") });
    await control("accept", "wrong-tab");
    details(await call("new_page", { url: origin }));
    await click("#prompt", { kind: "prompt", value: null });
    details(await call("switch_tab", { pageId: "0" }));
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({
      name: "tab-change-cannot-transfer-policy",
      result: await control("status"),
    });

    // Observe the actual Page returned to an actual registered callback; restore immediately.
    const getPage = BrowserManager.prototype.getPage;
    let captured: Page | undefined;
    BrowserManager.prototype.getPage = async function () {
      const page = await getPage.call(this);
      captured = page;
      return page;
    };
    try {
      await values();
    } finally {
      BrowserManager.prototype.getPage = getPage;
    }
    assert(captured !== undefined);
    const page = captured;
    await page.evaluate(() => {
      window.onbeforeunload = () => "fixture beforeunload";
    });
    const beforeUnloadDom = await page.evaluate(() => document.body.dataset.values);
    const beforeUnloadNavigation = page.waitForEvent(
      "framenavigated",
      (frame) => frame === page.mainFrame()
    );
    await control("accept", "beforeunload-accept");
    details(await call("evaluate", { expression: "location.reload()" }));
    const beforeUnload = await control("status");
    assert.equal(beforeUnload.dialogType, "beforeunload");
    assert.equal(beforeUnload.action, "accept");
    assert.equal(beforeUnload.source, "policy");
    await beforeUnloadNavigation;
    await page.waitForLoadState("domcontentloaded");
    assert.notEqual(await page.evaluate(() => document.body.dataset.values), beforeUnloadDom);
    await page.evaluate(() => {
      window.onbeforeunload = null;
    });
    observations.push({ name: "beforeunload-real-acceptance", result: beforeUnload });
    await control("accept", "external-reload-must-cancel");
    await page.reload();
    assert.equal((await control("status")).state, "cancelled");
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({ name: "external-page-reload-cancels", result: await control("status") });
    const preabort = new AbortController();
    preabort.abort();
    await control("accept", "preaborted-trigger");
    await assert.rejects(call("click", { selector: "#prompt" }, preabort.signal), /cancelled/);
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({
      name: "preaborted-trigger-withdraws-authority",
      result: await control("status"),
    });
    await control("accept", "unsolicited-must-not-accept");
    assert.equal(await page.evaluate(() => prompt("unsolicited")), null);
    assert.equal((await control("status")).source, "default");
    await click("#prompt", { kind: "prompt", value: null });
    observations.push({
      name: "unsolicited-dialog-cancels-unused-arm",
      result: await control("status"),
    });
    const during = new AbortController();
    await control("accept", "cancel-during-trigger");
    const duringWork = call(
      "evaluate",
      {
        expression:
          "(async()=>{await new Promise(resolve=>{window.releaseDialog=resolve;document.body.dataset.dialogGate='waiting'});return prompt('cancelled trigger')})()",
      },
      during.signal
    );
    await fixtureWithin(
      page.waitForFunction("document.body.dataset.dialogGate==='waiting'"),
      "cancellable callback gate"
    );
    during.abort();
    await page.evaluate("window.releaseDialog()");
    assert.equal(details(await duringWork).result, null);
    assert.equal((await control("status")).source, "default");
    observations.push({
      name: "mid-trigger-abort-withdraws-authority",
      result: await control("status"),
    });
    let siblingEvents = 0;
    const legitimate = () => {
      siblingEvents++;
    };
    page.on("dialog", legitimate);
    await control("accept", "listener-survives");
    await click("#prompt", { kind: "prompt", value: "listener-survives" });
    assert.equal(siblingEvents, 1);
    page.off("dialog", legitimate);
    observations.push({ name: "legitimate-listener-survives", result: siblingEvents });

    // Gate a REAL accept acknowledgment after Chromium applied it. No success may escape
    // while this work is live; a rejection after an effect must remain a genuine error.
    assert(isDialogEmitter(page));
    const listeners = page.listeners("dialog");
    assert.equal(listeners.length, 1);
    const listener = listeners[0];
    assert(isDialogListener(listener));
    const entered = deferred(),
      release = deferred();
    const instrument = (dialog: Dialog) =>
      listener(
        new Proxy(dialog, {
          get(target, key, receiver): unknown {
            if (key === "accept")
              return async (text?: string) => {
                await target.accept(text);
                entered.resolve();
                await release.promise;
                throw new Error("Injected accept acknowledgment failure after actual handling");
              };
            const value: unknown = Reflect.get(target, key, receiver);
            return typeof value === "function" ? value.bind(target) : value;
          },
        })
      );
    page.off("dialog", listener);
    page.on("dialog", instrument);
    let settled = false;
    await control("accept", "effect-before-error");
    const work = call("click", { selector: "#prompt" }).then(
      (value) => {
        settled = true;
        return { value };
      },
      (error: unknown) => {
        settled = true;
        return { error };
      }
    );
    try {
      await fixtureWithin(entered.promise, "native accept gate");
      // Wait for the browser-side action result to be ready, independently of our gate.
      await page.waitForFunction(() =>
        document.body.dataset.values?.includes("effect-before-error")
      );
      assert.equal(settled, false, "Returned while a real dialog acknowledgment was live");
    } finally {
      release.resolve();
    }
    const failed = await work;
    page.off("dialog", instrument);
    page.on("dialog", listener);
    assert(
      "error" in failed || (isRecord(failed.value) && failed.value.isError === true),
      "Dialog failure was swallowed"
    );
    assert.equal((await control("status")).state, "failed");
    await fixtureWithin(
      (async () => {
        for (;;) {
          const last = receipts.at(-1);
          if (isRecord(last) && last.value === "effect-before-error") return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      })(),
      "failed-ack effect receipt"
    );
    observations.push({
      name: "real-ack-lifetime-and-error",
      result: String("error" in failed ? failed.error : failed.value),
    });

    const sibling = await createNativeBrowserSession(directory, tools);
    natives.push(sibling);
    details(await sibling.call("browser_navigate", { url: origin }));
    await control("accept", "left-only");
    const beforeSibling = receipts.length;
    details(await sibling.call("browser_click", { selector: "#prompt" }));
    await fixtureWithin(
      (async () => {
        while (receipts.length === beforeSibling)
          await new Promise((resolve) => setTimeout(resolve, 10));
      })(),
      "sibling default receipt"
    );
    assert.equal(
      details(await sibling.call("browser_handle_dialog", { action: "status" })).source,
      "default"
    );
    await click("#prompt", { kind: "prompt", value: "left-only" });
    await control("accept", "old-runtime");
    details(
      await sibling.call("browser_handle_dialog", {
        action: "accept",
        promptText: "sibling-survives",
      })
    );
    await native.reload();
    details(await call("navigate", { url: origin }));
    await click("#prompt", { kind: "prompt", value: null });
    details(await sibling.call("browser_click", { selector: "#prompt" }));
    assert.equal(
      details(await sibling.call("browser_handle_dialog", { action: "status" })).source,
      "policy"
    );
    await native.close();
    details(await sibling.call("browser_click", { selector: "#confirm" }));
    const surviving = details(
      await sibling.call("browser_evaluate", {
        expression: "JSON.parse(document.body.dataset.values)",
      })
    ).result;
    assert(Array.isArray(surviving));
    assert.deepEqual(surviving, [
      { kind: "prompt", value: null },
      { kind: "prompt", value: "sibling-survives" },
      { kind: "confirm", value: false },
    ]);
    observations.push({ name: "sdk-reload-own-retirement-sibling-survival", result: surviving });
    await fixtureWithin(
      (async () => {
        for (;;) {
          const last = receipts.at(-1);
          if (isRecord(last) && last.kind === "confirm") return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      })(),
      "final sibling receipt"
    );

    // A default-dismiss acknowledgment failure outside a tool is not swallowed during
    // own shutdown. Keep real cleanup pending until that live acknowledgment settles.
    const faulty = await createNativeBrowserSession(directory, tools);
    natives.push(faulty);
    details(await faulty.call("browser_navigate", { url: origin }));
    let faultPage: Page | undefined;
    BrowserManager.prototype.getPage = async function () {
      const current = await getPage.call(this);
      faultPage = current;
      return current;
    };
    try {
      details(await faulty.call("browser_evaluate", { expression: "document.title" }));
    } finally {
      BrowserManager.prototype.getPage = getPage;
    }
    assert(faultPage !== undefined && isDialogEmitter(faultPage));
    const faultListeners = faultPage.listeners("dialog");
    assert.equal(faultListeners.length, 1);
    const faultListener = faultListeners[0];
    assert(isDialogListener(faultListener));
    const dismissed = deferred(),
      releaseDismiss = deferred(),
      disposing = deferred();
    const faultyListener = (dialog: Dialog) =>
      faultListener(
        new Proxy(dialog, {
          get(target, key, receiver): unknown {
            if (key === "dismiss")
              return async () => {
                await target.dismiss();
                dismissed.resolve();
                await releaseDismiss.promise;
                throw new Error(
                  "Injected default-dismiss acknowledgment failure during own cleanup"
                );
              };
            const value: unknown = Reflect.get(target, key, receiver);
            return typeof value === "function" ? value.bind(target) : value;
          },
        })
      );
    faultPage.off("dialog", faultListener);
    faultPage.on("dialog", faultyListener);
    const dispose = PageDialogs.prototype.dispose;
    PageDialogs.prototype.dispose = async function () {
      disposing.resolve();
      return dispose.call(this);
    };
    let cleanupSettled = false;
    let cleanupWork: Promise<void> | undefined;
    try {
      assert.equal(await faultPage.evaluate(() => prompt("unsolicited cleanup failure")), null);
      await fixtureWithin(dismissed.promise, "real dismiss acknowledgment");
      cleanupWork = faulty.close().then(
        () => {
          cleanupSettled = true;
        },
        (error: unknown) => {
          cleanupSettled = true;
          throw error;
        }
      );
      // Attach a rejection observer now; the actual failure is asserted below.
      void cleanupWork.catch(() => {});
      await fixtureWithin(disposing.promise, "real own scope disposal");
      assert.equal(cleanupSettled, false, "Cleanup abandoned live dialog work");
    } finally {
      releaseDismiss.resolve();
      PageDialogs.prototype.dispose = dispose;
    }
    assert(cleanupWork !== undefined);
    await assert.rejects(cleanupWork);
    faultPage.off("dialog", faultyListener);
    details(await sibling.call("browser_get_title"));
    observations.push({
      name: "own-cleanup-retains-live-dismiss-failure-sibling-survives",
      result: "Expected cleanup error; exact manager custody reconciled during final teardown",
    });
    // Whole-ledger oracle: every fixture trigger has exactly one HTTP receipt.
    assert.equal(receipts.length, 32);
  } catch (error) {
    failure = error;
  }
  const errors: unknown[] = failure === undefined ? [] : [failure];
  for (const native of natives) {
    try {
      await native.close();
    } catch (error) {
      errors.push(error);
    }
  }
  try {
    await BrowserManager.resetForTesting();
  } catch (error) {
    errors.push(error);
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    assert(!server.listening);
  } catch (error) {
    errors.push(error);
  }
  process.chdir(cwd);
  for (const key of Object.keys(process.env)) if (!(key in environment)) delete process.env[key];
  Object.assign(process.env, environment);
  await rm(directory, { recursive: true, force: true });
  assert(!existsSync(directory));
  if (errors.length) throw new AggregateError(errors, "Dialog live probe failed");
  return { observations, receipts, violations: [], modelCalls: 0, cleanup: "confirmed" };
}
