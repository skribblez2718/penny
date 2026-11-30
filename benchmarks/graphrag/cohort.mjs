import { spawnSync } from "node:child_process";
import console from "node:console";
import { createHash } from "node:crypto";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const launcher = fileURLToPath(new URL("./terminal-pair.sh", import.meta.url));
const usage = `Usage: node benchmarks/graphrag/cohort.mjs [--roster FILE] [--models ALIAS,...] [--graph-first]
       --preview [-- "public question"] | --sessions COUNT -- "public question"`;
const observerVariables = ["PENNY_BENCH_MODEL", "PENNY_BENCH_OBSERVER", "PENNY_BENCH_RECEIPT"];

async function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const { values, positionals, tokens } = parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      roster: { type: "string" },
      models: { type: "string" },
      preview: { type: "boolean" },
      sessions: { type: "string" },
      "graph-first": { type: "boolean" },
    },
  });
  const options = tokens.filter((token) => token.kind === "option").map((token) => token.name);
  if (options.length !== new Set(options).size) throw Error("Do not repeat options");
  if (values.preview && values.sessions !== undefined) {
    throw Error("Use --preview without --sessions");
  }
  if (values.roster === "" || values.models === "") throw Error("Supply a nonempty option value");
  const [question] = positionals;
  if (
    positionals.length > 1 ||
    (question !== undefined && (!question.trim() || /^\s*[@/!]/u.test(question)))
  ) {
    throw Error('Supply one nonblank public question, not an attachment or command: -- "question"');
  }

  const { selectBenchmarkModels } = await import("../roster.mjs");
  const models = Object.entries(
    selectBenchmarkModels({ roster: values.roster, models: values.models })
  );
  if (!models.length) throw Error("No benchmark models selected");
  const arms = values["graph-first"] ? ["graph", "document"] : ["document", "graph"];
  const jobs = models.flatMap(([alias, { provider, id }]) =>
    arms.map((arm) => ({ alias, arm, provider, id }))
  );
  const plan = {
    models: models.length,
    sessions: jobs.length,
    questionSha256:
      question === undefined ? null : createHash("sha256").update(question).digest("hex"),
    jobs,
  };
  if (values.preview) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  if (values.sessions !== String(jobs.length)) {
    throw Error(
      `Expected --sessions ${jobs.length} for this selection; use --preview to inspect it`
    );
  }
  if (question === undefined) throw Error('Supply one public question: -- "question"');
  if (observerVariables.some((name) => Object.hasOwn(process.env, name))) {
    throw Error(
      "Use terminal-pair.sh per arm for measured observer receipts; unset observer variables for a cohort"
    );
  }
  if (
    process.platform !== "linux" ||
    process.getuid() === 0 ||
    ![process.stdin, process.stdout, process.stderr].every((stream) => stream.isTTY)
  ) {
    throw Error("Use a real terminal on Linux as your normal Pi user");
  }

  console.log(JSON.stringify(plan, null, 2));
  for (const [index, { alias, arm, provider, id }] of jobs.entries()) {
    const model = `${provider}/${id}`;
    console.error(`Launching ${index + 1}/${jobs.length}: ${alias} (${model}), ${arm}`);
    const result = spawnSync("bash", [launcher, "--model", model, arm, question], {
      stdio: "inherit",
    });
    if (result.error || result.signal || result.status !== 0) {
      const reason = result.error?.code ?? result.signal ?? `exit ${result.status}`;
      console.error(`cohort: Stopped at ${alias}/${arm} (${reason}); no retry or further launches`);
      process.exitCode = result.status || 1;
      return;
    }
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`cohort: ${error.message}`);
  process.exitCode = 2;
}
