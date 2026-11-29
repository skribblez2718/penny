import Type, { type Static } from "typebox";
import Value from "typebox/value";

const closed = { additionalProperties: false };
const text = Type.String({ pattern: "\\S" });
const byte = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const range = Type.Object({ start: byte, end: byte }, closed);
const spanFields = {
  sectionId: text,
  path: text,
  digest: Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]+$" }),
  section: range,
  absolute: range,
  quote: text,
};
const span = Type.Object(spanFields, closed);
const evidence = Type.Object(
  { ...spanFields, role: Type.Union([Type.Literal("support"), Type.Literal("context")]) },
  closed
);
const common = { id: text, evidence: Type.Array(evidence, { minItems: 1 }) };
const senseKind = Type.Union([Type.Literal("sense"), Type.Literal("reviewed-sense")]);
const endpoint = Type.Object(
  {
    kind: Type.Union([
      senseKind,
      Type.Literal("mention"),
      Type.Literal("instance"),
      Type.Literal("unresolved"),
    ]),
    id: text,
  },
  closed
);
const senseRef = Type.Object({ kind: senseKind, id: text }, closed);
const actor = Type.Union([endpoint, Type.Null()]);
const entity = { ...common, entityType: text, label: text, scope: text };
const qualifiers = { scope: text, conditions: Type.Array(text), exceptions: Type.Array(text) };
const side = Type.Object({ identity: endpoint, anchor: span }, closed);
const proposal = Type.Union([
  Type.Object(
    { ...common, kind: Type.Literal("mention"), occurrence: span, referent: actor },
    closed
  ),
  Type.Object({ ...entity, kind: Type.Literal("sense"), definition: text }, closed),
  Type.Object(
    {
      ...entity,
      kind: Type.Literal("instance"),
      identifier: span,
      sense: Type.Union([senseRef, Type.Null()]),
    },
    closed
  ),
  Type.Object(
    {
      ...common,
      ...qualifiers,
      kind: Type.Literal("route"),
      actor,
      target: text,
      modality: Type.Union([
        Type.Literal("required"),
        Type.Literal("conditional"),
        Type.Literal("optional"),
      ]),
    },
    closed
  ),
  Type.Object(
    {
      ...common,
      ...qualifiers,
      kind: Type.Literal("claim"),
      actor,
      subject: endpoint,
      predicate: text,
      object: endpoint,
      force: Type.Union([Type.Literal("asserted"), Type.Literal("must"), Type.Literal("may")]),
      mode: Type.Union([
        Type.Literal("rule"),
        Type.Literal("default"),
        Type.Literal("event"),
        Type.Literal("description"),
      ]),
      polarity: Type.Union([Type.Literal("positive"), Type.Literal("negative")]),
    },
    closed
  ),
  Type.Object(
    {
      ...common,
      kind: Type.Literal("identity-change"),
      operation: Type.Union([Type.Literal("alias"), Type.Literal("merge"), Type.Literal("split")]),
      scope: text,
      from: Type.Array(side, { minItems: 1 }),
      to: Type.Array(side, { minItems: 1 }),
    },
    closed
  ),
]);
const envelope = Type.Object(
  {
    version: Type.Literal(1),
    namespace: text,
    inputPin: text,
    proposals: Type.Array(Type.Unknown()),
  },
  closed
);

type ReadonlyTree<T> = T extends object ? { readonly [K in keyof T]: ReadonlyTree<T[K]> } : T;
export type SemanticSpan = ReadonlyTree<Static<typeof span>>;
export type SemanticEndpoint = ReadonlyTree<Static<typeof endpoint>>;
export type SemanticProposal = ReadonlyTree<Static<typeof proposal>>;

export function isEnvelope(value: unknown): value is Static<typeof envelope> {
  return Value.Check(envelope, value);
}

export function isProposal(value: unknown): value is SemanticProposal {
  return Value.Check(proposal, value);
}

// The deepest v1 object is a range inside an identity side's anchor. Check depth and
// duplicate decoded keys before handing a complete UTF-8 document to JSON.parse.
const maxDepth = 7;
export function decodeSemanticJson(bytes: Uint8Array): unknown {
  const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  const frames: (Set<string> | null)[] = [];
  for (const [token, stringToken, colon] of json.matchAll(
    /("(?:[^"\\]|\\.)*")([ \t\r\n]*:)?|["{}[\]]/gu
  )) {
    if (stringToken !== undefined) {
      const decoded: unknown = JSON.parse(stringToken);
      if (typeof decoded !== "string" || !decoded.isWellFormed())
        throw new Error("Invalid JSON string");
      if (colon !== undefined) {
        const object = frames.at(-1);
        if (!object || object.has(decoded)) throw new Error("Ambiguous JSON key");
        object.add(decoded);
      }
    } else if (token === "{" || token === "[") {
      if (frames.length >= maxDepth) throw new Error("JSON depth exceeded");
      frames.push(token === "{" ? new Set() : null);
    } else if (token === "}" || token === "]") frames.pop();
    else throw new Error("Invalid JSON string");
  }
  const decoded: unknown = JSON.parse(json);
  return decoded;
}
