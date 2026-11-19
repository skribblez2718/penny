# Tool Authority Profiles — the ladder and what it does not cover

## Why profiles exist

Profiles declare and statically check the intended maximum catalog authority. Each agent's
`authority:` and `tool_profiles:` must expand to its YAML `tools:` list exactly. Prose does
not narrow the tool surface or prove that permitted tools cannot cause side effects.

## Rules

1. **Profiles statically lint the YAML maximum.** Their expansion must equal `tools:`.
2. **Runtime selection has a separate owner.** For phase selection or runtime-tool changes,
   apply the [binding runtime rule](discovery-and-tools.md#binding-runtime-rule), including
   the guarded zero-tool exception. Static profile edits only change the YAML maximum;
   phase selection does not mutate profiles or agent metadata.
3. **Rungs are strictly additive.** Each rung contains every tool of the rung below it
   plus a bounded, named increment.
4. **`browser.execute` is granted to no agent.** Any future grant requires an explicit,
   dated, recorded exception.
5. **No agent whose `authority` is `read` or `inspect` may hold a browser rung above
   `browser.reveal`.**
6. **Drift fails the build.** `scripts/system/checks/check_tool_profiles.py` is the
   machine source of truth for every expansion below and runs in `make lint`.

## The ladder

<!-- BEGIN GENERATED: check_tool_profiles.py --emit-markdown -->

#### `filesystem.*`

| Rung                 | Adds                 | Cumulative |
| -------------------- | -------------------- | ---------: |
| `filesystem.read`    | `read`               |          1 |
| `filesystem.observe` | `grep`, `find`, `ls` |          4 |
| `filesystem.write`   | `write`, `edit`      |          6 |

#### `browser.*`

| Rung               | Adds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Cumulative |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: |
| `browser.observe`  | `browser_navigate`, `browser_navigate_back`, `browser_navigate_forward`, `browser_reload`, `browser_get_current_url`, `browser_get_title`, `browser_snapshot`, `browser_screenshot`, `browser_close`, `browser_resize`, `browser_new_page`, `browser_close_page`, `browser_switch_tab`, `browser_list_tabs`, `browser_wait_for`, `browser_console_messages`, `browser_network_requests`, `browser_network_request`, `browser_pdf`, `browser_verify_element_visible`, `browser_verify_text_visible`, `browser_verify_value`, `browser_highlight`, `browser_hide_highlight`, `browser_mouse_move_xy`, `browser_mouse_wheel` |         26 |
| `browser.reveal`   | `browser_click`, `browser_double_click`, `browser_hover`, `browser_press_key`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |         30 |
| `browser.interact` | `browser_type`, `browser_fill`, `browser_fill_form`, `browser_select_option`, `browser_check`, `browser_uncheck`, `browser_drag`, `browser_drop`, `browser_file_upload`, `browser_mouse_click_xy`, `browser_mouse_drag_xy`, `browser_handle_dialog`, `browser_route`, `browser_unroute`, `browser_cookies`, `browser_local_storage`, `browser_session_storage`                                                                                                                                                                                                                                                            |         47 |
| `browser.evaluate` | `browser_evaluate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |         48 |
| `browser.execute`  | `browser_run_code_unsafe`, `browser_start_tracing`, `browser_stop_tracing`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |         51 |

#### Flat profiles

| Profile                | Tools                                                                                                                                                                                                                | Count |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----: |
| `shell.unbounded`      | `bash`                                                                                                                                                                                                               |     1 |
| `web.search`           | `web_search`, `web_fetch`                                                                                                                                                                                            |     2 |
| `web.transcript`       | `youtube_transcript`                                                                                                                                                                                                 |     1 |
| `docgen`               | `word_generate`, `powerpoint_generate`                                                                                                                                                                               |     2 |
| `artifact`             | `artifact_read`                                                                                                                                                                                                      |     1 |
| `knowledge_base.read`  | `knowledge_base_read`                                                                                                                                                                                                |     1 |
| `sca.source_query`     | `sca_source_query`                                                                                                                                                                                                   |     1 |
| `sca.graph_query`      | `sca_graph_query`                                                                                                                                                                                                    |     1 |
| `sca.application_test` | `sca_application_test`                                                                                                                                                                                               |     1 |
| `memory.read`          | `memory_search`, `memory_smart_search`, `memory_get_drawer`, `memory_list_drawers`, `memory_get_taxonomy`, `memory_check_duplicate`, `memory_kg_query`, `memory_kg_timeline`, `memory_kg_stats`, `memory_diary_read` |    10 |

<!-- END GENERATED -->

### Why `browser.reveal` is its own rung

Clicking tabs, opening accordions, and hovering can expose content needed for inspection
without granting the dedicated fill/upload/evaluate interfaces. This rung describes intended
use, not a read-only browser guarantee: clicks and keys can also submit forms or mutate
remote state. Inspect the target and obtain any required authorization before acting.

### Why `browser.evaluate` is separate from `browser.execute`

`browser.evaluate` adds only `browser_evaluate` to `browser.interact`. The implementation
in `.pi/extensions/browser/tools/evaluate.ts` evaluates an expression or callable inside
`page.evaluate` or a selected locator's `evaluate`: page JavaScript, not Node APIs. It can
mutate the DOM, storage and application state and issue requests with the page's ambient
credentials. It is not read-only, an authorization gate, or OS/process isolation. Browser
origin and effective runtime/network controls still matter; the profile creates none.

`browser.execute` retains the same cumulative 51-tool surface. Its remaining increment is
unsafe Node execution plus tracing. `browser_run_code_unsafe` remains forbidden to every
catalog agent, including Emma; the existing `read`/`inspect` ceiling remains `browser.reveal`.
The split changes no existing agent's expanded tools and no tool execution behavior.
Shell access remains a separate host execution surface, not a safer substitute for Node.

### Why the shell profile is named `shell.unbounded`

There is deliberately no `shell.inspect`. `bash` cannot be honestly described as an
inspection capability — it can write files, delete them, install packages, and reach
the network. Naming the profile `shell.unbounded` keeps the registry truthful and
keeps the gap visible in the metadata instead of disguising it behind a calm label.

### Documentation graph reads

`knowledge_base.read` grants only `knowledge_base_read`. Echo is the only enrolled
catalog worker: discovering relevant documentation fits its evidence-gathering role.
Use graph results as leads and verify the applicable current Markdown. Discovery is not
required-read closure or protocol activation. The profile grants no graph maintenance.

Direct catalog invocations (single, parallel, and chain) use Echo's exact 52-tool YAML
maximum. Decide, Define, Plan, Research, and VideoGen bind their Echo phases to a fixed
49-tool subset. This tightens the previous 51-tool workflow surface by removing
`sca_source_query` and `sca_graph_query`, and it does not add `knowledge_base_read`.
Non-SCA registrations must not explicitly grant SCA tools. Other phase surfaces,
including artifact-only and guarded zero-tool, are unchanged. Task content and service
availability cannot select phase tools. A missing backing service is a call error, not
a reason to omit a tool.

Deploy the catalog, extension sources, and matching orchestration build together. Finish
or stop affected in-flight workflows before rebuilding: these phase bindings change the
registration digest, so old active checkpoints refuse recovery with
`REGISTRATION_CONTRACT_MISMATCH`. This does not migrate or rewrite historical terminals.
Start fresh Pi and worker processes after the build. A running parent can read new YAML
before its extensions reload. Verify the new parent has loaded the reader before delegating;
if rolling back, restore the matching catalog, extension, and build as a set.

## Current maximum assignment

<!-- BEGIN GENERATED: per-agent assignment -->

| Agent      | Authority | Profiles                                                                                                                                                                           | Tools |
| ---------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----: |
| `annie`    | `read`    | `filesystem.observe`, `shell.unbounded`, `web.search`, `browser.observe`, `artifact`, `memory.read`, `sca.source_query`, `sca.graph_query`                                         |    46 |
| `carren`   | `read`    | `filesystem.observe`, `shell.unbounded`, `artifact`, `memory.read`                                                                                                                 |    16 |
| `demetri`  | `read`    | `filesystem.observe`, `shell.unbounded`, `web.search`, `artifact`, `memory.read`, `sca.graph_query`, `sca.application_test`                                                        |    20 |
| `echo`     | `read`    | `filesystem.observe`, `shell.unbounded`, `web.search`, `web.transcript`, `browser.reveal`, `artifact`, `memory.read`, `sca.source_query`, `sca.graph_query`, `knowledge_base.read` |    52 |
| `emma`     | `write`   | `filesystem.write`, `shell.unbounded`, `browser.evaluate`, `artifact`                                                                                                              |    56 |
| `ida`      | `read`    | `filesystem.observe`, `shell.unbounded`, `web.search`, `artifact`, `memory.read`                                                                                                   |    18 |
| `piper`    | `read`    | `filesystem.observe`, `shell.unbounded`, `web.search`, `artifact`, `memory.read`, `sca.graph_query`, `sca.application_test`                                                        |    20 |
| `rhea`     | `read`    | `filesystem.observe`, `artifact`                                                                                                                                                   |     5 |
| `skribble` | `write`   | `filesystem.write`, `shell.unbounded`, `web.search`, `docgen`, `artifact`, `memory.read`, `sca.source_query`, `sca.graph_query`                                                    |    24 |
| `synthia`  | `read`    | `filesystem.read`, `shell.unbounded`, `artifact`, `memory.read`, `sca.source_query`, `sca.graph_query`                                                                             |    15 |
| `tabitha`  | `read`    | `filesystem.observe`, `shell.unbounded`, `artifact`, `memory.read`                                                                                                                 |    16 |
| `vera`     | `inspect` | `filesystem.observe`, `shell.unbounded`, `web.search`, `web.transcript`, `browser.reveal`, `artifact`, `memory.read`, `sca.graph_query`, `sca.application_test`                    |    51 |

<!-- END GENERATED -->

`synthia` holds `filesystem.read` rather than `filesystem.observe` because it integrates
material already gathered; it never needed `grep`/`find`/`ls`. Promoting it to `observe`
to make the table tidier would have broadened authority, which is the opposite of the
purpose here.

## What this does NOT guarantee

**An unavailable tool interface is not proof that an action is impossible.**

The `read`/`inspect` browser ceiling excludes dedicated fill, upload, and arbitrary
Playwright/Node execution tools. It does not structurally prevent form submission:
`browser_click` invokes the selected locator without a submit guard, and keys can trigger
state changes. The role's no-mutation rule and approval requirements still apply.
See `.pi/extensions/browser/tools/click.ts` for the click implementation.

A role holding `shell.unbounded` remains capable of arbitrary filesystem/process mutation
through `bash`, including writes, deletion, package installation, and network access. Consult
the generated assignments above rather than assuming every role has shell access.

A registration-bound subset omitting `bash` removes that model-visible interface only.
Neither profile linting nor phase selection creates OS/process sandboxing, reduces Pi's host
permissions, or prevents provider extension code from loading. Use external isolation for
untrusted/unattended execution; closing the shell gap is outside the profile ladder.

## Verification

```bash
.venv/bin/python scripts/system/checks/check_tool_profiles.py
.venv/bin/python scripts/system/checks/check_tool_profiles.py --agent echo
.venv/bin/python scripts/system/checks/check_tool_profiles.py --emit-markdown
```

The check runs in `make lint`. It evaluates YAML and profiles only; orchestration subsets do
not participate. It fails on: a tool held but not granted by any declared profile, a tool
granted but missing from `tools:`, an unknown profile name, a forbidden tool, a
non-modifying role exceeding the browser ceiling, and a ladder rung that is not a superset
of the rung below it.
