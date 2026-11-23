# Agent Definition Format

Each `.pi/agents/<name>.md` file is one local catalog entry. YAML frontmatter
contains only the role name, routing description, maximum tool list, and model settings. The body provides Purpose, Working Discipline,
role-specific Non-Negotiables, Output, and the `<agent_boundary>` insertion anchor.

## The important changes

Roles with memory access can recall but cannot write durable memory.
Their role files include `artifact_read` because workflows pass exact immutable IDs.
Direct/default invocation keeps the tool visible exactly as YAML declares, even when no
inputs are supplied. A fixed registration-bound TypeScript orchestration phase subset may
omit it for that phase without changing the role definition.

Working Discipline now says:

- read every needed `input_artifacts` ID with `artifact_read` and `next_range`;
- repeat with `next_range` until the input is complete;
- do not discover predecessor workflow output through another channel;
- preserve the role's evidence/honesty contract and SUMMARY wire vocabulary.

Output is complete work, not a claim that full content lives in memory. When a
skill defines a SUMMARY, it is appended only as routing data. The execution owner,
not the model, proves persistence and registration.

## Frontmatter fields

| Field         | Purpose                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `name`        | Lowercase alphanumeric plus hyphens; matches filename.                                                              |
| `description` | One-line role, positive triggers, and anti-cases.                                                                   |
| `tools`       | Required non-empty duplicate-free maximum ordinary catalog list; include `artifact_read` and `knowledge_base_read`. |
| `model`       | Runtime-resolvable model name.                                                                                      |
| `provider`    | Optional runtime provider.                                                                                          |
| `thinking`    | Optional effort: `off`, `minimal`, `low`, `medium`, `high`, or `xhigh`.                                             |

## Why this format matters

The frontmatter is executable catalog metadata; body text cannot add a tool. The
body stays domain-agnostic so the same role can serve many skills through static
Domain Guidance. Remote harness/service presence is intentionally outside this
catalog and belongs to its own registry.

## Learn more

- [Agents](overview.md)
- [Discovery and Tools](discovery-and-tools.md)
- [Tool Authority Profiles](tool-profiles.md)
- [Invocation](invocation.md)
- Agent reference: [Definition Format](../../agents/agents/definition-format.md)
