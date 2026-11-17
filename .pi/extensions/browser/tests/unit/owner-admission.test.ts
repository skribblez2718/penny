import { describe, it, expect } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  unlinkSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserRoleBindings } from "../../owner-provisioning.js";
import { OwnerOutputCustody } from "../../owner-output.js";
import { writeOwnedPageOutput } from "../../page-operations.js";
import { validateBrowserOwnerHostConfig } from "../../owner-host.js";

function catalogFixture(
  run: (
    root: string,
    options: { stateRoot: string; namespace: string; catalogCwd: string; primaryTools: string[] },
    member: string
  ) => void
): void {
  const root = mkdtempSync(join(tmpdir(), "penny-admission-unit-"));
  try {
    const stateRoot = join(root, "s");
    mkdirSync(stateRoot, { mode: 0o700 });
    const catalogCwd = join(root, "catalog");
    mkdirSync(join(catalogCwd, ".pi", "agents"), { recursive: true });
    const member = join(catalogCwd, ".pi", "agents", "synthetic.md");
    writeFileSync(
      member,
      "---\nname: synthetic\ndescription: Fixture\ntools: browser_new_page, browser_get_title\n---\nFixture.\n"
    );
    run(
      root,
      { stateRoot, namespace: "synthetic", catalogCwd, primaryTools: ["browser_new_page"] },
      member
    );
  } finally {
    rmSync(root, { recursive: true });
  }
}
describe("owner admission provisioning and output custody", () => {
  it("requires explicit role provisioning and reuses stable current generations without storing a tool roster", () => {
    catalogFixture((_root, options) => {
      using provision = new BrowserRoleBindings(options, "provision");
      const role = provision.provision({ kind: "catalog", name: "synthetic" });
      expect(provision.provision({ kind: "catalog", name: "synthetic" })).toEqual(role);
      using live = new BrowserRoleBindings(options);
      expect(live.resolve(role.role).tools).toEqual(["browser_new_page", "browser_get_title"]);
      expect(() => live.resolve({ ...role.role, bindingId: "not-provisioned" })).toThrow(
        "BROWSER_MEMBER_GENERATION_CHANGED"
      );
      const otherNamespace = { ...options, namespace: "another" };
      using foreign = new BrowserRoleBindings(otherNamespace);
      expect(() => foreign.resolve(role.role)).toThrow("BROWSER_ROLE_BINDING_MISSING");
      const primary = provision.provision({ kind: "primary" });
      expect(live.resolve(primary.role).tools).toEqual(options.primaryTools);
      expect(primary.role.bindingId).not.toBe(role.role.bindingId);
    });
  });
  it("does not let edits, recreation, removal or a different selected catalog adopt an old profile binding", () => {
    catalogFixture((_root, options, member) => {
      using provision = new BrowserRoleBindings(options, "provision");
      const binding = provision.provision({ kind: "catalog", name: "synthetic" });
      const before = readFileSync(member, "utf8");
      const alternate = join(options.catalogCwd, "other");
      mkdirSync(join(alternate, ".pi", "agents"), { recursive: true });
      writeFileSync(join(alternate, ".pi", "agents", "synthetic.md"), before);
      using otherCatalog = new BrowserRoleBindings({ ...options, catalogCwd: alternate });
      expect(() => otherCatalog.resolve(binding.role)).toThrow("BROWSER_MEMBER_GENERATION_CHANGED");
      writeFileSync(member, before + "Changed.\n");
      expect(() => provision.resolve(binding.role)).toThrow("BROWSER_MEMBER_GENERATION_CHANGED");
      expect(() => provision.provision({ kind: "catalog", name: "synthetic" })).toThrow(
        "BROWSER_MEMBER_GENERATION_CHANGED"
      );
      unlinkSync(member);
      expect(() => provision.resolve(binding.role)).toThrow("BROWSER_ROLE_UNAVAILABLE");
      writeFileSync(member, before);
      expect(() => provision.resolve(binding.role)).toThrow("BROWSER_MEMBER_GENERATION_CHANGED");
    });
  });
  it("serves opaque action-scoped output IDs with owner, byte, range and exact cleanup checks", () => {
    const custody = new OwnerOutputCustody({ maxFileBytes: 8, maxRetainedBytes: 8, chunkBytes: 4 });
    const owner = {},
      foreign = {};
    const path = custody.run(owner, "action", () =>
      writeOwnedPageOutput(Buffer.from("12345678"), "page.pdf")
    );
    try {
      expect(statSync(path).mode & 0o777).toBe(0o600);
      expect(custody.descriptors(owner, "other")).toEqual([]);
      const output = custody.descriptors(owner, "action")[0];
      if (output === undefined) throw new Error("Missing output custody");
      expect(output.bytes).toBe(8);
      expect(JSON.stringify(output)).not.toContain(path);
      expect(custody.delivery(owner, output.id)).toEqual({ filePath: path, bytes: 8 });
      expect(() => custody.delivery(foreign, output.id)).toThrow("BROWSER_OUTPUT_DENIED");
      expect(() => custody.read(foreign, output.id, 0, 4)).toThrow("BROWSER_OUTPUT_DENIED");
      expect(() => custody.release(foreign, output.id)).toThrow("BROWSER_OUTPUT_DENIED");
      expect(custody.read(owner, output.id, 0, 4)).toEqual({
        data: Buffer.from("1234").toString("base64"),
        nextOffset: 4,
        complete: false,
      });
      expect(() => custody.read(owner, output.id, 0, 5)).toThrow("BROWSER_OUTPUT_RANGE_INVALID");
      expect(() =>
        custody.run(owner, "overflow", () => writeOwnedPageOutput(Buffer.from("x"), "page.pdf"))
      ).toThrow("BROWSER_OUTPUT_BUDGET_EXCEEDED");
      custody.release(owner, output.id);
      expect(custody.descriptors(owner, "action")).toEqual([]);
    } finally {
      expect(custody.retire(owner)).toBe(true);
    }
  });
  it("blocks output from actual work that settles after owner retirement", async () => {
    const custody = new OwnerOutputCustody({ maxFileBytes: 8, maxRetainedBytes: 8, chunkBytes: 4 });
    const owner = {};
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const late = custody.run(owner, "late", async () => {
      await gate;
      return writeOwnedPageOutput(Buffer.from("x"), "screenshot.png");
    });
    const refusal = expect(late).rejects.toThrow("BROWSER_OUTPUT_REVOKED");
    expect(custody.retire(owner)).toBe(true);
    release();
    await refusal;
    expect(custody.descriptors(owner, "late")).toEqual([]);
  });
  it("refuses missing operator policy before touching state", () => {
    expect(() => validateBrowserOwnerHostConfig({ version: 1 })).toThrow(
      "BROWSER_HOST_CONFIG_INVALID"
    );
    expect(
      () => new OwnerOutputCustody({ maxFileBytes: 8, maxRetainedBytes: 4, chunkBytes: 4 })
    ).toThrow("BROWSER_OUTPUT_POLICY_INVALID");
  });
});
