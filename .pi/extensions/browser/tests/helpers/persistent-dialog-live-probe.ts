import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Dialog, Page } from "playwright";
import { isRecord, requireArray } from "../../../../lib/tests/test-narrowers.js";
import { BrowserOwnerManagement } from "../../owner-management.js";
import {
  BROWSER_CORE_TOOLS,
  BROWSER_TOOL_GROUPS,
  BROWSER_LOADER_TOOL,
} from "../../tool-loading.js";
import { targetOwnerFixture, targetFixtureTools } from "./owner-target-fixture.js";
import { provisionAdmissionFixture } from "./owner-admission-fixture.js";
import { persistentFixture, fixtureWithin } from "./persistent-fixture.js";
import { spawnPrimarySdk } from "./primary-sdk-driver.js";

const markup = `<!doctype html><title>Persistent dialog fixture</title><body>
<script>
{ let serial=0; const documentId=crypto.randomUUID();
window.record=(kind,value)=>{const entry={kind,value,serial:++serial,documentId};document.body.dataset.value=JSON.stringify(entry);fetch('/dialog-receipt?'+new URLSearchParams({entry:JSON.stringify(entry)}));}; }
</script>
<button id="prompt" onclick="record('prompt',prompt('fixture prompt','default'))">Prompt</button>
<button id="confirm" onclick="record('confirm',confirm('fixture confirm'))">Confirm</button>
<button id="alert" onclick="alert('fixture alert');record('alert','returned')">Alert</button>
<button id="chain" onclick="record('chain',[prompt('first'),prompt('second')])">Chain</button>
<button id="none" onclick="record('none','returned')">None</button>
<button id="unload" onclick="location.href='/accepted-beforeunload'">Unload</button>
<input id="check" type="checkbox" onchange="record('check',confirm('checkbox'))">
<select id="select" onchange="record('select',prompt('selection'))"><option value="a">A</option><option value="b">B</option></select>
</body>`;
const install = `() => { document.open(); document.write(${JSON.stringify(markup)}); document.close(); }`;
function latch() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function content(value: unknown): string {
  assert(
    isRecord(value) && value.isError !== true && Array.isArray(value.content),
    JSON.stringify(value)
  );
  return requireArray(value.content)
    .map((item) => {
      assert(isRecord(item) && typeof item.text === "string");
      return item.text;
    })
    .join("\n");
}
function emitter(page: unknown): page is Page & { listeners(event: "dialog"): unknown[] } {
  return isRecord(page) && typeof page.listeners === "function";
}
function listener(value: unknown): value is (dialog: Dialog) => void {
  return typeof value === "function";
}
function instrument(page: Page, method: "accept" | "dismiss", fail: boolean) {
  assert(emitter(page));
  const listeners = page.listeners("dialog");
  assert.equal(listeners.length, 1);
  const original = listeners[0];
  assert(listener(original));
  const entered = latch(),
    release = latch();
  const wrapped = (dialog: Dialog) =>
    original(
      new Proxy(dialog, {
        get(target, key, receiver): unknown {
          if (key === method)
            return async (text?: string) => {
              if (method === "accept") await target.accept(text);
              else await target.dismiss();
              entered.resolve();
              await release.promise;
              if (fail)
                throw new Error("Injected native acknowledgment failure after actual effect");
            };
          const value: unknown = Reflect.get(target, key, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        },
      })
    );
  page.off("dialog", original);
  page.on("dialog", wrapped);
  return {
    entered: entered.promise,
    release: release.resolve,
    restore() {
      page.off("dialog", wrapped);
      if (!page.isClosed()) page.on("dialog", original);
    },
  };
}

/** Real owner component: original schemas/callbacks, exact target custody, real native acks. */
export async function runPersistentDialogOwnerProbe() {
  const observations: Array<{ name: string; value?: unknown }> = [];
  let receiptCount = 0;
  const receipts: unknown[] = [];
  await persistentFixture(async (f) => {
    const host = await targetOwnerFixture(f, 4, [f.origin]);
    let sequence = 0;
    const identities = host.authorities.map((authority, index) => {
      const lease = host.leases[index];
      assert(lease !== undefined);
      return { authority, lease };
    });
    const identity = (index: number) => {
      const item = identities[index];
      assert(item !== undefined);
      return item;
    };
    const request = (index: number, operation: string, targetId: string | null) => ({
      operation,
      targetId,
      attachmentId: identity(index).lease.attachmentId,
      correlationId: `persistent-dialog-${++sequence}`,
    });
    const call = (
      index: number,
      operation: string,
      targetId: string | null,
      params: unknown = {},
      signal?: AbortSignal
    ) =>
      host.executor.execute(
        identity(index).authority,
        request(index, `browser_${operation}`, targetId),
        params,
        signal
      );
    const ok = async (
      index: number,
      operation: string,
      targetId: string | null,
      params: unknown = {}
    ) => {
      const result = await call(index, operation, targetId, params);
      assert.equal(result.code, "OK", JSON.stringify(result));
      assert(result.result !== undefined);
      return result.result.details;
    };
    const control = (index: number, id: string, action: string, promptText?: string) =>
      ok(index, "handle_dialog", id, {
        action,
        ...(promptText === undefined ? {} : { promptText }),
      });
    const pages: Page[] = [],
      ids: string[] = [];
    const id = (index: number) => {
      const value = ids[index];
      assert(value !== undefined);
      return value;
    };
    const page = (index: number) => {
      const value = pages[index];
      assert(value !== undefined);
      return value;
    };
    async function trigger(
      index: number,
      targetId: string,
      operation: string,
      params: unknown,
      kind: string,
      value: unknown
    ) {
      const before = f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?")).length;
      await ok(index, operation, targetId, params);
      const status = await control(index, targetId, "status");
      const dom = await page(index).evaluate(() => {
        const value: unknown = JSON.parse(document.body.dataset.value ?? "null");
        return value;
      });
      assert(isRecord(dom));
      assert.equal(dom.kind, kind);
      assert.deepEqual(dom.value, value);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(dom) })}`
      );
      assert.equal(
        f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?")).length,
        before + 1,
        "Callback replay"
      );
      receiptCount++;
      return status;
    }
    try {
      for (const [index, item] of identities.entries()) {
        await host.registry.initialize(item.authority, item.lease.attachmentId);
        const target = host.registry.activeTarget(item.authority, item.lease.attachmentId);
        assert(target !== null);
        ids.push(target);
        await ok(index, "navigate", target, { url: f.origin });
        const native = await host.registry.run(
          item.authority,
          request(index, "browser_get_title", target),
          () => host.registry.view(host.config.outputDir, "allow").getPage()
        );
        pages.push(native);
        await native.setContent(markup);
      }
      for (const [kind, action, value] of [
        ["prompt", "accept", "owner-text"],
        ["prompt", "accept", ""],
        ["prompt", "dismiss", null],
        ["confirm", "accept", true],
        ["confirm", "dismiss", false],
        ["alert", "accept", "returned"],
        ["alert", "dismiss", "returned"],
      ] as const) {
        const armed = await control(
          0,
          id(0),
          action,
          kind === "prompt" && value === "owner-text" ? value : undefined
        );
        assert(isRecord(armed) && armed.armed === true && armed.handled === false);
        const status = await trigger(0, id(0), "click", { selector: `#${kind}` }, kind, value);
        assert(
          isRecord(status) &&
            status.handled === true &&
            status.action === action &&
            status.source === "policy"
        );
        observations.push({ name: `${kind}-${action}-${String(value)}`, value: status });
      }
      for (const [operation, params, kind, value] of [
        ["check", { selector: "#check" }, "check", true],
        ["select_option", { selector: "#select", values: ["b"] }, "select", "selected"],
      ] as const) {
        await control(0, id(0), "accept", "selected");
        const status = await trigger(0, id(0), operation, params, kind, value);
        assert(isRecord(status) && status.source === "policy");
        observations.push({ name: operation, value: status });
      }
      await control(0, id(0), "accept", "old");
      assert(isRecord(await control(0, id(0), "dismiss")));
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      await control(0, id(0), "accept", "first-only");
      await trigger(0, id(0), "click", { selector: "#chain" }, "chain", ["first-only", null]);
      await control(0, id(0), "accept", "cancelled");
      await control(0, id(0), "cancel");
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      await control(0, id(0), "accept", "unused");
      const absent = await trigger(0, id(0), "click", { selector: "#none" }, "none", "returned");
      assert(isRecord(absent) && absent.state === "not-observed");
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      observations.push({ name: "replacement-cancel-consumption-no-replay" });

      // Rejected foreign control must neither observe nor cancel a sibling's real arm.
      await control(1, id(1), "accept", "sibling-kept");
      for (const action of ["accept", "dismiss", "status", "cancel"]) {
        const foreign = await call(0, "handle_dialog", id(1), { action });
        assert.equal(foreign.outcome, "known-not-applied");
        assert.equal(foreign.code, "BROWSER_TARGET_DENIED");
        const foreignAttachment = await host.executor.execute(
          identity(0).authority,
          request(1, "browser_handle_dialog", id(1)),
          { action }
        );
        assert.equal(foreignAttachment.outcome, "known-not-applied");
      }
      const foreignTrigger = await call(0, "click", id(1), { selector: "#prompt" });
      assert.equal(foreignTrigger.code, "BROWSER_TARGET_DENIED");
      assert.equal(foreignTrigger.outcome, "known-not-applied");
      await trigger(1, id(1), "click", { selector: "#prompt" }, "prompt", "sibling-kept");
      observations.push({ name: "foreign-read-cancel-consume-isolation" });

      // Pre-abort does not enter/replay the trigger or leave its old arm usable.
      await control(0, id(0), "accept", "pre-aborted");
      const preabort = new AbortController();
      preabort.abort();
      const aborted = await call(0, "click", id(0), { selector: "#prompt" }, preabort.signal);
      assert.equal(aborted.code, "BROWSER_EXECUTION_CANCELLED");
      assert.equal(aborted.outcome, "known-not-applied");
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      const armAbort = new AbortController();
      const armedAbort = await call(
        0,
        "handle_dialog",
        id(0),
        { action: "accept", promptText: "aborted-arm" },
        armAbort.signal
      );
      assert.equal(armedAbort.code, "OK");
      armAbort.abort();
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      observations.push({ name: "preabort-and-arm-abort-withdraw-authority" });

      // PRIMARY refresh keeps the capability/attachment but removes the original arm grant.
      await control(0, id(0), "accept", "removed-grant");
      host.changeGrants(
        0,
        targetFixtureTools.filter((name) => name !== "browser_handle_dialog")
      );
      host.boundary.refreshPrimary(identity(0).authority);
      await ok(0, "click", id(0), { selector: "#prompt" });
      const grantDom = await page(0).evaluate(() => {
        const value: unknown = JSON.parse(document.body.dataset.value ?? "null");
        return value;
      });
      assert(isRecord(grantDom) && grantDom.value === null);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(grantDom) })}`
      );
      host.changeGrants(0, [...targetFixtureTools]);
      host.boundary.refreshPrimary(identity(0).authority);
      const removed = await control(0, id(0), "status");
      assert(isRecord(removed) && removed.source === "default");
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      observations.push({ name: "refreshed-primary-original-grant-removal", value: removed });

      // Recheck BOTH grants again at the actual event, not only callback admission.
      for (const removedGrant of ["browser_handle_dialog", "browser_evaluate"]) {
        await page(0).evaluate(() => {
          delete document.body.dataset.gated;
        });
        await control(0, id(0), "accept", "late-removed");
        const gated = call(0, "evaluate", id(0), {
          expression:
            "async () => { await new Promise(r => { window.releaseDialog=r; document.body.dataset.gated='yes'; }); const value=prompt('late grant'); document.body.dataset.gateResult=JSON.stringify(value); return value; }",
        });
        await page(0).waitForFunction("document.body.dataset.gated==='yes'");
        host.changeGrants(
          0,
          targetFixtureTools.filter((name) => name !== removedGrant)
        );
        host.boundary.refreshPrimary(identity(0).authority);
        await page(0).evaluate("window.releaseDialog()");
        const result = await gated;
        assert.equal(
          result.code,
          removedGrant === "browser_evaluate" ? "BROWSER_OPERATION_DENIED" : "OK"
        );
        assert.equal(await page(0).evaluate(() => document.body.dataset.gateResult), "null");
        host.changeGrants(0, [...targetFixtureTools]);
        host.boundary.refreshPrimary(identity(0).authority);
        const eventStatus = await control(0, id(0), "status");
        assert(isRecord(eventStatus) && eventStatus.source === "default");
        observations.push({ name: `event-time-${removedGrant}-recheck`, value: eventStatus });
      }

      // Native beforeunload must be activated by a real user gesture; accepted navigation has an HTTP oracle.
      await page(0).evaluate(() => {
        window.onbeforeunload = () => "fixture";
      });
      await control(0, id(0), "accept");
      await ok(0, "click", id(0), { selector: "#unload" });
      const unload = await control(0, id(0), "status");
      assert(
        isRecord(unload) &&
          unload.dialogType === "beforeunload" &&
          unload.action === "accept" &&
          unload.source === "policy"
      );
      await f.waitForHit("allowed:/accepted-beforeunload");
      assert(page(0).url().endsWith("/accepted-beforeunload"));
      observations.push({ name: "beforeunload-native-accept", value: unload });
      await page(0).setContent(markup);
      await control(0, id(0), "accept", "reload-old");
      await ok(0, "reload", id(0));
      await page(0).setContent(markup);
      await trigger(0, id(0), "click", { selector: "#prompt" }, "prompt", null);
      observations.push({ name: "reload-revokes" });

      // Detach removes only owned listeners, resets transferred state and revokes old IDs.
      let otherEvents = 0;
      const other = () => {
        otherEvents++;
      };
      page(2).on("dialog", other);
      await control(2, id(2), "accept", "must-not-transfer");
      const retention = await host.registry.retain(
        identity(2).authority,
        request(2, "browser_snapshot", id(2))
      );
      for (const action of ["accept", "status", "cancel"])
        assert.equal(
          (await call(2, "handle_dialog", id(2), { action })).outcome,
          "known-not-applied"
        );
      const transferred = host.registry.transfer(
        retention,
        identity(3).authority,
        identity(3).lease.attachmentId
      );
      const moved = transferred[0];
      assert(moved !== undefined);
      const initial = await control(3, moved, "status");
      assert(isRecord(initial) && initial.state === "idle");
      assert.equal(
        (await call(3, "handle_dialog", id(2), { action: "accept" })).outcome,
        "known-not-applied"
      );
      await ok(3, "click", moved, { selector: "#prompt" });
      const movedDom = await page(2).evaluate(() => {
        const value: unknown = JSON.parse(document.body.dataset.value ?? "null");
        return value;
      });
      assert(isRecord(movedDom) && movedDom.value === null);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(movedDom) })}`
      );
      assert.equal(otherEvents, 1);
      page(2).off("dialog", other);
      assert.equal((await identity(2).lease.retire("complete")).cleanup, "confirmed");
      assert.equal(
        (await call(2, "handle_dialog", id(2), { action: "status" })).outcome,
        "known-not-applied"
      );
      await control(3, moved, "accept", "new-custody");
      await ok(3, "click", moved, { selector: "#prompt" });
      const newDom = await page(2).evaluate(() => {
        const value: unknown = JSON.parse(document.body.dataset.value ?? "null");
        return value;
      });
      assert(isRecord(newDom) && newDom.value === "new-custody");
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(newDom) })}`
      );
      observations.push({ name: "retain-transfer-retired-listener-isolation" });

      // Held real ack is part of registry actual work and duplicate admission, even through retirement.
      const fault = instrument(page(0), "accept", true);
      const controlRequest = request(0, "browser_click", id(0));
      let settled = false;
      await control(0, id(0), "accept", "effect-before-failure");
      const work = host.executor
        .execute(identity(0).authority, controlRequest, { selector: "#prompt" })
        .then((value) => {
          settled = true;
          return value;
        });
      try {
        await fixtureWithin(fault.entered, "actual accept acknowledgment");
        const faultDom = await page(0).evaluate(() => {
          const value: unknown = JSON.parse(document.body.dataset.value ?? "null");
          return value;
        });
        assert(isRecord(faultDom) && faultDom.value === "effect-before-failure");
        await f.waitForHit(
          `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(faultDom) })}`
        );
        assert.equal(settled, false);
        assert.equal(
          (
            await host.executor.execute(identity(0).authority, controlRequest, {
              selector: "#prompt",
            })
          ).code,
          "BROWSER_EXECUTION_DUPLICATE"
        );
        assert.equal((await identity(0).lease.retire("cancel")).cleanup, "unresolved");
        assert.equal(settled, false);
        await control(1, id(1), "accept", "ack-sibling");
        await trigger(1, id(1), "click", { selector: "#prompt" }, "prompt", "ack-sibling");
      } finally {
        fault.release();
      }
      const failed = await work;
      fault.restore();
      assert.notEqual(failed.code, "OK");
      assert.equal(failed.outcome, "ambiguous");
      assert.equal((await identity(0).lease.retire("complete")).cleanup, "confirmed");
      observations.push({ name: "actual-ack-failure-retirement-no-replay", value: failed });

      // Out-of-callback dismissal also remains owned work through retirement.
      const dismiss = instrument(page(1), "dismiss", true);
      try {
        assert.equal(await page(1).evaluate(() => prompt("default cleanup")), null);
        await fixtureWithin(dismiss.entered, "actual default dismiss acknowledgment");
        assert.equal((await identity(1).lease.retire("complete")).cleanup, "unresolved");
      } finally {
        dismiss.release();
      }
      // First cleanup already owns the failure reference. Retry explicitly reconciles exact custody.
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal((await identity(1).lease.retire("complete")).cleanup, "confirmed");
      dismiss.restore();
      observations.push({ name: "default-dismiss-cleanup-failure-reconciled" });
      const hits = f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?"));
      assert.equal(
        hits.length,
        receiptCount + 4,
        "Whole-ledger replay oracle, including four raw fault/custody effects"
      );
      assert.equal(new Set(hits).size, hits.length, "Duplicate receipt");
      for (const hit of hits) {
        const entry = new URLSearchParams(hit.slice(hit.indexOf("?") + 1)).get("entry");
        assert(entry !== null);
        const receipt: unknown = JSON.parse(entry);
        receipts.push(receipt);
      }
    } finally {
      await host.dispose();
    }
  });
  return {
    observations,
    receipts,
    checkedReceipts: receiptCount,
    violations: [],
    modelCalls: 0,
    cleanup: "confirmed",
  };
}

/** Fresh native Pi SDK PRIMARY → real host IPC → original callback → installed Chromium. */
export async function runPrimaryDialogProbe() {
  const observations: Array<{ name: string; status: string }> = [];
  let checkedReceipts = 0;
  const receipts: unknown[] = [];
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
        BROWSER_HEADLESS: config.config.headless,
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
    management.provision("dialogs", config, config.catalogCwd);
    const sdk = spawnPrimarySdk(config.catalogCwd, config.stateRoot),
      sibling = spawnPrimarySdk(config.catalogCwd, config.stateRoot);
    let started = false;
    const execute = async (who: typeof sdk, name: string, params: unknown = {}) =>
      content(await who.call({ command: "execute", operation: `browser_${name}`, params }));
    const arm = (who: typeof sdk, action: string, promptText?: string) =>
      execute(who, "handle_dialog", {
        action,
        ...(promptText === undefined ? {} : { promptText }),
      });
    async function setup(who: typeof sdk) {
      await who.call({ command: "bind", binding: "dialogs" });
      await execute(who, "navigate", { url: f.origin });
      await execute(who, "load_tools", { groups: ["interact", "diagnose"] });
      await execute(who, "evaluate", { expression: install });
    }
    async function trigger(
      who: typeof sdk,
      kind: string,
      action: string,
      value: unknown,
      operation = "click",
      params: unknown = { selector: `#${kind}` }
    ) {
      const before = f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?")).length;
      await execute(who, operation, params);
      const status = await arm(who, "status");
      assert(status.includes(`Completed ${action} (policy)`), status);
      const dom: unknown = JSON.parse(
        await execute(who, "evaluate", { expression: "JSON.parse(document.body.dataset.value)" })
      );
      assert(isRecord(dom));
      assert.equal(dom.kind, kind);
      assert.deepEqual(dom.value, value);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(dom) })}`
      );
      assert.equal(
        f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?")).length,
        before + 1
      );
      checkedReceipts++;
      observations.push({ name: `${kind}-${action}`, status });
    }
    try {
      await sdk.ready;
      await sdk.call({ command: "start", binding: "dialogs" });
      started = true;
      await setup(sdk);
      await sibling.ready;
      await setup(sibling);
      for (const [kind, action, value] of [
        ["prompt", "accept", "primary-text"],
        ["prompt", "dismiss", null],
        ["confirm", "accept", true],
        ["confirm", "dismiss", false],
        ["alert", "accept", "returned"],
        ["alert", "dismiss", "returned"],
      ] as const) {
        assert(
          (
            await arm(
              sdk,
              action,
              kind === "prompt" && action === "accept" ? "primary-text" : undefined
            )
          ).startsWith("Armed")
        );
        await trigger(sdk, kind, action, value);
      }
      await arm(sdk, "accept");
      await trigger(sdk, "check", "accept", true, "check", { selector: "#check" });
      await arm(sdk, "accept", "selected");
      await trigger(sdk, "select", "accept", "selected", "select_option", {
        selector: "#select",
        values: ["b"],
      });
      // Real SDK grant refresh on the next trigger removes deferred original authority.
      await arm(sdk, "accept", "must-not-survive-refresh");
      const active = await sdk.call({ command: "active" });
      assert(isRecord(active) && Array.isArray(active.active));
      const tools = requireArray(active.active);
      assert(tools.every((name): name is string => typeof name === "string"));
      await sdk.call({
        command: "select",
        tools: tools.filter((name) => name !== "browser_handle_dialog"),
      });
      await execute(sdk, "click", { selector: "#prompt" });
      const removed: unknown = JSON.parse(
        await execute(sdk, "evaluate", { expression: "JSON.parse(document.body.dataset.value)" })
      );
      assert(isRecord(removed) && removed.value === null);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(removed) })}`
      );
      await sdk.call({ command: "select", tools });
      assert((await arm(sdk, "status")).includes("(default)"));
      observations.push({
        name: "native-primary-grant-removal",
        status: "Actual DOM null, default dismissal",
      });
      await execute(sdk, "evaluate", {
        expression: "() => { window.onbeforeunload=()=> 'fixture'; }",
      });
      await arm(sdk, "accept");
      await execute(sdk, "click", { selector: "#unload" });
      const unload = await arm(sdk, "status");
      assert(unload.includes("Completed accept (policy): beforeunload"), unload);
      await f.waitForHit("allowed:/accepted-beforeunload");
      assert((await execute(sdk, "get_current_url")).includes("/accepted-beforeunload"));
      observations.push({ name: "native-beforeunload-accept", status: unload });
      await execute(sdk, "evaluate", { expression: install });
      await arm(sdk, "accept", "old-runtime");
      await arm(sibling, "accept", "sibling-runtime");
      await sdk.call({ command: "reload" });
      await setup(sdk);
      await execute(sdk, "click", { selector: "#prompt" });
      assert((await arm(sdk, "status")).includes("(default)"));
      const reloadDom: unknown = JSON.parse(
        await execute(sdk, "evaluate", { expression: "JSON.parse(document.body.dataset.value)" })
      );
      assert(isRecord(reloadDom) && reloadDom.value === null);
      await f.waitForHit(
        `allowed:/dialog-receipt?${new URLSearchParams({ entry: JSON.stringify(reloadDom) })}`
      );
      await trigger(sibling, "prompt", "accept", "sibling-runtime");
      await arm(sdk, "accept", "closed-caller");
      assert.deepEqual(await sdk.call({ command: "shutdown" }), { shutdown: true, modelCalls: 0 });
      await arm(sibling, "accept", "after-sibling-close");
      await trigger(sibling, "prompt", "accept", "after-sibling-close");
      assert.deepEqual(await sibling.call({ command: "shutdown" }), {
        shutdown: true,
        modelCalls: 0,
      });
      observations.push({
        name: "native-reload-close-sibling-isolation",
        status: "Both SDK providers report zero calls",
      });
      const hits = f.hits.filter((hit) => hit.startsWith("allowed:/dialog-receipt?"));
      assert.equal(
        hits.length,
        checkedReceipts + 2,
        "Whole-ledger replay oracle, including grant removal and reload effects"
      );
      assert.equal(new Set(hits).size, hits.length, "Duplicate receipt");
      for (const hit of hits) {
        const entry = new URLSearchParams(hit.slice(hit.indexOf("?") + 1)).get("entry");
        assert(entry !== null);
        const receipt: unknown = JSON.parse(entry);
        receipts.push(receipt);
      }
    } finally {
      await sdk.dispose();
      await sibling.dispose();
      if (started) {
        await management.reconcile("dialogs");
        await management.stop("dialogs");
      }
    }
  });
  return {
    observations,
    receipts,
    checkedReceipts,
    violations: [],
    modelCalls: 0,
    cleanup: "confirmed",
  };
}
