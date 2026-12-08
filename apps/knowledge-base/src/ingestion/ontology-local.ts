import { ONTOLOGY_JOB_MAX_BYTES, readOntologyComparison } from "./ontology-contract.js";
import { prepareOntologyDesign, prepareOntologySlice } from "./ontology-slice.js";
import { readPilotJson, writeNewPilotFile } from "./pilot-files.js";
import { captureReleaseInput, type ReleaseCaptureInput } from "./release-capture.js";

export async function openLocalOntologySlice(input: ReleaseCaptureInput, jobFile: string) {
  const job = readPilotJson(jobFile, ONTOLOGY_JOB_MAX_BYTES);
  const { revision, originals } = await captureReleaseInput(input);
  if (input.signal?.aborted) throw new Error("Ontology check interrupted");
  return { revision, ...prepareOntologySlice(originals, job) };
}

export function inspectOntologySlice(slice: Awaited<ReturnType<typeof openLocalOntologySlice>>) {
  const { revision, ontologyPin, inventory, withdrawn } = slice;
  const preview = slice.preview();
  return {
    revision,
    ontologyPin,
    inventory,
    withdrawn,
    preview,
    summary: {
      new: inventory.filter(({ status }) => status === "new").length,
      changed: inventory.filter(({ status }) => status === "changed").length,
      reused: inventory.filter(({ status }) => status === "reused").length,
      withdrawn: withdrawn.length,
      entities: preview.nodes.length,
      relationships: preview.edges.length,
      pending: preview.pending.length,
    },
  };
}

// Local, Bun entrypoint. Explicit owner paths; no graph credentials or provider binding.
if (import.meta.main) {
  const [action, jobFile, first, second, ...extra] = process.argv.slice(2);
  const designOnly = action === "design";
  const usesInput = action === "record" || action === "compare";
  const output = usesInput ? second : first;
  const projectRoot = process.cwd();
  const piPackageDir = process.env.PI_PACKAGE_DIR;
  if (
    (!usesInput && !designOnly && action !== "prepare" && action !== "inspect") ||
    !jobFile ||
    !first ||
    !output ||
    !piPackageDir ||
    extra.length ||
    (!usesInput && second !== undefined)
  ) {
    process.stderr.write(
      "Usage: bun --no-env-file .../ontology-local.ts design|prepare|inspect OWNER_JOB_OR_BRIEF NEW_OUTPUT, or record|compare OWNER_JOB OWNER_INPUT NEW_OUTPUT (requires PI_PACKAGE_DIR)\n"
    );
    process.exitCode = 2;
  } else {
    try {
      if (designOnly) {
        const brief = readPilotJson(jobFile, ONTOLOGY_JOB_MAX_BYTES);
        const { revision, originals } = await captureReleaseInput({ projectRoot, piPackageDir });
        const packet = { revision, ...prepareOntologyDesign(originals, brief) };
        writeNewPilotFile(output, `${JSON.stringify(packet, null, 2)}\n`, ONTOLOGY_JOB_MAX_BYTES);
      } else {
        const slice = await openLocalOntologySlice({ projectRoot, piPackageDir }, jobFile);
        let result: unknown;
        const report = inspectOntologySlice(slice);
        if (action === "record")
          result = slice.record(readPilotJson(first, ONTOLOGY_JOB_MAX_BYTES));
        else if (action === "compare") {
          const { revision, question, baseline, seeds } = readOntologyComparison(
            readPilotJson(first, ONTOLOGY_JOB_MAX_BYTES)
          );
          if (revision !== slice.revision || !baseline.every(slice.hasSource))
            throw new Error("Comparison requires common current source identity");
          result = {
            kind: "evidence-leads-only",
            revision,
            question,
            ...slice.compare(baseline, seeds),
          };
        } else if (action === "prepare")
          result = {
            revision: report.revision,
            ontologyPin: report.ontologyPin,
            inventory: report.inventory,
            withdrawn: report.withdrawn,
            requests: slice.requests(),
          };
        else result = report;
        // Requests can repeat the ontology across documents; this is a local output
        // limit, not a transfer allowance. Refuse before publishing any file.
        const limit = action === "record" ? ONTOLOGY_JOB_MAX_BYTES : 16 * 1024 * 1024;
        writeNewPilotFile(output, `${JSON.stringify(result, null, 2)}\n`, limit);
        if (action === "prepare" || action === "inspect")
          process.stdout.write(`${JSON.stringify(report.summary)}\n`);
      }
    } catch {
      process.stderr.write(
        "Ontology operation refused. Check owner files, current request/snapshot pins, job shape and size limits.\n"
      );
      process.exitCode = 1;
    }
  }
}
