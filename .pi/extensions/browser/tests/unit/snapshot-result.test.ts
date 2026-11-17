import { describe, expect, it } from "vitest";
import { snapshotReport } from "../../snapshot-result.js";
import type { SnapshotNode } from "../../types.js";

describe("snapshot caller status projection", () => {
  it("preserves complete trees and reports the returned node count", () => {
    const tree: SnapshotNode = { role: "RootWebArea", children: [{ role: "button" }] };
    const report = snapshotReport({ tree, truncated: false });
    expect(report.tree).toEqual(tree);
    expect(report.nodeCount).toBe(2);
    expect(report.truncated).toBe(false);
    expect(report.snapshotError).toBeUndefined();
  });
  it("preserves native omissions even if the returned tree is small", () => {
    expect(snapshotReport({ tree: { role: "RootWebArea" }, truncated: true }).truncated).toBe(true);
  });
  it("reports caller depth omissions and counts only returned nodes", () => {
    const report = snapshotReport({ tree: { role: "root", children: [{ role: "button" }] } }, 1);
    expect(report.nodeCount).toBe(1);
    expect(report.truncated).toBe(true);
  });
  it("enforces the explicit response bound and counts the actual bounded output", () => {
    const report = snapshotReport({
      tree: { role: "root", children: Array.from({ length: 600 }, () => ({ role: "button" })) },
    });
    expect(report.nodeCount).toBe(500);
    expect(report.tree?.children).toHaveLength(499);
    expect(report.truncated).toBe(true);
  });
  it("returns a fixed safe failure, never a partial tree or diagnostic", () => {
    expect(
      snapshotReport({
        tree: { role: "private-partial" },
        error: "private-diagnostic",
        truncated: true,
      })
    ).toEqual({
      tree: null,
      nodeCount: 0,
      truncated: false,
      snapshotError: "SNAPSHOT_NATIVE_CAPTURE_FAILED",
    });
  });
  it("does not confuse an ordinary empty snapshot with capture failure", () => {
    expect(snapshotReport({ tree: null })).toEqual({ tree: null, nodeCount: 0, truncated: false });
  });
});
