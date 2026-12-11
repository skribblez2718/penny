#!/usr/bin/env node
/** Local canonical JSON to stdout. No store discovery, models, or output-file mutation. */
import { canonicalJson, sha256 } from "./canonical-json.js";
import { readFile } from "node:fs/promises";
import { validateCanonicalSpecificationBytes } from "./skill-contracts/define.js";
import { validateCanonicalStrategyBytes } from "./skill-contracts/plan.js";
import {
  renderSpecificationMarkdown,
  renderStrategyMarkdown,
} from "./skill-contracts/render-markdown.js";

async function main(): Promise<void> {
  const [kind, input, specificationPath, ...extra] = process.argv.slice(2);
  if (kind === "--help" || kind === "-h") {
    process.stdout.write(
      "Usage: penny-render-markdown specification INPUT.json\n       penny-render-markdown strategy INPUT.json [SPECIFICATION.json]\nReads canonical product JSON from caller-selected files and writes the complete Markdown view to stdout.\n"
    );
    return;
  }
  if (
    (kind !== "specification" && kind !== "strategy") ||
    input === undefined ||
    extra.length > 0 ||
    (kind === "specification" && specificationPath !== undefined)
  ) {
    throw new TypeError(
      "Expected specification INPUT.json or strategy INPUT.json [SPECIFICATION.json]"
    );
  }
  const bytes = await readFile(input);
  if (kind === "specification") {
    process.stdout.write(renderSpecificationMarkdown(validateCanonicalSpecificationBytes(bytes)));
    return;
  }
  const spec =
    specificationPath === undefined
      ? undefined
      : validateCanonicalSpecificationBytes(await readFile(specificationPath));
  const strategy = validateCanonicalStrategyBytes(
    bytes,
    undefined,
    spec === undefined
      ? {}
      : {
          specification: spec,
          specificationArtifactId: `art_${sha256(canonicalJson(spec))}`,
          strictSourceValidation: true,
        }
  );
  process.stdout.write(renderStrategyMarkdown(strategy, spec));
}

main().catch(() => {
  // Do not echo private file paths, JSON bodies or validator excerpts to stderr.
  process.stderr.write(
    "Unable to render: check arguments and canonical product JSON (and matching Specification if supplied).\n"
  );
  process.exitCode = 1;
});
