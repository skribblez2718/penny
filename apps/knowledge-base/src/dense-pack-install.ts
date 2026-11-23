import { userInfo } from "node:os";
import { pathToFileURL } from "node:url";
import { densePackOperator, packOperatorMessage } from "./dense-pack-operator.js";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await densePackOperator(process.argv.slice(2), {
      worktreeRoot: process.cwd(),
      accountHome: userInfo().homedir,
    });
    console.log(
      `Installed ${result.rows} reviewed rows in ~/.penny/kb-dense/${result.worktreeId}.json`
    );
  } catch (error) {
    console.error(packOperatorMessage(error));
    process.exitCode = 1;
  }
}
