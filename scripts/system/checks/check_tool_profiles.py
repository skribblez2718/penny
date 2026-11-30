#!/usr/bin/env python3
"""Validate explicit agent tools and the catalog's browser boundary."""

import argparse
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING or __package__:
    from .check_capability_registry import AGENTS_DIR, parse_frontmatter
else:  # Direct script execution.
    from check_capability_registry import AGENTS_DIR, parse_frontmatter

_BROWSER_OBSERVE = [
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
    "browser_console_messages",
    "browser_network_requests",
    "browser_network_request",
    "browser_pdf",
    "browser_verify_element_visible",
    "browser_verify_text_visible",
    "browser_verify_value",
    "browser_highlight",
    "browser_hide_highlight",
    "browser_mouse_move_xy",
    "browser_mouse_wheel",
]
_BROWSER_REVEAL = [
    "browser_click",
    "browser_double_click",
    "browser_hover",
    "browser_press_key",
]
_BROWSER_INTERACT = [
    "browser_type",
    "browser_fill",
    "browser_fill_form",
    "browser_select_option",
    "browser_check",
    "browser_uncheck",
    "browser_drag",
    "browser_drop",
    "browser_file_upload",
    "browser_mouse_click_xy",
    "browser_mouse_drag_xy",
    "browser_handle_dialog",
    "browser_route",
    "browser_unroute",
    "browser_cookies",
    "browser_local_storage",
    "browser_session_storage",
]
_BROWSER_REVEAL_MAXIMUM = frozenset(_BROWSER_OBSERVE + _BROWSER_REVEAL)
_EXPERIMENT_BROWSER_MAXIMUM = _BROWSER_REVEAL_MAXIMUM.union(_BROWSER_INTERACT, {"browser_evaluate"})
_REQUIRED_TOOLS = {"artifact_read", "knowledge_base_read"}
_CATALOG_TOOLS = _REQUIRED_TOOLS | {
    "read",
    "grep",
    "find",
    "ls",
    "write",
    "edit",
    "bash",
    "web_search",
    "web_fetch",
    "youtube_transcript",
    "word_generate",
    "powerpoint_generate",
    "memory_search",
    "memory_smart_search",
    "memory_get_drawer",
    "memory_list_drawers",
    "memory_get_taxonomy",
    "memory_check_duplicate",
    "memory_kg_query",
    "memory_kg_timeline",
    "memory_kg_stats",
    "memory_diary_read",
}


def check_agent(path: Path) -> list[str]:
    agent = path.stem
    try:
        fields = parse_frontmatter(path)
    except ValueError as exc:
        return [str(exc)]
    tools = [tool.strip() for tool in fields.get("tools", "").split(",")]
    if not all(tools):
        return [f"{agent}: `tools:` must be nonempty with no empty entries"]
    errors: list[str] = []
    seen: set[str] = set()
    for tool in tools:
        if tool in seen:
            errors.append(f"{agent}: duplicate tool '{tool}'")
        seen.add(tool)
    for missing in sorted(_REQUIRED_TOOLS - seen):
        errors.append(f"{agent}: required tool '{missing}' is missing")
    # Emma's authorized experiment role may interact with and evaluate pages.
    # All other roles retain the inspection-only browser interface ceiling.
    browser_maximum = _EXPERIMENT_BROWSER_MAXIMUM if agent == "emma" else _BROWSER_REVEAL_MAXIMUM
    for tool in sorted(seen):
        if tool.startswith("browser_") and tool not in browser_maximum:
            errors.append(f"{agent}: tool '{tool}' exceeds the catalog browser ceiling")
        elif not tool.startswith("browser_") and tool not in _CATALOG_TOOLS:
            errors.append(f"{agent}: tool '{tool}' is not admitted to the catalog")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--agent", help="check a single agent by name")
    args = parser.parse_args()
    paths = [
        p for p in sorted(AGENTS_DIR.glob("*.md")) if args.agent is None or p.stem == args.agent
    ]
    if not paths:
        print("FAIL: no matching agent definitions")
        return 1
    errors = [error for path in paths for error in check_agent(path)]
    if errors:
        print("\n".join(["FAIL: agent tools", *errors]))
        return 1
    print(f"PASS: agent tools ({len(paths)} definitions)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
