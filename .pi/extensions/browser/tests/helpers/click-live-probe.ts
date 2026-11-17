import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import { createNativeBrowserSession } from "./native-browser-session.js";

const actions = ["click", "double_click", "hover"];
const modes = ["normal", "remove", "replace", "unreadable"];
const eventNames = new Set(actions.flatMap((action) => modes.map((mode) => `${action}-${mode}`)));

function fixtureHtml(): string {
  return `<!doctype html><html lang="en"><head><title>Click fixture</title></head><body>
    <a id="next" href="/second">Next fixture</a>
    <button id="not-actionable" style="display:none">Hidden target</button>
    <div id="parking" style="position:fixed;right:0;top:0;width:30px;height:30px">Park</div>
    <script>
      const counts = {};
      function mutate(id, mode, target) {
        if (window.fixtureArmed !== id) return;
        counts[id] = (counts[id] || 0) + 1;
        document.body.dataset.counts = JSON.stringify(counts);
        fetch('/event/' + id, { method: 'POST' });
        if (mode === 'remove' || mode === 'unreadable') target.remove();
        if (mode === 'replace') {
          const replacement = document.createElement('span');
          replacement.id = id;
          replacement.textContent = 'Replacement';
          target.replaceWith(replacement);
        }
      }
    </script>
    ${actions
      .flatMap((action) =>
        modes.map((mode) => {
          const id = `${action}-${mode}`;
          const event =
            action === "double_click" ? "dblclick" : action === "hover" ? "mouseenter" : "click";
          return `<div style="padding:16px"><button id="${id}" on${event}="mutate('${id}', '${mode}', this)"> Original ${id} </button></div>
        ${mode === "unreadable" ? `<script>Object.defineProperty(document.getElementById('${id}'), 'textContent', { get() { throw new Error('Synthetic metadata failure'); } });</script>` : ""}`;
        })
      )
      .join("\n")}
    </body></html>`;
}

export interface ClickLiveObservation {
  name: string;
  elapsedMs: number;
  result: unknown;
  dom: unknown;
  server: unknown;
}

/** Standalone, real-session regression harness, not a workflow engine.
 * Invoke only in a fresh process: it temporarily owns cwd/environment and one loopback fixture.
 */
export async function runClickLiveProbe(options: { navigationOnly?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "penny-click-live-"));
  const previousCwd = process.cwd();
  const previousEnvironment = { ...process.env };
  const requests: string[] = [];
  const events: Record<string, number> = {};
  const receipts = new Map<string, () => void>();
  const observations: ClickLiveObservation[] = [];
  const violations: string[] = [];
  let origin = "";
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
    if (request.method === "GET" && target.pathname === "/state") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ requests, events }));
    } else if (request.method === "GET" && target.pathname === "/") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(fixtureHtml());
    } else if (request.method === "GET" && target.pathname === "/second") {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(
        "<!doctype html><title>Second fixture page</title><h1>Navigation confirmed</h1>"
      );
    } else if (
      request.method === "POST" &&
      target.pathname.startsWith("/event/") &&
      eventNames.has(target.pathname.slice(7))
    ) {
      const id = target.pathname.slice(7);
      events[id] = (events[id] ?? 0) + 1;
      receipts.get(id)?.();
      response.writeHead(204).end();
    } else {
      response.writeHead(404).end();
    }
  });
  server.on("connect", (_request, socket) => socket.destroy());
  server.on("upgrade", (_request, socket) => socket.destroy());
  let primaryFailure: unknown;
  async function cleanup(): Promise<void> {
    const errors: unknown[] = [];
    for (const release of [
      async () => {
        await native?.close();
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
      throw new AggregateError(errors, "Live click probe cleanup failed");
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
    // Ignore inherited real browser/proxy/account settings; use installed Chromium only.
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
    native = await createNativeBrowserSession(directory, [
      "browser_navigate",
      "browser_evaluate",
      "browser_get_current_url",
      "browser_get_title",
      "browser_snapshot",
      "browser_close",
      ...actions.map((action) => `browser_${action}`),
    ]);
    const call = native.call;
    async function evaluate(expression: string): Promise<unknown> {
      const result = await call("browser_evaluate", { expression });
      assert(isRecord(result) && result.isError !== true && isRecord(result.details));
      return result.details.result;
    }
    async function serverState(): Promise<unknown> {
      const response = await fetch(`${origin}/state`);
      assert.equal(response.status, 200);
      const state: unknown = await response.json();
      return state;
    }
    async function act(name: string, params: unknown) {
      const start = performance.now();
      const result = await call(name, params);
      return { result, elapsedMs: Math.round(performance.now() - start) };
    }
    function check(condition: boolean, message: string) {
      if (!condition) violations.push(message);
    }
    function succeeded(result: unknown): boolean {
      return isRecord(result) && result.isError !== true && isRecord(result.details);
    }
    await call("browser_navigate", { url: origin });
    const navigation = await act("browser_click", { selector: "#next", timeout: 1000 });
    const navDom = await evaluate(
      "({ url: location.href, title: document.title, heading: document.querySelector('h1')?.textContent })"
    );
    const navServer = await serverState();
    observations.push({ name: "click-navigation", ...navigation, dom: navDom, server: navServer });
    check(succeeded(navigation.result), "Navigation click incorrectly reported failure");
    check(navigation.elapsedMs < 5000, "Navigation click waited for optional metadata");
    assert.deepEqual(navDom, {
      url: `${origin}/second`,
      title: "Second fixture page",
      heading: "Navigation confirmed",
    });
    assert.equal(
      requests.filter((request) => request === "GET /second").length,
      1,
      "Navigation replayed"
    );
    // Independently registered read tools corroborate DOM and the HTTP server ledger.
    for (const name of ["browser_get_current_url", "browser_get_title", "browser_snapshot"]) {
      observations.push({ name, ...(await act(name, {})), dom: navDom, server: navServer });
    }
    if (!options.navigationOnly) {
      for (const action of actions) {
        for (const mode of modes) {
          await call("browser_navigate", { url: origin });
          const id = `${action}-${mode}`;
          await call("browser_hover", { selector: "#parking" });
          await evaluate(`window.fixtureArmed = ${JSON.stringify(id)}`);
          const receipt = new Promise<void>((resolve) => receipts.set(id, resolve));
          const actionResult = await act(`browser_${action}`, {
            selector: `#${id}`,
            timeout: 1000,
          });
          const dom = await evaluate(`(() => {
            const element = document.getElementById(${JSON.stringify(id)});
            return { counts: JSON.parse(document.body.dataset.counts || '{}'), tag: element?.tagName ?? null, text: element?.textContent ?? null };
          })()`);
          // A DOM event completes before its asynchronous fetch reaches the server.
          // Wait for that independent receipt, not an assumed ordering of two HTTP clients.
          let receiptTimer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              receipt,
              new Promise<never>((_resolve, reject) => {
                receiptTimer = setTimeout(
                  () => reject(new Error(`${id}: HTTP receipt missing`)),
                  5000
                );
              }),
            ]);
          } finally {
            clearTimeout(receiptTimer);
            receipts.delete(id);
          }
          const state = await serverState();
          observations.push({ name: id, ...actionResult, dom, server: state });
          check(succeeded(actionResult.result), `${id}: successful action reported failure`);
          check(actionResult.elapsedMs < 5000, `${id}: optional metadata waited`);
          assert(isRecord(dom) && isRecord(dom.counts));
          assert.equal(dom.counts[id], 1, `${id}: DOM mutation replayed`);
          assert.equal(events[id], 1, `${id}: HTTP mutation missing or replayed`);
          assert.equal(
            dom.tag,
            mode === "remove" || mode === "unreadable"
              ? null
              : mode === "replace"
                ? "SPAN"
                : "BUTTON"
          );
          if (mode !== "unreadable") {
            assert(isRecord(actionResult.result) && isRecord(actionResult.result.details));
            check(
              actionResult.result.details.elementTag === "button",
              `${id}: original target metadata lost`
            );
            if (action === "click") {
              check(
                actionResult.result.details.elementText === `Original ${id}`,
                "Normal click text lost"
              );
            }
          }
        }
        for (const selector of ["#absent", "[", "#not-actionable"]) {
          const before = JSON.stringify(events);
          const beforeDom = await evaluate("document.body.dataset.counts");
          const failure = await act(`browser_${action}`, { selector, timeout: 150 });
          const dom = await evaluate("document.body.dataset.counts");
          observations.push({
            name: `${action}-error-${selector}`,
            ...failure,
            dom,
            server: await serverState(),
          });
          check(
            isRecord(failure.result) && failure.result.isError === true,
            `${action} ${selector}: genuine error masked`
          );
          check(failure.elapsedMs < 5000, `${action} ${selector}: requested timeout ignored`);
          assert.equal(JSON.stringify(events), before, "Failed action mutated server state");
          assert.deepEqual(dom, beforeDom, "Failed action mutated DOM state");
        }
      }
      // Missing at the metadata snapshot must not suppress Playwright's normal action wait.
      await call("browser_navigate", { url: origin });
      await evaluate(
        "(() => { setTimeout(() => { const b = document.createElement('button'); b.id = 'late'; b.textContent = 'Late'; b.onclick = () => { document.body.dataset.late = String(Number(document.body.dataset.late || 0) + 1); b.remove(); }; document.body.append(b); }, 300); })()"
      );
      const late = await act("browser_click", { selector: "#late", timeout: 1500 });
      const dom = await evaluate("document.body.dataset.late");
      observations.push({
        name: "click-delayed-self-removal",
        ...late,
        dom,
        server: await serverState(),
      });
      check(succeeded(late.result), "Delayed target incorrectly failed");
      check(late.elapsedMs < 5000, "Delayed target waited for optional metadata");
      assert.equal(dom, "1", "Delayed target mutation missing or replayed");
    }
    assert(
      Object.values(events).every((count) => count === 1),
      "Final HTTP ledger contains duplicate mutations"
    );
    await call("browser_close");
    await native.close();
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
    primaryFailure = error;
    throw error;
  } finally {
    await cleanup();
  }
}
