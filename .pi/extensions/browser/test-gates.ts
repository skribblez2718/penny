/** Independent local test opt-ins; legacy presence is an error, never an offline skip. */
function enabled(
  env: Readonly<Record<string, string | undefined>>,
  legacy: string,
  current: string
): boolean {
  if (Object.hasOwn(env, legacy))
    throw new Error(`BROWSER_LEGACY_TEST_GATE: ${legacy} -> ${current}`);
  return env[current] === "1";
}

export function browserTestsEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  return enabled(env, "PENNY_PLAYWRIGHT_BROWSER_TESTS", "PENNY_BROWSER_TESTS");
}

export function browserLocalExitTestsEnabled(
  env: Readonly<Record<string, string | undefined>>
): boolean {
  return enabled(env, "PENNY_PLAYWRIGHT_LOCAL_EXIT_TESTS", "PENNY_BROWSER_LOCAL_EXIT_TESTS");
}
