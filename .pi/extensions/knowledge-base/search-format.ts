import { Type, type Static, type TSchema } from "typebox";
import { Value } from "typebox/value";
import { isEligibleMarkdownPath } from "../../../apps/knowledge-base/src/corpus-path.js";
import {
  ROUTE_DISCOVERY_BYTES,
  ROUTE_MAX_CANDIDATES,
  ROUTE_MAX_RESULTS,
  RouteRequestSchema,
} from "../../../apps/knowledge-base/src/route-contract.js";

const prefix = "Verified current; ";
// The route budgets the receipt including its instruction. Allow for the display label.
const maxFullBytes = ROUTE_DISCOVERY_BYTES + `${prefix}semantic discovery: no-match. \n`.length;
const detailHint = " Compact leads; use action=lookup, by=section, value=hit.id for detail.";

// This is a display-wire recognizer, not a route or evidence verifier. Unknown fields
// fall through to FULL rather than losing information from a newer receipt.
const closed = { additionalProperties: false };
const nullable = <T extends TSchema>(value: T) => Type.Union([value, Type.Null()]);
const string = Type.String();
const id = Type.String({ pattern: "^[A-Za-z0-9._:/#@+-]{1,512}$" });
const sectionId = Type.String({ minLength: 72, maxLength: 72, pattern: "^section:[a-f0-9]{64}$" });
const digest = Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]{64}$" });
const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const locator = Type.Object(
  {
    path: Type.String({ minLength: 1 }),
    digest,
    start: count,
    end: count,
    byteStart: count,
    byteEnd: count,
    startLine: positive,
    endLine: positive,
  },
  closed
);
const trigger = Type.Union([
  Type.Literal("not-a-protocol"),
  Type.Literal("not-verified-by-discovery"),
]);
const relationshipBase = { id, from: id, to: id, source: locator };
const unresolved = Type.Object(
  {
    status: Type.Literal("unresolved"),
    reason: Type.Union([
      Type.Literal("external"),
      Type.Literal("unsafe-target"),
      Type.Literal("outside-admitted-roots"),
      Type.Literal("excluded-target"),
      Type.Literal("not-admitted"),
      Type.Literal("missing-anchor"),
      Type.Literal("undefined-reference"),
      Type.Literal("citation"),
    ]),
  },
  closed
);
const relationship = Type.Union([
  Type.Object(
    {
      ...relationshipBase,
      kind: Type.Union([Type.Literal("explicit"), Type.Literal("unresolved-reference")]),
      reason: Type.Literal("authored reference"),
      referenceId: id,
      syntax: Type.Union([
        Type.Literal("inline"),
        Type.Literal("reference"),
        Type.Literal("citation"),
        Type.Literal("autolink"),
      ]),
      definition: nullable(locator),
      authored: nullable(
        Type.Object(
          {
            modality: Type.Union([
              Type.Literal("required"),
              Type.Literal("conditional"),
              Type.Literal("optional"),
            ]),
            applicability: Type.Literal("not-evaluated"),
            scope: nullable(string),
            locator,
            quotation: nullable(string),
          },
          closed
        )
      ),
      target: Type.Union([
        Type.Object(
          { status: Type.Literal("resolved"), locator, sectionId: nullable(sectionId) },
          closed
        ),
        unresolved,
      ]),
      trigger: Type.Union([trigger, Type.Literal("unresolved")]),
    },
    closed
  ),
  Type.Object(
    {
      ...relationshipBase,
      kind: Type.Literal("inferred"),
      reason: Type.Literal("model-inferred lead; not an authored route"),
      target: Type.Object({ locator }, closed),
      trigger,
    },
    closed
  ),
  Type.Object(
    {
      ...relationshipBase,
      kind: Type.Literal("entity-mention"),
      reason: Type.Literal("supported mention; not an authored route"),
      trigger,
    },
    closed
  ),
  Type.Object(
    {
      ...relationshipBase,
      kind: Type.Literal("model-span"),
      reason: Type.Literal("supported model span; not an authored route"),
      trigger,
    },
    closed
  ),
]);
const hit = Type.Object(
  {
    id: sectionId,
    locator,
    scope: locator,
    heading: nullable(string),
    headingLocator: nullable(locator),
    anchor: nullable(string),
    parentId: nullable(sectionId),
    previousId: nullable(sectionId),
    nextId: nullable(sectionId),
    trigger,
    reason: Type.Union([
      Type.Literal("lexical match"),
      Type.Literal("model-ranked candidate"),
      Type.Literal("unscored candidate"),
    ]),
    scoredExcerptLocator: Type.Optional(locator),
    score: Type.Optional(Type.Number()),
    relationships: Type.Array(relationship),
    relatedPageIncomplete: Type.Boolean(),
  },
  closed
);
const branch = { retrieved: count, eligible: count, truncated: Type.Boolean() };
const candidateProvenance = Type.Object(
  {
    basis: Type.Union([
      Type.Literal("hybrid-rrf-qwen"),
      Type.Literal("lexical-seeded-qwen"),
      Type.Literal("lexical-seeded-sdk-chat"),
    ]),
    lexical: Type.Object(branch, closed),
    dense: Type.Optional(
      Type.Object({ ...branch, encoder: Type.Object({ id, fingerprint: digest }, closed) }, closed)
    ),
    eligibleUnion: count,
    selectedCount: count,
    ranks: Type.Array(
      Type.Object(
        { id: sectionId, lexicalRank: Type.Optional(positive), denseRank: Type.Optional(positive) },
        closed
      ),
      { maxItems: ROUTE_MAX_CANDIDATES }
    ),
  },
  closed
);
const fullReceipt = Type.Object(
  {
    freshness: Type.Literal("verified-current"),
    identity: Type.Object(
      {
        corpus: Type.Object({ worktreeId: digest, revision: digest }, closed),
        generationId: Type.String({
          minLength: 36,
          maxLength: 36,
          pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
        }),
        indexIdentity: digest,
      },
      closed
    ),
    indexEnrichment: Type.Union([
      Type.Null(),
      Type.Object({ modelId: string, fingerprint: digest }, closed),
      Type.Object(
        {
          modelId: Type.Null(),
          modelIds: Type.Array(string, { minItems: 2, maxItems: 128 }),
          fingerprint: digest,
        },
        closed
      ),
    ]),
    closure: Type.Literal("not-evaluated"),
    status: Type.Union([Type.Literal("ok"), Type.Literal("partial"), Type.Literal("no-match")]),
    mode: Type.Union([Type.Literal("lexical"), Type.Literal("semantic")]),
    hits: Type.Array(hit, { maxItems: ROUTE_MAX_RESULTS }),
    candidateLimitReached: Type.Boolean(),
    model: Type.Optional(Type.String({ minLength: 1 })),
    semanticCoverage: Type.Optional(
      Type.Object(
        {
          retrieved: count,
          evaluated: count,
          positivePairs: Type.Optional(count),
          excerptPairs: Type.Optional(count),
        },
        closed
      )
    ),
    candidateProvenance: Type.Optional(candidateProvenance),
    next: Type.Optional(RouteRequestSchema),
  },
  closed
);

type FullReceipt = Static<typeof fullReceipt>;
type Locator = Static<typeof locator>;

function ordered(span: Locator): boolean {
  return span.start <= span.end && span.byteStart <= span.byteEnd && span.startLine <= span.endLine;
}

function covers(outer: Locator, inner: Locator): boolean {
  return (
    ordered(outer) &&
    ordered(inner) &&
    outer.path === inner.path &&
    outer.digest === inner.digest &&
    outer.start <= inner.start &&
    outer.end >= inner.end &&
    outer.byteStart <= inner.byteStart &&
    outer.byteEnd >= inner.byteEnd &&
    outer.startLine <= inner.startLine &&
    outer.endLine >= inner.endLine
  );
}

function consistent(receipt: FullReceipt): boolean {
  const {
    status,
    mode,
    hits,
    next,
    candidateLimitReached,
    model,
    semanticCoverage,
    candidateProvenance,
  } = receipt;
  if (
    status !== "partial" &&
    (candidateLimitReached || hits.some((hit) => hit.relatedPageIncomplete) || next !== undefined)
  )
    return false;
  if ((status === "no-match" && hits.length !== 0) || (status === "ok" && hits.length === 0))
    return false;
  if (next !== undefined && (!("continuation" in next) || next.continuation === undefined))
    return false;
  if (mode === "semantic") {
    if (model === undefined || semanticCoverage === undefined || candidateProvenance === undefined)
      return false;
    if (
      (candidateProvenance.basis === "hybrid-rrf-qwen") !==
      (candidateProvenance.dense !== undefined)
    )
      return false;
  } else if (
    model !== undefined ||
    semanticCoverage !== undefined ||
    candidateProvenance !== undefined
  )
    return false;
  return hits.every(
    ({
      locator,
      scope,
      heading,
      headingLocator,
      anchor,
      trigger,
      reason,
      scoredExcerptLocator,
      score,
    }) =>
      isEligibleMarkdownPath(locator.path) &&
      covers(scope, locator) &&
      (headingLocator === null || covers(locator, headingLocator)) &&
      (scoredExcerptLocator === undefined || covers(locator, scoredExcerptLocator)) &&
      (trigger !== "not-verified-by-discovery" ||
        (mode === "lexical" && heading === null && anchor === null)) &&
      (mode === "lexical"
        ? reason === "lexical match" && scoredExcerptLocator === undefined
        : reason !== "lexical match" && score === undefined)
  );
}

// Keep relationship warnings and scope qualifiers, not locators or quotations.
// Exact lookup can supply detail under its own bounds and authority checks.
function relationshipFlags(link: Static<typeof relationship>) {
  const { id, kind, reason, trigger } = link;
  if (!("authored" in link)) return { id, kind, reason, trigger };
  const { authored, target } = link;
  return {
    id,
    kind,
    reason,
    trigger,
    authored: authored && {
      modality: authored.modality,
      applicability: authored.applicability,
      scope: authored.scope,
    },
    target: target.status === "unresolved" ? target : { status: target.status },
  };
}

function compactHit(lead: Static<typeof hit>) {
  const {
    id,
    heading,
    reason,
    trigger,
    score,
    scoredExcerptLocator,
    relatedPageIncomplete,
    relationships,
  } = lead;
  const { path, digest } = lead.locator;
  return {
    id,
    heading,
    reason,
    path,
    digest,
    trigger,
    relatedPageIncomplete,
    score,
    scoredExcerptLocator,
    ...(relationships.length === 0 ? {} : { relationships: relationships.map(relationshipFlags) }),
  };
}

/** Project one canonical FULL KB search block; return all other text byte-for-byte. */
export function compactSearchText(fullText: string): string {
  if (
    !fullText.startsWith(prefix) ||
    fullText.length > maxFullBytes ||
    Buffer.byteLength(fullText) > maxFullBytes
  )
    return fullText;
  const separator = fullText.indexOf("\n");
  if (separator < 0) return fullText;
  const header = fullText.slice(0, separator);
  const body = fullText.slice(separator + 1);
  try {
    const parsed: unknown = JSON.parse(body);
    if (!Value.Check(fullReceipt, parsed) || !consistent(parsed)) return fullText;
    const label = `${prefix}${parsed.mode} discovery: ${parsed.status}. `;
    // Round trip only after checking shape. This rejects duplicate keys, alternate
    // encodings and trailing data without normalizing noncanonical input.
    if (
      !header.startsWith(label) ||
      !header.slice(label.length).trim() ||
      /\p{Cc}/u.test(header) ||
      JSON.stringify(parsed) !== body
    )
      return fullText;
    if (!parsed.hits.length) return fullText; // Already in compact form; no detail to look up.
    const compact = `${header}${detailHint}\n${JSON.stringify({ ...parsed, hits: parsed.hits.map(compactHit) })}`;
    return Buffer.byteLength(compact) < Buffer.byteLength(fullText) ? compact : fullText;
  } catch {
    // An unsupported serialization is not a route error or a new route result.
    return fullText;
  }
}
