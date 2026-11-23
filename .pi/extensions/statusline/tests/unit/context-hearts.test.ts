import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, styleText, visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { renderContextStatus } from "../../context-hearts.js";

const theme: Pick<Theme, "fg" | "style"> = {
  fg: (_role, text) => text,
  style: (text, { fg, bg, bold }) => {
    if (typeof fg === "string" || typeof bg === "string") {
      throw new Error("Expected concrete colors");
    }
    return styleText(text, { fg, bg, bold }, "truecolor");
  },
};

function render(tokens: number | null, width = 80, contextWindow = 200_000): string {
  return renderContextStatus(width, theme, { tokens, contextWindow, effort: "off" });
}

const TEXT_HEART = "❤\uFE0E";
const EMOJI_HEART = "❤\uFE0F";

function expectedMeter(remainingHearts: number, large = false): string {
  const full = large ? EMOJI_HEART : TEXT_HEART;
  const empty = large ? "· " : "·";
  return Array.from({ length: 20 }, (_, i) => (i < remainingHearts ? full : empty)).join(" ");
}

function readMeter(line: string): string {
  const meter = /Context: (.+) \d+%/u.exec(stripTerminalSequences(line))?.[1];
  if (!meter) throw new Error("Expected a meter on the Context line");
  return meter;
}

describe("context hearts", () => {
  it("shows twenty larger emoji hearts inline when there is room", () => {
    const line = render(0, 110);
    expect(readMeter(line)).toBe(expectedMeter(20, true));
    expect(line).not.toContain("\x1b[48;");
    expect(line).not.toMatch(/[\n\r♡]/u);
    expect(visibleWidth(EMOJI_HEART)).toBe(2);
    expect(visibleWidth(readMeter(line))).toBe(59);
    expect(visibleWidth(line)).toBe(110);
    expect(line).toMatch(/✨ Effort: off$/u);
  });

  it("uses bold, spaced text hearts when the larger ones don't fit", () => {
    const line = render(0);
    expect(
      line.startsWith(
        `Context: \x1b[38;2;207;48;72m\x1b[1m${expectedMeter(20)}\x1b[22m\x1b[39m 0% (0K/200K)`
      )
    ).toBe(true);
    expect(visibleWidth(readMeter(line))).toBe(39);
    expect(visibleWidth(line)).toBe(80);
    expect(line).toMatch(/✨ Effort: off$/u);
  });

  it("keeps large slots the same width when hearts become dots", () => {
    const full = readMeter(render(0, 110));
    const half = readMeter(render(100_000, 110));
    const empty = readMeter(render(200_000, 110));
    expect(half).toBe(expectedMeter(10, true));
    expect(empty).toBe(expectedMeter(0, true));
    expect([full, half, empty].map(visibleWidth)).toEqual([59, 59, 59]);
  });

  it("drains only whole hearts from the right at every 5% step", () => {
    // At an 80K context window, each 4K of used tokens drains one heart.
    const meterAt = (tokens: number) => readMeter(render(tokens, 75, 80_000));
    for (let i = 0; i < 20; i++) {
      const start = i * 4_000;
      for (const used of [start, start + 1_000, start + 2_000, start + 3_999]) {
        expect(meterAt(used)).toBe(expectedMeter(20 - i));
      }
      expect(meterAt(start + 4_000)).toBe(expectedMeter(19 - i));
    }
  });

  it("shows only dots at capacity and refills if usage drops", () => {
    const empty = render(205_000);
    expect(readMeter(empty)).toBe(expectedMeter(0));
    expect(empty).toContain("100% (205K/200K)");
    expect(empty).not.toContain("\x1b[38;2;207;48;72m");
    expect(readMeter(render(100_000))).toBe(expectedMeter(10));
  });

  it("preserves the full meter when it fits, and falls back to text rather than wrapping", () => {
    const text = render(100_000, 80);
    const inline = text.slice(0, text.indexOf("K)") + 2);
    const requiredWidth = visibleWidth(inline);
    expect(render(100_000, requiredWidth)).toBe(inline);
    expect(render(100_000, requiredWidth - 1)).toContain("Context: 50% (100K/200K)");
    expect(render(100_000, requiredWidth - 1)).not.toMatch(/[❤·]/u);
    expect(render(100_000, 35)).toBe("Context: 50% (100K/200K)");
    expect(render(100_000, 16)).toBe("Context: 50%");
  });

  it("handles unknown or invalid SDK numbers without producing invalid output", () => {
    expect(render(null)).toBe(render(0));
    expect(render(Number.NaN, 80, -1)).toBe(render(0));
    const lastHeart = render(199_999);
    expect(lastHeart).toContain("99%");
    expect(readMeter(lastHeart)).toBe(expectedMeter(1));
  });
});
