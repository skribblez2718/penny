/**
 * Browser Extension — Configuration
 *
 * Parses environment variables with .env fallback (Pi doesn't load .env natively).
 * Returns a frozen BrowserConfig object used by BrowserManager and all tools.
 */

import { readFileSync, existsSync, realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { createLogger } from "../../lib/logger/logger.js";
import { LEGACY_BROWSER_KEYS } from "./config-keys.js";
import { parseConfiguredNetworkPolicy } from "./network-policy.js";

const logger = createLogger("browser:config");
import type { BrowserConfig, ProxyConfig } from "./types.js";

// ============================================================================
// .env Fallback Parser
//
// Pi doesn't load .env files, but the Python server does — this creates an
// asymmetry. We replicate the observability extension's pattern: read .env
// manually and fall back to process.env.
// ============================================================================

function findEnvFile(cwd: string): string | null {
  const paths = [join(cwd, ".env"), join(homedir(), ".pi", ".env")];
  for (const p of paths) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function browserConfigOrigin(cwd: string): { cwd: string; envFile: string | null } {
  const file = findEnvFile(cwd);
  return { cwd: realpathSync(cwd), envFile: file === null ? null : realpathSync(file) };
}

function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    // Remove surrounding quotes
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function readDotEnv(cwd: string): Record<string, string> {
  const envPath = findEnvFile(cwd);
  if (!envPath) return {};
  try {
    const content = readFileSync(envPath, "utf-8");
    return parseEnvContent(content);
  } catch {
    // Never expose the selected private path or the filesystem exception.
    throw new Error("BROWSER_CONFIGURATION_UNREADABLE: Selected fallback could not be read.");
  }
}

/**
 * Get env var: process.env first, then .env fallback, then default.
 */
function getEnvVar(key: string, dotEnv: Record<string, string>, defaultValue: string): string {
  const fromProcess = process.env[key];
  if (fromProcess !== undefined) return fromProcess;
  const fromDotEnv = dotEnv[key];
  if (fromDotEnv !== undefined) return fromDotEnv;
  return defaultValue;
}

function getEnvBool(key: string, dotEnv: Record<string, string>, defaultValue: boolean): boolean {
  const val = getEnvVar(key, dotEnv, defaultValue ? "true" : "false");
  return val.toLowerCase() === "true" || val === "1";
}

function parseCommaList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ============================================================================
// Config Factory
// ============================================================================

let cachedConfig: BrowserConfig | null = null;

export function loadConfig(cwd?: string): BrowserConfig {
  const dir = cwd ?? process.cwd();
  const dotEnv = readDotEnv(dir);
  const legacy = Object.entries(LEGACY_BROWSER_KEYS).filter(
    ([key]) => Object.hasOwn(process.env, key) || Object.hasOwn(dotEnv, key)
  );
  if (legacy.length > 0)
    throw new Error(
      `BROWSER_LEGACY_CONFIGURATION: ${legacy.map(([oldKey, replacement]) => `${oldKey} -> ${replacement}`).join(", ")}`
    );

  const configuredNetworkPolicy = parseConfiguredNetworkPolicy(
    parseCommaList(getEnvVar("BROWSER_NETWORK_ALLOWLIST", dotEnv, "")),
    "BROWSER_NETWORK_ALLOWLIST"
  );
  const networkAllowlist = Object.freeze(
    configuredNetworkPolicy.mode === "allow"
      ? configuredNetworkPolicy.patterns.map((pattern) => pattern.canonical)
      : []
  );

  const config: BrowserConfig = Object.freeze({
    headless: getEnvBool("BROWSER_HEADLESS", dotEnv, false),
    timeout: parseInt(getEnvVar("BROWSER_TIMEOUT", dotEnv, "30000"), 10),
    browserPath: getEnvVar("BROWSER_EXECUTABLE_PATH", dotEnv, "") || undefined,
    networkAllowlist,
    downloadDir: resolve(getEnvVar("BROWSER_DOWNLOAD_DIR", dotEnv, "/tmp/penny-browser-downloads")),
    outputDir: resolve(getEnvVar("BROWSER_OUTPUT_DIR", dotEnv, "/tmp/penny-browser-output")),
    enableVision: getEnvBool("BROWSER_ENABLE_VISION", dotEnv, false),
    enableDevtools: getEnvBool("BROWSER_ENABLE_DEVTOOLS", dotEnv, false),
    enableNetwork: getEnvBool("BROWSER_ENABLE_NETWORK", dotEnv, false),
    enableStorage: getEnvBool("BROWSER_ENABLE_STORAGE", dotEnv, false),
    allowUnsafe: getEnvBool("BROWSER_ALLOW_UNSAFE", dotEnv, false),
    // Ignore HTTPS errors (self-signed certs, expired certs, etc.).
    // Explicit opt-in only — defaults to false for production safety.
    // Set BROWSER_IGNORE_HTTPS_ERRORS=1 for security testing.
    ignoreHTTPSErrors: getEnvBool("BROWSER_IGNORE_HTTPS_ERRORS", dotEnv, false),
    // Default is DIRECT (no proxy). Configure BROWSER_PROXY_SERVER explicitly,
    // or toggle at runtime with browser_set_proxy (action: "custom" | "off").
    proxy: (() => {
      const server = getEnvVar("BROWSER_PROXY_SERVER", dotEnv, "").trim();
      if (!server) return undefined;
      const username = getEnvVar("BROWSER_PROXY_USERNAME", dotEnv, "").trim();
      const password = getEnvVar("BROWSER_PROXY_PASSWORD", dotEnv, "").trim();
      const bypass = getEnvVar("BROWSER_PROXY_BYPASS", dotEnv, "").trim();
      const proxy: ProxyConfig = { server };
      if (username) proxy.username = username;
      if (password) proxy.password = password;
      if (bypass) proxy.bypass = bypass;
      logger.info("Browser proxy configured", {
        source: "BROWSER_PROXY_SERVER",
        server,
        hasAuth: !!username,
        bypass: bypass || "(none)",
      });
      return Object.freeze(proxy);
    })(),
  });

  cachedConfig = config;
  return config;
}

/** Non-secret logical management binding selected explicitly by the primary operator flag.
 * No environment role, path, task keyword or profile directory is an identity selector. */
export function parseBrowserPrimaryBinding(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value))
    throw new Error(
      "BROWSER_PRIMARY_CONFIG_INVALID: Expected a provisioned logical browser binding."
    );
  return value;
}

export function getConfig(): BrowserConfig {
  if (!cachedConfig) return loadConfig();
  return cachedConfig;
}

/**
 * Check if a specific tool is unsafe and requires explicit opt-in.
 */
export function isUnsafeTool(toolName: string): boolean {
  return toolName === "browser_run_code_unsafe";
}

export function isUnsafeEnabled(config: BrowserConfig): boolean {
  return config.allowUnsafe;
}
