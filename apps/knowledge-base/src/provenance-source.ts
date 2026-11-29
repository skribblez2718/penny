import { createHash } from "node:crypto";
import { isEligibleMarkdownPath } from "./corpus-path.js";
import type { Activation, ProvenanceInput, SourceLocator } from "./provenance-types.js";

export function documentActivation(path: string): Activation {
  return path.startsWith("docs/penny/") && path !== "docs/penny/AGENTS.md"
    ? "trusted-trigger-required"
    : "discovery-only";
}

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function identity(kind: string, ...key: readonly unknown[]): string {
  return `${kind}:${sha256(JSON.stringify(key))}`;
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function validateDocument(input: ProvenanceInput): ProvenanceInput {
  const { path, digest, text } = input;
  if (!isEligibleMarkdownPath(path)) {
    throw new Error("Provenance requires a canonical admitted Markdown path");
  }
  if (
    typeof text !== "string" ||
    !text.isWellFormed() ||
    typeof digest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(digest) ||
    sha256(text) !== digest
  ) {
    throw new Error("Provenance source digest does not match exact UTF-8 text");
  }
  return { path, digest, text };
}

export interface SourceLine {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Last item whose key is <= offset. Input keys must be in source order. */
export function atOffset<T>(
  items: readonly T[],
  offset: number,
  key: (item: T) => number
): T | undefined {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const item = items[mid];
    if (item !== undefined && key(item) <= offset) low = mid + 1;
    else high = mid;
  }
  return items[low - 1];
}

interface ByteDelta {
  readonly after: number;
  readonly extra: number;
}

export function sourceCoordinates(document: ProvenanceInput) {
  const lines: SourceLine[] = [];
  const lineKeys: { start: number; number: number }[] = [];
  let start = 0;
  for (const match of document.text.matchAll(/\r\n|[\r\n]/gu)) {
    const end = match.index + match[0].length;
    lineKeys.push({ start, number: lines.length + 1 });
    lines.push({ start, end, text: document.text.slice(start, match.index) });
    start = end;
  }
  lineKeys.push({ start, number: lines.length + 1 });
  if (start < document.text.length) {
    lines.push({ start, end: document.text.length, text: document.text.slice(start) });
  }

  const deltas: ByteDelta[] = [];
  let extra = 0;
  for (const match of document.text.matchAll(/\P{ASCII}/gu)) {
    extra += Buffer.byteLength(match[0], "utf8") - match[0].length;
    deltas.push({ after: match.index + match[0].length, extra });
  }
  function byte(offset: number) {
    return offset + (atOffset(deltas, offset, (item) => item.after)?.extra ?? 0);
  }
  function line(offset: number) {
    return atOffset(lineKeys, offset, (item) => item.start)?.number ?? 1;
  }
  function locate(start: number, end: number): SourceLocator {
    return {
      path: document.path,
      digest: document.digest,
      start,
      end,
      startLine: line(start),
      endLine: line(Math.max(start, end - 1)),
      byteStart: byte(start),
      byteEnd: byte(end),
    };
  }
  return { lines, locate };
}

export function contains(outer: SourceLocator, inner: SourceLocator): boolean {
  return (
    outer.path === inner.path &&
    outer.digest === inner.digest &&
    outer.start <= inner.start &&
    inner.end <= outer.end
  );
}
