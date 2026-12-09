import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  composeModelSelector,
  parseModelProfile,
  PLAYBOOK_REGISTRY,
  previewModelSelection,
  profileRoster,
  SkillModelProfiles,
  type PlaybookRegistration,
  type ModelInventory,
} from "../dist/index.js";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
function registration(name: string): PlaybookRegistration {
  const result = PLAYBOOK_REGISTRY.get(name);
  if (result === undefined) throw new Error("missing fixture registration");
  return result;
}
const research = registration("research");
const decide = registration("decide");
function lineup(skill = research, model = "alpha") {
  return `${profileRoster(skill)
    .map((agent) => `${agent} configured ${model}`)
    .join("\n")}\n`;
}
function directory(root: string, skill: string): string {
  return path.join(root, ".pi", "skills", skill, "resources", "profiles");
}
let root: string;
let profiles: SkillModelProfiles;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "penny-r3-model-profile-"));
  for (const skill of [research, decide])
    mkdirSync(directory(root, skill.name), { recursive: true });
  profiles = new SkillModelProfiles(root, async () => [
    { provider: "configured", id: "alpha", name: "sol" },
    { provider: "configured", id: "beta", name: "terra" },
  ]);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("R3 whole-team model profiles", () => {
  it("uses one copied snapshot for selectors first chosen later, and refreshes only a new interval", async () => {
    const entries = [{ provider: "configured", id: "first", name: "sol" }];
    let loads = 0;
    const local = new SkillModelProfiles(root, async () => {
      loads++;
      return entries;
    });
    const resolve = await local.intervalResolver();
    const entry = entries[0];
    if (entry === undefined) throw new Error("missing fixture entry");
    entry.id = "second";
    // First use after the external mutation still belongs to the original snapshot.
    expect(resolve({ provider: "configured", model: "sol" })).toEqual({
      provider: "configured",
      model: "first",
    });
    expect(resolve({ model: "sol" })).toEqual({ provider: "configured", model: "first" });
    expect(loads).toBe(1);
    const resumed = await local.intervalResolver();
    expect(resumed({ model: "sol" })).toEqual({ provider: "configured", model: "second" });
    expect(loads).toBe(2);
  });
  it("reconciles actual registration, candidate Git files and complete example rosters", async () => {
    const examples = execFileSync(
      "git",
      [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "--",
        ".pi/skills/*/resources/profiles/*",
      ],
      { cwd: ROOT, encoding: "utf8" }
    )
      .trim()
      .split("\n")
      .sort();
    expect(examples).toEqual(
      [...PLAYBOOK_REGISTRY.keys()]
        .map((skill) => `.pi/skills/${skill}/resources/profiles/example.profile`)
        .sort()
    );
    for (const skill of PLAYBOOK_REGISTRY.values()) {
      const rows = await new SkillModelProfiles(ROOT).show(skill, "example");
      expect(rows.map((row) => row.agent)).toEqual(profileRoster(skill));
      for (const filename of ["default.profile", "r3-experiment.profile", ".staged.tmp"]) {
        expect(
          execFileSync(
            "git",
            ["check-ignore", `.pi/skills/${skill.name}/resources/profiles/${filename}`],
            { cwd: ROOT, encoding: "utf8" }
          ).trim()
        ).toBe(`.pi/skills/${skill.name}/resources/profiles/${filename}`);
      }
    }
  });

  it("never selects example, falls back only on genuine absence, and never merges a named selection", async () => {
    const folder = directory(root, research.name);
    symlinkSync(path.join(root, "missing"), path.join(folder, "example.profile"));
    await expect(profiles.resolve(research, {})).resolves.toMatchObject({ source: "ordinary" });
    await expect(profiles.resolve(research, { model_profile: "example" })).rejects.toThrow(
      /inspection-only/u
    );
    await expect(profiles.show(research, "example")).rejects.toThrow(/safely read/u);
    writeFileSync(path.join(folder, "default.profile"), "bogus\n");
    await profiles.publish(research, "ab", lineup());
    await expect(profiles.resolve(research, {})).rejects.toThrow(/default.*row 1/u);
    await expect(profiles.resolve(research, { model_profile: "ab" })).resolves.toMatchObject({
      source: "profile",
      name: "ab",
    });
    await expect(profiles.resolve(research, { model_profile: "a" })).rejects.toThrow(/missing/u);
    await expect(profiles.resolve(research, { model: "test/legacy" })).resolves.toMatchObject({
      source: "legacy",
    });
  });

  it("validates every role, bounds sensitive diagnostics and rejects unsafe selectors", async () => {
    const text = lineup();
    const agent = profileRoster(research).at(0);
    if (agent === undefined) throw new Error("empty test roster");
    const invalidCases: ReadonlyArray<readonly [string, RegExp]> = [
      [text.replace(`${agent} configured alpha\n`, ""), /missing agents/u],
      [text + `${agent} configured alpha\n`, /duplicate entry/u],
      [text + `not-on-team configured alpha\n`, /out-of-team rows/u],
      [text.replace("configured alpha", "* alpha"), /invalid .* fields/u],
      [text.replace("configured alpha", "alpha"), /invalid .* fields/u],
    ];
    for (const [value, diagnostic] of invalidCases)
      expect(() => parseModelProfile(research, "fixture", value)).toThrow(diagnostic);
    const secretMarker = "synthetic-sensitive-invalid-model";
    writeFileSync(
      path.join(directory(root, research.name), "default.profile"),
      text.replace("alpha", secretMarker)
    );
    await expect(profiles.resolve(research, {})).rejects.toThrow(
      new RegExp(`unrecognized provider/model for ${agent}`, "u")
    );
    await expect(profiles.resolve(research, {})).rejects.not.toThrow(secretMarker);
    for (const name of ["../ab", "a/b", "a.b", "AB", "a%2fb", "example"]) {
      await expect(profiles.resolve(research, { model_profile: name })).rejects.toThrow(
        /Invalid model_profile/u
      );
    }
  });

  it("publishes complete validated bytes in a single replacement and refuses links and unsafe targets", async () => {
    const folder = directory(root, research.name);
    const target = path.join(folder, "default.profile");
    await profiles.publish(research, "default", lineup());
    await expect(profiles.publish(research, "default", "incomplete\n")).rejects.toThrow();
    expect(readFileSync(target, "utf8")).toBe(lineup());
    const staged = path.join(folder, ".manual.tmp");
    writeFileSync(staged, lineup(research, "beta"));
    expect(profiles.list(research)).toEqual(["default"]);
    const old = await profiles.resolve(research, {});
    renameSync(staged, target);
    const latest = await profiles.resolve(research, {});
    expect(old).toMatchObject({ rows: parseModelProfile(research, "default", lineup()) });
    expect(latest).toMatchObject({
      rows: parseModelProfile(research, "default", lineup(research, "beta")),
    });
    rmSync(target);
    const outside = path.join(root, "outside.profile");
    writeFileSync(outside, lineup());
    symlinkSync(outside, target);
    await expect(profiles.resolve(research, {})).rejects.toThrow(/safely read/u);
    await expect(profiles.publish(research, "default", lineup(research, "beta"))).rejects.toThrow(
      /safely publish/u
    );
    expect(readFileSync(outside, "utf8")).toBe(lineup());
    rmSync(folder, { recursive: true });
    symlinkSync(directory(root, decide.name), folder);
    await expect(profiles.resolve(research, {})).rejects.toThrow(/safely read/u);
  });

  it("preserves published aliases, binds physical pairs, and re-resolves only a fresh interval", async () => {
    let inventory: ModelInventory = [{ provider: "configured", id: "alpha", name: "sol" }];
    const local = new SkillModelProfiles(root, async () => inventory);
    const text = lineup(research, "sol");
    await local.publish(research, "default", text);
    expect(readFileSync(path.join(directory(root, research.name), "default.profile"), "utf8")).toBe(
      text
    );
    expect(await local.show(research, "default")).toEqual(
      parseModelProfile(research, "default", text)
    );
    const interval = await local.resolve(research, {});
    expect(interval).toMatchObject({
      rows: profileRoster(research).map((agent) => ({
        agent,
        provider: "configured",
        model: "alpha",
      })),
    });
    const selectors = new Map([["echo", { model: "sol" }]]);
    const catalog = await local.bindCatalog(selectors);
    inventory = [{ provider: "configured", id: "beta", name: "sol" }];
    expect(interval).toMatchObject({
      rows: profileRoster(research).map((agent) => ({
        agent,
        provider: "configured",
        model: "alpha",
      })),
    });
    expect(catalog.get("echo")).toEqual({ provider: "configured", model: "alpha" });
    expect(await local.resolve(research, {})).toMatchObject({
      rows: profileRoster(research).map((agent) => ({
        agent,
        provider: "configured",
        model: "beta",
      })),
    });
    expect((await local.bindCatalog(selectors)).get("echo")).toEqual({
      provider: "configured",
      model: "beta",
    });
    inventory = [...inventory, { provider: "configured", id: "other", name: "sol" }];
    await expect(local.resolve(research, {})).rejects.toThrow(/unrecognized provider\/model/u);
    inventory = [{ provider: "elsewhere", id: "beta", name: "sol" }];
    await expect(local.validateCandidate(research, "default", text)).rejects.toThrow(
      /unrecognized provider\/model/u
    );
  });

  it("isolates identical named files and composes a step selector as one unit", async () => {
    await profiles.publish(research, "experiment", lineup(research));
    await profiles.publish(decide, "experiment", lineup(decide, "beta"));
    const group = { model_profile: "experiment" };
    const [left, right] = await Promise.all(
      [research, decide].map((skill) => profiles.resolve(skill, composeModelSelector({}, group)))
    );
    expect(left).toMatchObject({
      rows: parseModelProfile(research, "experiment", lineup(research)),
    });
    expect(right).toMatchObject({
      rows: parseModelProfile(decide, "experiment", lineup(decide, "beta")),
    });
    expect(composeModelSelector({ model_profile: "default" }, { model: "legacy" })).toEqual({
      model_profile: "default",
      model_selector_origin: "step",
    });
    expect(composeModelSelector({ model: "legacy" }, group)).toEqual({
      model: "legacy",
      model_selector_origin: "step",
    });
    expect(() => composeModelSelector({ model: "legacy", model_profile: "default" }, {})).toThrow(
      /either model or model_profile/u
    );
  });

  it("previews phases without making the selected file a later binding", async () => {
    await profiles.publish(research, "default", lineup());
    const preview = await profiles.resolve(research, {});
    const text = previewModelSelection(root, research, preview, () => "known unavailable");
    expect(text).toContain("Preview only (nonbinding)");
    expect(text).toContain(
      "validating (vera; runs only if reached): configured/alpha — profile; blocked"
    );
    expect(text).not.toContain("demetri");
    await profiles.publish(research, "default", lineup(research, "beta"));
    await expect(profiles.resolve(research, {})).resolves.toMatchObject({
      rows: parseModelProfile(research, "default", lineup(research, "beta")),
    });
  });
});
