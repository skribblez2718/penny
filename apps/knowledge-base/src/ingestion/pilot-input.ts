import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { identity, sha256 } from "../provenance-source.js";
import { captureInventory, type CaptureOriginal } from "./capture.js";
import type { PreviewPin } from "./preview.js";
import { policySchema, type ProcessorSelection } from "./processor-contract.js";
import { prepareRun, type CapturedProcessorInput } from "./processor-input.js";
import { compareRecheckManifests } from "./recheck-manifest.js";
import type { SemanticContext } from "./semantics.js";
import { reference } from "./work-checkpoint.js";
import { buildInventory } from "./work-inventory.js";

// Local pilot representation limits, separate from the owner's attempt and usage policy.
export const PILOT_FIXTURE_BYTES = 512 * 1024;
export const PILOT_RESPONSE_BYTES = 256 * 1024;
export const PILOT_OUTPUT_BYTES = 8 * 1024 * 1024;
const maxSections = 512;
const closed = { additionalProperties: false };
const document = Type.Object(
  {
    path: Type.String({ minLength: 1, maxLength: 512 }),
    revision: reference,
    digest: Type.String({ pattern: "^[a-f0-9]{64}$", minLength: 64, maxLength: 64 }),
    byteLength: Type.Integer({ minimum: 0, maximum: PILOT_FIXTURE_BYTES }),
    text: Type.String({ maxLength: PILOT_FIXTURE_BYTES }),
  },
  closed
);
const endpoint = Type.Object(
  { kind: Type.Union([Type.Literal("sense"), Type.Literal("instance")]), entityType: reference },
  closed
);
const fixtureSchema = Type.Object(
  {
    runId: reference,
    namespace: reference,
    config: reference,
    policy: policySchema,
    historical: Type.Array(document, { maxItems: maxSections }),
    target: Type.Array(document, { minItems: 1, maxItems: maxSections }),
    vocabulary: Type.Object(
      {
        originals: Type.Array(document, { maxItems: maxSections }),
        entityTypes: Type.Array(reference, { uniqueItems: true }),
        relationships: Type.Array(
          Type.Object({ predicate: reference, subject: endpoint, object: endpoint }, closed)
        ),
        reviewedSenses: Type.Array(Type.Object({ id: reference, entityType: reference }, closed)),
      },
      closed
    ),
  },
  closed
);

export type PilotFixture = Static<typeof fixtureSchema>;

export const pilotSelection: ProcessorSelection = Object.freeze({
  adapter: "offline-fixture",
  version: "v1",
  config: "local-reply-only",
  recipient: "no-external-recipient",
});

function fixtureCapture(source: PilotFixture["target"], vocabulary: PilotFixture["target"]) {
  const originals: CaptureOriginal[] = [];
  for (const [role, documents] of [
    ["source", source],
    ["vocabulary", vocabulary],
  ] as const) {
    for (const { path, text, digest, byteLength, revision } of documents) {
      if (!text.isWellFormed() || text.includes("\0")) throw new Error("Invalid original text");
      originals.push({
        key: { namespace: "fixture", path },
        role,
        digest,
        byteLength,
        revision,
        bytes: Buffer.from(text, "utf8"),
      });
    }
  }
  const manifest = {
    kind: "fixture",
    members: originals.map(({ key, role, digest, byteLength, revision }) => ({
      key,
      role,
      digest,
      byteLength,
      revision,
    })),
  } as const;
  const capture = captureInventory(manifest, originals);
  if (capture.sections.length > maxSections)
    throw new Error("Too many sections for the pilot preview");
  return { manifest, originals, capture };
}

function vocabularyFor(input: PilotFixture["vocabulary"]): SemanticContext["vocabulary"] {
  const entityTypes = new Set(input.entityTypes);
  const reviewedSenses = new Map(
    input.reviewedSenses.map(({ id, entityType }) => [id, entityType])
  );
  if (reviewedSenses.size !== input.reviewedSenses.length)
    throw new Error("Duplicate reviewed sense");
  const relationships = new Map<
    string,
    Omit<PilotFixture["vocabulary"]["relationships"][number], "predicate">[]
  >();
  for (const { predicate, subject, object } of input.relationships) {
    const signatures = relationships.get(predicate) ?? [];
    signatures.push({ subject, object });
    relationships.set(predicate, signatures);
  }
  return { entityTypes, relationships, reviewedSenses };
}

export function pilotRequestRef(runPin: string, sectionId: string, body: string): string {
  return identity("offline-pilot-request-v1", runPin, sectionId, 1, sha256(body));
}

/** The owner's closed documents (including independently supplied byte pins) are the only input
 * corpus. Responses, review records and checkpoint selectors are not part of this schema. */
export function preparePilot(fixture: unknown) {
  if (!Value.Check(fixtureSchema, fixture)) throw new Error("Invalid pilot fixture");
  const { runId, namespace, config, policy } = fixture;
  if (
    policy.maxResponseBytes > PILOT_RESPONSE_BYTES ||
    policy.maxUsage ||
    policy.maxSpend ||
    policy.maxUsagePerSubmission ||
    policy.maxSpendPerSubmission
  )
    throw new Error("Invalid offline pilot policy: require bounded response and zero meters");
  const old = fixtureCapture(fixture.historical, fixture.vocabulary.originals);
  const next = fixtureCapture(fixture.target, fixture.vocabulary.originals);
  const vocabulary = vocabularyFor(fixture.vocabulary);
  const common = {
    runId,
    namespace,
    policy,
    vocabulary,
    selection: pilotSelection,
    sectionIds: "all-source",
  } as const;
  const historicalPins = fixture.historical.length
    ? prepareRun({
        ...common,
        manifest: old.manifest,
        originals: old.originals,
        pins: { baseline: "fixture-origin", config },
      }).work.pins
    : undefined;
  const historicalCorpus =
    historicalPins?.corpus ??
    identity(
      "offline-pilot-empty-baseline-v1",
      old.capture.documents.map(({ id }) => id)
    );
  const baseline = identity("offline-pilot-baseline-v1", historicalCorpus);
  const input: CapturedProcessorInput = {
    ...common,
    manifest: next.manifest,
    originals: next.originals,
    pins: { baseline, config },
  };
  const { scope, work, sections } = prepareRun(input);
  const { buildId, worksetId, pins } = buildInventory(work);
  const sources = ({ capture }: typeof next) =>
    capture.documents.map(({ path, digest }) => ({ path, digest }));
  const delta = compareRecheckManifests(
    {
      corpusPin: historicalCorpus,
      vocabularyPin: historicalPins?.vocabulary ?? pins.vocabulary,
      sources: sources(old),
    },
    { corpusPin: pins.corpus, vocabularyPin: pins.vocabulary, sources: sources(next) }
  );
  if (!delta) throw new Error("Invalid pilot comparison");
  const pin: PreviewPin = {
    buildId,
    worksetId,
    pins,
    manifestDiffPin: delta.pin,
    comparisonId: identity(
      "offline-pilot-comparison-v1",
      scope.runPin,
      baseline,
      delta.pin,
      "proposed"
    ),
  };
  const originalText = ({ capture }: typeof next) =>
    capture.documents.map(({ path, digest, text }) => ({ path, digest, text }));
  const requests = new Map(
    [...sections].map(([sectionId, { body, context }]) => {
      const section = context.sections[0];
      if (!section) throw new Error("Missing pilot request section");
      return [
        sectionId,
        {
          section,
          inputPin: context.inputPin,
          requestRef: pilotRequestRef(scope.runPin, sectionId, body),
        },
      ] as const;
    })
  );
  return {
    input,
    scope,
    pin,
    delta,
    requests,
    originals: { historical: originalText(old), target: originalText(next) },
  };
}
