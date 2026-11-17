import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
/**
 * Browser Extension — Integration Tests
 *
 * Raw Playwright browser regressions (not registered extension/owner tests).
 * Only owned loopback pages and synthetic setContent documents are used.
 */

import { describe, expect } from "vitest";
import { readFile, stat } from "node:fs/promises";
import { localBrowserTest as it } from "../helpers/local-browser-fixture.js";

import type { SnapshotNode } from "../../types.js";
import { snapshotPage } from "../../page-operations.js";

const browserTestsEnabled = isBrowserTestEnabled(process.env);
const browserDescribe = browserTestsEnabled ? describe : describe.skip;

// ============================================================================
// Navigation
// ============================================================================

browserDescribe("Navigation", () => {
  it("should navigate to a URL and return title", async ({ page, fixture }) => {
    const resp = await page.goto(fixture.url("/first"), {
      waitUntil: "domcontentloaded",
    });
    expect(resp?.status()).toBe(200);
    const title = await page.title();
    expect(title).toBe("Fixture Home");
    expect(await page.locator("h1").textContent()).toBe("Fixture Home");
  });

  it("should navigate back and forward", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    await page.goto(fixture.url("/second"), {
      waitUntil: "domcontentloaded",
    });
    expect(page.url()).toBe(fixture.url("/second"));
    expect(await page.title()).toBe("Fixture Details");

    await page.goBack({ waitUntil: "domcontentloaded" });
    expect(page.url()).toBe(fixture.url("/first"));
    expect(await page.title()).toBe("Fixture Home");

    await page.goForward({ waitUntil: "domcontentloaded" });
    expect(page.url()).toBe(fixture.url("/second"));
    expect(await page.title()).toBe("Fixture Details");
  });

  it("should reload the page", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    const before = fixture.requests.filter((path) => path === "/first").length;
    await page.locator("h1").evaluate((heading) => {
      heading.textContent = "transient";
    });
    const response = await page.reload({ waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    expect(fixture.requests.filter((path) => path === "/first")).toHaveLength(before + 1);
    expect(await page.locator("h1").textContent()).toBe("Fixture Home");
    expect(page.url()).toBe(fixture.url("/first"));
    expect(await page.title()).toBe("Fixture Home");
  });
});

// ============================================================================
// Snapshot (native accessibility tree)
// ============================================================================

browserDescribe("Snapshot", () => {
  it("captures native semantic structure through the production snapshot entry", async ({
    page,
    fixture,
  }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    const snapshot = await snapshotPage(page);
    expect(snapshot.error).toBeUndefined();
    const tree = snapshot.tree;
    if (tree === null) throw new Error("snapshot tree was not created");
    expect(tree.role).toBe("RootWebArea");
    expect(findNodesByRole(tree, "heading")).toEqual([
      expect.objectContaining({ role: "heading", name: "Fixture Home", level: 1 }),
    ]);
    expect(findNodesByRole(tree, "link")).toEqual([
      expect.objectContaining({ role: "link", name: "Next fixture" }),
    ]);
    expect(findNodesByRole(tree, "StaticText")).toContainEqual(
      expect.objectContaining({ name: "Deterministic browser regression." })
    );
  });
});

// ============================================================================
// Screenshot
// ============================================================================

browserDescribe("Screenshot", () => {
  it("should capture a screenshot and save to file", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    await page.screenshot({ path: fixture.screenshotPath, fullPage: true });
    expect((await stat(fixture.screenshotPath)).size).toBeGreaterThan(100);
    expect((await readFile(fixture.screenshotPath)).subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );
  });
});

// ============================================================================
// Click
// ============================================================================

browserDescribe("Click", () => {
  it("should click an element by selector", async ({ page }) => {
    // Inject a test page
    await page.goto("about:blank");
    await page.setContent(
      '<html><body><button id="test-btn" onclick="document.body.dataset.clicked = &quot;yes&quot;">Click Me</button></body></html>'
    );

    await page.locator("#test-btn").click();
    expect(await page.locator("body").getAttribute("data-clicked")).toBe("yes");
  });

  it("should double-click an element", async ({ page }) => {
    await page.setContent(
      '<html><body><button id="dbl-btn" ondblclick="document.body.dataset.dblClicked = &quot;yes&quot;">DblClick</button></body></html>'
    );

    await page.locator("#dbl-btn").dblclick();
    expect(await page.locator("body").getAttribute("data-dbl-clicked")).toBe("yes");
  });

  it("should hover over an element", async ({ page }) => {
    await page.setContent(
      '<html><body><div id="hover-target" onmouseenter="document.body.dataset.hovered = &quot;yes&quot;" style="width:100px;height:100px;">Hover</div></body></html>'
    );

    await page.locator("#hover-target").hover();
    expect(await page.locator("body").getAttribute("data-hovered")).toBe("yes");
  });
});

// ============================================================================
// Evaluate
// ============================================================================

browserDescribe("Evaluate", () => {
  it("should evaluate JS and return result", async ({ page }) => {
    await page.setContent('<html><body><div id="data" data-value="42">Hello</div></body></html>');

    const result = await page.evaluate(() => {
      const el = document.querySelector("#data");
      if (el === null) throw new Error("#data fixture element was not found");
      return { text: el.textContent, value: el.getAttribute("data-value") };
    });

    expect(result.text).toBe("Hello");
    expect(result.value).toBe("42");
  });

  it("should evaluate with element selector", async ({ page }) => {
    await page.setContent('<html><body><ul><li id="a">A</li><li id="b">B</li></ul></body></html>');

    const items = await page
      .locator("li")
      .evaluateAll((elements) => elements.map((el) => el.textContent));

    expect(items).toEqual(["A", "B"]);
  });
});

// ============================================================================
// Form Input
// ============================================================================

browserDescribe("Form Input", () => {
  it("should type text into an input", async ({ page }) => {
    await page.setContent(`<html><body><input id="name" type="text" value="Hello ">
      <script>
        document.getElementById('name').addEventListener('keydown', (event) => {
          document.body.dataset.keys = (document.body.dataset.keys || '') + event.key;
        });
      </script></body></html>`);

    const input = page.locator("#name");
    await input.focus();
    await input.press("End");
    await page.locator("body").evaluate((body) => {
      body.removeAttribute("data-keys");
    });
    await input.pressSequentially("Penny");
    expect(await input.inputValue()).toBe("Hello Penny");
    // fill() would replace the prefix and would not deliver these per-key events.
    expect(await page.locator("body").getAttribute("data-keys")).toBe("Penny");
  });

  it("should fill an input (replace content)", async ({ page }) => {
    await page.setContent('<html><body><input id="name" type="text" value="old"></body></html>');

    await page.locator("#name").fill("new value");
    const value = await page.locator("#name").inputValue();
    expect(value).toBe("new value");
  });

  it("should select an option from a dropdown", async ({ page }) => {
    await page.setContent(
      '<html><body><select id="cars"><option value="v">Volvo</option><option value="s">Saab</option></select></body></html>'
    );

    await page.locator("#cars").selectOption("s");
    const value = await page.locator("#cars").inputValue();
    expect(value).toBe("s");
  });

  it("should check and uncheck checkboxes", async ({ page }) => {
    await page.setContent('<html><body><input id="cb" type="checkbox"></body></html>');

    await page.locator("#cb").check();
    expect(await page.locator("#cb").isChecked()).toBe(true);

    await page.locator("#cb").uncheck();
    expect(await page.locator("#cb").isChecked()).toBe(false);
  });

  it("should fill multiple form fields at once", async ({ page }) => {
    await page.setContent(
      '<html><body><form><input id="a"><input id="b"><input id="c"></form></body></html>'
    );

    await page.locator("#a").fill("alpha");
    await page.locator("#b").fill("beta");
    await page.locator("#c").fill("gamma");

    expect(await page.locator("#a").inputValue()).toBe("alpha");
    expect(await page.locator("#b").inputValue()).toBe("beta");
    expect(await page.locator("#c").inputValue()).toBe("gamma");
  });
});

// ============================================================================
// Keyboard
// ============================================================================

browserDescribe("Keyboard", () => {
  it("should press keys", async ({ page }) => {
    await page.setContent('<html><body><input id="key-input"></body></html>');

    await page.locator("#key-input").focus();
    await page.keyboard.press("KeyA");
    const value = await page.locator("#key-input").inputValue();
    expect(value).toBe("a");
  });

  it("should press special keys", async ({ page }) => {
    await page.setContent('<html><body><input id="k1"><input id="k2"></body></html>');

    await page.locator("#k1").focus();
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.id);
    expect(focused).toBe("k2");
  });
});

// ============================================================================
// Tabs
// ============================================================================

browserDescribe("Tabs", () => {
  it("should open new tabs and switch between them", async ({ page, fixture }) => {
    const ctx = fixture.context;
    const page1 = page;
    await page1.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    const page2 = await ctx.newPage();
    await page2.goto(fixture.url("/second"), { waitUntil: "domcontentloaded" });

    await page1.bringToFront();
    expect(await page1.title()).toBe("Fixture Home");
    await page2.bringToFront();
    expect(await page2.title()).toBe("Fixture Details");
    expect(page1.url()).toBe(fixture.url("/first"));
    expect(page2.url()).toBe(fixture.url("/second"));
    expect(ctx.pages()).toEqual([page1, page2]);
    await page2.close();
    expect(page2.isClosed()).toBe(true);
    expect(ctx.pages()).toEqual([page1]);
  });
});

// ============================================================================
// Storage
// ============================================================================

browserDescribe("Storage", () => {
  it("should read and write localStorage", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });

    await page.evaluate(() => localStorage.setItem("test", "value123"));
    await page.reload({ waitUntil: "domcontentloaded" });
    const val = await page.evaluate(() => localStorage.getItem("test"));
    expect(val).toBe("value123");

    await page.evaluate(() => localStorage.removeItem("test"));
    const gone = await page.evaluate(() => localStorage.getItem("test"));
    expect(gone).toBeNull();
  });

  it("should manage cookies", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });

    await page
      .context()
      .addCookies([{ name: "session", value: "synthetic-session", url: fixture.origin }]);

    const cookies = await page.context().cookies(fixture.origin);
    const sessionCookie = cookies.find((c) => c.name === "session");
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie?.value).toBe("synthetic-session");
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => document.cookie)).toBe("session=synthetic-session");
    await page.context().clearCookies();
    expect(await page.context().cookies(fixture.origin)).toEqual([]);
  });
});

// ============================================================================
// Wait
// ============================================================================

browserDescribe("Wait", () => {
  it("should wait for text to appear", async ({ page }) => {
    await page.setContent(
      '<html><body><div id="target"></div><script>setTimeout(() => { document.getElementById("target").textContent = "ready"; }, 300)</script></body></html>'
    );

    await page.waitForFunction(
      () => {
        const el = document.getElementById("target");
        return el && el.textContent === "ready";
      },
      undefined,
      { timeout: 5000 }
    );

    const text = await page.locator("#target").textContent();
    expect(text).toBe("ready");
  });

  it("should wait for timeout", async ({ page }) => {
    const start = Date.now();
    await page.waitForTimeout(300);
    expect(Date.now() - start).toBeGreaterThanOrEqual(290);
  });
});

// ============================================================================
// Route / Network
// ============================================================================

browserDescribe("Routes", () => {
  it("should route and abort requests", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    const blockedUrl = fixture.url("/blocked");
    let intercepted = 0;
    const failures: string[] = [];
    page.on("requestfailed", (request) => failures.push(request.url()));
    await page.route(blockedUrl, async (route) => {
      intercepted++;
      await route.abort("blockedbyclient");
    });
    const results = await page.evaluate(async () => {
      const allowed = await fetch("/allowed");
      let blocked = false;
      try {
        await fetch("/blocked");
      } catch {
        blocked = true;
      }
      return { status: allowed.status, body: await allowed.text(), blocked };
    });
    expect(results).toEqual({
      status: 200,
      body: "allowed response",
      blocked: true,
    });
    expect(intercepted).toBe(1);
    expect(failures).toEqual([blockedUrl]);
    expect(fixture.requests.filter((path) => path === "/allowed")).toHaveLength(1);
    expect(fixture.requests).not.toContain("/blocked");
  });
});

// ============================================================================
// Helper
// ============================================================================

function findNodesByRole(node: SnapshotNode, role: string): SnapshotNode[] {
  const results: SnapshotNode[] = [];
  if (node.role === role) results.push(node);
  if (node.children) {
    for (const child of node.children) {
      results.push(...findNodesByRole(child, role));
    }
  }
  return results;
}
