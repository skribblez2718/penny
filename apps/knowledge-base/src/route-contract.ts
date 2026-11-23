import { Type, type Static } from "typebox";

export const ROUTE_MAX_RESULTS = 8;
export const ROUTE_MAX_TERMS = 24;
export const ROUTE_MAX_CANDIDATES = 8;
export const ROUTE_SOURCE_BYTES = 8192;
export const ROUTE_DISCOVERY_BYTES = 48 * 1024;

const closed = { additionalProperties: false };
const limit = Type.Optional(
  Type.Integer({
    minimum: 1,
    maximum: ROUTE_MAX_RESULTS,
    description: "Maximum results or relationships, default 4.",
  })
);
const continuation = Type.Optional(
  Type.String({
    maxLength: 300,
    minLength: 1,
    description: "Opaque continuation from the preceding result for the same action and selector.",
  })
);

const impactPath = Type.String({ minLength: 1, maxLength: 1024 });
const impactGeneration = Type.Optional(
  Type.String({
    pattern: "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
    description:
      "Optional fence from an observed generation receipt; not Git HEAD or a source digest.",
  })
);

export const RouteRequestSchema = Type.Union([
  Type.Object(
    {
      action: Type.Literal("impact"),
      paths: Type.Array(impactPath, {
        minItems: 1,
        maxItems: 8,
        uniqueItems: true,
        description:
          "Exact changed admitted Markdown paths, including both endpoints for a rename. No globs.",
      }),
      renames: Type.Optional(
        Type.Array(Type.Object({ from: impactPath, to: impactPath }, closed), {
          maxItems: 4,
          description: "Optional caller-declared rename pairs with both endpoints in paths.",
        })
      ),
      expectedCurrentGenerationId: impactGeneration,
      expectedPreviousGenerationId: impactGeneration,
    },
    closed
  ),
  Type.Object(
    {
      action: Type.Literal("lookup"),
      by: Type.Union([
        Type.Literal("path"),
        Type.Literal("section"),
        Type.Literal("entity"),
        Type.Literal("reference"),
        Type.Literal("backlinks"),
      ]),
      value: Type.String({
        minLength: 1,
        maxLength: 1024,
        description:
          "Exact admitted relative Markdown path, section ID, case-sensitive entity name, or reference ID as appropriate. Backlinks takes a path.",
      }),
      limit,
      continuation,
    },
    closed
  ),
  Type.Object(
    {
      action: Type.Literal("search"),
      query: Type.String({
        minLength: 1,
        maxLength: 1000,
        description: "Task phrasing; do not include private or secret inputs.",
      }),
      mode: Type.Optional(
        Type.Union([Type.Literal("lexical"), Type.Literal("semantic")], {
          description:
            "Omit for the host default: semantic in a trusted interactive primary configured for local Qwen, otherwise normally lexical. Installed semantic search requires the protected PENNY_KB_LOCAL_SEARCH=1 opt-in; without it the request fails visibly, with no dialog or lexical fallback. Lexical uses neither retrieval model. SDK host authorization is separate.",
        })
      ),
      limit,
    },
    closed
  ),
  Type.Object(
    {
      action: Type.Literal("source"),
      path: Type.String({
        minLength: 1,
        maxLength: 1024,
        description: "Exact admitted relative Markdown path. Read all parts before relying on it.",
      }),
      continuation,
    },
    closed
  ),
]);

export type RouteRequest = Static<typeof RouteRequestSchema>;
