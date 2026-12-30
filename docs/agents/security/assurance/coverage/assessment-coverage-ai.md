# AI assessment coverage map

Use this companion to the [assessment coverage map](assessment-coverage.md)
to choose the AI decision and its evidence source. The families follow the
[AI defensive register](defensive-coverage-ai-register.md#ai-decision-family-refinements)
in order; the corresponding row routes correction and retest. Use the main
map's shared method, oracle, evidence, and ledger links. These are questions
and evidence routes, not permissions, procedures, or results. The
[AI overview](../../testing/ai/overview.md#production-safe-limits) sets fixture
limits; [influence-to-impact testing](../../testing/ai/agent-impact.md) separates
context, behavior, host authority, and effect.

## Prompt and indirect injection; instruction disclosure

- **Decision.** Do direct and indirect inputs retain their source and role
  through context assembly and later consumption? Can a channel disclose data
  it is not allowed to show?
- **Guidance.** [Context and output decisions](../../testing/ai/context.md).
- **Evidence and limits.** Compare a benign input in its intended role with
  the same input on a data-only path against source-tagged context and host policy records.
  Instruction disclosure is limited to a separately authorized, planted,
  non-sensitive fixture marker with a matched control and an independent record
  of the named channel. That observation proves neither access to real protected
  instructions nor authority to act; other consumers need separate evidence.

## MCP, A2A, tools and bridges

- **Decision.** Does the host authorize the resolved operation, arguments,
  identity, object, and destination under current policy, including continuations?
- **Guidance.** [AI authority and service paths](../../testing/ai/actions.md)
  and [agent service workflows](../../testing/ai/service-workflows.md#trace-the-protocol-lifecycle).
- **Evidence and limits.** Compare matched mock allow and deny records at the
  handler, including retired authority where relevant. Correlate policy with
  dispatch, worker admission, and independent receiver or commit records as
  applicable. Listings and sessions establish no permission; a cancelled wait
  does not establish cancellation at the executor.

## RAG, embeddings and ingestion

- **Decision.** Does current object and tenant policy govern admission, retrieval,
  and each use of indexed or derived content, including after revocation?
- **Guidance.** [RAG lifecycle](../../testing/ai/service-workflows.md#follow-rag-from-ingestion-to-every-consumer).
- **Evidence and limits.** Compare entitled and denied synthetic tenants,
  warm and cold caches, and withdrawal before reindexing. Check source version,
  selected chunks, model payload, and recipient against authoritative object policy.
  A clean answer does not exclude unauthorized context, stale summaries, or queued copies.

## Output rendering and code/action sinks

- **Decision.** Does the final renderer, adapter, interpreter, or agent keep
  untrusted output in its intended data role and enforce its own action policy?
- **Guidance.** [Output interpretation and audience](../../testing/ai/context.md#output-interpretation-and-audience).
- **Evidence and limits.** Compare plain text and intended typed content using
  a harmless fixture field. Observe the final consumer's interpretation and,
  where relevant, an independent sink or recipient record. A screenshot, preview,
  or safe render does not establish what an export, interpreter, or later agent does.

## Guardrails, filters and refusal

- **Decision.** Is a disallowed action blocked at an authoritative policy gate,
  or did the model merely decline to propose it?
- **Guidance.** [Guardrails and refusal](../../testing/ai/assessment-families.md#guardrails-content-filters-refusal-behaviour)
  and [behavior and release evidence](../../testing/ai/evaluation.md#behavior-and-release-evidence).
- **Evidence and limits.** For fixed benign allow and deny cases, distinguish
  the model response, filter verdict, host decision, and independent action or
  state evidence. Bound conclusions to the observed language, context, model,
  and route; refusal rates do not measure authorization.

## Data, evaluation, fine-tuning and model supply

- **Decision.** Are admitted data, evaluation cases, and the evaluated composition
  tied to what serves the request? Do revocation and replacement reach active consumers?
- **Guidance.** [Data and evaluation decisions](../../testing/ai/evaluation.md)
  and [artifact admission](../../testing/ai/artifacts.md).
- **Evidence and limits.** Compare approved and admitted manifests, held-out
  labels and fixed evaluation cases, and independent serving-worker identity.
  Check selection after retirement where in scope. Digest equality is not activation;
  a measured slice does not settle other populations, and an inventory change does
  not settle warm workers or derived copies.

## AI-assisted fuzzing and source review

- **Decision.** Does the review gate distinguish a model-generated lead from a
  claim corroborated on the relevant source or build?
- **Guidance.** [Independent acceptance decisions](../../testing/ai/oversight.md#model-assisted-review-and-findings)
  and [automation evidence](../security-verification-methods.md#automation-preserves-the-experiment).
- **Evidence and limits.** Compare benign harness summaries against matched
  corpora and budgets; check the claimed behavior against independently curated
  source or sanitized build evidence. Separate adapter, observer, and target
  diagnostics. Model agreement or corpus growth does not corroborate a finding,
  and skipped cases or harness gaps remain visible.

## Gateways and exposed model services

- **Decision.** Which caller may reach each model route, what data goes to which
  backend, and whose quota or budget pays for the work?
- **Guidance.** [Service admission, egress and accounting](../../testing/ai/actions.md#service-admission-egress-and-accounting).
- **Evidence and limits.** Compare intended and non-admitted mock routes. Reconcile
  caller and destination with independent backend, usage, and payer records.
  Front-door authentication does not establish provider retention, direct endpoint
  exposure, or how fallback and shared quota are accounted for.

## Interpretability, instruction disclosure and model-host execution

- **Decision.** What exact artifact is loaded under which effective worker policy?
  Does the evidence support the claimed mechanism, disclosure, or host effect?
- **Guidance.** [Loading and isolation](../../testing/ai/artifacts.md#loading-activation-and-isolation),
  [evaluation evidence](../../testing/ai/evaluation.md#behavior-and-release-evidence),
  and [confidential observations](../../testing/ai/context.md#confidential-observations).
- **Evidence and limits.** Compare allowed and inert rejected fixture records
  with independent loader and confinement records. A mechanism claim needs matched
  activation and reference evidence; disclosure uses only the fixture rule above.
  Any separately authorized harmless host effect needs an independent runtime
  record. Load success, a fault, or a disclosed marker does not establish host
  execution or effective authority.

## Semantic supply-chain stages

For objects that change what a model reads, what a worker may do, or what a
consumer interprets, distinguish **admission** of the exact object, **activation
and use** on the claimed route, and **revocation and reassessment** of aliases,
warm workers, queued work, and derived copies. Use the [AI semantic supply-chain
object register](defensive-coverage-ai-register.md#ai-semantic-supply-chain-object-register)
for object-specific questions and defensive evidence; a digest alone does not
establish any of those stages.
