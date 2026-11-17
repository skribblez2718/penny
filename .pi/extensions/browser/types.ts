/**
 * Browser Extension — Shared Types
 *
 * Core TypeBox schemas, interfaces, and types shared across all tool modules.
 */

import { Type } from "typebox";

// ============================================================================
// Browser State
// ============================================================================

export interface BrowserTab {
  pageId: string;
  url: string;
  title: string;
  isActive: boolean;
}

export interface BrowserState {
  connected: boolean;
  tabs: BrowserTab[];
  activePageId: string | null;
}

// ============================================================================
// Configuration
// ============================================================================

/**
 * HTTP/SOCKS proxy configuration for Playwright browser traffic.
 * Use this to route browser requests through an HTTP or SOCKS proxy.
 *
 * Set via env vars:
 *   BROWSER_PROXY_SERVER=http://127.0.0.1:8080
 *   BROWSER_PROXY_USERNAME=user
 *   BROWSER_PROXY_PASSWORD=pass
 *   BROWSER_PROXY_BYPASS=localhost,127.0.0.1
 */
export interface ProxyConfig {
  /** Proxy server URL. HTTP and SOCKS proxies are supported. */
  server: string;
  /** Optional username for HTTP proxy auth. */
  username?: string;
  /** Optional password for HTTP proxy auth. */
  password?: string;
  /** Comma-separated domains to bypass the proxy. */
  bypass?: string;
}

export interface BrowserConfig {
  headless: boolean;
  timeout: number;
  browserPath?: string;
  /** Canonical, validated process-level browser destination ceiling. */
  networkAllowlist: readonly string[];
  downloadDir: string;
  outputDir: string;
  enableVision: boolean;
  enableDevtools: boolean;
  enableNetwork: boolean;
  enableStorage: boolean;
  allowUnsafe: boolean;
  /** Optional proxy for all browser traffic. */
  proxy?: ProxyConfig;
  /**
   * Ignore HTTPS certificate errors. Useful only in explicitly authorized test
   * environments with self-signed or expired certificates. Defaults to false.
   * Set via BROWSER_IGNORE_HTTPS_ERRORS=1; explicit opt-in is required.
   */
  ignoreHTTPSErrors: boolean;
}

// ============================================================================
// Common Parameter Schemas (reusable across tools)
// ============================================================================

export const UrlSchema = Type.String({
  description: "URL to navigate to (e.g., https://example.com/page)",
});

export const SelectorSchema = Type.String({
  description: "CSS selector, text selector, or ARIA locator for the target element",
});

export const TimeoutSchema = Type.Optional(
  Type.Number({
    description: "Maximum time to wait in milliseconds",
    minimum: 0,
    maximum: 120000,
  })
);

export const WaitUntilSchema = Type.Optional(
  Type.Union([Type.Literal("load"), Type.Literal("domcontentloaded"), Type.Literal("networkidle")])
);

export const CoordinatesSchema = Type.Object({
  x: Type.Number({ description: "X coordinate in pixels" }),
  y: Type.Number({ description: "Y coordinate in pixels" }),
});

export const ViewportSizeSchema = Type.Object({
  width: Type.Number({ description: "Width in pixels", minimum: 1 }),
  height: Type.Number({ description: "Height in pixels", minimum: 1 }),
});

// ============================================================================
// Snapshot Types
// ============================================================================

export interface SnapshotResult {
  tree: SnapshotNode | null;
  error?: string;
  /** Native depth, child or node representation limit omitted content. */
  truncated?: boolean;
}

/** Safe, additive capture status shared by explicit and navigation responses. */
export interface SnapshotStatus {
  nodeCount: number;
  truncated: boolean;
  snapshotError?: "SNAPSHOT_NATIVE_CAPTURE_FAILED";
}
export interface SnapshotReport extends SnapshotStatus {
  tree: SnapshotNode | null;
}
export interface NavigationSnapshot extends SnapshotStatus {
  snapshot: SnapshotNode | null;
}
/** Existing navigation payload shapes, with auxiliary capture status. */
export type NavigationResult = NavigationSnapshot &
  ({ navigation: NavigateResult } | { url: string; title: string });

export interface SnapshotNode {
  role: string;
  name?: string;
  children?: SnapshotNode[];
  value?: string | number;
  description?: string;
  keyshortcuts?: string;
  roledescription?: string;
  valuetext?: string;
  disabled?: boolean;
  expanded?: boolean;
  focused?: boolean;
  modal?: boolean;
  multiline?: boolean;
  multiselectable?: boolean;
  readonly?: boolean;
  required?: boolean;
  selected?: boolean;
  checked?: boolean | "mixed";
  pressed?: boolean | "mixed";
  level?: number;
  valuemin?: number;
  valuemax?: number;
  autocomplete?: string;
  haspopup?: string;
  invalid?: string;
  orientation?: string;
}

// ============================================================================
// Tool Result Types
// ============================================================================

export interface ToolResult<T = unknown> {
  content: Array<{ type: "text"; text: string }>;
  details?: T;
  isError?: boolean;
}

export interface NavigateResult {
  url: string;
  title: string;
  status: number;
  loadTimeMs: number;
}

export interface ScreenshotResult {
  filePath: string;
  mimeType: "image/png" | "image/jpeg";
  width: number;
  height: number;
  fileSizeBytes: number;
}

export interface ClickResult {
  clicked: boolean;
  selector: string;
  elementTag: string;
  elementText?: string;
}

export interface TextContentResult {
  text: string;
  selector: string;
  length: number;
  truncated: boolean;
}

export interface EvaluateResult {
  result: unknown;
  type: string;
  serializable: boolean;
}

export interface TabResult {
  pageId: string;
  url: string;
  title: string;
}

export interface TabListResult {
  tabs: TabResult[];
  activePageId: string;
}

// ============================================================================
// Tool Registration Helper
// ============================================================================

export interface ToolDefinition {
  name: string;
  label: string;
  description: string;
  promptSnippet: string;
  parameters: ReturnType<typeof Type.Object>;
  execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: (update: unknown) => void,
    ctx?: unknown
  ) => Promise<ToolResult>;
}
