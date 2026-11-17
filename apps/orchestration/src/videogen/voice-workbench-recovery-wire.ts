import { Type, type Static } from "typebox";
import { OpaqueIdSchema, Sha256Schema } from "../skill-contracts/common.js";
import {
  WorkbenchAssetSchema,
  WorkbenchErrorSchema,
  WorkbenchVersionRefSchema,
} from "./voice-workbench-contracts.js";

const closed = { additionalProperties: false } as const;
/** Private maintenance wire only. Never register these schemas as tools or HTTP contracts. */
export const WorkbenchRecoveryCommandSchema = Type.Union([
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("save_recoverable"),
      selected: WorkbenchVersionRefSchema,
      roots: Type.Array(WorkbenchVersionRefSchema),
    },
    closed
  ),
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("recover_saved"),
      selected: WorkbenchVersionRefSchema,
      operation_id: OpaqueIdSchema,
      recovery_token: Sha256Schema,
    },
    closed
  ),
]);
export type WorkbenchRecoveryCommand = Static<typeof WorkbenchRecoveryCommandSchema>;
export const WorkbenchRecoveryReplySchema = Type.Union([
  WorkbenchAssetSchema,
  // Reuse the ordinary closed error projection, not its compute/read result surface.
  WorkbenchErrorSchema,
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("saved_recovery"),
      asset: WorkbenchAssetSchema,
      members: Type.Array(WorkbenchVersionRefSchema),
      recovery_token: Sha256Schema,
    },
    closed
  ),
]);
export const VoicePrivateRecoveryCommandSchema = Type.Object(
  {
    op: Type.Literal("workbench"),
    request: Type.Object(
      { schema_version: Type.Literal(1), command: WorkbenchRecoveryCommandSchema },
      closed
    ),
  },
  closed
);
export const VoicePrivateRecoveryReplySchema = Type.Union([
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("workbench"),
      seq: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      value: WorkbenchRecoveryReplySchema,
    },
    closed
  ),
  Type.Object(
    {
      schema_version: Type.Literal(1),
      kind: Type.Literal("error"),
      seq: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      code: Type.Enum([
        "invalid_request",
        "busy",
        "not_owner",
        "identity_drift",
        "operation_failed",
      ]),
    },
    closed
  ),
]);
/** Credential-store data, never an artifact/checkpoint/profile/cache or ordinary result. */
export const WorkbenchRecoveryCredentialSchema = Type.Object(
  {
    schema_version: Type.Literal(1),
    backend_binding_id: OpaqueIdSchema,
    selected: WorkbenchVersionRefSchema,
    members: Type.Array(WorkbenchVersionRefSchema, { minItems: 1 }),
    recovery_token: Sha256Schema,
  },
  closed
);
export type WorkbenchRecoveryCredential = Static<typeof WorkbenchRecoveryCredentialSchema>;
