# Runtime and guidance vocabulary

Part of the [canonical vocabulary](../glossary.md). Use this context for **who does work**, **what interface is available**, and **where instructions come from**. A role name such as `vera` is not an observed session, tool entitlement or verdict.

## Platform and actors

### Penny

The personal assistant built on Pi. **Direct work** means Penny handles a request in the current primary session; delegation and skill invocation are other routes, not other names for Penny. [Architecture overview](../../humans/architecture/overview.md)

### Pi

The upstream agent runtime/CLI and SDK that provide sessions, tools and extension loading. `@earendil-works/pi-coding-agent` is the coding-agent package; `pi-ai` supplies model/provider interfaces, `pi-agent-core` the underlying agent runtime, and `pi-tui` terminal UI components. None names Penny’s workflow engine. Resolve upstream questions through the [installed Pi documentation](../pi-platform.md), not an assumed package version or every package in the same scope.

### Harness

The runtime around a model: assembles instructions and context, calls the model provider, exposes and executes tools, and manages session lifecycle. Pi supplies Penny's upstream harness; Penny adds its own integrations and workflows. The harness is not the workspace it can reach. [Pi Platform](../pi-platform.md)

### Agent

In general AI coding, the model and harness acting together on an assignment. In the Penny catalog, use [catalog agent](#catalog-agent) for the reusable role and [worker session](#worker-session) for an actual invocation. A model alone is neither.

### Session

One conversational context managed by the harness, with a record of messages and tool activity. The full [session history](memory-and-operations.md#session-history) is not necessarily sent to the model. A session is not an orchestration [run](workflows.md#run); a run can span multiple sessions.

### Turn

In user-facing AI coding prose, an exchange from a user message until the agent yields back, possibly after several [model provider requests](model-and-context.md#model-provider-request) and tool calls. Do not infer a one-to-one mapping to Pi SDK event names from this conversational use.

### Primary Penny session

The main user-facing Pi session in which Penny routes work. Only the eligible primary runtime can receive configured memory writes or trusted interactive maintenance surfaces. “Primary” is not a grant created by a label in a prompt. [Memory runtime policy](../../../.pi/extensions/memory/README.md#runtime-policy)

### Catalog agent

A named, project-local capability role defined in `.pi/agents/<name>.md`. In the catalog, **agent** means this role; **subagent** in a request usually means a delegated invocation of one. A catalog entry, a model provider, and a remote service are not three names for the same thing. The [generated role roster](../agents/capability-registry.md#roster) owns the names and descriptions:

- `echo` discovers evidence; `annie` analyzes material already in hand; `synthia` integrates multiple evidence sets; `emma` produces evidence through authorized trials.
- `ida` generates options; `demetri` chooses among supplied alternatives; `rhea` defines a specification; `piper` forms a strategy; `tabitha` breaks it into executable work.
- `skribble` materializes an artifact; `carren` judges quality; `vera` checks a target against a standard. A role description does not establish what any named worker actually did.

### Worker session

A fresh Pi context for an assigned task or workflow phase. A direct catalog call uses the `subagent` tool; registered skill phases use the orchestration worker path. An anonymous host-private session is not a catalog agent. Fresh context is not filesystem or process isolation. [Catalog lifecycle](../agents/overview.md#lifecycle) · [tool activation](../agents/discovery-and-tools.md#binding-runtime-rule)

### Subagent

In general AI coding, an agent invoked by a parent to do bounded work and return a result, typically in a separate session. In Penny prose, the delegate is usually a [catalog agent](#catalog-agent) running in a [worker session](#worker-session). The `subagent` tool is the direct invocation interface, not the worker itself or the engine's child-workflow interface. Use the [actual active tool surface](#tool-profile), not the generic label, to determine whether a session can delegate.

### Capability

A behavior a caller or operator can use, such as durable recall or prompt enhancement. Use **catalog role** for a kind of cognitive work, **extension** for loaded integration code, and **tool** for a callable interface. A capability can span all three. The [capability index](../capabilities/AGENTS.md) is a documentation route, not an execution registry.

### Capability invariant

An outcome that must survive changes to Penny's implementation, such as resuming a run from a checkpoint. Penny's **Bitter-Lesson Doctrine** distinguishes mechanisms that amplify model capability (`LEVERAGE`), control consequences (`SAFETY`), or compensate for current limitations (`KNOWLEDGE-CONSTRAINT`). A **loan** is a temporary accommodation for a model limitation, not a permanent interface. **Ablation** compares performance with and without the accommodation. Protect the ability to recover exact work, not every prompt that once helped a model recover it. [Doctrine and evidence limits](../architecture/bitter-lesson.md) · [loan lifecycle](../architecture/atomic-loop-components.md#the-loan-lifecycle-how-loops-stay-compliant-over-time)

### Model provider

The provider serves a [model](model-and-context.md#model) for inference, whether locally or remotely. Use **model ID** for the provider's exact selection, not a role name. In “tool provider” the provider supplies a tool; in “child-workflow provider” it is a workflow registration. Check the interface before resolving the bare word _provider_. [Model selection](../orchestration/model-profiles.md) · [child provider authority](../orchestration/overview.md#active-generic-child-authority-projection)

### Skill model profile

A skill-local roster of explicit provider/model selections by agent for a dispatch interval (`model_profile`). Each model selector is an exact ID or case-sensitive registry name alias, resolved to a physical provider/ID pair for that interval; an alias is not itself a physical model identity. A preview is not an observed model session. A model profile does not alter tool authority; see [model profiles](../orchestration/model-profiles.md) versus [tool profile](#tool-profile).

## Interfaces

### Pi extension

Integration code loaded by Pi. It may register tools, commands, event handlers or UI; some extensions register no model tools. A Pi package can distribute multiple resources; it is not necessarily one extension or one skill. [Extension standard](../../humans/extensions/extension-standard.md) · [Pi package and extension guides](../pi-platform.md#topic-map)

### Tool

A named callable interface with parameters and a result. Distinguish the tool (`web_fetch`), the extension that exposes it (`search`), and the remote service it contacts. A **slash command** is a user entry point; a **prompt template** expands into task text. Neither is necessarily a tool. [Tool description standard](../extensions/tool-description-standard.md) · [templates](../prompts/prompt-templates.md)

### Tool call

A request naming a [tool](#tool) and its arguments. A model can emit a call, but the harness decides whether to execute it. A proposed call or a message saying “I ran it” is not evidence of execution.

### Tool result

Data returned by the harness for a tool call: output, error, refusal or another tool-defined result. Inspect its status and scope. Returned content may be partial, stale or untrusted; it cannot grant authority. A result is not necessarily a [receipt](artifacts-and-evidence.md#receipt).

### MCP

**Model Context Protocol.** An integration protocol through which a compatible host can discover and use server-provided tools, resources and prompts. A tool call names a tool, not the protocol. The term does not imply that Penny has enabled a server or exposed its tools to a session.

### Tool profile

A static description used to lint a catalog role's declared tool maximum. The YAML `tools:` list declares that maximum. The **active tool surface** is the actual set exposed to a given session: ordinary direct invocations use the YAML list; a registered phase may specify a strict subset. A task cannot choose a new set. Neither the profile nor the active list is an OS sandbox. [Binding runtime rule](../agents/discovery-and-tools.md#binding-runtime-rule)

### Consequence boundary

The limit on what a task or phase may cause: for example, inspecting material rather than modifying it or publishing it. Tool visibility, a suggested command and a statement of intent are not authorization for the effect. [Bounded work](../agents/bounded-work.md#task-contract) · [agent security](../agents/system-prompt-security.md)

### Agent mode

A harness-specific operating preset that can combine behavior guidance with a [permission mode](#permission-mode). Labels such as **plan mode**, **accept-edits**, or **bypass permissions** (sometimes **YOLO mode**) are examples in other harnesses, not synonyms for all agent modes or Penny configuration names. Penny's [Plan product](workflows.md#workflow-product) and model profiles do not select a permission mode.

### Permission mode

A harness setting that controls which actions are allowed, denied or prompt for approval. It does not itself confine filesystem or network access. For Penny, resolve actual authority through the [consequence boundary](#consequence-boundary), active tools and applicable host policy rather than inferring it from a mode label.

### Permission request

A request shown before a particular action may execute, under the applicable host policy. It is not a clarification question or itself a grant. Do not infer standing approval for other actions from one response. Penny's [clarification and approval gates](workflows.md#clarification-gate) have distinct purposes.

### Environment

In AI coding, the resources the agent can inspect or affect via the harness: a workspace, subprocesses, browser state or a service, for example. The term is broader than environment variables and distinct from the harness. Check the resource's visibility, authority and lifetime separately.

### Filesystem

The tree of files and directories exposed to the running process. A working tree can change after a read and is not automatically an immutable artifact, part of the model's current context, or writable just because the agent knows the path.

### Sandbox

An independently enforced execution boundary intended to limit what a workload can reach or consume. **Sandboxing** is applying those controls. A container or VM label is not proof of confinement, and a tool allowlist, permission prompt or fresh session does not provide it. See [Untrusted Execution](../coding/security/untrusted-execution.md#requirements) for Penny's requirements when applicable.

### Extension lookup

| Surface or local name                                                                                                                                                   | Preferred interpretation                                                                              | Do not confuse with                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [subagent](../../../.pi/extensions/subagent/README.md), [skill](../../../.pi/extensions/skill/README.md), [artifacts](../../../.pi/extensions/artifacts/README.md)      | Catalog delegation, registered workflow invocation, exact-byte reads, respectively                    | Three ways to start a workflow                                                     |
| [browser](../../../.pi/extensions/browser/README.md), [search](../../../.pi/extensions/search/README.md), [youtube](../../../.pi/extensions/youtube/README.md)          | Browser interaction; external web lookup/fetch; retrieval of available caption tracks                 | Local documentation search, or the generation of missing captions                  |
| [word](../../../.pi/extensions/word/README.md), [powerpoint](../../../.pi/extensions/powerpoint/README.md)                                                              | Editable file rendering via `word_generate` and `powerpoint_generate`                                 | The Produce skill's reviewed content, or automatic artifact-store admission        |
| [questionnaire](../../../.pi/extensions/questionnaire/README.md)                                                                                                        | Structured questions; a separate trusted transport supports registered approvals                      | Treating an ordinary answer as an approval receipt                                 |
| [enhance](../capabilities/enhance/enhance.md), [environment](../../../.pi/extensions/environment/README.md), [statusline](../../../.pi/extensions/statusline/README.md) | Interactive request rewriting on trailing ` -i`; configuration/context substitution; terminal display | A new policy layer, literal variable values in source files, or execution evidence |
| [compaction](../../../.pi/extensions/compaction/README.md), [observability](../../../.pi/extensions/observability/README.md)                                            | Conversation shortening with exact recovery references where available; log/history interfaces        | Deleting retained work or storing transcripts as operational logs                  |
| [memory](../../../.pi/extensions/memory/README.md), [knowledge-base](../../../.pi/extensions/knowledge-base/README.md)                                                  | Advisory durable recall versus navigation of admitted Markdown                                        | One shared knowledge graph or interchangeable write interfaces                     |

## Prompt assembly

The [worker assembly contract](../prompts/architecture.md#worker-assembly) owns order, binding and prompt roles. The [layer reference](../prompts/layer-reference.md) assigns these responsibilities:

### System prompt

The instruction message or instruction layer supplied to the model with system-level standing guidance. In Penny, the [Cognitive Frame](#cognitive-frame) supplies stable policy, but the assembled input can include other bound layers; the frame is not the whole system prompt in every assembly. An instruction's authority comes from the actual runtime boundary, not a heading or label inside a document.

### Cognitive Frame

Stable operating policy and identity (`.pi/SYSTEM.md`), not task values or a glossary to inject into every prompt.

### Role Definition

The domain-independent job, evidence and consequence boundaries of a catalog role. Its catalog file also declares the tool maximum. Not the registered criteria for a particular phase.

### Canonical Docs

In worker assembly, reusable standards explicitly bound by path and digest. A document can be authoritative for a subject without automatically being included in every worker prompt.

### Domain Guidance

Static task-family or phase instructions and result criteria. Where applicable it defines routing output. It neither supplies the current task's inputs nor changes tools.

### Project Index

Penny's `AGENTS.md` navigation layer. Other harnesses may use `AGENTS.md` as a standing project brief, with their own discovery rules. In Penny, distinguish the root bootstrap from nested one-level indexes. A route tells the reader which owning document to open under what condition; the index is neither that document nor evidence of a completed read. See the [AGENTS.md standard](../documentation/agents-md-standard.md#purpose).

### Invocation Context

Current goal, constraints, exact input IDs or paths and task-specific parameters. Content below the system boundary may be task material but does not enlarge permissions. [Invocation context standard](../prompts/invocation-context-standards.md)

### Prompt template

Reusable Markdown that Pi expands into task text. In this context **`$ARGUMENTS`** is Penny's preferred spelling for all joined arguments; **`$@`** is a supported upstream equivalent. `$1` selects one argument. These are template substitutions, not claims about shell evaluation. [Template arguments](../prompts/prompt-templates.md#penny-convention)
