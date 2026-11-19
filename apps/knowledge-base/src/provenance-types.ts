export interface ProvenanceInput {
  readonly path: string;
  /** Lower-case SHA-256 of the exact UTF-8 source. */
  readonly digest: string;
  readonly text: string;
}

/** Half-open UTF-16 and UTF-8 byte ranges; one-based inclusive line numbers. */
export interface SourceLocator {
  readonly path: string;
  readonly digest: string;
  readonly start: number;
  readonly end: number;
  readonly byteStart: number;
  readonly byteEnd: number;
  readonly startLine: number;
  readonly endLine: number;
}

export type Activation = "discovery-only" | "trusted-trigger-required";

export interface SourceDocument extends ProvenanceInput {
  readonly id: string;
  readonly locator: SourceLocator;
  readonly activation: Activation;
  readonly sectionIds: readonly string[];
}

export interface Section {
  readonly id: string;
  readonly documentId: string;
  readonly heading: string | null;
  readonly headingLocator: SourceLocator | null;
  readonly anchor: string | null;
  readonly reason: "heading" | "preamble" | "unheaded";
  /** Non-overlapping text for discovery, not the full applicability scope. */
  readonly locator: SourceLocator;
  /** Whole heading subtree (or the full original for unheaded text). */
  readonly scope: SourceLocator;
  readonly parentId: string | null;
  readonly previousId: string | null;
  readonly nextId: string | null;
}

export interface IndexRoute {
  readonly modality: "required" | "conditional" | "optional";
  readonly scope: string;
  readonly description: string | null;
  /** Exact source line including label, scope/trigger and qualifiers. */
  readonly locator: SourceLocator;
}

export interface MarkdownReference {
  readonly id: string;
  readonly kind: "explicit";
  readonly syntax: "inline" | "reference" | "citation" | "autolink";
  readonly from: { readonly sectionId: string; readonly locator: SourceLocator };
  readonly rawTarget: string;
  readonly label: string;
  readonly definition: SourceLocator | null;
  readonly route: IndexRoute | null;
  readonly target: ReferenceTarget;
}

export type ReferenceTarget =
  | {
      readonly status: "resolved";
      readonly documentId: string;
      readonly sectionId: string | null;
      readonly locator: SourceLocator;
      readonly activation: Activation;
    }
  | {
      readonly status: "unresolved";
      readonly reason:
        | "external"
        | "unsafe-target"
        | "outside-admitted-roots"
        | "excluded-target"
        | "not-admitted" // A lexically eligible target known missing in this snapshot.
        | "missing-anchor"
        | "undefined-reference"
        | "citation";
      readonly path: string | null;
      readonly fragment: string | null;
    };

export interface SupportedClaim {
  readonly sectionId: string;
  readonly locator: SourceLocator;
  readonly activation: Activation;
}

export type ModelCandidate =
  | { readonly id: string; readonly kind: "span" | "entity"; readonly evidence: SupportedClaim }
  | {
      readonly id: string;
      readonly kind: "inferred";
      readonly from: SupportedClaim;
      readonly to: SupportedClaim;
      /** Untrusted interpretation, not entailed merely because both quotations match. */
      readonly relation: string;
    }
  | {
      readonly id: string;
      readonly kind: "explicit-confirmation";
      readonly referenceId: string;
      readonly from: SupportedClaim;
      readonly to: SupportedClaim;
    };

export type ModelAdmission =
  | { readonly status: "unavailable"; readonly reason: "no-model-batch" | "model-not-approved" }
  | {
      readonly status: "refused";
      readonly reason:
        | "invalid-limits"
        | "batch-limit"
        | "invalid-json"
        | "invalid-envelope"
        | "snapshot-mismatch";
    }
  | {
      readonly status: "checked";
      readonly modelId: string;
      readonly candidates: readonly ModelCandidate[];
      readonly rejected: readonly {
        readonly index: number;
        readonly reason: "invalid-proposal" | "unsupported-evidence" | "not-an-explicit-link";
      }[];
    };

/** Projection of one supplied corpus, never a freshness receipt or permission to act. */
export interface ProvenanceGraph {
  readonly schemaVersion: 1;
  readonly snapshotDigest: string;
  readonly documents: readonly SourceDocument[];
  readonly sections: readonly Section[];
  readonly references: readonly MarkdownReference[];
  readonly model: ModelAdmission;
}
