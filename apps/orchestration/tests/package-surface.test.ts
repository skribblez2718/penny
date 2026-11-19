/**
 * §5.13 package-surface decision/oracle contract coverage.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const PACKAGE_INTERNAL_P2_MODULES = [
  "./research-context.js",
  "./skill-contracts/common.js",
  "./skill-contracts/research.js",
] as const;

function sourceIndexReexports(): readonly string[] {
  const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  return [
    ...source.matchAll(/^export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["'];$/gmu),
  ]
    .map((match) => match[1])
    .filter((specifier): specifier is string => specifier !== undefined);
}

describe("§5.13 package-surface contract/oracle", () => {
  it("keeps P2 modules out of the root barrel; only shared primitives have a compiled subpath", () => {
    const reexports = sourceIndexReexports();
    for (const moduleSpecifier of PACKAGE_INTERNAL_P2_MODULES) {
      expect(reexports).not.toContain(moduleSpecifier);
    }
    const manifest: unknown = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8")
    );
    if (typeof manifest !== "object" || manifest === null || !("exports" in manifest))
      throw new Error("Missing package exports");
    const exports = manifest.exports;
    if (typeof exports !== "object" || exports === null) throw new Error("Invalid package exports");
    expect(exports).toHaveProperty("./skill-contracts/common", {
      types: "./dist/skill-contracts/common.d.ts",
      default: "./dist/skill-contracts/common.js",
    });
    expect(Object.keys(exports)).not.toContain("./research-context");
    expect(Object.keys(exports)).not.toContain("./skill-contracts/research");
  });
  it("does not ship a legacy advisory CLI or tool wire", () => {
    const manifest: unknown = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8")
    );
    expect(manifest).not.toHaveProperty("bin.penny-kb-gate");
    expect(sourceIndexReexports()).not.toContain("./legacy-advisory-checkpoint-contracts.js");
    expect(sourceIndexReexports()).not.toContain("./legacy-advisory-content-review.js");
  });
});
