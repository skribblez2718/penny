# Threat Modeling

## Applies when

Adding or changing assets, identities, sensitive data, privileged actions, trust boundaries, external systems, or attacker-accessible capabilities.

## Security properties

- Assets, actors, entry points, trust boundaries, and abuse cases are explicit.
- Controls are selected for credible attacker actions and failure paths, not a generic checklist.

## Requirements

- State the assets and authority boundaries that change, including any public route, data flow, egress, file, compute, or privileged operation.
- Identify likely misuse, abuse, failure, and recovery paths; choose mitigations and evidence proportionate to impact.
- Distinguish required properties from proposed mechanisms under
  [proportionality](../../architecture/project-standards.md#proportionality-outcomes-before-mechanisms).
  Explain which credible threat/failure warrants a material added control and why a simpler
  alternative is insufficient; inherited model choices are not threat evidence.
- Refresh the model when scope or integration assumptions change.

## Model operation authority, not just pages

Map sensitive operations to every entry point that can invoke them: browser and mobile clients, APIs, administrative interfaces, jobs, callbacks, and provider management interfaces where present. Record the actor, verified identity/session binding, object/field/tenant, permitted action and state, authoritative component, and backend identity used to execute it. A public profile read, a private message read, and message approval are different authority decisions even when they share a page or datastore. A management action over a server or customer infrastructure has a different impact from a read of one document.

Establish the policy or business rule independently of the response being investigated. A changed status code or field does not decide whether access is permitted. An apparent access failure can originate in identity proof, session association, or the operation's policy decision; compare those boundaries separately using authorized identities and known object ownership. [Authentication](../coding/authentication.md), [sessions](../coding/session-security.md), and [authorization](../coding/authorization.md) own their enforcement controls.

Do not infer protection from labels such as internal, mobile, cloud, or framework-managed. For an exceptional route or integration, establish which middleware and policy path actually applies. Differences in appearance or naming can suggest a separate implementation, but neither visual inconsistency nor a consistent interface proves control coverage. Permitted HTTP traffic establishes connectivity, not safe delegation to a database, operating system, or external service.

### Find the writers behind the guard

For each fact that permits an effect, trace who can set it **without calling the guard**. Suppose publication requires independent approval: if the importer can set the stored approval field directly, a check on the review endpoint cannot protect publication. Let the importer write drafts, reserve the approval transition for its policy owner, and make publication consume that owner's decision for the specific revision. Separate write permissions or an enforced interface may suffice; drawing two modules on a diagram does not.

Distinguish prerequisites that must all hold from alternative paths to the same effect. In the example, protecting the review endpoint and the approval record addresses one path; a bulk publisher that skips approval is an alternative. Do not credit a control on one branch to another, or count two checks as independent when both trust the same writable fact. Compare effective grants and a legitimate approved publication with an unapproved draft on each relevant path. Record unverified routes as gaps, not as blocked.

## Follow data through later consumers

For a material flow, identify the producer and its authority, input representation, transformations, persistence, later consumers, sensitive sink, and observable result. Include consumed path/query/body fields, cookies and headers, as well as non-browser ingestion such as mail, imports, server-side retrieval, or integration messages when applicable. Browser traffic alone cannot reveal every producer or hidden consumer. A shared datastore proves neither common validation nor a reachable unsafe sink.

Stored or previously validated input does not gain authority merely by being read back. For example, an imported label may be safely stored and later become part of a query or template. Determine whether the later component treats it as a value or as structure; a safe initial write says nothing about that later boundary. Route construction rules to [injection prevention](../coding/injection.md), representation and business constraints to [input validation](../coding/input-validation.md), and browser rendering to [XSS](../coding/xss.md). The model records the flow and failure preconditions, not a second control checklist.

Separate parsing from resource acquisition. An XML parse, external entity resolution, XInclude processing, schema/stylesheet dependency loading, internal expansion, and decompression may occur in different phases with different capabilities. Identify which are actually reachable and which component/version/configuration governs each; a documented parser default is not proof about a wrapper or later phase. [SSRF and egress](../coding/ssrf-egress.md), [file handling](../coding/file-handling.md), and [resource limits](../coding/resource-limits.md) own the corresponding confinement rules.

Keep plausible mechanisms distinct. A statistics selector might request an unauthorized aggregate or select a filesystem resource; punctuation in its value proves neither. Compare the documented selection semantics, actual consumer and permitted scope before choosing the relevant owner. Likewise, uploaded or moderated content raises separate questions about storage, later rendering, approval authority and private-data access. A capability is a reason to investigate a boundary, not a finding or an estimate of prevalence.

Model output recipients and business abuse as well as parser inputs. Identity/recovery messages, public profiles, errors, redirects and outbound links can expose account existence, tokens or other sensitive data depending on policy and actual transport, referrer and logging behavior. Establish the intended audience and the actual disclosure path; do not assume a historical browser default. For repeatable login, recovery, messaging or value-bearing operations, distinguish permitted use from enumeration, replay or cost amplification. A valid message or successful challenge does not establish authority or benign intent. [Session security](../coding/session-security.md), [browser security](../coding/browser-security.md), [anti-automation](../coding/anti-automation.md), and [secure error handling](../coding/error-handling.md) own these specialized controls.

## Make state and dependency assumptions testable

Write down load-bearing implications: for example, “this request arrived, therefore verification completed,” or “this component wrote the status, therefore another component may trust it.” Name who can write the state, what establishes the prerequisite, which other functions consume it, and the side effects of changing it. Dependent code is part of this analysis, not only browser clients. Document assumptions where they affect the contract; this does not require comments on every component or an exhaustive caller catalog.

Specify the business property and allowed transitions before treating unusual behavior as a defect. Consider omitted, repeated, reordered and concurrent actions where they can violate that property. Individually valid fields or successful component checks do not prove that their combination is valid. Two authorized requests can still violate a shared limit if their checks and effects are not coordinated. State the required atomicity and consistency boundary rather than assuming that “uses a transaction” establishes it. [Input validation](../coding/input-validation.md), [authorization](../coding/authorization.md), and [API security](../coding/api-security.md) own the applicable rules.

For an external effect, distinguish requested, admitted, completed, failed and unknown outcomes as the integration requires. An idempotency key has a caller/operation scope, parameter contract and retention/retry window; it does not mean globally exactly once. A timeout after a payment request is consistent with either no effect or a completed effect whose reply was lost. In an authorized controlled check, compare durable local state with the provider's operation record, rather than resubmitting to discover which occurred. Model reconciliation and recovery; a local transaction cannot alone establish atomicity with a remote effect. [Secure error handling](../coding/error-handling.md) owns partial-failure behavior.

## Model deployment boundaries and propagation

Distinguish logical decomposition from effective isolation. Record identities, process/file/database permissions, permitted network connections, shared components, and management capabilities that matter to the change. Hostnames, separate tiers, host counts, shared IP addresses, branding, containers or provider labels do not by themselves establish shared authority or containment. Include both a deliberately malicious tenant and a benign tenant with a vulnerable application when shared execution or resources make those actors relevant.

For a credible failure chain, make each edge conditional: an initial defect yields a particular capability; that capability reaches a shared resource or trusted service; the receiving identity and permissions permit an action affecting another tier or tenant. Evidence of the initial defect does not establish lateral impact. Conversely, nominal separation is not enough if shared files, database privileges, management APIs or inherited service trust bypass it. Link each material edge to the relevant [authorization](../coding/authorization.md), [untrusted-execution](../coding/untrusted-execution.md), or [egress](../coding/ssrf-egress.md) owner instead of prescribing a universal deployment profile.

Separate customer and provider responsibilities for core code, customization, content, data and operations. Record which party can inspect, change, disable and recover each relevant boundary. Provider opacity is a verification gap, not proof of insecurity or a reason to assume assessment is impossible. A contractual assignment does not demonstrate that a control exists.

Follow the effective ingress-to-application route when it matters: host/authority selection, trusted forwarding, path normalization or rewriting, cache behavior and administrative/debug exposure. Product documentation can explain a possible behavior, but source defaults or a banner do not establish deployed settings. Disclosure may enable a later failure chain; it does not prove that later compromise occurred, and suppressing an error does not remove its underlying cause. [Configuration security](../coding/configuration.md) and [deployment conventions](../../coding/deployment-conventions.md) own concrete deployment requirements.

## Keep model evidence and coverage claims scoped

Distinguish observed behavior, inspected implementation/configuration, intended design, historical references and unresolved inference. Record discovery provenance and relevant identity, session, workflow, client, representation and deployment context. Ordinary navigation, completed workflows, authenticated views and interface descriptions can reveal different surfaces. An archived link or third-party mention is only a candidate; establish application association and current applicability within scope. Matching personal names is not deployment evidence. Public visibility does not authorize collecting sensitive data, invoking discovered functions, or expanding targets. Crawling can log out users or trigger mutations; agree safe observation boundaries before automation.

Treat component fingerprints and inferred backend operations as hypotheses until supported. A static-looking directory can still expose operational information or component dependencies; its appearance is not a safety verdict. Conversely, a named component is not proof that a historical defect applies. Use actual component identity, version, reachability and effective configuration where they affect the conclusion.

Choose comparisons that distinguish a violated property from ordinary variation. Hold relevant identity/session, state, input encoding, cache and proxy routing conditions stable or account for their differences; consult authoritative state as well as response content when needed. Similar catalog URLs justify a sampling hypothesis only when their processing and enforcement equivalence is evidenced and exceptions are identified. Page-template coverage cannot establish checkout-state integrity, and an apparently public profile does not establish permission to see private fields.

Prioritize by credible impact and missing knowledge, not a fixed attack sequence or URL count. New identity access may enable an authorized policy comparison; permitted source inspection may settle a dataflow question; a parser observation may motivate a related hypothesis. Each remains a separate evidence claim, not permission to advance into a new action. Unvisited paths are coverage gaps. Negative results cover only exercised identities, states, routes, representations and observation channels; tool agreement or a clean scan is not independent proof of application policy. [Security verification](../assurance/security-verification.md) owns evidence selection and stage-specific claims.

Refresh the model and affected evidence when capabilities, integrations, ownership, state writers, identities, configuration or reachability change. Compare before/after boundaries rather than relying on technology names or feature counts. Keep unsupported assumptions explicit and assign the evidence needed to resolve them.

## Failure modes

- Treating a feature name as a threat model.
- Copying a deployment or profile from another application into generic guidance.

## Verification

- Review the model with implementers or reviewers and link each material threat to a control and test/inspection.
- Verify that newly exposed capabilities were included in route, dependency, and operational inventories.

## Related guidance

- [Security invariants](../coding/security-invariants.md) define non-negotiable outcomes.
- [Security verification](../assurance/security-verification.md) selects evidence.

## Investigative references

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), provides historical framing for mapping, assumptions and compromise propagation, not current platform defaults, prevalence or tool capabilities.
- [OWASP Threat Modeling Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html) supports system-specific dataflow, shared-responsibility and threat-response modeling without mandating one technique.
- [OWASP Business Logic Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html) supports business invariants, state/concurrency reasoning and scoped external-effect recovery.
- [OWASP XML External Entity Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html), [Django 5.2 deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/), and [nginx proxy documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass) illustrate component-specific parser and routing/configuration contracts, not universal defaults or evidence about a deployment. Recheck the actual component and version before relying on concrete behavior.
