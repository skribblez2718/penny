#!/usr/bin/env node
/** Local canonical JSON to stdout. No store discovery, models, or output-file mutation. */
import { readFile } from "node:fs/promises";
import { validateCanonicalSpecificationBytes } from "./skill-contracts/define.js";
import { validateCanonicalStrategyBytes, type Strategy } from "./skill-contracts/plan.js";
import {
  renderSpecificationAuditMarkdown,
  renderSpecificationMarkdown,
  renderStrategyAuditMarkdown,
  renderStrategyMarkdown,
} from "./skill-contracts/render-markdown.js";

const KINDS = ["specification", "specification-audit", "strategy", "strategy-audit"] as const;
type Kind = (typeof KINDS)[number];

function isKind(value: string | undefined): value is Kind {
  return KINDS.some((kind) => kind === value);
}

const ARTIFACT_ID = /^art_[a-f0-9]{64}$/u;

/**
 * Artifact IDs are identity-derived by the store, not content hashes, so the Specification ID
 * cannot be recomputed from its bytes. Use the caller's exact ID, else the one Specification
 * artifact that the Strategy itself binds. Strict validation still checks every source item.
 */
function specificationArtifactIdFor(strategy: Strategy, explicit: string | undefined): string {
  if (explicit !== undefined) {
    if (!ARTIFACT_ID.test(explicit)) throw new TypeError("Invalid Specification artifact ID");
    return explicit;
  }
  const bound = [
    ...new Set(strategy.source_item_coverage.map((entry) => entry.source_artifact_id)),
  ];
  const candidates = bound.length > 0 ? bound : strategy.request.input_artifact_ids;
  const [only, ...rest] = candidates;
  if (only === undefined || rest.length > 0)
    throw new TypeError("Strategy does not bind exactly one Specification artifact");
  return only;
}

async function main(): Promise<void> {
  const [kind, input, specificationPath, specificationArtifactId, ...extra] = process.argv.slice(2);
  if (kind === "--help" || kind === "-h") {
    process.stdout.write(
      "Usage: penny-render-markdown specification|specification-audit INPUT.json\n       penny-render-markdown strategy|strategy-audit INPUT.json [SPECIFICATION.json [SPECIFICATION_ARTIFACT_ID]]\nReads canonical product JSON from caller-selected files and writes Markdown to stdout.\nspecification and strategy write the implementation handoff; the -audit kinds write the\ncompanion source coverage, traceability, provenance and canonical-ID view.\nWithout SPECIFICATION_ARTIFACT_ID, the Specification artifact bound by the Strategy is used.\n"
    );
    return;
  }
  if (
    !isKind(kind) ||
    input === undefined ||
    extra.length > 0 ||
    (kind.startsWith("specification") &&
      (specificationPath !== undefined || specificationArtifactId !== undefined)) ||
    (specificationPath === undefined && specificationArtifactId !== undefined)
  ) {
    throw new TypeError(
      "Expected specification[-audit] INPUT.json or strategy[-audit] INPUT.json [SPECIFICATION.json [SPECIFICATION_ARTIFACT_ID]]"
    );
  }
  const bytes = await readFile(input);
  const audit = kind.endsWith("-audit");
  if (kind.startsWith("specification")) {
    const spec = validateCanonicalSpecificationBytes(bytes);
    process.stdout.write(
      audit ? renderSpecificationAuditMarkdown(spec) : renderSpecificationMarkdown(spec)
    );
    return;
  }
  const renderStrategy = audit ? renderStrategyAuditMarkdown : renderStrategyMarkdown;
  if (specificationPath === undefined) {
    process.stdout.write(renderStrategy(validateCanonicalStrategyBytes(bytes)));
    return;
  }
  const spec = validateCanonicalSpecificationBytes(await readFile(specificationPath));
  const standalone = validateCanonicalStrategyBytes(bytes);
  const strategy = validateCanonicalStrategyBytes(bytes, undefined, {
    specification: spec,
    specificationArtifactId: specificationArtifactIdFor(standalone, specificationArtifactId),
    strictSourceValidation: true,
  });
  process.stdout.write(renderStrategy(strategy, spec));
}

main().catch(() => {
  // Do not echo private file paths, JSON bodies or validator excerpts to stderr.
  process.stderr.write(
    "Unable to render: check arguments and canonical product JSON (and matching Specification if supplied).\n"
  );
  process.exitCode = 1;
});
