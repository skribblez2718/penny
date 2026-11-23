# Agent Tool Authority

An agent's `tools:` line is its exact model-visible tool list in a direct invocation.
A registered workflow phase can use a smaller list, but not a larger one. Check the
agent file under `.pi/agents/` if you need the current list instead of a category summary.

The catalog checks require exact artifact and documentation reads, exclude unsafe browser
execution, and limit browser interaction and evaluation to the experiment role. Browser
clicks can still change remote state, and `bash` is not a sandbox. A tool list limits the
interfaces the model can call; it does not change the process's permissions.

For validation and deployment details, see [Catalog Tool Authority](../../agents/agents/tool-profiles.md).
