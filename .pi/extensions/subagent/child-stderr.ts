import { stripVTControlCharacters } from "node:util";
import { DEFAULT_MAX_BYTES } from "@earendil-works/pi-coding-agent";

// Diagnostic disclosure limits, not worker execution/liveness limits.
export const CHILD_STDERR_EXCERPT_CHARS = 2048;
const CHILD_STDERR_EXCERPT_LINES = 12;
const REDACTED = "[REDACTED]";
const OMITTED = "[child stderr omitted: capture limit exceeded]";

function plainText(value: string): string {
  return Array.from(stripVTControlCharacters(value), (character) => {
    // Remove C0/C1 controls and invisible format controls (including bidi).
    return character === "\n" || character === "\t" || !/[\p{Cc}\p{Cf}]/u.test(character)
      ? character
      : "";
  }).join("");
}

/** Sanitize the complete bounded capture before truncation or publication. */
export function sanitizeChildStderr(text: string, environment: NodeJS.ProcessEnv): string {
  if (Buffer.byteLength(text, "utf8") > DEFAULT_MAX_BYTES) return OMITTED;
  const secrets = Object.entries(environment)
    .filter(
      ([name, value]) =>
        /secret|token|password|passwd|api[_-]?key|credential|private[_-]?key|authorization/i.test(
          name
        ) &&
        value !== undefined &&
        value.length > 0
    )
    .flatMap(([, value]) => (value === undefined ? [] : [value, plainText(value)]))
    .filter((value) => value.length > 0)
    .sort((left, right) => right.length - left.length);
  let safe = text;
  for (const secret of secrets) safe = safe.split(secret).join(REDACTED);
  safe = plainText(safe);
  for (const secret of secrets) safe = safe.split(secret).join(REDACTED);
  safe = safe
    // Withhold entire URLs: arbitrary query names, fragments and userinfo can carry secrets.
    .replace(/(?:\b[a-z][a-z0-9+.-]*:)?(?:\\?\/){2}[^\s<>"']*/gi, "[REDACTED URL]")
    .replace(/\b(Bearer|Basic)\s+[^\n]*/gi, "$1 [REDACTED]")
    // Withhold the remainder after a credential assignment, including multiline values.
    // Requiring an assignment preserves ordinary diagnostics such as "No API key found".
    .replace(
      /\b(?:[\w-]*(?:secret|token|password|passwd|api[_ -]?key|credential|private[_ -]?key|authorization)[\w-]*)["']?\s*[:=][\s\S]*/gi,
      REDACTED
    )
    .replace(
      /--[\w-]*(?:secret|token|password|passwd|api-key|credential|private-key)[\w-]*\s+[\s\S]*/gi,
      REDACTED
    )
    .replace(/\bsk-[a-z0-9_-]+/gi, REDACTED)
    .trim();
  const lines = safe.split("\n");
  const excerpt = lines.slice(0, CHILD_STDERR_EXCERPT_LINES).join("\n");
  const truncated =
    lines.length > CHILD_STDERR_EXCERPT_LINES || excerpt.length > CHILD_STDERR_EXCERPT_CHARS;
  const notice = "\n[child stderr truncated]";
  return truncated
    ? excerpt.slice(0, CHILD_STDERR_EXCERPT_CHARS - notice.length) + notice
    : excerpt;
}

/** Raw bytes stay private and never enter streaming result details or logs. */
export class ChildStderrCapture {
  private chunks: Buffer[] = [];
  private bytes = 0;
  private overflow = false;

  append(chunk: Buffer): void {
    if (this.overflow || chunk.length === 0) return;
    if (chunk.length > DEFAULT_MAX_BYTES - this.bytes) {
      // A cut capture can split a secret, URL, escape sequence or credential label.
      this.overflow = true;
      this.chunks = [];
      return;
    }
    this.bytes += chunk.length;
    this.chunks.push(Buffer.from(chunk));
  }

  finish(environment: NodeJS.ProcessEnv): string {
    const safe = this.overflow
      ? OMITTED
      : sanitizeChildStderr(Buffer.concat(this.chunks, this.bytes).toString("utf8"), environment);
    this.chunks = [];
    this.bytes = 0;
    return safe;
  }
}
