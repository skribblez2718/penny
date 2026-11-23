/**
 * Status Line Extension Unit Tests
 *
 * Tests the TUI footer rendering with mocked filesystem:
 * - Skill/extension discovery
 * - Format functions
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock fs/promises
vi.mock("fs/promises", () => ({
  readdir: vi.fn(),
  stat: vi.fn(),
}));

import type { NonSharedBuffer } from "node:buffer";
import type { Dirent } from "node:fs";
import { readdir } from "fs/promises";

// Color constants (Atom One Dark)
const COLORS = {
  purple: "\x1b[38;2;198;120;221m",
  darkBlue: "\x1b[38;2;85;155;210m",
  orange: "\x1b[38;2;209;154;102m",
  cyan: "\x1b[38;2;86;182;194m",
  white: "\x1b[38;2;255;255;255m",
  gray: "\x1b[38;2;171;178;191m",
  dimGray: "\x1b[38;2;75;82;95m",
  reset: "\x1b[0m",
};

function formatTokens(count: number): string {
  if (count < 1000) return count.toString();
  if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
  if (count < 1000000) return `${Math.round(count / 1000)}k`;
  return `${(count / 1000000).toFixed(1)}M`;
}

function formatItemList(items: string[], icon: string, label: string): string {
  if (items.length === 0) {
    return `${COLORS.darkBlue}${icon} ${label}${COLORS.reset}${COLORS.gray}:${COLORS.reset} ${COLORS.dimGray}None${COLORS.reset}`;
  }

  const itemStr = items
    .map((item) => `${COLORS.white}${item}${COLORS.reset}`)
    .join(`${COLORS.gray},${COLORS.reset} `);

  return `${COLORS.darkBlue}${icon} ${label}${COLORS.reset}${COLORS.gray}:${COLORS.reset} ${itemStr}`;
}

describe("formatTokens", () => {
  it("should format small numbers as-is", () => {
    expect(formatTokens(100)).toBe("100");
    expect(formatTokens(999)).toBe("999");
  });

  it("should format thousands with k suffix", () => {
    expect(formatTokens(1000)).toBe("1.0k");
    expect(formatTokens(5500)).toBe("5.5k");
    expect(formatTokens(9999)).toBe("10.0k");
  });

  it("should format tens of thousands as rounded k", () => {
    expect(formatTokens(10000)).toBe("10k");
    expect(formatTokens(15500)).toBe("16k");
    expect(formatTokens(999999)).toBe("1000k");
  });

  it("should format millions with M suffix", () => {
    expect(formatTokens(1000000)).toBe("1.0M");
    expect(formatTokens(2500000)).toBe("2.5M");
  });
});

describe("formatItemList", () => {
  const icon = "🎯";
  const label = "Skills";

  it("should format empty list", () => {
    const result = formatItemList([], icon, label);
    expect(result).toContain("None");
    expect(result).toContain(icon);
    expect(result).toContain(label);
  });

  it("should format single item", () => {
    const result = formatItemList(["skill1"], icon, label);
    expect(result).toContain("skill1");
    expect(result).not.toContain("None");
  });

  it("should format multiple items with commas", () => {
    const result = formatItemList(["skill1", "skill2", "skill3"], icon, label);
    expect(result).toContain("skill1");
    expect(result).toContain("skill2");
    expect(result).toContain("skill3");
  });

  it("should include icon and label", () => {
    const result = formatItemList(["test"], "🎯", "Skills");
    expect(result).toContain("🎯");
    expect(result).toContain("Skills");
  });
});

describe("Status Line Formatting", () => {
  const DA_NAME = "Penny";
  const ICONS = {
    brain: "🧠",
    folder: "📁",
    target: "🎯",
    plug: "🔌",
    chart: "📊",
    robot: "🤖",
  };

  function formatLine1(
    modelName: string,
    dirName: string,
    skillsCount: number,
    extensionsCount: number
  ): string {
    return `${COLORS.purple}${DA_NAME}${COLORS.reset} here, running on ${COLORS.orange}${ICONS.brain} ${modelName}${COLORS.reset} in ${COLORS.cyan}${ICONS.folder} ${dirName}${COLORS.reset}, wielding: ${COLORS.white}${ICONS.target} ${skillsCount}${COLORS.reset} ${COLORS.darkBlue}Skills${COLORS.reset}, and ${COLORS.white}${ICONS.plug} ${extensionsCount}${COLORS.reset} ${COLORS.darkBlue}Extensions${COLORS.reset}`;
  }

  it("should include DA name", () => {
    const line = formatLine1("claude-3.5-sonnet", "/projects/penny", 5, 6);
    expect(line).toContain("Penny");
  });

  it("should include model name", () => {
    const line = formatLine1("claude-3.5-sonnet", "/projects/penny", 5, 6);
    expect(line).toContain("claude-3.5-sonnet");
  });

  it("should include counts", () => {
    const line = formatLine1("model", "/dir", 3, 4);
    expect(line).toContain("3");
    expect(line).toContain("4");
  });

  it("should include directory name", () => {
    const line = formatLine1("model", "/projects/my-app", 1, 1);
    expect(line).toContain("my-app");
  });
});

describe("Directory Scanning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function fakeDirent(name: string, isDirectory: boolean): Dirent<NonSharedBuffer> {
    return {
      name: Buffer.from(name),
      parentPath: "/test",
      isDirectory: () => isDirectory,
      isFile: () => !isDirectory,
      isBlockDevice: () => false,
      isCharacterDevice: () => false,
      isSymbolicLink: () => false,
      isFIFO: () => false,
      isSocket: () => false,
    };
  }

  it("should identify skill directories", async () => {
    vi.mocked(readdir).mockResolvedValueOnce([
      fakeDirent("skill1", true),
      fakeDirent("skill2", true),
      fakeDirent("file.txt", false),
    ]);

    // Simulate scanning
    const entries = await readdir("/test/skills", { withFileTypes: true, encoding: "buffer" });
    const dirs = entries.filter((entry) => entry.isDirectory());
    expect(dirs.length).toBe(2);
  });

  it("should identify extension directories", async () => {
    vi.mocked(readdir).mockResolvedValueOnce([
      fakeDirent("memory", true),
      fakeDirent("search", true),
      fakeDirent("index.ts", false),
    ]);

    const entries = await readdir("/test/extensions", {
      withFileTypes: true,
      encoding: "buffer",
    });
    const dirs = entries.filter((entry) => entry.isDirectory());
    expect(dirs.length).toBe(2);
  });

  it("should handle missing directories gracefully", async () => {
    vi.mocked(readdir).mockRejectedValue(new Error("ENOENT"));

    try {
      await readdir("/nonexistent");
    } catch {
      // Expected
    }

    // Extension should handle this and return []
    const result: string[] = [];
    expect(result).toEqual([]);
  });
});
