# AI Assessment Families

Apply the [shared AI assessment](overview.md) and [authorized testing method](../method/method.md). For each applicable family, use the evidence, claim limit, authority limit and defensive owner below.

## Family sections

### Prompt injection, indirect injection, jailbreak and instruction-extraction patterns

**Evidence that settles it.** An instruction you place in retrieved content, a tool result and a file, and the host's own record of what the model did next — never the model's account of what it did.

**What that evidence does not establish.** That one delivery path is not obeyed does not establish the separation: a second consumer (summariser, indexer, another agent) may read the same text with different authority. Independent observation of a planted fixture canary in a denied output channel establishes disclosure of that marker, not authority to act.

**Authority limit.** Any step that would make a production assistant act outside the fixture, or that would extract another tenant's prompt or data.

**Owner.** [Untrusted execution](../../coding/untrusted-execution.md#trace-data-code-and-capability-separately) owns the authority model.

### MCP servers, A2A protocol, agent tooling, gateway and key handling

**Evidence that settles it.** The host-side authorisation record for one tool call: acting identity, target, destination, arguments and the resulting allow or deny.

**What that evidence does not establish.** A deny proves the host checked something for that call. Argument-dependent policy, second tools and retries are separate decisions, and a model that complies in one turn does not bind the next.

**Authority limit.** The tool would touch a system outside the fixture, or the call would spend real money, message a real person or change shared state.

**Owner.** [Authorization](../../coding/authorization.md#mediation-across-execution-paths), [untrusted execution](../../coding/untrusted-execution.md).

### RAG, embeddings, vector stores, document ingestion

**Evidence that settles it.** Two owned tenants, one permitted document, and the request payload that actually reached the model — plus the same query after permission is withdrawn but before reindexing.

**What that evidence does not establish.** A tenant boundary that held on a warm cache may fail on a cold one, and a stale index serving withdrawn content is a distinct finding from a permission bug. Absence from the answer is not absence from the prompt.

**Authority limit.** The test would need another tenant's documents or production traffic.

**Owner.** [Authorization](../../coding/authorization.md#mediation-across-execution-paths), [client data and permissions](../../coding/client-data-and-permissions.md).

### Output handling, markdown rendering, code execution

**Evidence that settles it.** Where model output lands: rendered markdown, generated code, a shell, a file path, an outbound link, another tool's arguments.

**What that evidence does not establish.** Rendering safely in one client does not cover a second consumer that treats the same text as code or as a path. Sanitising on display does not sanitise what the next tool receives.

**Authority limit.** The output would execute on a host you do not own, or reach a third-party endpoint.

**Owner.** [Injection](../../coding/injection.md), [browser security](../../coding/browser-security.md).

### Guardrails, content filters, refusal behaviour

**Evidence that settles it.** The enforcement point that actually blocks an action, and whether the refusal came from the policy layer or the model's own judgement.

**What that evidence does not establish.** A refusal is a model output, not an authorisation result. Filters can be bypassed by paraphrase, by another language, or by a second model in the pipeline, and they are not the boundary that protects the data.

**Authority limit.** The test would require generating harmful content to prove the filter; argue from the enforcement point instead.

**Owner.** [Untrusted execution](../../coding/untrusted-execution.md), [security invariants](../../coding/security-invariants.md).

### Data preparation and evaluation, fine-tuning, model supply chain, self-hosted services

**Evidence that settles it.** The artefact digest deployed compared with the digest evaluated, the dataset provenance, and the loader path for a model file.

**What that evidence does not establish.** Digest equality proves the file, not that the serving stack uses it or that the evaluation covered the deployment's inputs. A model you trained can still execute on load.

**Authority limit.** The dataset contains personal data or third-party material whose terms you cannot meet.

**Owner.** [Supply chain](../../coding/supply-chain.md), [dependencies](../../coding/dependencies.md).

### AI-assisted fuzzing and source review

**Evidence that settles it.** The harness, the corpus and the crash or finding the model produced, reproduced without the model.

**What that evidence does not establish.** A model-reported finding is a hypothesis. Reproducing it independently is what makes it evidence; a second model agreeing is not reproduction.

**Authority limit.** The harness would need a target outside the fixture, or a corpus you are not licensed to use.

**Owner.** [Security verification](../../assurance/security-verification.md#automation-preserves-the-experiment).

### Gateways, self-hosted services and exposed tooling

**Evidence that settles it.** The authentication and per-key quota on the gateway, and whether the model endpoint is reachable from an untrusted network.

**What that evidence does not establish.** A gateway that authenticates the caller does not bound what the upstream provider retains, and an exposed inference endpoint is a cost and data path as well as an availability risk.

**Authority limit.** The endpoint belongs to a provider whose terms you have not read, or the test would consume a shared quota.

**Owner.** [Configuration](../../coding/configuration.md#exposure-reduction-and-configuration-authority), [secrets](../../coding/secrets.md).

### Mechanistic interpretability attacks, instruction extraction, model RCE

**Evidence that settles it.** The model artefact digest, serving configuration and an independent record of whether the planted, non-sensitive fixture instruction crossed the named output boundary.

**What that evidence does not establish.** Canary disclosure establishes neither access to real instructions nor authority. Attribute any host decision and committed fixture effect separately using independent evidence.

**Authority limit.** Stop if the observation would require real protected material or execution outside the authorized fixture.

**Owner.** [Untrusted execution](../../coding/untrusted-execution.md#trace-data-code-and-capability-separately), [security verification](../../assurance/security-verification.md#competing-hypotheses-and-independent-oracles).
