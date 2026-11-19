import type { RouteResult } from "../src/route.js";
import { insist, sha } from "./files.js";
import type { Evidence } from "./measure.js";

type ReadReceipt = Evidence["attempts"][number]["reads"][number];
type InputReceipt = Evidence["attempts"][number]["input"][number];

/** Call at the host's observed consumption boundary, not on tool return. */
export function consumedRange(
  original: { path: string; text: string },
  start: number,
  end: number,
  consumed: string,
  consumedMs: number
): ReadReceipt {
  const bytes = Buffer.from(original.text);
  insist(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end >= start &&
      end <= bytes.length &&
      Number.isFinite(consumedMs) &&
      consumedMs >= 0 &&
      bytes.subarray(start, end).equals(Buffer.from(consumed)),
    "Consumed source does not match the pinned original range"
  );
  return { path: original.path, digest: sha(bytes), start, end, consumedMs };
}

/** T07 adapter; discovery hits and stale/error results are not read receipts. */
export function graphReadReceipt(
  original: { path: string; text: string },
  result: RouteResult,
  consumed: string,
  consumedMs: number
): ReadReceipt {
  insist(
    result.status === "source" && result.freshness === "verified-current",
    "Expected a verified T07 source page"
  );
  insist(
    result.path === original.path &&
      result.text === consumed &&
      result.locator.digest === sha(original.text),
    "T07 page or consumed text does not match the pinned original"
  );
  return consumedRange(original, result.byteStart, result.byteEnd, consumed, consumedMs);
}

/** Pi normalized usage: count context sent, including cached portions, not just billed input. */
export function modelReceipt(
  request: string,
  model: string,
  usage: { input: number; cacheRead: number; cacheWrite: number },
  observedMs: number
): InputReceipt {
  insist(
    [usage.input, usage.cacheRead, usage.cacheWrite].every(
      (n) => Number.isSafeInteger(n) && n >= 0
    ) &&
      Number.isFinite(observedMs) &&
      observedMs >= 0,
    "Invalid or incomplete normalized provider usage"
  );
  const consumedTokens = usage.input + usage.cacheRead + usage.cacheWrite;
  insist(
    Number.isSafeInteger(consumedTokens) && consumedTokens > 0,
    "No usable input context accounting"
  );
  return { request, model, observedMs, consumedTokens };
}
