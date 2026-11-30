import { registerHooks } from "node:module";

const usage = `Offline, nonpublishing ingestion pilot (Node >=24.21, POSIX owner account)
  node src/ingestion/pilot-cli.ts describe FIXTURE OUT.json
  node src/ingestion/pilot-cli.ts start    FIXTURE STATE_ROOT SECTION_ID REPLY.json
  node src/ingestion/pilot-cli.ts inspect  FIXTURE STATE_ROOT OUT.json
  node src/ingestion/pilot-cli.ts preview  FIXTURE STATE_ROOT OUT.html
  node src/ingestion/pilot-cli.ts resume   FIXTURE STATE_ROOT POINT.json SECTION_ID REPLY.json
Paths must be canonical, absolute and owner-private: files 0600, containing directories and
state root 0700. Outputs must not exist. Inspect writes the exact resume point (null if
reconciliation is required). Preview writes standalone HTML. Neither can submit work.
The reply must be in a separate file, with the requestRef from describe and responseText (the
semantic candidate v1 JSON as a string). No input is read from environment or stdin.
`;

async function main(args: readonly string[]) {
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(usage);
    return;
  }
  const [action, fixturePath, second, third, fourth, fifth] = args;
  const valid =
    fixturePath &&
    second &&
    ((action === "describe" && args.length === 3) ||
      ((action === "inspect" || action === "preview") && third && args.length === 4) ||
      (action === "start" && third && fourth && args.length === 5) ||
      (action === "resume" && third && fourth && fifth && args.length === 6));
  if (!valid) {
    process.stderr.write(usage);
    process.exitCode = 2;
    return;
  }

  const { readPilotJson, writeNewPilotFile } = await import("./pilot-files.js");
  const { PILOT_FIXTURE_BYTES, PILOT_OUTPUT_BYTES, PILOT_RESPONSE_BYTES } =
    await import("./pilot-input.js");
  const { describeOfflinePilot, runOfflinePilot } = await import("./pilot.js");
  const fixture = readPilotJson(fixturePath, PILOT_FIXTURE_BYTES);
  // The JSON string may escape each raw response byte as a six-byte code unit.
  const readReply = (path: string) => readPilotJson(path, 6 * PILOT_RESPONSE_BYTES + 1024);
  if (action === "describe") {
    writeNewPilotFile(
      second,
      JSON.stringify(describeOfflinePilot(fixture)) + "\n",
      PILOT_OUTPUT_BYTES
    );
  } else if ((action === "inspect" || action === "preview") && third) {
    const result = await runOfflinePilot(fixture, second, { action: "inspect" });
    if (result.status !== "available") throw new Error("Protected inspection withheld");
    const output = action === "inspect" ? JSON.stringify(result.resumePoint) + "\n" : result.html;
    writeNewPilotFile(third, output, PILOT_OUTPUT_BYTES);
  } else if (third && fourth && (action === "start" || (action === "resume" && fifth))) {
    const result = await runOfflinePilot(
      fixture,
      second,
      action === "start"
        ? { action, sectionId: third, readReply: () => readReply(fourth) }
        : {
            action,
            point: readPilotJson(third, 8192),
            sectionId: fourth,
            readReply: () => readReply(fifth),
          }
    );
    if (result.status === "withheld") throw new Error("Pilot admission withheld");
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.status !== "recorded" && result.status !== "existing") process.exitCode = 1;
    return;
  }
  process.stdout.write('{"status":"available"}\n');
}

// Native Node runs SQLite. Keep the app's NodeNext .js specifiers in TypeScript, resolving them
// to source only for this entrypoint, as the package's native Node recovery test does.
if (import.meta.main) {
  const sourceRoot = new URL("../", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const local =
        context.parentURL?.startsWith(sourceRoot) &&
        specifier.startsWith(".") &&
        specifier.endsWith(".js");
      return next(local ? specifier.slice(0, -3) + ".ts" : specifier, context);
    },
  });
  try {
    await main(process.argv.slice(2));
  } catch {
    process.stderr.write(
      "Pilot refused the operation. Check owner paths, fixture pins, reply scope and checkpoint state.\n"
    );
    process.exitCode = 1;
  } finally {
    hooks.deregister();
  }
}
