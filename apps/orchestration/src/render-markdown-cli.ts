#!/usr/bin/env node
/** Local canonical JSON to stdout. No store discovery, models, or output-file mutation. */
import { readFile } from "node:fs/promises";
import { validateCanonicalSpecificationBytes } from "./skill-contracts/define.js";
import { validateCanonicalStrategyBytes, type Strategy } from "./skill-contracts/plan.js";
import {
  renderSpecificationMarkdown,
  renderStrategyMarkdown,
} from "./skill-contracts/render-markdown.js";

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
      "Usage: penny-render-markdown specification INPUT.json\n       penny-render-markdown strategy INPUT.json [SPECIFICATION.json [SPECIFICATION_ARTIFACT_ID]]\nReads canonical product JSON from caller-selected files and writes the complete Markdown view to stdout.\nWithout SPECIFICATION_ARTIFACT_ID, the Specification artifact bound by the Strategy is used.\n"
    );
    return;
  }
  if (
    (kind !== "specification" && kind !== "strategy") ||
    input === undefined ||
    extra.length > 0 ||
    (kind === "specification" &&
      (specificationPath !== undefined || specificationArtifactId !== undefined)) ||
    (specificationPath === undefined && specificationArtifactId !== undefined)
  ) {
    throw new TypeError(
      "Expected specification INPUT.json or strategy INPUT.json [SPECIFICATION.json [SPECIFICATION_ARTIFACT_ID]]"
    );
  }
  const bytes = await readFile(input);
  if (kind === "specification") {
    process.stdout.write(renderSpecificationMarkdown(validateCanonicalSpecificationBytes(bytes)));
    return;
  }
  if (specificationPath === undefined) {
    process.stdout.write(renderStrategyMarkdown(validateCanonicalStrategyBytes(bytes)));
    return;
  }
  const spec = validateCanonicalSpecificationBytes(await readFile(specificationPath));
  const standalone = validateCanonicalStrategyBytes(bytes);
  const strategy = validateCanonicalStrategyBytes(bytes, undefined, {
    specification: spec,
    specificationArtifactId: specificationArtifactIdFor(standalone, specificationArtifactId),
    strictSourceValidation: true,
  });
  process.stdout.write(renderStrategyMarkdown(strategy, spec));
}

main().catch(() => {
  // Do not echo private file paths, JSON bodies or validator excerpts to stderr.
  process.stderr.write(
    "Unable to render: check arguments and canonical product JSON (and matching Specification if supplied).\n"
  );
  process.exitCode = 1;
});
