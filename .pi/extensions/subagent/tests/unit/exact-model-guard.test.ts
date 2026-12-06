import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const guard = fileURLToPath(new URL("../../exact-model-guard.ts", import.meta.url));
const cli = fileURLToPath(
  new URL(
    "../../../../../node_modules/@earendil-works/pi-coding-agent/dist/cli.js",
    import.meta.url
  )
);

describe("direct child physical model fence", () => {
  it("corrects case-insensitive CLI selection and refuses a disappeared bound ID before prompting", () => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-exact-child-"));
    try {
      const output = path.join(root, "observed.json");
      const observer = path.join(root, "observer.ts");
      writeFileSync(
        observer,
        `export default function(pi) { pi.on("resources_discover", (_event, ctx) => { require("node:fs").writeFileSync(${JSON.stringify(output)}, JSON.stringify({provider:ctx.model.provider,id:ctx.model.id})); process.exit(0); }); }`
      );
      writeFileSync(path.join(root, "settings.json"), JSON.stringify({ cacheWarming: "off" }));
      writeFileSync(path.join(root, "auth.json"), "{}");
      writeFileSync(
        path.join(root, "models.json"),
        JSON.stringify({
          providers: {
            fixture: {
              api: "openai-completions",
              baseUrl: "http://127.0.0.1:1/v1",
              apiKey: "fixture",
              models: [{ id: "foo" }, { id: "FOO" }],
            },
          },
        })
      );
      const run = (id: string, guarded = true) =>
        spawnSync(
          process.execPath,
          [
            cli,
            "--mode",
            "json",
            "-p",
            "--no-session",
            "--no-extensions",
            "--no-skills",
            "--no-prompt-templates",
            "--no-themes",
            "--no-context-files",
            "--provider",
            "fixture",
            "--model",
            "FOO",
            ...(guarded ? ["-e", guard] : []),
            "-e",
            observer,
            "never prompt",
          ],
          {
            cwd: root,
            env: {
              ...process.env,
              PI_CODING_AGENT_DIR: root,
              PI_OFFLINE: "1",
              PENNY_SUBAGENT_EXACT_PROVIDER: "fixture",
              PENNY_SUBAGENT_EXACT_MODEL: id,
            },
            encoding: "utf8",
          }
        );
      const fuzzy = run("FOO", false);
      expect(fuzzy.status, fuzzy.stderr).toBe(0);
      expect(JSON.parse(readFileSync(output, "utf8"))).toEqual({ provider: "fixture", id: "foo" });
      const exact = run("FOO");
      expect(exact.status, exact.stderr).toBe(0);
      expect(JSON.parse(readFileSync(output, "utf8"))).toEqual({ provider: "fixture", id: "FOO" });
      const missing = run("disappeared");
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain("SUBAGENT_EXACT_MODEL_REFUSED");
      expect(missing.stdout).not.toContain('"type":"message_start"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30000);
});
