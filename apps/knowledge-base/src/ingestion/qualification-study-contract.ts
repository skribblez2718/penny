import { types } from "node:util";
import Type, { type Static, type TSchema } from "typebox";
import Value from "typebox/value";
import { identity } from "../provenance-source.js";

const closed = { additionalProperties: false };
const literal = Type.Literal;
const key = Type.String({ pattern: "^(?!.*[\\x00-\\x1f\\x7f])\\S(?:.*\\S)?(?![\\s\\S])" });
const digest = Type.String({ minLength: 64, maxLength: 64, pattern: "^[a-f0-9]+$" });
const count = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const positive = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const gate = Type.Union([literal("bounded"), literal("unseen")]);
const arm = Type.Union([literal("clean"), literal("incremental")]);
const version = literal(1);
const config = Type.Object({ version: key, sha256: digest, maxBytesRead: positive }, closed);
const portion = Type.Object({ id: key, classId: key, sha256: digest }, closed);
const original = Type.Object(
  { id: key, root: key, version: key, sha256: digest, portions: Type.Array(portion) },
  closed
);
const corpus = Type.Object({ revision: key, originals: Type.Array(original) }, closed);
const sample = Type.Object({ portionId: key, expectedIds: Type.Array(key) }, closed);
const representedClass = Type.Object(
  {
    root: key,
    version: key,
    classId: key,
    bounded: Type.Array(sample, { minItems: 1 }),
    unseen: Type.Array(sample, { minItems: 1 }),
  },
  closed
);
const exposure = Type.Object(
  {
    sha256: digest,
    kind: Type.Union([
      literal("source-only"),
      literal("development"),
      literal("tuning"),
      literal("prior-assessment"),
      literal("unknown"),
    ]),
  },
  closed
);
const gatePolicy = Type.Object(
  {
    captureSha256: digest,
    oracleSha256: digest,
    thresholds: Type.Object(
      {
        minAssessedDocuments: positive,
        minAssessedExpected: positive,
        minExpectedMatchRate: Type.Number({ minimum: 0, maximum: 1 }),
        maxMismatches: count,
        maxCostMicrounits: count,
      },
      closed
    ),
  },
  closed
);
export const basisSchema = Type.Object(
  {
    version,
    /** Owner's unique preregistration ID; identical studies must not silently reuse a freeze. */
    studyId: key,
    kind: Type.Union([literal("real"), literal("synthetic")]),
    corpus,
    config,
    /** Pins annotation/assessment and semantic/evidence fingerprint definitions. */
    evaluationSpecSha256: digest,
    costUnit: key,
    gates: Type.Object({ bounded: gatePolicy, unseen: gatePolicy }, closed),
    classes: Type.Array(representedClass, { minItems: 1 }),
    priorExposure: Type.Array(exposure),
  },
  closed
);

const usage = Type.Union([
  Type.Object({ status: literal("unknown"), evidenceSha256: digest }, closed),
  Type.Object(
    {
      status: literal("measured"),
      bytesRead: count,
      costMicrounits: count,
      evidenceSha256: digest,
    },
    closed
  ),
]);
const terminal = Type.Union([
  literal("not-attempted"),
  literal("attempted"),
  literal("complete"),
  literal("malformed"),
  literal("partial"),
  literal("failed"),
  literal("withheld"),
]);
const document = Type.Object(
  {
    originalId: key,
    status: terminal,
    attempted: Type.Boolean(),
    executionSha256: digest,
    usage: Type.Union([usage, Type.Null()]),
  },
  closed
);
// ID is local to the assessed portion and arm. Fingerprints are owner-supplied over the
// normalized semantic content and evidence defined in the pinned evaluation spec.
const annotation = Type.Object({ id: key, semanticSha256: digest, evidenceSha256: digest }, closed);
const comparison = Type.Union([
  Type.Object({ outcome: literal("match"), expectedId: key, annotationId: key }, closed),
  Type.Object(
    {
      outcome: literal("mismatch"),
      expectedId: Type.Union([key, Type.Null()]),
      annotationId: key,
    },
    closed
  ),
  Type.Object({ outcome: literal("omission"), expectedId: key }, closed),
]);
const review = Type.Union([
  Type.Object(
    {
      portionId: key,
      status: literal("assessed"),
      assessmentSha256: digest,
      annotations: Type.Array(annotation),
      comparisons: Type.Array(comparison),
    },
    closed
  ),
  Type.Object(
    {
      portionId: key,
      status: Type.Union([literal("unassessed"), literal("uncertain")]),
      evidenceSha256: digest,
    },
    closed
  ),
]);
const observationArm = Type.Object(
  { arm, documents: Type.Array(document), reviews: Type.Array(review) },
  closed
);
const basisPin = Type.String({ pattern: "^qualification-study-v1:[a-f0-9]{64}$" });
const observationPin = Type.String({ pattern: "^qualification-observation-v1:[a-f0-9]{64}$" });
export const observationSchema = Type.Object(
  {
    version,
    basisPin,
    gate,
    config,
    captureSha256: digest,
    arms: Type.Array(observationArm, { minItems: 1, maxItems: 2 }),
  },
  closed
);

const verificationFields = {
  observationPin,
  assessorControlId: key,
  sourceVerificationSha256: digest,
  assessmentVerificationSha256: digest,
};
export const authoritySchema = Type.Object(
  {
    approval: Type.Object({ basisPin, approvalSha256: digest }, closed),
    bounded: Type.Object(verificationFields, closed),
    // The owner verifies preregistration, held-out custody/exposure and actual assessor control.
    unseen: Type.Object({ ...verificationFields, independenceVerificationSha256: digest }, closed),
  },
  closed
);

type ReadonlyTree<T> = T extends object ? { readonly [K in keyof T]: ReadonlyTree<T[K]> } : T;
export type QualificationStudyBasis = ReadonlyTree<Static<typeof basisSchema>>;
export type QualificationStudyObservation = ReadonlyTree<Static<typeof observationSchema>>;
/** Owner-supplied, already verified records. A well-formed record is not itself a grant. */
export type QualificationStudyAuthority = ReadonlyTree<Static<typeof authoritySchema>>;
export type QualificationStudyGate = Static<typeof gate>;
export type QualificationStudyArm = ReadonlyTree<Static<typeof observationArm>>;
export type QualificationStudyReview = ReadonlyTree<Static<typeof review>>;
export type QualificationStudySample = ReadonlyTree<Static<typeof sample>>;

/** Per-envelope representation budget, not an acceptance or run threshold. */
export interface QualificationStudyLimits {
  readonly maxNodes: number;
  readonly maxCodeUnits: number;
}

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
// v1 has no recursive schema. The longest path is observation -> arms -> arm -> reviews
// -> review -> comparisons -> comparison -> scalar. Reject oversized trees before schema checks.
const maxDepth = 7;

class InvalidStudyValue extends Error {}

function snapshot(input: unknown, { maxNodes, maxCodeUnits }: QualificationStudyLimits): Json {
  if (
    !Number.isSafeInteger(maxNodes) ||
    maxNodes < 1 ||
    !Number.isSafeInteger(maxCodeUnits) ||
    maxCodeUnits < 1
  )
    throw new InvalidStudyValue();
  let nodes = maxNodes;
  let units = maxCodeUnits;
  const spendText = (text: string) => {
    units -= text.length;
    if (units < 0 || !text.isWellFormed()) throw new InvalidStudyValue();
  };
  function visit(value: unknown, depth: number): Json {
    if (--nodes < 0 || depth > maxDepth) throw new InvalidStudyValue();
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0)) return value;
    if (typeof value === "string") {
      spendText(value);
      return value;
    }
    if (typeof value !== "object" || types.isProxy(value)) throw new InvalidStudyValue();
    if (Array.isArray(value)) {
      if (
        value.length > nodes ||
        Object.getPrototypeOf(value) !== Array.prototype ||
        Reflect.ownKeys(value).length !== value.length + 1
      )
        throw new InvalidStudyValue();
      const copy: Json[] = [];
      for (let i = 0; i < value.length; i++) copy.push(visit(ownData(value, i), depth + 1));
      return Object.freeze(copy);
    }
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new InvalidStudyValue();
    const keys = Object.getOwnPropertyNames(value);
    if (keys.length > nodes || Object.getOwnPropertySymbols(value).length)
      throw new InvalidStudyValue();
    const entries: [string, Json][] = [];
    for (const name of keys) {
      spendText(name);
      entries.push([name, visit(ownData(value, name), depth + 1)]);
    }
    return Object.freeze(Object.fromEntries(entries));
  }
  return visit(input, 0);
}

function ownData(object: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor?.enumerable || !("value" in descriptor)) throw new InvalidStudyValue();
  const value: unknown = descriptor.value;
  return value;
}

/** Plain decoded data only; callers bound and unambiguously decode any serialized transport. */
export function readStudyValue<T extends TSchema>(
  schema: T,
  value: unknown,
  limits: QualificationStudyLimits
): Static<T> | null {
  try {
    const copy = snapshot(value, limits);
    return Value.Check(schema, copy) ? copy : null;
  } catch (error) {
    if (error instanceof InvalidStudyValue) return null;
    throw error;
  }
}

/** Versioned content identifier, not authenticity. Record field order is immaterial; array order is pinned. */
export function studyPin(kind: string, value: object): string {
  const ordered = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(ordered);
    if (input === null || typeof input !== "object") return input;
    return Object.fromEntries(
      Object.entries(input)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, member]) => [name, ordered(member)])
    );
  };
  return identity(kind, ordered(value));
}
