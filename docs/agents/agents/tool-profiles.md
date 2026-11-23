# Catalog Tool Authority

## Rules

- `tools:` in `.pi/agents/<agent>.md` is the only declaration of the ordinary tool maximum.
  It must be nonempty, duplicate-free, provider-known, and contain `artifact_read` and
  `knowledge_base_read`.
- `scripts/system/checks/check_tool_profiles.py` checks catalog names and browser ceilings.
  Emma may use browser interaction and page evaluation. Other catalog roles are limited to
  observation and content reveal (for example, clicking a tab). No catalog role may use
  browser tracing or unsafe Node execution tools.
- Runtime selection follows the [binding runtime rule](discovery-and-tools.md#binding-runtime-rule).
  Only registered phases can narrow the list, including the guarded zero-tool exception.
  Neither static checks nor task content can choose tools for a phase.

## What tool visibility does not guarantee

Clicks and keys can submit forms or modify remote state, even on an observation task.
`browser_evaluate` runs page JavaScript, not Node. It can change page state and issue
requests with ambient browser credentials. A role with `bash` can write or delete files,
install packages, and access the network. Removing a model-visible interface does not
sandbox other interfaces, reduce process permissions, or prevent extensions from loading.

## Documentation graph reads

Direct invocations and phases that inherit YAML include `knowledge_base_read`, not graph
maintenance. Treat graph results as leads and read the applicable current originals.
Explicit Echo subsets, artifact-only phases, and guarded zero-tool phases do not gain the
reader. A missing backing service returns a call error; it does not silently erase a tool.

Deploy catalog, extensions, and matching orchestration build together. Stop or finish
workflows affected by a changed registration digest before rebuilding. Old active
checkpoints may refuse recovery; historical terminals are not rewritten. Reload or restart
Pi so a running parent does not retain the old provider registration.

## Verification

Run `make check-tool-profiles` for the whole catalog or
`.venv/bin/python scripts/system/checks/check_tool_profiles.py --agent echo` for one role.
