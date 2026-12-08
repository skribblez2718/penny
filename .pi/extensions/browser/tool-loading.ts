import { registerPrimaryTool, usesPrimaryToolSearch } from "../../lib/primary-tool-discovery.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";

import type { BrowserConfig } from "./types.js";

export const BROWSER_LOADER_TOOL = "browser_load_tools";

export const BROWSER_CORE_TOOLS = Object.freeze([
  "browser_navigate",
  "browser_navigate_back",
  "browser_navigate_forward",
  "browser_reload",
  "browser_get_current_url",
  "browser_get_title",
  "browser_snapshot",
  "browser_screenshot",
  "browser_close",
  "browser_resize",
  "browser_new_page",
  "browser_close_page",
  "browser_switch_tab",
  "browser_list_tabs",
  "browser_wait_for",
]);

export const BROWSER_TOOL_GROUPS = Object.freeze({
  interact: Object.freeze([
    "browser_click",
    "browser_double_click",
    "browser_hover",
    "browser_drag",
    "browser_type",
    "browser_fill",
    "browser_select_option",
    "browser_check",
    "browser_uncheck",
    "browser_press_key",
    "browser_handle_dialog",
    "browser_fill_form",
  ]),
  diagnose: Object.freeze([
    "browser_evaluate",
    "browser_console_messages",
    "browser_network_requests",
    "browser_network_request",
    "browser_verify_element_visible",
    "browser_verify_text_visible",
    "browser_verify_value",
  ]),
  storage: Object.freeze(["browser_local_storage", "browser_session_storage", "browser_cookies"]),
  network: Object.freeze([
    "browser_route",
    "browser_unroute",
    "browser_get_proxy_info",
    "browser_check_proxy_reachable",
    "browser_set_proxy",
  ]),
  files: Object.freeze(["browser_pdf", "browser_file_upload", "browser_drop"]),
  vision: Object.freeze([
    "browser_mouse_move_xy",
    "browser_mouse_click_xy",
    "browser_mouse_drag_xy",
    "browser_mouse_wheel",
  ]),
  devtools: Object.freeze([
    "browser_highlight",
    "browser_hide_highlight",
    "browser_start_tracing",
    "browser_stop_tracing",
  ]),
  unsafe: Object.freeze(["browser_run_code_unsafe"]),
});

export type BrowserToolGroup = keyof typeof BROWSER_TOOL_GROUPS;

const GROUP_NAMES: readonly BrowserToolGroup[] = Object.freeze([
  "interact",
  "diagnose",
  "storage",
  "network",
  "files",
  "vision",
  "devtools",
  "unsafe",
]);
const GroupSchema = Type.Union([
  Type.Literal("interact"),
  Type.Literal("diagnose"),
  Type.Literal("storage"),
  Type.Literal("network"),
  Type.Literal("files"),
  Type.Literal("vision"),
  Type.Literal("devtools"),
  Type.Literal("unsafe"),
  Type.Literal("all"),
]);
export type BrowserToolSelection = Static<typeof GroupSchema>;

const LoadToolsParamsSchema = Type.Object({
  groups: Type.Array(GroupSchema, {
    minItems: 1,
    uniqueItems: true,
    description:
      "Capability groups to enable: interact, diagnose, storage, network, files, vision, devtools, unsafe, or all",
  }),
});

export type LoadToolsParams = Static<typeof LoadToolsParamsSchema>;

export function toolsForGroups(groups: readonly BrowserToolSelection[]): string[] {
  const selected = groups.includes("all") ? GROUP_NAMES : groups;
  return [
    ...new Set(
      selected.flatMap((group) => (group === "all" ? [] : [...BROWSER_TOOL_GROUPS[group]]))
    ),
  ];
}

export function configuredPrimaryGroups(config: BrowserConfig): BrowserToolGroup[] {
  return [
    ...(config.enableNetwork ? (["network"] as const) : []),
    ...(config.enableStorage ? (["storage"] as const) : []),
    ...(config.enableVision ? (["vision"] as const) : []),
    ...(config.enableDevtools ? (["devtools"] as const) : []),
  ];
}

export function initialPrimaryToolNames(
  activeNames: readonly string[],
  configuredGroups: readonly BrowserToolGroup[] = []
): string[] {
  const keep = new Set([
    ...BROWSER_CORE_TOOLS,
    BROWSER_LOADER_TOOL,
    ...toolsForGroups(configuredGroups),
  ]);
  return activeNames.filter((name) => !name.startsWith("browser_") || keep.has(name));
}

export function isUnmarkedPrimaryRuntime(
  env: Readonly<Record<string, string | undefined>>
): boolean {
  return env.PENNY_RUNTIME_ROLE === undefined;
}

export function registerBrowserToolLoader(
  pi: ExtensionAPI,
  changed?: () => Promise<void>,
  assertAvailable?: () => void,
  configuredGroups: () => readonly BrowserToolGroup[] = () => []
): void {
  registerPrimaryTool(pi, {
    name: BROWSER_LOADER_TOOL,
    label: "Load Browser Tools",
    description:
      "Enable browser navigation, tabs, snapshots, screenshots, and waits along with selected browser tool groups in the primary session. Use when core browser tools cannot perform the task. Load the narrowest relevant group; do not load all or the unsafe group by default. Groups: interact (page actions/forms), diagnose (evaluation, console, request inspection, assertions), storage, network (routes/proxy), files (PDF/upload/drop), vision (coordinate actions), devtools (highlights/tracing), unsafe (full Node.js execution).",
    promptSnippet: "Load additional Browser capability groups only when needed",
    parameters: LoadToolsParamsSchema,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      assertAvailable?.();
      const active = pi.getActiveTools();
      const requested = usesPrimaryToolSearch(pi, ctx)
        ? [
            ...new Set([
              ...BROWSER_CORE_TOOLS,
              ...toolsForGroups([...configuredGroups(), ...params.groups]),
            ]),
          ]
        : toolsForGroups(params.groups);
      const added = requested.filter((name) => !active.includes(name));
      pi.setActiveTools([...new Set([...active, ...added])]);
      await changed?.();
      const text =
        added.length > 0
          ? `Loaded Browser tools: ${added.join(", ")}`
          : `Requested Browser groups already active: ${params.groups.join(", ")}`;
      return {
        content: [{ type: "text" as const, text }],
        details: { groups: params.groups, added },
      };
    },
  });
}
