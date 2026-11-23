import { isAbsolute, relative, sep } from "node:path";

export function formatWorkingDirectory(cwd: string, home: string): string {
  const fromHome = relative(home, cwd);
  const insideHome = !isAbsolute(fromHome) && fromHome !== ".." && !fromHome.startsWith(`..${sep}`);
  const displayPath = insideHome ? (fromHome ? `~${sep}${fromHome}` : "~") : cwd;

  // Directory names are text, not terminal control sequences.
  return displayPath.replace(
    /\p{Cc}/gu,
    (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, "0")}`
  );
}
