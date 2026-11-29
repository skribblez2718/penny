import { covers, indexEvidence, sectionSpanKey, sourceSpanKey } from "./semantics-evidence.js";
import type { SemanticOriginal, SemanticSectionPin } from "./semantics-evidence.js";
import {
  decodeSemanticJson,
  isEnvelope,
  isProposal,
  type SemanticEndpoint,
  type SemanticProposal,
  type SemanticSpan,
} from "./semantics-schema.js";

export type {
  SemanticOriginal,
  SemanticSectionPin,
  SemanticEndpoint,
  SemanticProposal,
  SemanticSpan,
};

type EntityRole = { readonly kind: "sense" | "instance"; readonly entityType: string };

export interface SemanticContext {
  readonly namespace: string;
  /** Coordinator-issued pin for this source selection and vocabulary revision. Not an identity. */
  readonly inputPin: string;
  readonly originals: readonly SemanticOriginal[];
  readonly sections: readonly SemanticSectionPin[];
  readonly vocabulary: {
    readonly entityTypes: ReadonlySet<string>;
    readonly relationships: ReadonlyMap<
      string,
      readonly { readonly subject: EntityRole; readonly object: EntityRole }[]
    >;
    /** Reviewed sense ID -> entity type. Never an instance registry. */
    readonly reviewedSenses: ReadonlyMap<string, string>;
  };
  readonly limits: { readonly maxResponseBytes: number; readonly maxProposals: number };
}

/** Transport state comes from the coordinator, not from a field inside the response body. */
export type SemanticResponse =
  | { readonly status: "complete"; readonly bytes: Uint8Array }
  | { readonly status: "partial" | "failed" | "withheld" };

type PendingIssue =
  | "unknown-entity-type"
  | "unknown-relationship-type"
  | "unknown-endpoint"
  | "endpoint-kind-mismatch"
  | "unresolved-mention"
  | "relationship-signature-mismatch"
  | "sense-type-mismatch"
  | "unbound-identity-anchor";

export interface SemanticCandidate {
  readonly status: "pending";
  readonly proposal: SemanticProposal;
  /** An empty list means structurally checkable, not reviewed or entailed. */
  readonly issues: readonly PendingIssue[];
}

interface RejectedProposal {
  readonly index: number;
  readonly reason:
    | "invalid-shape"
    | "duplicate-id"
    | "invalid-evidence"
    | "invalid-identity-change";
}

type BatchBinding = Pick<SemanticContext, "namespace" | "inputPin">;

export type SemanticCandidateResult =
  | { readonly status: "absent" | "failed" | "withheld" }
  | { readonly status: "valid-zero"; readonly binding: BatchBinding }
  | {
      readonly status: "malformed";
      readonly reason:
        | "invalid-context"
        | "limit"
        | "invalid-json"
        | "invalid-envelope"
        | "pin-mismatch";
    }
  | {
      readonly status: "malformed";
      readonly reason: "invalid-proposals";
      readonly rejected: readonly RejectedProposal[];
    }
  | { readonly status: "partial"; readonly reason: "incomplete-response" }
  | {
      readonly status: "partial";
      readonly reason: "rejected-proposals";
      readonly binding: BatchBinding;
      readonly candidates: readonly SemanticCandidate[];
      readonly rejected: readonly RejectedProposal[];
    }
  | {
      readonly status: "candidates";
      readonly binding: BatchBinding;
      readonly candidates: readonly SemanticCandidate[];
    };

type IdentityChange = Extract<SemanticProposal, { kind: "identity-change" }>;
type Entity = Extract<SemanticProposal, { kind: "sense" | "instance" }>;

function supportSpans(proposal: SemanticProposal) {
  return proposal.evidence.filter(({ role }) => role === "support");
}

function validIdentityChange(proposal: IdentityChange): boolean {
  const { from, to, operation } = proposal;
  if (operation === "alias" && (from.length !== 1 || to.length !== 1)) return false;
  if (operation === "merge" && (from.length < 2 || to.length !== 1)) return false;
  if (operation === "split" && (from.length !== 1 || to.length < 2)) return false;
  const identities = new Set<string>();
  const anchors = new Set<string>();
  for (const { identity, anchor } of [...from, ...to]) {
    // Candidate IDs are batch-local; reviewed senses are a separate reference space.
    const key = JSON.stringify([identity.kind === "reviewed-sense", identity.id]);
    const anchorKey = sourceSpanKey(anchor);
    if (identities.has(key) || anchors.has(anchorKey)) return false;
    identities.add(key);
    anchors.add(anchorKey);
  }
  // Require a separate citation for the connection. Review must still check what it says.
  return supportSpans(proposal).some((span) => !anchors.has(sourceSpanKey(span)));
}

function rejection(
  proposal: SemanticProposal,
  checkSpan: (span: SemanticSpan) => boolean
): RejectedProposal["reason"] | undefined {
  const support = supportSpans(proposal);
  if (!support.length || !proposal.evidence.every(checkSpan)) return "invalid-evidence";
  const cited = new Set(proposal.evidence.map(sourceSpanKey));
  if (cited.size !== proposal.evidence.length) return "invalid-evidence";
  if (proposal.kind === "mention" || proposal.kind === "instance") {
    const anchor = proposal.kind === "mention" ? proposal.occurrence : proposal.identifier;
    if (!checkSpan(anchor) || !support.some((span) => covers(span, anchor)))
      return "invalid-evidence";
  } else if (
    proposal.kind === "claim" &&
    proposal.mode === "event" &&
    proposal.force !== "asserted"
  ) {
    return "invalid-shape";
  } else if (proposal.kind === "identity-change") {
    if (![...proposal.from, ...proposal.to].every(({ anchor }) => checkSpan(anchor)))
      return "invalid-evidence";
    if (!validIdentityChange(proposal)) return "invalid-identity-change";
  }
  return undefined;
}

function candidateIssues(
  proposals: ReadonlyMap<string, SemanticProposal>,
  vocabulary: SemanticContext["vocabulary"]
): (proposal: SemanticProposal) => readonly PendingIssue[] {
  const supportKeys = new Map<string, ReadonlySet<string>>();
  function supportsIdentity(entity: Entity, anchor: SemanticSpan): boolean {
    let keys = supportKeys.get(entity.id);
    if (!keys) {
      keys = new Set(supportSpans(entity).map(sectionSpanKey));
      supportKeys.set(entity.id, keys);
    }
    return (
      keys.has(sectionSpanKey(anchor)) &&
      (entity.kind !== "instance" || covers(anchor, entity.identifier))
    );
  }

  return (proposal) => {
    const issues = new Set<PendingIssue>();
    function typedRole(kind: EntityRole["kind"], entityType: string): EntityRole {
      if (!vocabulary.entityTypes.has(entityType)) issues.add("unknown-entity-type");
      return { kind, entityType };
    }
    function resolve(endpoint: SemanticEndpoint | null): EntityRole | undefined {
      if (!endpoint) return undefined;
      if (endpoint.kind === "unresolved") issues.add("unknown-endpoint");
      else if (endpoint.kind === "reviewed-sense") {
        const entityType = vocabulary.reviewedSenses.get(endpoint.id);
        if (entityType === undefined) issues.add("unknown-endpoint");
        else return typedRole("sense", entityType);
      } else {
        const candidate = proposals.get(endpoint.id);
        if (!candidate) issues.add("unknown-endpoint");
        else if (candidate.kind !== endpoint.kind) issues.add("endpoint-kind-mismatch");
        else if (candidate.kind === "mention") issues.add("unresolved-mention");
        else return typedRole(candidate.kind, candidate.entityType);
      }
      return undefined;
    }

    switch (proposal.kind) {
      case "mention":
        if (proposal.referent === null) issues.add("unresolved-mention");
        else resolve(proposal.referent);
        break;
      case "sense":
        typedRole("sense", proposal.entityType);
        break;
      case "instance": {
        typedRole("instance", proposal.entityType);
        const sense = resolve(proposal.sense);
        if (sense && sense.entityType !== proposal.entityType) issues.add("sense-type-mismatch");
        break;
      }
      case "route":
        resolve(proposal.actor);
        break;
      case "claim": {
        resolve(proposal.actor);
        const subject = resolve(proposal.subject);
        const object = resolve(proposal.object);
        const signatures = vocabulary.relationships.get(proposal.predicate);
        if (!signatures?.length) issues.add("unknown-relationship-type");
        else if (
          subject &&
          object &&
          !signatures.some(
            (signature) =>
              signature.subject.kind === subject.kind &&
              signature.subject.entityType === subject.entityType &&
              signature.object.kind === object.kind &&
              signature.object.entityType === object.entityType
          )
        )
          issues.add("relationship-signature-mismatch");
        break;
      }
      case "identity-change": {
        const kinds = new Set<EntityRole["kind"]>();
        for (const { identity, anchor } of [...proposal.from, ...proposal.to]) {
          const role = resolve(identity);
          if (role) kinds.add(role.kind);
          const entity =
            identity.kind !== "reviewed-sense" ? proposals.get(identity.id) : undefined;
          if (
            !entity ||
            (entity.kind !== "sense" && entity.kind !== "instance") ||
            entity.kind !== identity.kind ||
            !supportsIdentity(entity, anchor)
          )
            issues.add("unbound-identity-anchor");
        }
        if (kinds.size > 1) issues.add("endpoint-kind-mismatch");
        break;
      }
    }
    return [...issues];
  };
}

function proposalId(value: unknown): string | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !Object.hasOwn(value, "id") ||
    !("id" in value)
  )
    return undefined;
  return typeof value.id === "string" ? value.id : undefined;
}

/**
 * Parse one offline v1 response. The coordinator supplies admitted, bounded originals and
 * pins. IDs are local to the response (except explicit reviewed-sense references).
 * A byte match or known signature is not semantic review. `valid-zero` means only that a
 * complete, bound response contained no proposals. On rejected rows, surviving proposals
 * remain pending under `partial`; an incomplete transport body is never parsed.
 * Nothing here issues reviewed results, resolves routes, or merges identities.
 */
export function parseSemanticCandidates(
  response: SemanticResponse | undefined,
  context: SemanticContext
): SemanticCandidateResult {
  if (response === undefined) return { status: "absent" };
  if (response.status === "partial") return { status: "partial", reason: "incomplete-response" };
  if (response.status === "failed" || response.status === "withheld")
    return { status: response.status };
  if (response.status !== "complete" || !(response.bytes instanceof Uint8Array))
    return { status: "malformed", reason: "invalid-envelope" };
  const { maxResponseBytes, maxProposals } = context.limits;
  if (
    !context.namespace.isWellFormed() ||
    !context.namespace.trim() ||
    !context.inputPin.isWellFormed() ||
    !context.inputPin.trim() ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 1 ||
    !Number.isSafeInteger(maxProposals) ||
    maxProposals < 1
  )
    return { status: "malformed", reason: "invalid-context" };
  if (response.bytes.byteLength > maxResponseBytes) return { status: "malformed", reason: "limit" };

  let decoded: unknown;
  try {
    decoded = decodeSemanticJson(response.bytes);
  } catch {
    return { status: "malformed", reason: "invalid-json" };
  }
  if (!isEnvelope(decoded)) return { status: "malformed", reason: "invalid-envelope" };
  if (decoded.namespace !== context.namespace || decoded.inputPin !== context.inputPin)
    return { status: "malformed", reason: "pin-mismatch" };
  if (decoded.proposals.length > maxProposals) return { status: "malformed", reason: "limit" };
  const checkSpan = indexEvidence(context.originals, context.sections);
  if (!checkSpan) return { status: "malformed", reason: "invalid-context" };
  const binding: BatchBinding = { namespace: context.namespace, inputPin: context.inputPin };
  if (!decoded.proposals.length) return { status: "valid-zero", binding };

  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const row of decoded.proposals) {
    const id = proposalId(row);
    if (id === undefined) continue;
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  const accepted = new Map<string, SemanticProposal>();
  const rejected: RejectedProposal[] = [];
  for (const [index, row] of decoded.proposals.entries()) {
    if (!isProposal(row)) rejected.push({ index, reason: "invalid-shape" });
    else if (duplicates.has(row.id)) rejected.push({ index, reason: "duplicate-id" });
    else {
      const reason = rejection(row, checkSpan);
      if (reason) rejected.push({ index, reason });
      else accepted.set(row.id, row);
    }
  }
  if (!accepted.size) return { status: "malformed", reason: "invalid-proposals", rejected };
  const issues = candidateIssues(accepted, context.vocabulary);
  const candidates = [...accepted.values()].map(
    (proposal): SemanticCandidate => ({
      status: "pending",
      proposal,
      issues: issues(proposal),
    })
  );
  return rejected.length
    ? { status: "partial", reason: "rejected-proposals", binding, candidates, rejected }
    : { status: "candidates", binding, candidates };
}
