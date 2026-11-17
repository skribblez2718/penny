import { browserTestsEnabled as isBrowserTestEnabled } from "../../test-gates.js";
/**
 * Browser Extension — E2E Tests
 *
 * Raw Playwright multi-step workflows on owned loopback fixtures.
 * These do not qualify the registered extension or persistent owner lifecycle.
 */

import { describe, expect } from "vitest";
import { readFile, stat } from "node:fs/promises";
import { localBrowserTest as it } from "../helpers/local-browser-fixture.js";

import type { SnapshotNode } from "../../types.js";

// Requires a provisioned Chromium binary, but no external site or real profile.
// The opt-in authorizes only these disposable, owned local browser fixtures.
const browserDescribe = isBrowserTestEnabled(process.env) ? describe : describe.skip;

// ============================================================================
// Vulnerability Scanning Simulation
// ============================================================================

browserDescribe("E2E: Vulnerability Scanning Workflow", () => {
  it("should execute a full multi-step investigation workflow", async ({ page, fixture }) => {
    const consoleMessages: { type: string; text: string }[] = [];
    page.on("console", (message) => {
      consoleMessages.push({ type: message.type(), text: message.text() });
    });
    // A controlled HTTP origin enables storage without contacting a public site.
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });

    // Step 1: Known synthetic application data only, never real credentials.
    await page.setContent(`
      <html>
      <head>
        <script>
          // Simulate some client-side code that might have issues
          window.__appData = { token: "synthetic-exposed-token", user: "admin" };
          console.log("App initialized");
          console.warn("Using insecure localStorage for tokens");
        </script>
      </head>
      <body>
        <h1>Test Application</h1>
        <div id="user-info">Loading...</div>
        <button id="login-btn">Login</button>
        <form id="search-form">
          <input id="search-input" placeholder="Search...">
          <button type="submit">Search</button>
        </form>
        <output id="search-result"></output>
        <script>
          document.getElementById('search-form').addEventListener('submit', (event) => {
            event.preventDefault();
            document.getElementById('search-result').textContent =
              document.getElementById('search-input').value;
          });
          document.getElementById('user-info').textContent = 'Welcome, admin';
          document.getElementById('login-btn').addEventListener('click', () => {
            alert('Login clicked!');
          });
        </script>
      </body>
      </html>
    `);

    // Step 2: Snapshot — understand page structure
    const snapshot = await page.evaluate(() => {
      function getRole(el: Element): string {
        const ariaRole = el.getAttribute("role");
        if (ariaRole) return ariaRole;
        const tag = el.tagName.toLowerCase();
        const roleMap: Record<string, string> = {
          h1: "heading",
          div: "group",
          button: "button",
          form: "form",
          input: "textbox",
        };
        return roleMap[tag] || tag;
      }
      function getName(el: Element): string {
        let text = "";
        for (const child of el.childNodes) {
          if (child.nodeType === 3) text += child.textContent || "";
        }
        return text.trim().slice(0, 100);
      }
      function buildTree(el: Element, d: number): SnapshotNode | null {
        if (d > 5 || ["SCRIPT", "STYLE"].includes(el.tagName)) return null;
        const node: SnapshotNode = { role: getRole(el), name: getName(el) };
        const children: SnapshotNode[] = [];
        for (const child of el.children) {
          const c = buildTree(child, d + 1);
          if (c) children.push(c);
        }
        if (children.length) node.children = children;
        return node;
      }
      return buildTree(document.body, 0);
    });

    expect(snapshot).toBeTruthy();
    if (snapshot === null) throw new Error("snapshot tree was not created");
    expect(snapshot.role).toBe("body");

    // Verify we can find the login button
    const buttons = findNodes(snapshot, "button");
    expect(buttons.map((button) => button.name)).toEqual(["Login", "Search"]);
    expect(findNodes(snapshot, "heading")).toEqual([{ role: "heading", name: "Test Application" }]);

    // Step 3: Check for exposed data in JS globals
    const exposedData = await page.evaluate<unknown>("window.__appData");
    expect(exposedData).toEqual({
      token: "synthetic-exposed-token",
      user: "admin",
    });

    // Step 4: Observe actual console events, attached before the scripts ran.
    expect(consoleMessages).toContainEqual({
      type: "log",
      text: "App initialized",
    });
    expect(consoleMessages).toContainEqual({
      type: "warning",
      text: "Using insecure localStorage for tokens",
    });

    // Step 5: Inspect DOM for sensitive data
    const userInfo = await page.locator("#user-info").textContent();
    expect(userInfo).toContain("admin");

    // Step 6: Interact with the form
    await page.locator("#search-input").fill("test query");
    const inputValue = await page.locator("#search-input").inputValue();
    expect(inputValue).toBe("test query");
    await page.locator('#search-form button[type="submit"]').click();
    expect(await page.locator("#search-result").textContent()).toBe("test query");

    // Step 7: Take screenshot for evidence
    await page.screenshot({ path: fixture.screenshotPath, fullPage: true });
    expect((await stat(fixture.screenshotPath)).size).toBeGreaterThan(100);
    expect((await readFile(fixture.screenshotPath)).subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );

    // Step 8: Check localStorage for insecure data
    await page.evaluate(() => localStorage.setItem("auth_token", "synthetic-storage-token"));
    const storageToken = await page.evaluate(() => localStorage.getItem("auth_token"));
    expect(storageToken).toBe("synthetic-storage-token");
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => localStorage.getItem("auth_token"))).toBe(
      "synthetic-storage-token"
    );
  });
});

// ============================================================================
// Multi-tab Workflow
// ============================================================================

browserDescribe("E2E: Multi-tab Workflow", () => {
  it("should open multiple tabs and maintain state", async ({ page: page1, fixture }) => {
    const { context } = fixture;
    await page1.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    expect(await page1.title()).toBe("Fixture Home");

    const page2 = await context.newPage();
    await page2.goto(fixture.url("/second"), { waitUntil: "domcontentloaded" });
    expect(await page2.title()).toBe("Fixture Details");

    // Independent documents, with intentionally shared same-origin context state.
    await page1.locator("h1").evaluate((heading) => {
      heading.textContent = "Tab one";
    });
    expect(await page2.locator("h1").textContent()).toBe("Fixture Details");
    expect(page1.url()).toBe(fixture.url("/first"));
    expect(page2.url()).toBe(fixture.url("/second"));
    await page1.evaluate(() => localStorage.setItem("shared", "synthetic-cross-tab"));
    expect(await page2.evaluate(() => localStorage.getItem("shared"))).toBe("synthetic-cross-tab");

    await context.addCookies([
      { name: "shared", value: "synthetic-cross-tab", url: fixture.origin },
    ]);
    expect(await context.cookies(fixture.origin)).toEqual([
      expect.objectContaining({ name: "shared", value: "synthetic-cross-tab" }),
    ]);
    expect(await page1.evaluate(() => document.cookie)).toBe("shared=synthetic-cross-tab");
    expect(await page2.evaluate(() => document.cookie)).toBe("shared=synthetic-cross-tab");

    await page2.close();
    expect(page2.isClosed()).toBe(true);
    expect(context.pages()).toEqual([page1]);
    expect(await page1.locator("h1").textContent()).toBe("Tab one");
  });
});

// ============================================================================
// Error Recovery
// ============================================================================

browserDescribe("E2E: Error Recovery", () => {
  it("should handle navigation errors gracefully", async ({ page, fixture }) => {
    // The owned server closes this connection without an HTTP response. No DNS
    // lookup, unowned port race or public nonexistent domain is needed.
    const errorDocument = page.waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame(),
    });
    await Promise.all([
      errorDocument,
      expect(page.goto(fixture.url("/navigation-error"))).rejects.toThrow(/net::ERR_/),
    ]);
    // Chromium commits an internal error document after the navigation rejects.
    // Wait for that event/load, not a sleep or a retry that masks the failure.
    await page.waitForLoadState("domcontentloaded");
    expect(fixture.requests).toContain("/navigation-error");
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    expect(await page.locator("h1").textContent()).toBe("Fixture Home");
  });

  it("should handle missing element errors", async ({ page, fixture }) => {
    await page.goto(fixture.url("/first"), { waitUntil: "domcontentloaded" });
    await expect(page.locator("#nonexistent-element").click({ timeout: 500 })).rejects.toThrow(
      /Timeout .* exceeded/
    );
    expect(await page.locator("h1").textContent()).toBe("Fixture Home");
    await page.getByRole("link", { name: "Next fixture" }).click();
    expect(page.url()).toBe(fixture.url("/second"));
    expect(await page.locator("h1").textContent()).toBe("Fixture Details");
  });
});

// ============================================================================
// Helper
// ============================================================================

function findNodes(node: SnapshotNode, role: string): SnapshotNode[] {
  const results: SnapshotNode[] = [];
  if (node.role === role) results.push(node);
  if (node.children) {
    for (const child of node.children) {
      results.push(...findNodes(child, role));
    }
  }
  return results;
}
