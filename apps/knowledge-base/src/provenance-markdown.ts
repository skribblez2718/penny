import type { SourceLine } from "./provenance-source.js";
import type { IndexRoute } from "./provenance-types.js";

export interface MarkdownHeading {
  readonly title: string;
  readonly level: number;
  readonly start: number;
  readonly end: number;
}

interface MarkdownLink {
  readonly syntax: "inline" | "reference" | "citation" | "autolink";
  readonly label: string;
  readonly target: string;
  readonly start: number;
  readonly end: number;
  readonly line: SourceLine;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

interface Definition extends Range {
  readonly target: string;
}

export function referenceKey(label: string): string {
  return label.trim().replace(/\s+/gu, " ").toLowerCase();
}

export function headingSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\- ]/gu, "")
    .replace(/ /gu, "-");
}

// Navigation subset, not an HTML renderer. Keep source syntax and leave destinations inert.
const INLINE_DESTINATION = String.raw`(?:<([^<>\r\n]+)>|((?:\\[()]|[^\s()<>\\]|\([^\s()<>]*\))*))`;
const LINK_TITLE = String.raw`(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\))`;
const DEFINITION = new RegExp(
  String.raw`^ {0,3}\[([^\[\]]+)\]:[\t ]*${INLINE_DESTINATION}(?:[\t ]+${LINK_TITLE})?[\t ]*$`,
  "u"
);
const LINKS = new RegExp(
  String.raw`(!?)\[([^\[\]]+)\](?:\([\t ]*${INLINE_DESTINATION}(?:[\t ]+${LINK_TITLE})?[\t ]*\)|\[([^\[\]]*)\])?|<((?:https?://|mailto:)[^\s<>]+)>`,
  "gu"
);

function escaped(value: string, offset: number): boolean {
  let prefix = offset;
  while (prefix > 0 && value[prefix - 1] === "\\") prefix--;
  return (offset - prefix) % 2 === 1;
}

function inlineCode(line: string): Range[] {
  const ticks = [...line.matchAll(/`+/gu)];
  const next = new Map<number, number>();
  const closers = new Map<number, number>();
  for (let i = ticks.length - 1; i >= 0; i--) {
    const length = ticks[i]?.[0].length;
    if (length === undefined) continue;
    const closer = next.get(length);
    if (closer !== undefined) closers.set(i, closer);
    next.set(length, i);
  }
  const ranges: Range[] = [];
  for (let i = 0; i < ticks.length; i++) {
    const opener = ticks[i];
    const closer = closers.get(i);
    const end = closer === undefined ? undefined : ticks[closer];
    if (opener && end && closer !== undefined && !escaped(line, opener.index)) {
      ranges.push({ start: opener.index, end: end.index + end[0].length });
      i = closer;
    }
  }
  return ranges;
}

/** Mask comments without shifting the offsets used to cite the original. */
function maskComments(text: string, open: boolean): { text: string; open: boolean } {
  if (!open && !text.includes("<!--")) return { text, open };
  const code = open ? [] : inlineCode(text);
  let codeIndex = 0;
  let cursor = 0;
  const parts: string[] = [];
  for (const token of text.matchAll(/<!--|-->/gu)) {
    if (open) {
      if (token[0] === "-->") {
        const end = token.index + token[0].length;
        parts.push("\0".repeat(end - cursor));
        cursor = end;
        open = false;
      }
    } else if (token[0] === "<!--") {
      while (code[codeIndex] && (code[codeIndex]?.end ?? 0) <= token.index) codeIndex++;
      if ((code[codeIndex]?.start ?? Infinity) <= token.index || escaped(text, token.index))
        continue;
      parts.push(text.slice(cursor, token.index));
      cursor = token.index;
      open = true;
    }
  }
  parts.push(open ? "\0".repeat(text.length - cursor) : text.slice(cursor));
  return { text: parts.join(""), open };
}

function linksOnLine(
  line: SourceLine,
  definitions: ReadonlyMap<string, Definition>
): MarkdownLink[] {
  const result: MarkdownLink[] = [];
  const code = inlineCode(line.text);
  let codeIndex = 0;
  for (const match of line.text.matchAll(LINKS)) {
    const start = match.index;
    const end = start + match[0].length;
    while (code[codeIndex] && (code[codeIndex]?.end ?? 0) <= start) codeIndex++;
    if (
      (code[codeIndex]?.start ?? Infinity) <= start ||
      match[1] === "!" ||
      match[0].includes("\0") ||
      escaped(line.text, start)
    )
      continue;
    const label = match[2] ?? match[6] ?? "";
    const destination = match[3] ?? match[4];
    const refLabel = match[5] || label;
    const location = { label, start: line.start + start, end: line.start + end, line };
    if (match[6] !== undefined) {
      result.push({ ...location, syntax: "autolink", target: match[6] });
    } else if (destination !== undefined) {
      result.push({ ...location, syntax: "inline", target: destination });
    } else if (/^(?:\^|@|-@)/u.test(label) && match[5] === undefined) {
      result.push({ ...location, syntax: "citation", target: label });
    } else if (match[5] !== undefined || definitions.has(referenceKey(refLabel))) {
      result.push({ ...location, syntax: "reference", target: refLabel });
    }
  }
  return result;
}

function headingOnLine(line: SourceLine, next: SourceLine | undefined): MarkdownHeading | null {
  const text = line.text.replace(/\0+/gu, " ");
  const match = /^ {0,3}(#{1,6})(?:[\t ]+|$)(.*)$/u.exec(text);
  if (match?.[1] && match[2] !== undefined) {
    const title = match[2].replace(/(?:^|[\t ])#+[\t ]*$/u, "").trim();
    return { level: match[1].length, title, start: line.start, end: line.end };
  }
  // Single-line Setext headings. Avoid turning list items or blockquotes into headings.
  if (next && /^ {0,3}[^\s>#*+\-`~<[|]/u.test(text)) {
    const underline = /^ {0,3}(=+|-+)[\t ]*$/u.exec(next.text)?.[1];
    if (underline)
      return {
        level: underline.startsWith("=") ? 1 : 2,
        title: text.trim(),
        start: line.start,
        end: next.end,
      };
  }
  return null;
}

export function scanMarkdown(lines: readonly SourceLine[], textEnd: number) {
  const visible: SourceLine[] = [];
  const fences: Range[] = [];
  let fence:
    | { readonly start: number; readonly marker: string; readonly length: number }
    | undefined;
  let comment = false;
  for (const line of lines) {
    // Recognize indented and container-prefixed fences conservatively as examples too.
    const marker = /^[\t ]*(?:>[\t ]*)*(?:(?:[-+*]|\d+[.)])[\t ]+)?(`{3,}|~{3,})(.*)$/u.exec(
      line.text
    );
    const run = marker?.[1];
    const rest = marker?.[2] ?? "";
    if (fence) {
      if (run && run[0] === fence.marker && run.length >= fence.length && !rest.trim()) {
        fences.push({ start: fence.start, end: line.end });
        fence = undefined;
      }
    } else if (!comment && run?.[0] && (run[0] === "~" || !rest.includes("`"))) {
      fence = { start: line.start, marker: run[0], length: run.length };
    } else if (comment || !/^(?: {4}|\t)/u.test(line.text)) {
      const masked = maskComments(line.text, comment);
      comment = masked.open;
      visible.push(masked.text === line.text ? line : { ...line, text: masked.text });
    }
  }
  if (fence) fences.push({ start: fence.start, end: textEnd });

  const headings: MarkdownHeading[] = [];
  const definitions = new Map<string, Definition>();
  const content: SourceLine[] = [];
  let underlineStart: number | undefined;
  for (const [index, line] of visible.entries()) {
    if (line.start === underlineStart) continue;
    const def = DEFINITION.exec(line.text);
    const target = def?.[2] ?? def?.[3];
    if (def?.[1] && target !== undefined && !def[1].startsWith("^") && !def[0].includes("\0")) {
      const key = referenceKey(def[1]);
      if (!definitions.has(key)) definitions.set(key, { target, start: line.start, end: line.end });
      continue;
    }
    if (/^ {0,3}\[\^[^\]]+\]:/u.test(line.text)) continue;
    const next = visible[index + 1];
    const heading = headingOnLine(line, next?.start === line.end ? next : undefined);
    if (heading) {
      headings.push(heading);
      if (heading.end !== line.end) underlineStart = line.end;
    }
    content.push(line);
  }
  return {
    headings,
    fences,
    definitions,
    links: content.flatMap((line) => linksOnLine(line, definitions)),
  };
}

export function indexRoute(line: string, rawTarget: string): Omit<IndexRoute, "locator"> | null {
  const match =
    /^- \[[^\]]+\]\(([^)]+)\):[\t ]*(MUST READ FOR|READ WHEN|CONSULT WHEN)[\t ]+(\S.*)$/u.exec(
      line
    );
  if (!match || match[1] !== rawTarget || !match[3] || line.includes("\0")) return null;
  const desc = match[3].trim();
  const separator = /[\t ]+—[\t ]+/u.exec(desc);
  const modality =
    match[2] === "MUST READ FOR"
      ? "required"
      : match[2] === "READ WHEN"
        ? "conditional"
        : "optional";
  const scope = separator ? desc.slice(0, separator.index) : desc;
  const description = separator ? desc.slice(separator.index + separator[0].length) : null;
  return { modality, scope, description };
}
