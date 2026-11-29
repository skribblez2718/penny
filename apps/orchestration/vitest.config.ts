import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const skillsDir = fileURLToPath(new URL("../../.pi/skills", import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    // The package-local test cwd is not Penny's root; ignore ambient checkout overrides.
    env: { PENNY_SKILLS_DIR: skillsDir },
    include: ["apps/orchestration/tests/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
