// Prepare only the parent used by the installed Linux GraphRAG reader.
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  statfsSync,
} from "node:fs";
import { userInfo } from "node:os";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const directory = constants.O_DIRECTORY | constants.O_NOFOLLOW;
const mountId = (fd) => {
  const id = /^mnt_id:\s*(\d+)$/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))?.[1];
  if (!id) throw new Error("Cannot verify the directory mount.");
  return id;
};

// The CLI takes the account database home, never a path argument or $HOME override.
export function preparePennyHome(home) {
  if (home === "/" || resolve(home) !== home) throw new Error("Invalid account home.");
  if (statfsSync("/proc/self/fd").type !== 0x9fa0) throw new Error("Linux procfs required.");
  const uid = process.geteuid();
  const pin = directory | 0o10000000; // Linux O_PATH: ancestors need not be readable.
  let parent = openSync("/", pin);
  try {
    const parts = home.slice(1).split("/");
    for (const [i, part] of parts.entries()) {
      const next = openSync(`/proc/self/fd/${parent}/${part}`, pin);
      closeSync(parent);
      parent = next;
      const st = fstatSync(parent);
      const ancestor = i < parts.length - 1;
      const rootAncestor = ancestor && st.uid === 0;
      if (
        (st.uid !== uid && !rootAncestor) ||
        (st.mode & 0o022 && !(rootAncestor && st.mode & 0o1000))
      )
        throw new Error("Unsafe account home or ancestor; setup will not change its permissions.");
    }
    const path = `/proc/self/fd/${parent}/.penny`;
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const fd = openSync(path, directory);
    try {
      const st = fstatSync(fd);
      if (st.uid !== uid || st.mode & 0o002 || mountId(fd) !== mountId(parent))
        throw new Error(
          "Expected an operator-owned, non-world-writable ~/.penny on the home mount."
        );
      const mode = st.mode & 0o7777;
      const wanted = mode & ~0o020;
      if (mode !== wanted) fchmodSync(fd, wanted);
      if ((fstatSync(fd).mode & 0o7777) !== wanted) throw new Error("Mode verification failed.");
    } finally {
      closeSync(fd);
    }
  } finally {
    closeSync(parent);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.platform !== "linux") {
    process.stdout.write("Skipping the Linux GraphRAG home permission step.\n");
  } else {
    try {
      preparePennyHome(userInfo().homedir);
      process.stdout.write("~/.penny: directory permission check passed.\n");
    } catch (error) {
      process.stderr.write(`Cannot prepare ~/.penny: ${error.code ?? error.message}\n`);
      process.exitCode = 1;
    }
  }
}
