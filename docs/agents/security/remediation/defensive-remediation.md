# Defensive remediation and retest

## Applies when

Use this contract after evidence identifies a security weakness or when a proposed correction needs defensive review. [The review map](defensive-review-map.md) selects the control owner; this page defines the complete correction handoff. Domain owners add concrete language, framework, platform, application, and deployment decisions without repeating this contract.

## Nine required concerns

1. **Root control.** State the violated invariant, authoritative decision, root weakness, affected routes/versions, and why the current control failed. Fix the decision, not the observed string or tool signature.
2. **Prevent.** Select the secure design, maintained API/library, parser, authorization rule, type/representation, configuration, policy, or process that makes the invalid state unrepresentable or rejected at the authoritative boundary. Name application-specific placement and defaults.
3. **Contain.** Reduce the consequence if prevention fails: least privilege and minimum scope for accounts, tenants, processes, filesystem, network, egress, data, devices, queues, tools, and safety authority. Containment is not a substitute for the root fix.
4. **Detect.** Define security event classes, authoritative observers, correlation identifiers, expected valid/denied patterns, observer-health checks, alert ownership, and retention/redaction. Avoid logging secrets or treating edge rejection as proof of application enforcement.
5. **Respond.** Identify credentials, sessions, keys, certificates, grants, handles, tickets, jobs, queued work, callbacks, firmware slots, registrations, caches, indexes, derived artifacts, and durable state that may need revocation, reconciliation, invalidation, or recovery. A patch does not retire previously obtained authority.
6. **Compatibility.** Name legitimate clients, workflows, protocols, formats, states, accessibility needs, devices, platform/build versions, integrations, and safety qualifications that could change. Define migration, fallback, and failure behavior without reopening the weakness.
7. **Deploy.** Identify build/configuration provenance, rollout owner, environments, feature/configuration state, restart or migration needs, rollback conditions, and proof that the correction is active on every claimed route and worker. Source or CI success alone does not prove deployment.
8. **Verify.** Re-run the original discriminating case against the corrected route and independently inspect the protected outcome. Run the valid baseline and benign boundary cases, alternate representations/routes, and delayed/asynchronous effects selected by the root cause. Record actual evidence and unresolved variants.
9. **Residual risk.** Record unsupported versions, untested surfaces, remaining chains, temporary controls, accepted exceptions, owner, expiry, reassessment trigger, and closure authority. Unknown is not zero risk.

## Remediation proposal

A proposal must name:

- responsible component, layer, code/configuration owner, and deployment owner;
- language/framework/platform facility and secure configuration, with current primary references;
- exact invariant before and after the change;
- data/state migration and authority retirement needs;
- known incomplete fixes, such as deny-listing one input, UI-only checks, edge-only filtering, hiding routes, logging without prevention, or patching one representation while alternate parsers remain;
- violating, valid, benign, compatibility, and operational regression cases;
- measurable deployment and rollback evidence.

Prefer maintained secure facilities and centralized authoritative enforcement when they match the architecture. Do not prescribe a generic framework setting without confirming supported version, effective defaults, route attachment, intermediary behavior, and application policy.

## Retest and closure

The retest owner must receive the original conditions and evidence, corrected build/configuration identity, deployment evidence, synthetic fixture, expected protected state, cleanup requirements, and claim limit. A changed status code, blocked payload, absent alert, or scanner pass is insufficient when committed state or another sink decides the property.

Classify each retest with one exact canonical evidence-state token: `violation`, `exercised-no-violation`, `inconclusive`, `blocked/not-run`, `unknown-policy/reachability`, or `not-applicable` with its reason. Explanatory prose may follow the token but must not rename it. Closure requires the authorized closer to verify:

- the correction is active on the exercised and claimed routes;
- the original violation fails safely while valid behavior succeeds;
- independent state/effect evidence agrees;
- required revocation, reconciliation, cleanup, and compatibility checks completed;
- residual risk and exclusions have an authorized disposition.

Reopen when a regression, alternate route/representation, expired exception, upstream semantic change, deployment drift, or contradictory evidence invalidates closure.

## Verification

- All nine concerns are either application-specific or linked to an explicit owner and evidence.
- Prevention and containment are distinct; detection and response identify real observers and state.
- Deployment, retest, and closure are separate decisions with named authorities.
- The correction does not overclaim unsupported versions, routes, fixtures, or environments.
