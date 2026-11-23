/** The one accepted storage identity for each ordinary skill product. These tags bind
 * exact persisted bytes; they are not skill names or a menu of executable contracts. */
export const PRODUCT_IDENTITY = {
  specification: { schema_id: "penny.specification.v1", schema_version: 1 },
  strategy: { schema_id: "penny.strategy.v2", schema_version: 2 },
  decision: { schema_id: "penny.decision.v2", schema_version: 2 },
  diagnosis: { schema_id: "penny.diagnosis.v1", schema_version: 1 },
  groundedSynthesis: { schema_id: "penny.grounded-synthesis.v1", schema_version: 1 },
  assessment: { schema_id: "penny.assessment.v2", schema_version: 2 },
  producedArtifact: { schema_id: "penny.produced-artifact.v2", schema_version: 2 },
} as const;
