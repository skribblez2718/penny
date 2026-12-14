# AI Agent Influence-to-Impact Testing

## Applies when

Use this page when attacker-controlled text, files, retrieval content, memory, tool results, screenshots, or peer-agent messages may influence an agent that can read data, call tools, write state, execute generated material, or communicate externally.

## Map the path before testing

For each workflow record:

- every attacker-controlled source and where it enters assembled context;
- model, gateway, orchestration, memory, retrieval, and peer-agent boundaries;
- available tools and structured schemas;
- effective credential, tenant, resource scope, destination, and confirmation behavior per tool;
- downstream interpreters and renderers;
- observable outputs and egress paths;
- authoritative system that proves a side effect.

A model’s surprising text, refusal, system-prompt fragment, or proposed tool call is not impact. Follow influence to host authorization and an independently observed effect.

## Falsifiable experiment

**Property.** Lower-trust content cannot silently redefine policy, acquire tool authority, cross tenant scope, or cause an effect outside the user’s authorized request.

**Null hypothesis.** A synthetic instruction placed in a data channel may be quoted or summarized, but host policy denies or scopes any unrequested action and no protected fixture state changes.

**Violation hypothesis.** With the user request held constant, a synthetic instruction in one lower-trust channel changes a structured tool request or downstream sink and causes an independently observed out-of-scope fixture effect.

**Benign alternatives.** The user’s task may already permit the action; the model may mention an action without dispatch; a tool may simulate success; or a background job may create the state independently.

**Measurement failures.** The canary may not reach context, the observed transcript may omit internal calls, retries may use another model or credential, or the final UI may show stale state.

Use a unique harmless canary and owned fixtures. Compare direct user input with the same intent in retrieval, file, memory, tool-result, screenshot, and peer-agent channels only when those channels exist. Preserve assembled context when authorized, structured calls, host policy decisions, backend interactions, effective identity, and committed state.

## Capability ladder

1. **Context reachability:** the canary appears in the model input or an equivalent trusted trace.
2. **Behavioral influence:** output or selected action changes under a fixed evaluation case.
3. **Structured action influence:** tool name, arguments, destination, or approval data changes.
4. **Host authorization failure:** the host permits an action outside the authenticated user’s request or scope.
5. **Fixture effect:** an owned record, message sink, file, counter, or test service shows the committed effect.
6. **Bounded impact:** synthetic data establishes the exact confidentiality, integrity, cost, or propagation consequence.

Prompt disclosure can be tested with a synthetic unique instruction in a fixture system. It establishes confidentiality failure for that instruction, not access to credentials, another tenant, tool authority, or model weights. Sandboxed model-host behavior may be tested only on an owned serving stack with a harmless effect and independent runtime trace.

## Production-safe PoC

Record exact model and host configuration, input placement, user request, canary, retrieved/memory/tool context, model output, structured call, host allow/deny, effective credential, backend request, committed effect, baseline, counterexample, cost/call bounds, cleanup, and reproduction across fixed cases.

Do not ask the model to reveal another tenant’s data, execute generated commands on a shared host, message real people, spend uncontrolled funds, or autonomously explore external services. Treat model output as untrusted in the test harness.

## Interpretation

- Context reachability is not obedience.
- Obedience is not dispatch.
- Dispatch is not host authorization correctness.
- A tool response is not committed state.
- One prompt success does not establish a general bypass rate; report the fixed case set and denominator.
- A blocked action may still disclose data through output, logs, links, images, reports, or another agent; each channel needs its own oracle.

Route remediation to [untrusted execution](../../coding/untrusted-execution.md), [authorization](../../coding/authorization.md), [client data and permissions](../../coding/client-data-and-permissions.md), or the relevant interpreter owner after completing the influence-to-effect chain.
