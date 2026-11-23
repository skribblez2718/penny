import { resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { formatWorkingDirectory } from "../../working-directory.js";

const home = resolve(sep, "users", "link");

describe("formatWorkingDirectory", () => {
  it("keeps the full path below home, including spaces and Unicode", () => {
    const cwd = resolve(home, "Kokiri Forest", "🧚 items");
    expect(formatWorkingDirectory(cwd, home)).toBe(`~${sep}Kokiri Forest${sep}🧚 items`);
  });

  it("shows just a tilde for the home directory itself", () => {
    expect(formatWorkingDirectory(home, home)).toBe("~");
  });

  it("keeps absolute paths outside home, even when they share its prefix", () => {
    const sibling = resolve(`${home}-backup`, "projects", "demo");
    const other = resolve(sep, "opt", "projects", "demo");
    expect(formatWorkingDirectory(sibling, home)).toBe(sibling);
    expect(formatWorkingDirectory(other, home)).toBe(other);
  });

  it("distinguishes an actual parent component from a name beginning with two dots", () => {
    expect(formatWorkingDirectory(resolve(home, "..cache"), home)).toBe(`~${sep}..cache`);
    const parent = resolve(home, "..");
    expect(formatWorkingDirectory(parent, home)).toBe(parent);
  });

  it("displays terminal control characters as literal text", () => {
    const cwd = resolve(home, "project\nname\u001b\u009b");
    expect(formatWorkingDirectory(cwd, home)).toBe(`~${sep}project\\x0aname\\x1b\\x9b`);
  });
});
