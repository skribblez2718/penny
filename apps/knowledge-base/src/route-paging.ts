import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { RouteIdentity } from "./route.js";
import { ROUTE_SOURCE_BYTES, type RouteRequest } from "./route-contract.js";
import { Neo4jError } from "./neo4j.js";

type CursorBinding = RouteIdentity | { worktreeId: string; digest: string };
function epoch(id: CursorBinding) {
  return "generationId" in id ? id.generationId : `wc-${id.digest}`;
}

export function createRouteCursors() {
  const key = randomBytes(32);
  function mint(
    request: Exclude<RouteRequest, { action: "impact" }>,
    id: CursorBinding,
    position: string
  ) {
    const selector =
      request.action === "source"
        ? [request.action, request.path]
        : request.action === "lookup"
          ? [request.action, request.by, request.value]
          : [request.action, request.query];
    const mac = createHmac("sha256", key)
      .update(JSON.stringify([selector, id, position]))
      .digest("base64url");
    return `${epoch(id)}.${position}.${mac}`;
  }
  function position(
    request: Exclude<RouteRequest, { action: "impact" }>,
    id: CursorBinding
  ): string | undefined {
    if (!("continuation" in request) || request.continuation === undefined) return undefined;
    const match =
      /^([a-f0-9-]{36}|wc-[a-f0-9]{64})\.([A-Za-z0-9_:+@/#-]{1,140})\.([A-Za-z0-9_-]{43})$/u.exec(
        request.continuation
      );
    if (!match || match[0] !== request.continuation || !match[2])
      throw new Neo4jError("invalid-input");
    if (match[1] !== epoch(id)) throw new Neo4jError("stale");
    if (
      !timingSafeEqual(Buffer.from(request.continuation), Buffer.from(mint(request, id, match[2])))
    )
      throw new Neo4jError("invalid-input");
    return match[2];
  }

  return { mint, position };
}

export function sourcePage(text: string, cursor: string | undefined) {
  const bytes = Buffer.from(text, "utf8");
  const byteStart = cursor === undefined ? 0 : Number(cursor);
  if (
    !Number.isSafeInteger(byteStart) ||
    byteStart < 0 ||
    (cursor !== undefined && byteStart >= bytes.length)
  )
    throw new Neo4jError("invalid-input");
  let byteEnd = Math.min(bytes.length, byteStart + ROUTE_SOURCE_BYTES);
  while (((bytes[byteEnd] ?? 0) & 0xc0) === 0x80) byteEnd--;
  const complete = byteEnd === bytes.length;
  return {
    byteStart,
    byteEnd,
    complete,
    text: bytes.subarray(byteStart, byteEnd).toString("utf8"),
    instruction: complete
      ? "End of this original. If paged, retain and read every preceding part; this does not complete other required reads."
      : "Original incomplete: call next and read all parts before reliance.",
  };
}
