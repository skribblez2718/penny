import { describe, expect, it } from "vitest";
import { browserLocalExitTestsEnabled, browserTestsEnabled } from "../../test-gates.js";

const cohorts = [
  {
    gate: browserTestsEnabled,
    old: "PENNY_PLAYWRIGHT_BROWSER_TESTS",
    current: "PENNY_BROWSER_TESTS",
    other: "PENNY_BROWSER_LOCAL_EXIT_TESTS",
  },
  {
    gate: browserLocalExitTestsEnabled,
    old: "PENNY_PLAYWRIGHT_LOCAL_EXIT_TESTS",
    current: "PENNY_BROWSER_LOCAL_EXIT_TESTS",
    other: "PENNY_BROWSER_TESTS",
  },
];
describe("independent Browser test entry gates", () => {
  for (const cohort of cohorts) {
    for (const value of [undefined, "", "0", "true", "01", "1"]) {
      it(`${cohort.current} routes only exact 1 with ${String(value)}`, () => {
        const env = value === undefined ? {} : { [cohort.current]: value };
        expect(cohort.gate(env)).toBe(value === "1");
        expect(cohort.gate({ ...env, [cohort.other]: "1" })).toBe(value === "1");
      });
    }
    for (const value of ["", "0", "1", "SYNTHETIC_SECRET"]) {
      for (const current of [undefined, "0", "1"]) {
        it(`${cohort.old} presence refuses independently of either gate value`, () => {
          const env = { [cohort.old]: value, [cohort.current]: current };
          expect(() => cohort.gate(env)).toThrow(`${cohort.old} -> ${cohort.current}`);
          try {
            cohort.gate(env);
          } catch (error) {
            if (!(error instanceof Error)) throw error;
            expect(error.message).not.toContain("SYNTHETIC_SECRET");
          }
        });
      }
    }
  }
  it("does not confuse upstream keys or the other cohort's legacy key with its own entry gate", () => {
    expect(
      browserTestsEnabled({
        PLAYWRIGHT_BROWSERS_PATH: "/synthetic/cache",
        PENNY_PLAYWRIGHT_LOCAL_EXIT_TESTS: "",
        PENNY_BROWSER_TESTS: "1",
      })
    ).toBe(true);
    expect(
      browserLocalExitTestsEnabled({
        PENNY_PLAYWRIGHT_BROWSER_TESTS: "",
        PENNY_BROWSER_LOCAL_EXIT_TESTS: "1",
      })
    ).toBe(true);
    // Browser initialization still rejects both legacy gates through the separate 21-key guard.
  });
});
