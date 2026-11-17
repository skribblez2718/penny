import type { CDPSession } from "playwright";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { SnapshotNode, SnapshotResult } from "./types.js";

// Existing snapshot representation limits, now applied to the native AX hierarchy.
export const SNAPSHOT_DEPTH = 8;
const MAX_CHILDREN = 30;
const MAX_NODES = 500;
const MAX_TEXT = 100;
// Independent response-validation ceiling, not an operator workflow/worker budget.
const MAX_NATIVE_NODES = MAX_NODES * MAX_CHILDREN;

/** Fixed, typed protocol operation; no caller/native target IDs or frame traversal. */
export function readNativeAXTree(session: CDPSession) {
  return session.send("Accessibility.getFullAXTree", { depth: SNAPSHOT_DEPTH });
}

// Validate only consumed protocol fields. Native provenance/sources and future fields
// are neither interpreted nor copied into the public result. AXValue.value is unknown
// even though the upstream protocol declares it as any.
const AXValue = Type.Object({ type: Type.String(), value: Type.Optional(Type.Unknown()) });
const AXNode = Type.Object({
  nodeId: Type.String(),
  ignored: Type.Boolean(),
  parentId: Type.Optional(Type.String()),
  role: Type.Optional(AXValue),
  name: Type.Optional(AXValue),
  description: Type.Optional(AXValue),
  value: Type.Optional(AXValue),
  properties: Type.Optional(Type.Array(Type.Object({ name: Type.String(), value: AXValue }))),
  childIds: Type.Optional(Type.Array(Type.String(), { maxItems: MAX_NATIVE_NODES })),
});
const AXTree = Type.Object({ nodes: Type.Array(AXNode, { maxItems: MAX_NATIVE_NODES }) });
type NativeNode = Static<typeof AXNode>;

function project(node: NativeNode, onTruncated: () => void): SnapshotNode {
  const text = (value: unknown): string | undefined => {
    if (typeof value !== "string") return undefined;
    if (value.length > MAX_TEXT) onTruncated();
    return value.slice(0, MAX_TEXT);
  };
  const role = text(node.role?.value);
  if (!role) throw new Error("SNAPSHOT_NATIVE_DATA_INVALID");
  const result: SnapshotNode = { role };
  const name = text(node.name?.value),
    description = text(node.description?.value);
  if (name !== undefined) result.name = name;
  if (description !== undefined) result.description = description;
  const value: unknown = node.value?.value;
  if (typeof value === "string") result.value = text(value);
  else if (typeof value === "number" && Number.isFinite(value)) result.value = value;
  for (const property of node.properties ?? []) {
    const value: unknown = property.value.value;
    // This is a wire-field projection, NOT an HTML/ARIA role or name taxonomy.
    switch (property.name) {
      case "disabled":
      case "expanded":
      case "focused":
      case "modal":
      case "multiline":
      case "multiselectable":
      case "readonly":
      case "required":
      case "selected":
        if (typeof value === "boolean") result[property.name] = value;
        break;
      case "checked":
      case "pressed":
        if (value === "mixed" || typeof value === "boolean") result[property.name] = value;
        else if (value === "true" || value === "false") result[property.name] = value === "true";
        break;
      case "level":
      case "valuemin":
      case "valuemax":
        if (typeof value === "number" && Number.isFinite(value)) result[property.name] = value;
        break;
      case "autocomplete":
      case "invalid":
      case "orientation":
      case "keyshortcuts":
      case "roledescription":
      case "valuetext":
        if (typeof value === "string") result[property.name] = text(value);
        break;
      case "hasPopup":
        if (typeof value === "string") result.haspopup = text(value);
        break;
    }
  }
  return result;
}

/** Native ignored nodes are omitted, with their exposed descendants promoted.
 * Chromium decides accessibility-hidden membership (not bounding boxes/DOM guesses).
 * Root frame only, including its shadow tree; iframe documents are not fetched.
 */
export function projectNativeAXTree(input: unknown): SnapshotResult {
  if (!Value.Check(AXTree, input)) throw new Error("SNAPSHOT_NATIVE_DATA_INVALID");
  const nodes = new Map<string, NativeNode>();
  for (const node of input.nodes) {
    if (nodes.has(node.nodeId)) throw new Error("SNAPSHOT_NATIVE_DATA_INVALID");
    nodes.set(node.nodeId, node);
  }
  const root = input.nodes[0];
  if (root === undefined) return { tree: null, truncated: false };
  if (root.parentId !== undefined || root.ignored) throw new Error("SNAPSHOT_NATIVE_DATA_INVALID");
  const visited = new Set<string>();
  let count = 0,
    truncated = false;
  function append(id: string, depth: number, output: SnapshotNode[], limit: number): void {
    if (depth > SNAPSHOT_DEPTH || output.length >= limit || count >= MAX_NODES) {
      truncated = true;
      return;
    }
    const native = nodes.get(id);
    // Missing children are the native depth frontier (or an iframe document).
    if (native === undefined) {
      truncated = true;
      return;
    }
    if (visited.has(id)) throw new Error("SNAPSHOT_NATIVE_DATA_INVALID");
    visited.add(id);
    const node = native.ignored
      ? undefined
      : project(native, () => {
          truncated = true;
        });
    if (node !== undefined) {
      count++;
      output.push(node);
    }
    const children: SnapshotNode[] = node === undefined ? output : [];
    for (const child of native.childIds ?? [])
      append(child, depth + 1, children, node === undefined ? limit : MAX_CHILDREN);
    if (node !== undefined && children.length) node.children = children;
  }
  const roots: SnapshotNode[] = [];
  append(root.nodeId, 0, roots, 1);
  return { tree: roots[0] ?? null, truncated };
}
