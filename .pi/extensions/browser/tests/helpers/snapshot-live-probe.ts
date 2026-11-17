import { LEGACY_BROWSER_KEYS } from "../../config-keys.js";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { isRecord, requireArray } from "../../../../lib/tests/test-narrowers.js";
import { BrowserManager } from "../../browser.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import {
  BROWSER_CORE_TOOLS,
  BROWSER_TOOL_GROUPS,
  BROWSER_LOADER_TOOL,
} from "../../tool-loading.js";
import { createNativeBrowserSession } from "./native-browser-session.js";
import { persistentFixture, fixtureWithin, type PersistentFixture } from "./persistent-fixture.js";
import { targetOwnerFixture } from "./owner-target-fixture.js";

const markup = `<!doctype html><title>Snapshot fixture</title><body>
<style>#revealed{display:none}#hover:hover + #revealed{display:block}</style>
<label><input id="check" type="checkbox" checked>Accept terms</label>
<input id="radio" type="radio" checked><label for="radio">Choice radio</label>
<label><input type="checkbox">Unchecked choice</label>
<span id="first">Save</span><span id="last" hidden>changes</span>
<button aria-labelledby="first last" disabled>Wrong name</button>
<label for="name">Full name</label><input id="name" value="Ada">
<div role="checkbox" aria-label="Mixed choice" aria-checked="mixed"></div>
<div style="display:none"><button>Hidden display</button></div>
<div style="visibility:hidden"><button>Hidden visibility</button><button style="visibility:visible">Visible override</button></div>
<div hidden><button>Hidden attribute</button></div>
<div aria-hidden="true"><section><button>Hidden aria ancestor</button></section></div>
<div role="group" aria-label="Outer group"><div role="group" aria-label="Inner group"><button>Nested action</button></div></div>
<div id="shadow"></div><iframe title="Child frame" srcdoc="<button>Iframe secret</button>"></iframe>
<button id="hover">Reveal</button><p id="revealed">Hover revealed</p>
<script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<button>Shadow action</button>';</script>
</body>`;
const install = `() => { document.open(); document.write(${JSON.stringify(markup)}); document.close(); }`;
const domExpression = `() => ({
  checkbox:document.querySelector('#check').checked,
  radio:document.querySelector('#radio').checked,
  disabled:document.querySelector('button[disabled]').disabled,
  labelledBy:document.querySelector('button[disabled]').getAttribute('aria-labelledby').split(' ').map(id=>document.getElementById(id).textContent).join(' '),
  reveal:{display:getComputedStyle(document.querySelector('#revealed')).display,rects:document.querySelector('#revealed').getClientRects().length},
  hidden:['Hidden display','Hidden visibility','Hidden attribute','Hidden aria ancestor'].map(name=>{
    const el=Array.from(document.querySelectorAll('button')).find(el=>el.textContent===name);
    return {name,display:getComputedStyle(el).display,parentDisplay:getComputedStyle(el.parentElement).display,visibility:getComputedStyle(el).visibility,rects:el.getClientRects().length,ariaAncestor:el.closest('[aria-hidden=true]')!==null};
  })
})`;
type Call = (name: string, params?: unknown) => Promise<unknown>;
export function snapshotContent(value: unknown): string {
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
  const parsed: unknown = JSON.parse(snapshotContent(value));
  return parsed;
}
function flatten(value: unknown): Record<string, unknown>[] {
  assert(isRecord(value) && typeof value.role === "string");
  return [
    value,
    ...(value.children === undefined ? [] : requireArray(value.children).flatMap(flatten)),
  ];
}
function snapshot(value: unknown) {
  const result = json(value);
  assert(isRecord(result) && result.snapshotError === undefined, JSON.stringify(result));
  const nodes = flatten(result.tree);
  assert.equal(result.nodeCount, nodes.length);
  return { result, nodes };
}
function assertSemantics(nodes: Record<string, unknown>[]) {
  const find = (role: string, name: string) => {
    const node = nodes.find((node) => node.role === role && node.name === name);
    assert(node !== undefined, `Missing ${role} ${name}: ${JSON.stringify(nodes)}`);
    return node;
  };
  assert.equal(find("checkbox", "Accept terms").checked, true);
  assert.equal(find("radio", "Choice radio").checked, true);
  assert.equal(find("checkbox", "Unchecked choice").checked, false);
  assert.equal(find("button", "Save changes").disabled, true);
  assert.equal(find("textbox", "Full name").value, "Ada");
  assert.equal(find("checkbox", "Mixed choice").checked, "mixed");
  find("button", "Nested action");
  find("button", "Shadow action");
  find("button", "Visible override");
  const outer = find("group", "Outer group"),
    inner = find("group", "Inner group");
  assert(requireArray(outer.children).includes(inner));
  for (const hidden of [
    "Hidden display",
    "Hidden visibility",
    "Hidden attribute",
    "Hidden aria ancestor",
    "Iframe secret",
  ])
    assert(!nodes.some((node) => node.name === hidden), `Leaked ${hidden}`);
}
async function exercise(call: Call, native?: Page) {
  snapshotContent(await call("evaluate", { expression: install }));
  const beforeDom = json(await call("evaluate", { expression: domExpression }));
  assert(isRecord(beforeDom) && isRecord(beforeDom.reveal));
  assert.equal(beforeDom.checkbox, true);
  assert.equal(beforeDom.radio, true);
  assert.equal(beforeDom.disabled, true);
  assert.equal(beforeDom.labelledBy, "Save changes");
  assert.deepEqual(beforeDom.reveal, { display: "none", rects: 0 });
  const hiddenDom = requireArray(beforeDom.hidden);
  for (const name of [
    "Hidden display",
    "Hidden attribute",
    "Hidden visibility",
    "Hidden aria ancestor",
  ]) {
    const row = hiddenDom.find((value) => isRecord(value) && value.name === name);
    assert(isRecord(row));
    if (name === "Hidden display" || name === "Hidden attribute") {
      assert.equal(row.parentDisplay, "none");
      assert.equal(row.rects, 0);
    } else if (name === "Hidden visibility") assert.equal(row.visibility, "hidden");
    else assert.equal(row.ariaAncestor, true);
  }
  // Independent maintained semantic observation, not the implementation's own projection.
  const aria = native === undefined ? undefined : await native.locator("body").ariaSnapshot();
  if (aria !== undefined) {
    for (const expected of [
      'checkbox "Accept terms" [checked]',
      'radio "Choice radio" [checked]',
      'button "Save changes" [disabled]',
      'textbox "Full name": Ada',
      'button "Shadow action"',
    ])
      assert(aria.includes(expected), aria);
    assert(!aria.includes("Hover revealed"));
  }
  const before = snapshot(await call("snapshot"));
  assertSemantics(before.nodes);
  assert(!before.nodes.some((node) => node.name === "Hover revealed"));
  const depth = snapshot(await call("snapshot", { depth: 1 }));
  assert.equal(depth.nodes.length, 1);
  assert.equal(depth.result.truncated, true);
  snapshotContent(await call("hover", { selector: "#hover" }));
  const afterDom = json(await call("evaluate", { expression: domExpression }));
  assert(isRecord(afterDom) && isRecord(afterDom.reveal));
  assert.equal(afterDom.reveal.display, "block");
  assert(typeof afterDom.reveal.rects === "number" && afterDom.reveal.rects > 0);
  const after = snapshot(await call("snapshot"));
  assertSemantics(after.nodes);
  assert(after.nodes.some((node) => node.name === "Hover revealed"));
  return {
    before: before.result,
    after: after.result,
    beforeDom,
    afterDom,
    aria,
    depth: depth.result,
  };
}

type CaptureFailure = "query" | "validation" | "detach";
const safeSnapshotError = "SNAPSHOT_NATIVE_CAPTURE_FAILED";
const privateDiagnostic = "fixture-private-protocol-diagnostic";

function payload(value: unknown): Record<string, unknown> {
  assert(isRecord(value));
  const content = requireArray(value.content)
    .map((item) => {
      assert(isRecord(item) && typeof item.text === "string");
      return item.text;
    })
    .join("\n");
  const parsed: unknown = JSON.parse(content);
  assert(isRecord(parsed), content);
  assert(!JSON.stringify(value).includes(privateDiagnostic));
  return parsed;
}
function status(
  value: unknown,
  embedded: boolean,
  expectedError: boolean,
  truncated: boolean,
  hasDetails = true
) {
  assert(isRecord(value));
  assert.equal(value.isError === true, !embedded && expectedError, JSON.stringify(value));
  const body = payload(value);
  assert.equal(body.snapshotError, expectedError ? safeSnapshotError : undefined);
  assert.equal(body.truncated, truncated);
  assert.equal(typeof body.nodeCount, "number");
  const key = embedded ? "snapshot" : "tree";
  if (expectedError) {
    assert.equal(body[key], null);
    assert.equal(body.nodeCount, 0);
  } else {
    assert.equal(flatten(body[key]).length, body.nodeCount);
  }
  if (hasDetails) {
    assert(isRecord(value.details));
    for (const field of [key, "snapshotError", "truncated", "nodeCount"])
      assert.equal(JSON.stringify(value.details[field]), JSON.stringify(body[field]), field);
  }
  return body;
}

/** Interpose only on an actual native session, retaining real attach and detach.
 * The barrier proves the registered callback cannot settle before actual detach. */
async function failedCapture(page: Page, mode: CaptureFailure, invoke: () => Promise<unknown>) {
  const context = page.context(),
    original = context.newCDPSession;
  let detachEntered = () => {},
    release = () => {};
  const entered = new Promise<void>((resolve) => {
    detachEntered = resolve;
  });
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attachments = 0,
    detachments = 0,
    closes = 0,
    settled = false;
  context.newCDPSession = async (target) => {
    assert.equal(target, page);
    const session = await original.call(context, target);
    attachments++;
    session.on("close", () => {
      closes++;
    });
    return new Proxy(session, {
      get(target, key, receiver): unknown {
        if (key === "send" && mode !== "detach")
          return async (method: string) => {
            assert.equal(method, "Accessibility.getFullAXTree");
            if (mode === "query") throw new Error(privateDiagnostic);
            return { nodes: [{ ignored: privateDiagnostic }] };
          };
        if (key === "detach")
          return async () => {
            detachEntered();
            await barrier;
            await target.detach();
            detachments++;
            if (mode === "detach") throw new Error(privateDiagnostic);
          };
        const value: unknown = Reflect.get(target, key, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  let work: Promise<unknown> | undefined;
  try {
    work = invoke().finally(() => {
      settled = true;
    });
    await fixtureWithin(entered, "snapshot native detach entry");
    assert.equal(settled, false, "callback must await native detach");
    assert.equal(detachments, 0);
    release();
    const result = await work;
    assert.equal(attachments, 1);
    assert.equal(detachments, 1);
    assert.equal(closes, 1);
    return result;
  } finally {
    release();
    if (work !== undefined) await work.catch(() => {});
    context.newCDPSession = original;
  }
}

async function exerciseStatus(call: Call, page: Page, f: PersistentFixture) {
  const evidence: unknown[] = [];
  for (const mode of ["query", "validation", "detach"] as const) {
    const explicit = await failedCapture(page, mode, () => call("snapshot"));
    status(explicit, false, true, false);
    evidence.push({ mode, explicit });
    // New history entries, not cached helper results. Independently observe both
    // native URL and the loopback server's HTTP count for every action.
    const a = `/snapshot-complete?mode=${mode}&page=a`,
      b = `/snapshot-complete?mode=${mode}&page=b`;
    status(await call("navigate", { url: f.origin + a }), true, false, false);
    for (const [operation, destination] of [
      ["navigate", b],
      ["navigate_back", a],
      ["navigate_forward", b],
      ["reload", b],
    ]) {
      assert(operation !== undefined && destination !== undefined);
      const before = f.hits.filter((hit) => hit === `allowed:${destination}`).length;
      const totalBefore = f.hits.filter((hit) => hit.startsWith("allowed:/snapshot-")).length;
      const result = await failedCapture(page, mode, () =>
        call(operation, operation === "navigate" ? { url: f.origin + destination } : {})
      );
      const body = status(result, true, true, false);
      assert.equal(
        f.hits.filter((hit) => hit.startsWith("allowed:/snapshot-")).length - totalBefore,
        1
      );
      assert.equal(page.url(), f.origin + destination);
      assert.equal(
        f.hits.filter((hit) => hit === `allowed:${destination}`).length - before,
        1,
        `${mode}/${operation}: exactly one HTTP navigation`
      );
      if (operation === "navigate") {
        assert(isRecord(body.navigation));
        assert.equal(body.navigation.status, 200);
        assert.equal(body.navigation.url, page.url());
      } else assert.equal(body.url, page.url());
      evidence.push({ mode, operation, result, url: page.url(), httpDelta: 1 });
    }
  }
  evidence.push(await exerciseCompleteStatus(call, f, true, page));
  return evidence;
}

/** Also runs through PRIMARY's intentionally text-only generic delivery. */
async function exerciseCompleteStatus(
  call: Call,
  f: PersistentFixture,
  hasDetails: boolean,
  page?: Page
) {
  const evidence: unknown[] = [];
  const check = async (
    operation: string,
    params: unknown,
    embedded: boolean,
    truncated: boolean
  ) => {
    const result = await call(operation, params);
    const body = status(result, embedded, false, truncated, hasDetails);
    evidence.push({ operation, truncated: body.truncated, nodeCount: body.nodeCount });
  };
  await check("navigate", { url: f.origin + "/snapshot-large?a" }, true, true);
  if (page !== undefined) assert.equal(await page.locator("button").count(), 625);
  await check("snapshot", {}, false, true);
  await check("navigate", { url: f.origin + "/snapshot-large?b" }, true, true);
  for (const operation of ["navigate_back", "navigate_forward", "reload"])
    await check(operation, {}, true, true);
  await check("navigate", { url: f.origin + "/snapshot-complete?a" }, true, false);
  await check("snapshot", {}, false, false);
  await check("navigate", { url: f.origin + "/snapshot-complete?b" }, true, false);
  for (const operation of ["navigate_back", "navigate_forward", "reload"])
    await check(operation, {}, true, false);
  return evidence;
}

/** Run in a fresh process: actual SDK callbacks and actual Page, loopback only. */
export async function runSnapshotLiveProbe() {
  const env = { ...process.env },
    cwd = process.cwd();
  let evidence: unknown;
  let statusEvidence: unknown;
  let browserVersion: string | undefined;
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
        [
          "navigate",
          "navigate_back",
          "navigate_forward",
          "reload",
          "evaluate",
          "snapshot",
          "hover",
          "get_title",
        ].map((n) => `browser_${n}`)
      );
      try {
        const call: Call = (name, params = {}) => sdk.call(`browser_${name}`, params);
        snapshotContent(await call("navigate", { url: f.origin }));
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
        const browser = page.context().browser();
        assert(browser !== null);
        browserVersion = browser.version();
        evidence = await exercise(call, page);
        statusEvidence = await exerciseStatus(call, page, f);
      } finally {
        await sdk.close();
        await BrowserManager.resetForTesting();
      }
    });
  } finally {
    process.chdir(cwd);
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  }
  return { evidence, browserVersion, statusEvidence, modelCalls: 0, cleanup: "confirmed" };
}

export async function runOwnerSnapshotProbe() {
  let evidence: unknown;
  let statusEvidence: unknown;
  const outcomes: unknown[] = [];
  await persistentFixture(async (f) => {
    const host = await targetOwnerFixture(f, 2, [f.origin]);
    let sequence = 0;
    const identities = host.authorities.map((authority, i) => {
      const lease = host.leases[i];
      assert(lease !== undefined);
      return { authority, lease };
    });
    const first = identities[0],
      second = identities[1];
    assert(first && second);
    const request = (
      operation: string,
      targetId: string,
      attachmentId = first.lease.attachmentId
    ) => ({
      operation: `browser_${operation}`,
      targetId,
      attachmentId,
      correlationId: `snapshot-${++sequence}`,
    });
    try {
      await host.registry.initialize(first.authority, first.lease.attachmentId);
      await host.registry.initialize(second.authority, second.lease.attachmentId);
      const own = host.registry.activeTarget(first.authority, first.lease.attachmentId);
      const foreign = host.registry.activeTarget(second.authority, second.lease.attachmentId);
      assert(own && foreign);
      const call: Call = async (operation, params = {}) => {
        const result = await host.executor.execute(
          first.authority,
          request(operation, own),
          params
        );
        const failed = isRecord(result.result) && result.result.isError === true;
        assert.equal(
          result.code,
          failed ? "BROWSER_TOOL_REPORTED_ERROR" : "OK",
          JSON.stringify(result)
        );
        assert.equal(result.outcome, failed ? "ambiguous" : "applied");
        outcomes.push({ operation, code: result.code, outcome: result.outcome, isError: failed });
        return result.result;
      };
      await call("navigate", { url: f.origin });
      evidence = await exercise(call);
      const page = await host.registry.run(first.authority, request("get_title", own), () =>
        host.registry.view(host.config.outputDir, "unrestricted").getPage()
      );
      statusEvidence = await exerciseStatus(call, page, f);
      for (const [target, attachment] of [
        [foreign, first.lease.attachmentId],
        [foreign, second.lease.attachmentId],
      ]) {
        const denied = await host.executor.execute(
          first.authority,
          request("snapshot", target, attachment),
          {}
        );
        assert.equal(denied.outcome, "known-not-applied");
        assert.notEqual(denied.code, "OK");
      }
      assert.equal((await first.lease.retire("complete")).cleanup, "confirmed");
      const stale = await host.executor.execute(first.authority, request("snapshot", own), {});
      assert.equal(stale.outcome, "known-not-applied");
      assert.notEqual(stale.code, "OK");
    } finally {
      await host.dispose();
    }
  });
  return {
    evidence,
    statusEvidence,
    outcomes,
    refusals: ["foreign-target", "foreign-attachment", "stale-target"],
    cleanup: "confirmed",
  };
}

export async function runPrimarySnapshotProbe() {
  // This owner fixture uses Node's installed loader lookup, not the Bun-only
  // disposable callback subprocess. Keep the two runtimes independent.
  const { provisionAdmissionFixture } = await import("./owner-admission-fixture.js");
  const { spawnPrimarySdk } = await import("./primary-sdk-driver.js");
  let evidence: unknown;
  let statusEvidence: unknown;
  const refusals: unknown[] = [];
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
        .map(([key, value]) => `${key}=${value}`)
        .join("\n")
    );
    using management = new BrowserOwnerManagement(config.stateRoot, "provision");
    management.provision("snapshot", config, config.catalogCwd);
    const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
    const sibling = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
    let started = false;
    const callFor =
      (who: typeof sdk): Call =>
      (name, params = {}) =>
        who.call({ command: "execute", operation: `browser_${name}`, params });
    const call = callFor(sdk),
      other = callFor(sibling);
    try {
      await sdk.ready;
      await sdk.call({ command: "start", binding: "snapshot" });
      started = true;
      await sdk.call({ command: "bind", binding: "snapshot" });
      await sibling.ready;
      await sibling.call({ command: "bind", binding: "snapshot" });
      for (const invoke of [call, other]) {
        snapshotContent(await invoke("navigate", { url: f.origin }));
        snapshotContent(await invoke("load_tools", { groups: ["interact", "diagnose"] }));
      }
      snapshotContent(
        await other("evaluate", {
          expression: "document.body.innerHTML='<button>Private sibling</button>'",
        })
      );
      statusEvidence = await exerciseCompleteStatus(call, f, false);
      // Real oversized native response exercises validation through PRIMARY/owner IPC.
      const invalid = "/snapshot-invalid";
      const before = f.hits.filter((hit) => hit === `allowed:${invalid}`).length;
      const navigation = await call("navigate", { url: f.origin + invalid });
      const body = status(navigation, true, true, false, false);
      assert(isRecord(body.navigation));
      assert.equal(body.navigation.status, 200);
      assert.equal(body.navigation.url, f.origin + invalid);
      assert.equal(f.hits.filter((hit) => hit === `allowed:${invalid}`).length - before, 1);
      const explicitFailure = await call("snapshot");
      status(explicitFailure, false, true, false, false);
      assert.equal(
        json(await call("evaluate", { expression: "document.querySelectorAll('button').length" })),
        16000
      );
      const observedUrl = json(await call("get_current_url"));
      assert(isRecord(observedUrl));
      assert.equal(observedUrl.url, f.origin + invalid);
      statusEvidence = {
        complete: statusEvidence,
        navigation,
        explicitFailure,
        observedUrl,
        httpDelta: 1,
      };
      // Restore an ordinary page before the semantic/sibling isolation checks.
      snapshotContent(await call("navigate", { url: f.origin }));
      evidence = await exercise(call);
      const active = async (invoke: Call) => {
        const tabs = json(await invoke("list_tabs"));
        assert(isRecord(tabs) && typeof tabs.activePageId === "string");
        return tabs.activePageId;
      };
      const ownId = await active(call),
        foreignId = await active(other);
      const refuseSwitch = async (pageId: string) => {
        const refused = await call("switch_tab", { pageId });
        assert(
          isRecord(refused) && (refused.isError === true || typeof refused.error === "string"),
          JSON.stringify(refused)
        );
        refusals.push(refused);
        assertSemantics(snapshot(await call("snapshot")).nodes);
      };
      await refuseSwitch(foreignId);
      snapshotContent(await call("new_page"));
      const staleId = await active(call);
      assert.notEqual(staleId, ownId);
      snapshotContent(await call("switch_tab", { pageId: ownId }));
      snapshotContent(await call("close_page", { pageId: staleId }));
      await refuseSwitch(staleId);
      assert(
        !snapshot(await call("snapshot")).nodes.some((node) => node.name === "Private sibling")
      );
      assert(
        snapshot(await other("snapshot")).nodes.some((node) => node.name === "Private sibling")
      );
      assert.deepEqual(await sdk.call({ command: "shutdown" }), { shutdown: true, modelCalls: 0 });
      assert(
        snapshot(await other("snapshot")).nodes.some((node) => node.name === "Private sibling")
      );
      assert.deepEqual(await sibling.call({ command: "shutdown" }), {
        shutdown: true,
        modelCalls: 0,
      });
    } finally {
      await sdk.dispose();
      await sibling.dispose();
      if (started) {
        await management.reconcile("snapshot");
        await management.stop("snapshot");
      }
    }
  });
  return { evidence, statusEvidence, refusals, modelCalls: 0, cleanup: "confirmed" };
}
