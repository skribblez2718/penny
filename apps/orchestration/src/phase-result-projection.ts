import { Type, type Static } from "typebox";

import type { ArtifactReader } from "./artifact-store.js";
import {
  ConfidenceSchema,
  JsonValueSchema,
  validateContract,
  type ArtifactRef,
  type InputArtifacts,
  type JsonValue,
} from "./contracts.js";

/** Host code, never a task/model-selected parser. Identity participates in registration binding. */
export const PhaseResultProjectionDeclarationV1Schema = Type.Object(
  {
    schema_id: Type.String({ pattern: "^penny\\.[a-z0-9-]+\\.v1$" }),
    schema_version: Type.Literal(1),
    registration_name: Type.String({ minLength: 1 }),
    state_id: Type.String({ minLength: 1 }),
    agent: Type.String({ minLength: 1 }),
    result_schema_id: Type.String({ minLength: 1 }),
    result_schema_version: Type.Literal(1),
  },
  { additionalProperties: false }
);
export type PhaseResultProjectionDeclarationV1 = Readonly<
  Static<typeof PhaseResultProjectionDeclarationV1Schema>
>;

export const PhaseResultProjectionV1Schema = Type.Object(
  {
    confidence: ConfidenceSchema,
    details: Type.Record(Type.String(), JsonValueSchema),
  },
  { additionalProperties: false }
);
export type PhaseResultProjectionV1 = Readonly<Static<typeof PhaseResultProjectionV1Schema>>;

export interface PhaseResultProjectorV1 {
  readonly declaration: PhaseResultProjectionDeclarationV1;
  /** Pure transient view of exact captured bytes and owner-selected operands. No state/receipt writes. */
  project(input: {
    readonly bytes: Uint8Array;
    readonly source: ArtifactRef;
    readonly inputArtifacts: InputArtifacts;
    readonly artifacts: Pick<ArtifactReader, "readById" | "refById">;
  }): PhaseResultProjectionV1;
}

export function validatePhaseResultProjector(input: {
  readonly projector: PhaseResultProjectorV1;
  readonly registrationName: string;
  readonly stateId: string;
  readonly agent: string;
  readonly resultSchemaId: string;
  readonly resultSchemaVersion: number;
}): void {
  const declaration = validateContract(
    PhaseResultProjectionDeclarationV1Schema,
    input.projector.declaration,
    "phase result projection declaration"
  );
  if (
    typeof input.projector.project !== "function" ||
    declaration.registration_name !== input.registrationName ||
    declaration.state_id !== input.stateId ||
    declaration.agent !== input.agent ||
    declaration.result_schema_id !== input.resultSchemaId ||
    declaration.result_schema_version !== input.resultSchemaVersion
  ) {
    throw new Error("phase result projection is missing or misbound");
  }
}

type RoutingSummary = {
  readonly confidence: "CERTAIN" | "PROBABLE" | "POSSIBLE" | "UNCERTAIN";
  readonly details: Record<string, JsonValue>;
};

function normalizeRoutingObject(
  parsed: Record<string, JsonValue>,
  outerConfidence?: "CERTAIN" | "PROBABLE" | "POSSIBLE" | "UNCERTAIN"
): RoutingSummary | undefined {
  const innerConfidence = parsed.confidence;
  let confidence: RoutingSummary["confidence"];
  try {
    confidence = validateContract(
      ConfidenceSchema,
      innerConfidence ?? outerConfidence ?? "UNCERTAIN",
      "routing SUMMARY confidence"
    );
  } catch {
    return undefined;
  }
  if (
    innerConfidence !== undefined &&
    outerConfidence !== undefined &&
    innerConfidence !== outerConfidence
  ) {
    return undefined;
  }
  const { confidence: _transportConfidence, ...details } = parsed;
  return { confidence, details };
}

export function normalizeTrustedRoutingCompletion(input: {
  readonly confidence?: "CERTAIN" | "PROBABLE" | "POSSIBLE" | "UNCERTAIN";
  readonly details?: Record<string, JsonValue>;
}): RoutingSummary | undefined {
  if (input.details === undefined) return undefined;
  return normalizeRoutingObject(input.details, input.confidence);
}

export function parsePersistedRoutingSummary(text: string): RoutingSummary | undefined {
  const withoutTrailingNewline = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (withoutTrailingNewline.endsWith("\n")) return undefined;
  const lines = withoutTrailingNewline.split("\n");
  if (lines.filter((line) => line.startsWith("SUMMARY:")).length !== 1) return undefined;
  const finalLine = lines.at(-1);
  // Horizontal separator whitespace is framing, not semantic content. Keep the
  // unique final-line requirement; do not trim or salvage malformed JSON/prose.
  const match = finalLine?.match(/^SUMMARY:[ \t]*(\{[^\n]*\})$/u);
  if (match?.[1] === undefined) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(match[1]);
  } catch {
    return undefined;
  }
  try {
    const parsed = validateContract(JsonValueSchema, value, "persisted SUMMARY");
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return normalizeRoutingObject(parsed);
  } catch {
    return undefined;
  }
}

export function parsePersistedPhaseObject(text: string): Record<string, JsonValue> | undefined {
  const candidate = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (candidate.length === 0 || candidate.endsWith("\n")) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(candidate);
  } catch {
    return undefined;
  }
  try {
    const parsed = validateContract(JsonValueSchema, value, "persisted phase JSON");
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}
