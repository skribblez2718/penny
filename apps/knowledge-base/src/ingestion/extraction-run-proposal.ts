import { isDeepStrictEqual } from "node:util";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { identity } from "../provenance-source.js";
import { denseList } from "./capture-contract.js";
import { describeCapturedCandidateRun, type CapturedProcessorInput } from "./processor.js";
import { selectionSchema, type ProcessorScope } from "./processor-contract.js";
import { reference } from "./work-checkpoint.js";

const closed = { additionalProperties: false };
const recipientSchema = Type.Object(
  {
    provider: reference,
    api: reference,
    endpoint: reference,
    modelId: reference,
    projectRef: reference,
  },
  closed
);
export type ExtractionRecipient = Readonly<Static<typeof recipientSchema>>;

const instant = Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const reservationSchema = Type.Object({ unit: reference, max: instant }, closed);
const bindingSchema = Type.Object(
  {
    recipient: recipientSchema,
    selection: selectionSchema,
    usage: reservationSchema,
    spend: reservationSchema,
    expiresAt: instant,
  },
  closed
);

/** Non-secret, qualified description supplied by a trusted adapter, not a model or document. */
export interface ExtractionBinding {
  readonly recipient: ExtractionRecipient;
  readonly selection: Readonly<Static<typeof selectionSchema>>;
  readonly usage: Readonly<Static<typeof reservationSchema>>;
  readonly spend: Readonly<Static<typeof reservationSchema>>;
  readonly expiresAt: number;
}

function validRecipient(recipient: ExtractionRecipient): boolean {
  // A recipient is approval metadata only; the coordinator never uses it to connect.
  const { endpoint } = recipient;
  if (!Object.values(recipient).every((value) => value.isWellFormed())) return false;
  const url = URL.parse(endpoint);
  return (
    url !== null &&
    url.href === endpoint &&
    !url.username &&
    !url.password &&
    !endpoint.includes("?") &&
    !endpoint.includes("#") &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)))
  );
}

/** Trusted owner inputs only; no path discovery, approval, or secret lookup. */
export interface ExtractionRunInput extends Omit<
  CapturedProcessorInput,
  "selection" | "sectionIds"
> {
  /** Explicit order for the whole run, repeated unchanged on resume. No wildcard. */
  readonly sectionIds: readonly string[];
  /** Exact operator-selected adapter, recipient, and qualified ceilings. No ambient defaults. */
  readonly binding: ExtractionBinding;
}

export interface ExtractionRunProposal {
  /** runPin commits to the captured bytes, all ceilings, exact recipient, and section order. */
  readonly scope: ProcessorScope;
  readonly sectionIds: readonly string[];
  readonly recipient: ExtractionRecipient;
}

const decisionSchema = Type.Object(
  {
    action: Type.Union([Type.Literal("transfer"), Type.Literal("review")]),
    runPin: reference,
    recipient: recipientSchema,
    notBefore: instant,
    expiresAt: instant,
  },
  closed
);

/** An approval record from independent host policy; absence or any other shape denies use. */
export type ExtractionUseDecision = Readonly<Static<typeof decisionSchema>>;

export interface ExtractionUseAuthority {
  /** The host signals withdrawal, replacement, or expiry, including during an open exchange. */
  readonly revoked: AbortSignal;
  /** Read the separately retained decision for the verified current principal. No request input. */
  readonly readDecision: () => unknown;
}

export function prepareExtractionRun(input: ExtractionRunInput) {
  if (
    !denseList(input.sectionIds) ||
    !input.sectionIds.length ||
    !input.sectionIds.every((sectionId) => Value.Check(reference, sectionId)) ||
    !Value.Check(bindingSchema, input.binding) ||
    !validRecipient(input.binding.recipient) ||
    !Value.Check(reference, input.pins.config) ||
    !input.pins.config.isWellFormed()
  )
    throw new Error("Invalid extraction proposal inputs");
  const { expiresAt } = input.binding;
  const selection = Object.freeze({ ...input.binding.selection });
  const recipient = Object.freeze({ ...input.binding.recipient });
  const usage = { ...input.binding.usage };
  const spend = { ...input.binding.spend };
  const policy = Object.freeze({ ...input.policy });
  if (
    policy.usageUnit !== usage.unit ||
    policy.maxUsagePerSubmission < usage.max ||
    policy.spendUnit !== spend.unit ||
    policy.maxSpendPerSubmission < spend.max
  )
    throw new Error("Extraction ceilings do not cover the qualified per-submission reservation");
  const sectionIds = Object.freeze([...input.sectionIds]);
  const captured: CapturedProcessorInput = {
    runId: input.runId,
    namespace: input.namespace,
    manifest: input.manifest,
    originals: input.originals,
    vocabulary: input.vocabulary,
    policy,
    selection,
    sectionIds,
    pins: {
      baseline: input.pins.baseline,
      config: identity(
        "extraction-run-config-v2",
        input.pins.config,
        [
          recipient.provider,
          recipient.api,
          recipient.endpoint,
          recipient.modelId,
          recipient.projectRef,
        ],
        [expiresAt, usage.unit, usage.max, spend.unit, spend.max],
        sectionIds
      ),
    },
  };
  const { scope } = describeCapturedCandidateRun(captured);
  const proposal: ExtractionRunProposal = Object.freeze({ scope, sectionIds, recipient });
  return { captured, proposal, expiresAt };
}

/** A denial is sticky within this invocation, even if the host later restores authority. */
export function extractionGate(
  proposal: ExtractionRunProposal,
  action: ExtractionUseDecision["action"],
  authority: ExtractionUseAuthority
) {
  const revoked = authority?.revoked;
  let denied = false;
  function allowed() {
    if (denied) return false;
    denied = true; // Fail closed on an exception or reentrant check.
    if (!(revoked instanceof AbortSignal) || revoked.aborted) return false;
    try {
      const decision = authority.readDecision();
      const now = Date.now();
      if (
        !Value.Check(decisionSchema, decision) ||
        decision.action !== action ||
        decision.runPin !== proposal.scope.runPin ||
        !isDeepStrictEqual(decision.recipient, proposal.recipient) ||
        !(decision.notBefore <= now && now < decision.expiresAt) ||
        revoked.aborted
      )
        return false;
      denied = false;
      return true;
    } catch {
      return false;
    }
  }
  return { revoked, allowed };
}
