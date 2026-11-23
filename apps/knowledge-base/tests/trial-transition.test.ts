import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, afterEach, describe, expect, it } from "vitest";
import { driftSources, synthetic } from "../trial/cases.js";
import { syntheticOverlay } from "../trial/example.js";
import { fingerprint, snapshot } from "../trial/files.js";
import { run } from "../trial/run.js";
import { incumbentBlockers, rollback, stage } from "../trial/transition.js";

const proposed = await readFile(new URL("./fixtures/challenger.txt", import.meta.url), "utf8");
let candidate: string;
beforeAll(async () => {
  candidate = await mkdtemp(join(tmpdir(), "penny-graph-bootstrap-"));
  await writeFile(join(candidate, "AGENTS.md"), proposed);
});
afterAll(async () => {
  if (candidate) await rm(candidate, { recursive: true, force: true });
});
const temporary: string[] = [];
async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "penny-trial-test-"));
  temporary.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function stageFixture() {
  const result = await run(["stage-synthetic", candidate, await temp()]);
  if (
    !result ||
    typeof result !== "object" ||
    !("directory" in result) ||
    typeof result.directory !== "string"
  )
    throw new Error("Missing stage fixture");
  return result.directory;
}

function initGit(root: string) {
  execFileSync("git", ["-c", "init.defaultBranch=fixture", "init", "-q"], {
    cwd: root,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
}

describe("isolated trial transition", () => {
  it("stages byte-identical payloads and archives old indexes outside both runtime roots", async () => {
    const output = await stageFixture();
    const old = synthetic();
    expect(await readFile(join(output, "incumbent/AGENTS.md"), "utf8")).toBe(old.get("AGENTS.md"));
    expect(await readFile(join(output, "custody/AGENTS.md.bak"), "utf8")).toBe(
      old.get("AGENTS.md")
    );
    for (const [path, original] of old) {
      if (!path.endsWith("AGENTS.md")) {
        expect(await readFile(join(output, "challenger", path), "utf8")).toBe(original);
      } else if (path !== "AGENTS.md") {
        await expect(readFile(join(output, "challenger", path))).rejects.toMatchObject({
          code: "ENOENT",
        });
        expect(await readFile(join(output, "custody", `${path}.bak`), "utf8")).toBe(original);
      }
    }
    expect(await readFile(join(output, "challenger/AGENTS.md"), "utf8")).toBe(proposed);
    expect(incumbentBlockers(old)).toEqual([]);
    expect(stage(old, syntheticOverlay(proposed)).receipt).toMatchObject({
      conditionsEstablished: false,
      identicalActiveCorpus: false,
    });
  });

  it("refuses unmapped prose, unknown targets, duplicate mappings, and a changed baseline", () => {
    const old = synthetic();
    const overlay = syntheticOverlay(proposed);
    expect(() =>
      stage(old, {
        ...overlay,
        mappings: overlay.mappings.filter(
          ({ from }) => !(from.path === "AGENTS.md" && from.first === 3)
        ),
      })
    ).toThrow(/Unmapped obligations: AGENTS.md:3-3/);
    const first = overlay.mappings[0];
    expect(() => stage(old, { ...overlay, mappings: [...overlay.mappings, first] })).toThrow(
      /Duplicate/
    );
    expect(() =>
      stage(old, {
        ...overlay,
        mappings: [
          { ...first, to: { ...first.to, path: "../AGENTS.md" } },
          ...overlay.mappings.slice(1),
        ],
      })
    ).toThrow(/active source/);
    expect(() => stage(driftSources("unlinked"), overlay)).toThrow(/current baseline/);
    expect(() => stage(old, { ...overlay, bootstrap: old.get("AGENTS.md") })).toThrow(
      /distinct active bootstrap/
    );
    expect(
      stage(old, { ...overlay, bootstrap: `${overlay.bootstrap}\n[Old](docs/agents/AGENTS.md)\n` })
        .receipt.inactiveIndexReferences
    ).toMatchObject([{ path: "AGENTS.md", target: "docs/agents/AGENTS.md" }]);
  });

  it("refuses Git outputs and symlink parents without changing the existing bootstrap", async () => {
    const owned = await temp();
    initGit(owned);
    await writeFile(join(owned, "AGENTS.md"), "untouched");
    await expect(run(["stage-synthetic", candidate, owned])).rejects.toThrow(
      /inside a Git checkout/
    );
    const external = await temp();
    const alias = join(external, "alias");
    await symlink(owned, alias);
    await expect(run(["stage-synthetic", candidate, alias])).rejects.toThrow(/without symlink/);
    expect(await readFile(join(owned, "AGENTS.md"), "utf8")).toBe("untouched");
  });

  it("verifies clean backup bytes against a captured candidate, without touching either arm", async () => {
    const bundle = await stageFixture();
    const candidate = join(bundle, "challenger");
    initGit(candidate);
    const current = await snapshot(candidate);
    const { receipt } = stage(synthetic(), syntheticOverlay(proposed));
    expect(fingerprint((await rollback(current, bundle, receipt)).output)).toBe(
      fingerprint(synthetic())
    );
    const backup = join(bundle, "custody/AGENTS.md.bak");
    await writeFile(backup, "wrong");
    await expect(rollback(current, bundle, receipt)).rejects.toThrow(/integrity mismatch/);
    expect(fingerprint(await snapshot(candidate))).toBe(fingerprint(current));
  });

  it("does not replay a backup when only the bytes of a linked companion changed", async () => {
    const baseline = synthetic();
    const staged = stage(baseline, syntheticOverlay(proposed));
    const current = new Map(
      [...staged.output]
        .filter(([p]) => p.startsWith("challenger/"))
        .map(([p, text]) => [p.slice("challenger/".length), text])
    );
    const changed = driftSources("linked");
    const path = "docs/agents/transfer/custody-register.md";
    const updated = changed.get(path);
    if (!updated) throw new Error("Missing modified register");
    current.set(path, updated);
    const bundle = await temp();
    await expect(rollback(current, bundle, staged.receipt)).rejects.toThrow(/backup is stale/);
    const restored = await rollback(current, bundle, staged.receipt, {
      files: changed,
      review: "linked edit test",
    });
    expect(restored.receipt.method).toBe("reviewed-current-source");
    expect(restored.output.get(path)).toContain("on-call receiver as witness");
  });

  it("requires a current-source reviewed route for unlinked additions, blocks an orphan, and keeps the added bytes", async () => {
    const bundle = await stageFixture();
    const candidate = join(bundle, "challenger");
    initGit(candidate);
    const path = "docs/agents/transfer/night-intake.md";
    const after = driftSources("unlinked");
    const newDoc = after.get(path);
    if (!newDoc) throw new Error("Missing drift input");
    await mkdir(dirname(join(candidate, path)), { recursive: true });
    await writeFile(join(candidate, path), newDoc);
    const current = await snapshot(candidate);
    const { receipt } = stage(synthetic(), syntheticOverlay(proposed));
    await expect(rollback(current, bundle, receipt)).rejects.toThrow(/backup is stale/);
    await expect(
      rollback(current, bundle, receipt, { files: synthetic(), review: "test" })
    ).rejects.toThrow(/match all current/);
    await expect(
      rollback(current, bundle, receipt, { files: after, review: "test" })
    ).rejects.toThrow(/missing route/);
    const index = "docs/agents/transfer/AGENTS.md";
    after.set(
      index,
      `${after.get(index)}- [Night intake](night-intake.md): READ WHEN receiving after closing — overnight exception.\n`
    );
    const restored = await rollback(current, bundle, receipt, { files: after, review: "test" });
    expect(restored.receipt.method).toBe("reviewed-current-source");
    expect(restored.output.get(path)).toBe(newDoc);
    expect(restored.output.get(index)).toContain("READ WHEN receiving after closing");
    expect(fingerprint(await snapshot(candidate))).toBe(fingerprint(current));
  });
});
