import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readActiveBootstrap } from "./bootstrap.js";
import { casebook, driftSources, synthetic } from "./cases.js";
import { draftBundle, prepareDraft, publicDraft, reviewSchema } from "./draft-stage.js";
import { syntheticOverlay } from "./example.js";
import {
  insist,
  jsonInput,
  manifest,
  materialize,
  MAX_PACKET,
  readLocal,
  snapshot,
  TrialError,
} from "./files.js";
import { flat } from "./flat.js";
import { evidenceSchema, freeze, planSchema, score } from "./measure.js";
import { inspect, overlaySchema, rollback, stage } from "./transition.js";

const HARNESS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const usage = `Offline trial tooling (Linux, Bun). No provider, graph, Pi or private state access.
  terminal-inputs PUBLIC_ROOT
  inspect PUBLIC_ROOT
  cases PUBLIC_ROOT
  schema overlay|review|plan|evidence
  example-overlay CANDIDATE_ROOT
  draft PUBLIC_ROOT CANDIDATE_ROOT
  preflight PUBLIC_ROOT CANDIDATE_ROOT OUTPUT_PARENT DRAFT_JSON
  stage-reviewed PUBLIC_ROOT CANDIDATE_ROOT OUTPUT_PARENT DRAFT_JSON REVIEW_JSON
  stage-synthetic CANDIDATE_ROOT OUTPUT_PARENT
  drift-fixture linked|unlinked OUTPUT_PARENT
  rollback CANDIDATE_GIT_ROOT STAGE_BUNDLE OUTPUT_PARENT [CURRENT_INCUMBENT_GIT_ROOT REVIEW_REF]
  freeze PUBLIC_ROOT PLAN_JSON
  score PUBLIC_ROOT PLAN_JSON EVIDENCE_JSON
  flat PUBLIC_ROOT|synthetic QUERY
Output parents must be pre-existing, operator-owned disposable directories outside Git checkouts.
For details and limitations see apps/knowledge-base/trial/README.md.`;

export async function run(argv: string[]): Promise<unknown> {
  const [command, ...args] = argv;
  const [a, b, c, d, e] = args;
  if (!command || command === "--help") return usage;
  if (command === "terminal-inputs" && args.length === 1) {
    const files = await snapshot(a);
    files.delete("AGENTS.md"); // The native launcher mounts the selected template here.
    for (const name of ["AGENTS.document.md", "AGENTS.graph.md"]) {
      const text = await readLocal(join(a, name));
      insist(text.trim().length > 0, `Empty terminal routing input: ${name}`);
      files.set(name, text);
    }
    return manifest(files); // Hashes and UTF-8 lengths only, never answer keys or original prose.
  }
  if (command === "inspect" && args.length === 1) return inspect(await snapshot(a));
  if (command === "cases" && args.length === 1) return casebook(await snapshot(a));
  if (command === "schema" && args.length === 1) {
    if (a === "overlay") return overlaySchema;
    if (a === "review") return reviewSchema;
    if (a === "plan") return planSchema;
    if (a === "evidence") return evidenceSchema;
  }
  if (command === "example-overlay" && args.length === 1)
    return syntheticOverlay(await readActiveBootstrap(a));
  if (command === "draft" && args.length === 2) {
    const { draft } = await publicDraft(a, b);
    insist(
      Buffer.byteLength(JSON.stringify(draft, null, 2)) < MAX_PACKET,
      "Draft packet exceeds byte bound"
    );
    return draft;
  }
  if (command === "preflight" && args.length === 4)
    return draftBundle(await prepareDraft(a, b, d), c, [HARNESS_ROOT, a, b]);
  if (command === "stage-reviewed" && args.length === 5)
    return draftBundle(await prepareDraft(a, b, d, { packet: await jsonInput(e) }), c, [
      HARNESS_ROOT,
      a,
      b,
    ]);
  if (command === "stage-synthetic" && args.length === 2) {
    const { output, receipt } = stage(synthetic(), syntheticOverlay(await readActiveBootstrap(a)));
    return { directory: await materialize(b, [HARNESS_ROOT, a], output, receipt), receipt };
  }
  if (command === "drift-fixture" && args.length === 2 && (a === "linked" || a === "unlinked")) {
    const receipt = { format: "penny-routing-drift-v1", kind: a, diagnosticOnly: true };
    return { directory: await materialize(b, [HARNESS_ROOT], driftSources(a), receipt), receipt };
  }
  if (command === "rollback" && (args.length === 3 || args.length === 5)) {
    insist(
      resolve(a) !== HARNESS_ROOT,
      "Rollback input must be a separately staged candidate checkout"
    );
    const reviewed = d !== undefined ? { files: await snapshot(d), review: e } : undefined;
    const { output, receipt } = await rollback(
      await snapshot(a),
      b,
      await jsonInput(join(b, "receipt.json")),
      reviewed
    );
    return {
      directory: await materialize(c, [HARNESS_ROOT, a, b, ...(d ? [d] : [])], output, receipt),
      receipt,
    };
  }
  if (command === "freeze" && args.length === 2)
    return freeze(await snapshot(a), await jsonInput(b));
  if (command === "score" && args.length === 3)
    return score(freeze(await snapshot(a), await jsonInput(b)), await jsonInput(c));
  if (command === "flat" && args.length === 2)
    return flat(a === "synthetic" ? synthetic() : await snapshot(a), b);
  throw new TrialError(`Invalid command or arguments.\n${usage}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await run(process.argv.slice(2));
    process.stdout.write(
      `${typeof result === "string" ? result : JSON.stringify(result, null, 2)}\n`
    );
    if (
      result &&
      typeof result === "object" &&
      "machineChecks" in result &&
      result.machineChecks === "blocked"
    )
      process.exitCode = 1;
  } catch (error) {
    process.stderr.write(
      `${error instanceof TrialError ? error.message : "Trial command failed (input unreadable, unsafe or unavailable)"}\n`
    );
    process.exitCode = 2;
  }
}
