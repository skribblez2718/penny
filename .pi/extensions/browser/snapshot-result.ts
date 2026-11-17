import type { SnapshotNode, SnapshotReport, SnapshotResult } from "./types.js";

/** One caller-facing projection for explicit and embedded snapshots. Never expose diagnostics. */
export function snapshotReport(snapshot: SnapshotResult, depth?: number): SnapshotReport {
  if (snapshot.error !== undefined) {
    return {
      tree: null,
      nodeCount: 0,
      truncated: false,
      snapshotError: "SNAPSHOT_NATIVE_CAPTURE_FAILED",
    };
  }
  const tree = snapshot.tree === null ? null : limitTree(snapshot.tree, depth);
  return {
    tree,
    nodeCount: countNodes(tree),
    truncated: snapshot.truncated === true || countNodes(tree) < countNodes(snapshot.tree),
  };
}

function countNodes(node: SnapshotNode | null): number {
  return node === null
    ? 0
    : 1 + (node.children?.reduce((n, child) => n + countNodes(child), 0) ?? 0);
}

function limitTree(node: SnapshotNode, depth?: number): SnapshotNode | null {
  let remaining = 500;
  function walk(node: SnapshotNode, level: number): SnapshotNode | null {
    if (remaining <= 0 || (depth !== undefined && level >= depth)) return null;
    remaining--;
    const children = node.children
      ?.map((child) => walk(child, level + 1))
      .filter((child): child is SnapshotNode => child !== null);
    return { ...node, children: children?.length ? children : undefined };
  }
  return walk(node, 0);
}
