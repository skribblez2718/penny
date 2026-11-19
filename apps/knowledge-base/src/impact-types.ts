import type { CorpusIdentity } from "./corpus.js";
import type { Neo4jErrorCode, Neo4jGenerationRef, Neo4jReader } from "./neo4j.js";
import type { SourceLocator } from "./provenance.js";

export interface ImpactReadPorts {
  /** Trusted host binding; must address this captured worktree and permit retained history. */
  reader(worktreeId: string): Pick<Neo4jReader, "status" | "getItem" | "chunks" | "neighbors">;
}

export interface ImpactSelection {
  /** Exact repository-relative Markdown paths, not globs, IDs, locators, or a Git selector. */
  paths: readonly string[];
  /** Optional caller-declared correspondence. Both endpoints must be in paths. */
  renames?: readonly { from: string; to: string }[];
  /** Optional fences for a host that observed the edit/refresh pair itself. */
  expectedCurrentGenerationId?: string;
  expectedPreviousGenerationId?: string;
}

export interface ImpactOptions {
  maxPaths?: number;
  /** Total reader calls, including manifests, pages and final status. */
  maxReads?: number;
  /** Cumulative decoded graph rows/pages, measured as JSON UTF-8 bytes. */
  maxReadBytes?: number;
  /** UTF-8 JSON result envelope. No truncated-success mode. */
  maxResultBytes?: number;
  /** Must also fit the bound of the host's actual adapter. */
  pageSize?: number;
  signal?: AbortSignal;
}

export interface ImpactPassage {
  version: "current" | "historical";
  generationId: string;
  documentId: string;
  endpointId: string;
  locator: SourceLocator;
  text: string;
  activation: "discovery-only" | "trusted-trigger-required";
}

export type ImpactPresentEndpoint =
  | { status: "not-admitted"; path: string }
  | { status: "no-matching-passage"; path: string; documentId: string; digest: string }
  | { status: "quote-retained" | "context-only"; passage: ImpactPassage };

export interface ImpactRelationEvidence {
  edgeId: string;
  from: ImpactPassage;
  to: ImpactPassage;
  /** Exact definition for reference-style links, separate from the link occurrence. */
  definition?: ImpactPassage;
  /** Authored modality is distinct from a model relation label. */
  modality?: "required" | "conditional" | "optional";
  relation?: string;
}

export interface ImpactFormerEvidence extends ImpactRelationEvidence {
  /** Resolved from current originals independently; never proves a surviving edge. */
  present: { from: ImpactPresentEndpoint; to: ImpactPresentEndpoint };
}

export interface ImpactLead {
  kind: "explicit" | "inferred";
  direction: { from: string; to: string };
  status: "present" | "present-and-former" | "former-only";
  assessment: "review-only" | "suspected";
  why: string;
  reviewPaths: readonly string[];
  current: readonly ImpactRelationEvidence[];
  former: readonly ImpactFormerEvidence[];
}

export interface ImpactBrokenLink {
  kind: "broken-link";
  edgeId: string;
  assessment: "confirmed-link-resolution-failure";
  reason: "not-admitted" | "missing-anchor" | "undefined-reference";
  why: string;
  from: ImpactPassage;
  definition?: ImpactPassage;
  targetPath: string | null;
  fragment: string | null;
}

export type ImpactCoverageIssue =
  | { reason: "protocol-evidence-withheld" }
  | { reason: "previous-missing" | "previous-mismatch" | "previous-unverified" }
  | { reason: "change-not-in-retained-pair"; path: string }
  | { reason: "inferred-not-indexed"; version: "current" | "historical" };

interface ImpactReport {
  kind: "reviewed" | "incomplete";
  freshness: "current";
  corpus: CorpusIdentity;
  current: Neo4jGenerationRef;
  /** Null unless the complete retained comparison was checked. */
  previous: Neo4jGenerationRef | null;
  paths: readonly string[];
  issues: readonly ImpactCoverageIssue[];
  leads: readonly ImpactLead[];
  brokenLinks: readonly ImpactBrokenLink[];
}

export type ImpactResult =
  | ImpactReport
  | {
      kind: "refused" | "stale" | "blocked" | "unavailable" | "interrupted";
      reason:
        | Neo4jErrorCode
        | "invalid-selection"
        | "invalid-options"
        | "path-not-admitted"
        | "rename-not-in-retained-pair"
        | "corpus-changed"
        | "capture-unverified"
        | "current-missing"
        | "current-unverified"
        | "head-moved"
        | "unexpected";
    };
