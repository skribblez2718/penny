import { describe, expect, it } from "vitest";
import { PageDialogs } from "../../page-dialogs.js";

// Page/SDK behavior is exercised separately in the mapped native Chromium cohort.
// These tests cover the callback seam without substituting a Page or host.
describe("dialog callback lifetime seam", () => {
  it("returns the actual callback value, including undefined, without a future-event timer", async () => {
    const dialogs = new PageDialogs();
    expect(await dialogs.run(undefined, "browser_click", undefined, async () => 42)).toBe(42);
    expect(
      await dialogs.run(undefined, "browser_click", undefined, async () => undefined)
    ).toBeUndefined();
    await dialogs.dispose();
  });

  it("retains the exact action failure and does not replay", async () => {
    const dialogs = new PageDialogs();
    const failure = new Error("original action error");
    let entries = 0;
    await expect(
      dialogs.run(undefined, "browser_click", undefined, async () => {
        entries++;
        throw failure;
      })
    ).rejects.toBe(failure);
    expect(entries).toBe(1);
    await dialogs.dispose();
  });

  it("pre-abort does not enter a callback", async () => {
    const dialogs = new PageDialogs();
    const abort = new AbortController();
    abort.abort();
    let entries = 0;
    await expect(
      dialogs.run(undefined, "browser_click", abort.signal, async () => {
        entries++;
      })
    ).rejects.toThrow("cancelled");
    expect(entries).toBe(0);
    await dialogs.dispose();
  });

  it("retirement fences new calls but does not race-return live callback work", async () => {
    const dialogs = new PageDialogs();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let settled = false;
    const work = dialogs
      .run(undefined, "browser_click", undefined, async () => {
        await gate;
        return 7;
      })
      .then((value) => {
        settled = true;
        return value;
      });
    dialogs.retire();
    await expect(dialogs.run(undefined, "browser_click", undefined, async () => 0)).rejects.toThrow(
      "retired"
    );
    expect(settled).toBe(false);
    release();
    expect(await work).toBe(7);
    await dialogs.dispose();
    await dialogs.dispose();
  });
});
