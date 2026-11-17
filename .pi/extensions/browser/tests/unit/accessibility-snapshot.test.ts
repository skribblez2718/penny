import { describe, expect, it } from "vitest";
import { projectNativeAXTree } from "../../accessibility-snapshot.js";

const ax = (nodeId: string, role: string, children: string[] = []) => ({
  nodeId,
  ignored: false,
  role: { type: "role", value: role },
  childIds: children,
});
const property = (name: string, value: unknown) => ({ name, value: { type: "token", value } });
describe("native accessibility projection", () => {
  it("projects only contract fields and native states, not raw provenance or code", () => {
    const result = projectNativeAXTree({
      nodes: [
        {
          ...ax("root", "checkbox"),
          name: { type: "computedString", value: "Native name", sources: ["untrusted"] },
          properties: [
            property("checked", "mixed"),
            property("disabled", true),
            property("pressed", "false"),
            property("level", 2),
            property("owns", "do not execute"),
            property("__proto__", "poison"),
            property("required", "true"),
          ],
          command: "ignored data",
        },
      ],
    });
    expect(result).toEqual({
      tree: {
        role: "checkbox",
        name: "Native name",
        checked: "mixed",
        pressed: false,
        disabled: true,
        level: 2,
      },
      truncated: false,
    });
    expect({}.constructor).toBe(Object);
  });
  it("promotes exposed descendants of native ignored containers without inventing roles", () => {
    expect(
      projectNativeAXTree({
        nodes: [
          ax("root", "RootWebArea", ["ignored"]),
          { nodeId: "ignored", ignored: true, childIds: ["child"] },
          ax("child", "switch"),
        ],
      })
    ).toEqual({
      tree: { role: "RootWebArea", children: [{ role: "switch" }] },
      truncated: false,
    });
  });
  it("bounds siblings, total output, text and native depth frontiers and reports truncation", () => {
    const children = Array.from({ length: 31 }, (_, i) => ax(`c${i}`, "button"));
    const siblings = projectNativeAXTree({
      nodes: [
        ax(
          "root",
          "RootWebArea",
          children.map((n) => n.nodeId)
        ),
        ...children,
      ],
    });
    expect(siblings.tree?.children).toHaveLength(30);
    expect(siblings.truncated).toBe(true);
    const deep = Array.from({ length: 10 }, (_, i) =>
      ax(`d${i}`, "group", i === 9 ? [] : [`d${i + 1}`])
    );
    expect(projectNativeAXTree({ nodes: deep }).truncated).toBe(true);
    expect(
      projectNativeAXTree({ nodes: [ax("root", "RootWebArea", ["frontier"])] }).truncated
    ).toBe(true);
    const long = projectNativeAXTree({
      nodes: [{ ...ax("root", "button"), name: { type: "string", value: "x".repeat(101) } }],
    });
    expect(long.tree?.name).toHaveLength(100);
    expect(long.truncated).toBe(true);
    const groups = Array.from({ length: 30 }, (_, i) =>
      ax(
        `g${i}`,
        "group",
        Array.from({ length: 30 }, (_, j) => `g${i}c${j}`)
      )
    );
    const leaves = groups.flatMap((g) => g.childIds.map((id) => ax(id, "button")));
    const wide = projectNativeAXTree({
      nodes: [
        ax(
          "root",
          "RootWebArea",
          groups.map((g) => g.nodeId)
        ),
        ...groups,
        ...leaves,
      ],
    });
    function count(node: typeof wide.tree): number {
      return node === null ? 0 : 1 + (node.children ?? []).reduce((n, c) => n + count(c), 0);
    }
    expect(count(wide.tree)).toBe(500);
    expect(wide.truncated).toBe(true);
  });
  it.each([
    null,
    { nodes: "not an array" },
    { nodes: [{ ...ax("r", "button"), ignored: "false" }] },
    { nodes: [ax("r", "button"), ax("r", "checkbox")] },
    { nodes: [ax("r", "group", ["r"])] },
    { nodes: [{ ...ax("r", "group"), parentId: "foreign" }] },
    { nodes: [{ ...ax("r", "group"), role: { type: "role", value: { code: "not text" } } }] },
    { nodes: Array.from({ length: 15001 }, (_, i) => ax(String(i), "button")) },
  ])("refuses malformed, cyclic, duplicate and oversized browser data", (input) => {
    expect(() => projectNativeAXTree(input)).toThrow("SNAPSHOT_NATIVE_DATA_INVALID");
  });
});
