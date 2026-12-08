import { isUint8Array } from "node:util/types";
import Type, { type Static } from "typebox";
import Value from "typebox/value";
import {
  cleanComponent,
  hasActiveMarkdownExtension,
  isEligibleMarkdownPath,
} from "../corpus-path.js";
import { reference } from "./work-checkpoint.js";

const closed = { additionalProperties: false };
const path = Type.String({ minLength: 1, maxLength: 4096 });
const key = Type.Union([
  Type.Object({ namespace: Type.Literal("fixture"), path }, closed),
  Type.Object({ namespace: Type.Literal("penny"), path }, closed),
  Type.Object(
    {
      namespace: Type.Literal("package"),
      packageName: Type.String({
        pattern: "^@earendil-works/[a-z0-9][a-z0-9._-]*$",
        maxLength: 214,
      }),
      // An exact installed version, not a tag or dependency range. Installation is caller-owned.
      packageVersion: Type.String({
        pattern:
          "^[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$",
        maxLength: 256,
      }),
      path,
    },
    closed
  ),
]);
const integer = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const digest = Type.String({ pattern: "^[a-f0-9]{64}$", minLength: 64, maxLength: 64 });
const pinFields = {
  key,
  role: Type.Union([Type.Literal("source"), Type.Literal("vocabulary")]),
  revision: reference,
  digest,
  byteLength: integer,
};
const pinSchema = Type.Object(pinFields, closed);
const originalSchema = Type.Object({ ...pinFields, bytes: Type.Unknown() }, closed);
const manifestSchema = Type.Object(
  { kind: Type.Union([Type.Literal("fixture"), Type.Literal("release")]), members: Type.Unknown() },
  closed
);
const locatorSchema = Type.Object(
  {
    path: Type.String(),
    digest,
    start: integer,
    end: integer,
    byteStart: integer,
    byteEnd: integer,
    startLine: integer,
    endLine: integer,
  },
  closed
);

export type CaptureSourceKey = Readonly<Static<typeof key>>;
/** `vocabulary` pins a Markdown term-definition original, not evaluator data or metadata. */
export type CapturePin = Readonly<
  Omit<Static<typeof pinSchema>, "key"> & { key: CaptureSourceKey }
>;
export interface CaptureOriginal extends CapturePin {
  readonly bytes: Uint8Array;
}
export interface CaptureManifest {
  readonly kind: Static<typeof manifestSchema>["kind"];
  readonly members: readonly CapturePin[];
}

function dataRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) &&
    Reflect.ownKeys(value).every((name) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      return typeof name === "string" && descriptor?.enumerable === true && "value" in descriptor;
    })
  );
}

export function denseList(value: unknown, size?: number): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    (size !== undefined && value.length !== size)
  )
    return false;
  if (Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, i);
    if (!descriptor || !("value" in descriptor)) return false;
  }
  return true;
}

export function readManifest(value: unknown) {
  if (!dataRecord(value) || !Value.Check(manifestSchema, value) || !denseList(value.members))
    throw new Error("Invalid capture manifest");
  return { kind: value.kind, members: value.members };
}

export function isCapturePin(value: unknown): value is CapturePin {
  return (
    dataRecord(value) &&
    dataRecord(value.key) &&
    Value.Check(pinSchema, value) &&
    value.revision.isWellFormed()
  );
}

export function isCaptureOriginal(value: unknown): value is CaptureOriginal {
  return (
    dataRecord(value) &&
    dataRecord(value.key) &&
    Value.Check(originalSchema, value) &&
    isUint8Array(value.bytes) &&
    value.revision.isWellFormed()
  );
}

export function isCaptureLocator(value: unknown): value is Static<typeof locatorSchema> {
  return dataRecord(value) && Value.Check(locatorSchema, value);
}

export function isVocabularyPath(path: string): boolean {
  return path === "docs/agents/glossary.md" || path.startsWith("docs/agents/vocabulary/");
}

export function isPackageExampleOrCodeDirectory(part: string): boolean {
  return /^(?:example|examples|code|src)$/iu.test(part);
}

export function eligibleKey(kind: CaptureManifest["kind"], source: CaptureSourceKey): boolean {
  const { path } = source;
  const parts = path.split("/");
  if (
    !path.isWellFormed() ||
    Buffer.byteLength(path) > 4096 ||
    !hasActiveMarkdownExtension(path) ||
    path.startsWith("docs/penny/") ||
    parts.length > 64 ||
    parts.some(
      (part) =>
        !cleanComponent(part) ||
        part === "." ||
        part === ".." ||
        part === ".git" ||
        part.includes("%")
    )
  )
    return false;

  if (kind === "fixture") return source.namespace === "fixture";
  if (source.namespace === "penny")
    return path.startsWith("docs/agents/") && isEligibleMarkdownPath(path);
  if (source.namespace !== "package") return false;
  return (
    path === "README.md" ||
    (path.startsWith("docs/") && !parts.slice(1, -1).some(isPackageExampleOrCodeDirectory))
  );
}
