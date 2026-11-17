import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { BrowserManager } from "../../browser.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import { createNativeBrowserSession } from "./native-browser-session.js";

interface TabObservation {
  name: string;
  before: unknown;
  result: unknown;
  after: unknown;
  dom: unknown;
  receipt: string;
  scheduling?: unknown;
}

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

async function within<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Tab fixture observation timed out")), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Actual SDK callbacks and Chromium. Only race/failure cases instrument a real Page method;
 * no Page, browser or SDK replacement is used. Invoke in a fresh isolated subprocess.
 */
export async function runTabsLiveProbe(options: { earlierOnly?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "penny-tabs-live-"));
  const previousCwd = process.cwd();
  const previousEnvironment = { ...process.env };
  const requests: string[] = [];
  const events: string[] = [];
  const violations: string[] = [];
  const observations: TabObservation[] = [];
  const names = new Set(["a", "b", "c", "popup"]);
  const receipts = new Map<string, () => void>();
  let origin = "";
  let scenario = "";
  let native: Awaited<ReturnType<typeof createNativeBrowserSession>> | undefined;
  const server = createServer((request, response) => {
    const target = new URL(request.url ?? "/", origin);
    if (
      target.origin !== origin ||
      request.headers.host !== new URL(origin).host ||
      target.search
    ) {
      response.writeHead(403).end();
      return;
    }
    requests.push(`${request.method} ${target.pathname}`);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    const name = target.pathname.split("/")[2];
    if (request.method === "GET" && target.pathname.startsWith("/page/") && names.has(name)) {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(`<!doctype html><title>Tab ${name}</title><body data-name="${name}" data-count="0">
        <a id="popup" href="/page/popup" target="_blank">Popup</a>
        <button id="mark" onclick="document.body.dataset.count=String(Number(document.body.dataset.count)+1); fetch('/event/'+document.body.dataset.name,{method:'POST'}).then(()=>document.body.dataset.received='yes')">Mark this page</button>
      </body>`);
    } else if (
      request.method === "POST" &&
      target.pathname.startsWith("/event/") &&
      names.has(name)
    ) {
      const receipt = `${scenario}:${name}`;
      events.push(receipt);
      receipts.get(receipt)?.();
      response.writeHead(204).end();
    } else if (request.method === "GET" && target.pathname === "/favicon.ico") {
      response.writeHead(204).end();
    } else response.writeHead(404).end();
  });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  let primaryFailure: unknown;
  async function cleanup() {
    const errors: unknown[] = [];
    for (const release of [
      async () => {
        await native?.close();
      },
      async () => {
        // A shutdown error must not skip retrying cleanup through exact manager custody.
        await BrowserManager.resetForTesting();
      },
      async () => {
        if (server.listening)
          await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          });
        assert(!server.listening, "Fixture listener leaked");
      },
      async () => {
        process.chdir(previousCwd);
        for (const key of Object.keys(process.env))
          if (!(key in previousEnvironment)) delete process.env[key];
        Object.assign(process.env, previousEnvironment);
        await rm(directory, { recursive: true, force: true });
        assert(!existsSync(directory), "Synthetic fixture directory leaked");
      },
    ]) {
      try {
        await release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      if (primaryFailure !== undefined) errors.unshift(primaryFailure);
      throw new AggregateError(errors, "Tab fixture cleanup failed");
    }
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert(address !== null && typeof address !== "string");
    origin = `http://127.0.0.1:${address.port}`;
    for (const key of Object.keys(process.env)) {
      if (
        Object.hasOwn(LEGACY_BROWSER_KEYS, key) ||
        Object.values<string>(LEGACY_BROWSER_KEYS).includes(key) ||
        key.startsWith("PENNY_") ||
        key === "HOME"
      )
        delete process.env[key];
    }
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
      "new_page",
      "close_page",
      "switch_tab",
      "list_tabs",
      "evaluate",
      "click",
    ].map((name) => `browser_${name}`);
    async function call(name: string, params: unknown = {}): Promise<unknown> {
      assert(native !== undefined);
      return native.call(`browser_${name}`, params);
    }
    async function evaluate(expression: string): Promise<unknown> {
      return details(await call("evaluate", { expression })).result;
    }
    async function tabs() {
      return details(await call("list_tabs"));
    }
    function check(condition: boolean, message: string) {
      if (!condition) violations.push(`${scenario}: ${message}`);
    }
    async function setup(name: string, popup = false) {
      await native?.close();
      native = undefined;
      await BrowserManager.resetForTesting();
      scenario = name;
      native = await createNativeBrowserSession(directory, tools);
      details(await call("navigate", { url: `${origin}/page/a` }));
      assert.equal(details(await call("new_page", { url: `${origin}/page/b` })).pageId, "1");
      if (popup) {
        details(await call("click", { selector: "#popup" }));
        await within(
          (async () => {
            for (;;) {
              const state = await tabs();
              if (
                Array.isArray(state.tabs) &&
                state.tabs.length === 3 &&
                state.tabs.every((tab) => isRecord(tab) && tab.url !== "about:blank")
              )
                return;
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
          })()
        );
      } else {
        assert.equal(details(await call("new_page", { url: `${origin}/page/c` })).pageId, "2");
      }
      const state = await tabs();
      assert(Array.isArray(state.tabs));
      assert.deepEqual(
        state.tabs.map((tab) => (isRecord(tab) ? tab.pageId : null)),
        ["0", "1", "2"]
      );
      assert.equal(state.activePageId, popup ? "1" : "2");
      assert.deepEqual(
        state.tabs
          .filter((tab) => isRecord(tab) && tab.isActive === true)
          .map((tab) => (isRecord(tab) ? tab.pageId : null)),
        [state.activePageId]
      );
      return state;
    }
    async function observe(
      name: string,
      before: unknown,
      result: unknown,
      expected: string,
      scheduling?: unknown
    ) {
      const after = await tabs();
      assert(Array.isArray(after.tabs));
      const active = after.tabs.filter((tab) => isRecord(tab) && tab.isActive === true);
      assert.equal(active.length, 1);
      assert(isRecord(active[0]));
      const dom = await evaluate(
        "({name:document.body.dataset.name,count:document.body.dataset.count,url:location.href})"
      );
      assert(isRecord(dom) && typeof dom.name === "string");
      assert.equal(active[0].url, dom.url, "List and actual active Page disagree");
      assert.equal(active[0].pageId, after.activePageId);
      check(dom.name === expected, `expected active ${expected}, observed ${dom.name}`);
      const receipt = `${scenario}:${dom.name}`;
      const received = new Promise<void>((resolve) => receipts.set(receipt, resolve));
      details(await call("click", { selector: "#mark" }));
      await within(received);
      receipts.delete(receipt);
      const marked = await evaluate(
        "({name:document.body.dataset.name,count:document.body.dataset.count})"
      );
      assert.deepEqual(marked, { name: dom.name, count: "1" });
      assert.deepEqual(
        events.filter((event) => event.startsWith(`${scenario}:`)),
        [receipt]
      );
      check(
        receipt === `${scenario}:${expected}`,
        "next action reached a different page on the independent HTTP server"
      );
      // Inspect every survivor: only the actual destination may have changed.
      for (const tab of after.tabs) {
        assert(isRecord(tab) && typeof tab.pageId === "string");
        details(await call("switch_tab", { pageId: tab.pageId }));
        const survivor = await evaluate(
          "({name:document.body.dataset.name,count:document.body.dataset.count})"
        );
        assert(isRecord(survivor));
        assert.equal(survivor.count, survivor.name === dom.name ? "1" : "0");
      }
      details(await call("switch_tab", { pageId: after.activePageId }));
      observations.push({ name, before, result, after, dom, receipt, scheduling });
    }
    const cases = [
      { name: "earlier-nonactive-popup", popup: true, active: "1", close: "0", expected: "b" },
      { name: "later-nonactive-direct", active: "0", close: "2", expected: "a" },
      { name: "active-middle-next", active: "1", close: "1", expected: "c" },
      { name: "active-first-next", active: "0", close: "0", expected: "b" },
      { name: "active-last-previous", active: "2", close: "2", expected: "b" },
      { name: "direct-new-active", active: "2", close: "0", expected: "c" },
      { name: "popup-active", popup: true, active: "2", close: "0", expected: "popup" },
    ];
    for (const test of options.earlierOnly ? cases.slice(0, 1) : cases) {
      await setup(test.name, test.popup);
      details(await call("switch_tab", { pageId: test.active }));
      const before = await tabs();
      const result = await call("close_page", { pageId: test.close });
      assert.deepEqual(details(result), { closed: true, remainingPages: 2 });
      await observe(test.name, before, result, test.expected);
    }
    if (!options.earlierOnly) {
      // Capture only the real Page returned to a real evaluate callback. Restore the observer
      // immediately; the SDK registration and BrowserManager closePage are never replaced.
      async function currentRealPage(): Promise<Page> {
        const original = BrowserManager.prototype.getPage;
        let observed: Page | undefined;
        BrowserManager.prototype.getPage = async function () {
          const page = await original.call(this);
          observed = page;
          return page;
        };
        try {
          await evaluate("document.body.dataset.name");
        } finally {
          BrowserManager.prototype.getPage = original;
        }
        assert(observed !== undefined);
        return observed;
      }
      for (const test of [
        {
          name: "switch-during-earlier-close",
          active: "2",
          close: "0",
          switch: "1",
          expected: "b",
        },
        { name: "switch-during-active-close", active: "1", close: "1", switch: "0", expected: "a" },
        { name: "switch-to-closing-page", active: "2", close: "0", switch: "0", expected: "b" },
      ]) {
        await setup(test.name);
        details(await call("switch_tab", { pageId: test.close }));
        const page = await currentRealPage();
        details(await call("switch_tab", { pageId: test.active }));
        const before = await tabs();
        const entered = deferred(),
          release = deferred();
        const original = page.close;
        let realCloseCalls = 0,
          settled = false;
        page.close = async function (options) {
          entered.resolve();
          await release.promise;
          realCloseCalls++;
          return original.call(this, options);
        };
        const pending = call("close_page", { pageId: test.close }).finally(() => {
          settled = true;
        });
        let result: unknown;
        let scheduling: unknown;
        try {
          await within(entered.promise);
          assert.equal(settled, false);
          assert.equal(page.isClosed(), false);
          const switched = await call("switch_tab", { pageId: test.switch });
          assert.equal(details(switched).pageId, test.switch);
          assert.equal(settled, false);
          scheduling = {
            kind: "real-Page-close scheduling gate",
            pendingAtSwitch: !settled,
            openAtSwitch: !page.isClosed(),
            switched,
          };
        } finally {
          release.resolve();
          try {
            result = await pending;
          } finally {
            page.close = original;
          }
        }
        assert.equal(realCloseCalls, 1);
        assert(page.isClosed());
        assert.deepEqual(details(result), { closed: true, remainingPages: 2 });
        await observe(test.name, before, result, test.expected, { scheduling, realCloseCalls });
      }
      await setup("refusals-and-close-failure");
      const before = await tabs();
      const refusals: unknown[] = [];
      for (const params of [
        { pageId: "invalid" },
        { pageId: "-1" },
        { pageId: "99" },
        { pageId: "" },
        {}, // Callback-level missing argument: no target may be closed.
      ]) {
        const result = await call("close_page", params);
        assert(isRecord(result) && result.isError === true);
        assert.deepEqual(await tabs(), before);
        refusals.push({ params, result });
      }
      // Fault injection is failure-path evidence, NOT a real Chromium close failure claim.
      const page = await currentRealPage();
      const original = page.close;
      let attempts = 0;
      let failure: unknown;
      page.close = async () => {
        attempts++;
        throw new Error("Synthetic close rejection");
      };
      try {
        failure = await call("close_page", { pageId: "2" });
      } finally {
        page.close = original;
      }
      assert(isRecord(failure) && failure.isError === true);
      assert.equal(attempts, 1);
      assert.equal(page.isClosed(), false);
      assert.deepEqual(await tabs(), before);
      await observe(scenario, before, failure, "c", {
        kind: "close rejection fault injection",
        attempts,
        refusals,
      });
      details(await call("close_page", { pageId: "0" }));
      details(await call("close_page", { pageId: "0" }));
      const last = await tabs();
      const refused = await call("close_page", { pageId: "0" });
      assert(isRecord(refused) && refused.isError === true);
      assert.deepEqual(await tabs(), last);
      assert.equal(await evaluate("document.body.dataset.name"), "c");
      observations.push({
        name: "last-page-refusal",
        before: last,
        result: refused,
        after: await tabs(),
        dom: "c",
        receipt: "no additional HTTP action",
      });
    }
    await native?.close();
    native = undefined;
    return {
      origin,
      chromiumPath: chromium.executablePath(),
      observations,
      requests,
      events,
      violations,
      modelCalls: 0,
    };
  } catch (error) {
    primaryFailure = new AggregateError(
      [error],
      `Tab probe failed: ${JSON.stringify({ scenario, requests, events, completed: observations.map((observation) => observation.name) })}`
    );
    throw primaryFailure;
  } finally {
    await cleanup();
  }
}
