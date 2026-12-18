# Authorization

## Applies when

Designing, building, or reviewing an application's permission model: who may perform an action or access an object, field, relationship, tenant, or administrative capability. This applies before implementation as well as in code review.

- [Security invariants](security-invariants.md): MUST READ FOR permission model reviews — apply the shared authority and evidence requirements alongside this guide.
- [Authentication](authentication.md): CONSULT WHEN the boundary between identity proof and permission is unclear — distinguish establishing the subject from authorizing its action.

## Security properties

- Every protected decision uses subject, action, object, and contextual authorization at the authoritative execution boundary. In client/server systems this is server-side, never delegated to client claims.
- Object and property access is denied by default and cannot be granted by client-supplied identity or ownership claims.

## Requirements

- Authorize every route and secondary access path, including search, export, history, nested relationships, bulk operations, and background work.
- Use allowlisted writable fields and re-check authority at the system that executes the action.
- Choose error behavior that does not unnecessarily disclose protected object existence.
- Specify permitted subject–action–resource combinations, including intentionally public access, tenant scope, relationships, field visibility, transaction limits, and relevant workflow state. A role name alone is not a complete policy.
- Derive the effective subject and privileges from verified identity/state and authoritative policy. Apply the same entitlement meaning across handlers and tiers; a shared policy mechanism helps only when every protected execution path actually invokes it with sufficient context.

## Failure modes

- Equating authentication with authorization.
- Checking only a route while leaving object, relationship, or property access unchecked.
- Trusting client-provided roles, tenant IDs, ownership IDs, or UI visibility.

## Policy and target selection

Detailed policy-model, object-selection, and field-disclosure requirements: [Authorization Policy and Targets](authorization-policy-and-targets.md#policy-and-target-selection).

### Fields and derived disclosures

Field-level and derived-disclosure requirements: [Fields and derived disclosures](authorization-policy-and-targets.md#fields-and-derived-disclosures).

## Mediation across execution paths

Complete-mediation requirements across effective dispatch and delivery paths: [Authorization Mediation and Workflows](authorization-mediation-and-workflows.md#mediation-across-execution-paths).

## Workflow state and approved data

Stage, substitution, approval-binding, and final-gate requirements: [Workflow state and approved data](authorization-mediation-and-workflows.md#workflow-state-and-approved-data).

### Approval roles and independence

Independent-approval requirements: [Approval roles and independence](authorization-mediation-and-workflows.md#approval-roles-and-independence).

## Untrusted assertions and identity continuity

Assertion, request-shape, provenance, and identity-continuity requirements: [Authorization Delegation and Tiers](authorization-delegation-and-tiers.md#untrusted-assertions-and-identity-continuity).

## Delegation, administration, and tier boundaries

Delegation, administration, and cross-tier requirements: [Authorization Delegation and Tiers](authorization-delegation-and-tiers.md#delegation-administration-and-tier-boundaries).

### Keep delegated identity within one request

Request-scoped delegated-identity requirements: [Keep delegated identity within one request](authorization-delegation-and-tiers.md#keep-delegated-identity-within-one-request).

### Cross-service administrative authority

Cross-service administrative requirements: [Cross-service administrative authority](authorization-delegation-and-tiers.md#cross-service-administrative-authority).

### Administrative consumers and downstream tiers

Administrative-consumer, downstream-identity, and least-privilege requirements: [Administrative consumers and downstream tiers](authorization-delegation-and-tiers.md#administrative-consumers-and-downstream-tiers).

## Verification

- Exercise owner, non-owner, anonymous, privileged, and malformed/nonexistent object cases for each protected operation.
- Test mass-assignment and alternate-route access paths.

Choose comparisons from the actual policy and failure hypothesis; these are coverage
requirements and conditional discriminants, not a universal test sequence. Use authorized
synthetic subjects and resources with independently known ownership, sharing, tenant,
allowed fields, and workflow prerequisites. Include same-role peers, cross-tenant cases,
and delegated/service subjects where applicable. Lack of a second account, privileged
fixture, valid forbidden object ID, or route inventory is a coverage gap, not a successful test.

Calibrate positive and forbidden cases against the same operation and known effects.
Separate dispatch, identity establishment, permission decision, disclosure, and persisted
or downstream mutation. A success response may be a shared shell or login redirect;
page length, menu options, and titles are leads, not role or authority proof. Identical
responses can be harmless public content or an unauthorized disclosure. Different responses
can still contain the same protected data or effect.

For negative results, record the exercised identity, credential channels/state (never credential
values), route/method, object, fields, workflow state, and observation channel. A parser rejection, nonexistent object,
wrong method, expired token, missing prerequisite, or blocked origin may prevent the
permission check from being reached. Confirm current effective identity after role changes;
policy, token, and downstream-grant freshness can differ. Removing cookies is not proof
of anonymity if another credential channel or cached response remains.

Account for proxy, encoding/normalization, cache, and state differences before attributing
an outcome to authorization. Timing can leak shared activity even without document disclosure,
but latency alone does not establish another user's recent access: object size, routing,
backend load, lazy loading, and cache placement compete. The observer's own request can
warm the cache. Use independently known recency/cache state in a controlled comparison;
do not treat a faster repeat as independent evidence of another subject's activity.

Unauthorized cross-account control of a credential or equivalent account-control capability can lead to higher authority if the affected account is more privileged, but only when the subsequent identity is actually established and those privileges take effect. Separate the forbidden disclosure or change from that later authority transition: a changed credential, account label, or menu is not proof of effective administrative capability. Assess such consequences only with explicitly authorized synthetic privileged fixtures, not credential harvesting or account-login loops.

Scope an impact finding to the permission rule, actor/effective subject, affected object or
field, observed forbidden disclosure or change, and resulting capability. A small sample
cannot establish access to every account; account numbering does not establish privilege,
and a horizontal flaw does not automatically imply full takeover. Record untested paths and
state/identity confounders explicitly. Automated replay or a clean scan cannot establish
unseen policy coverage; [security verification](security-verification.md) owns broader evidence
and completion limits.

## Related guidance

- [API security](api-security.md) owns interface composition; [session security](session-security.md) owns state lifecycle.
- [CSRF](csrf.md) owns browser-origin and replay controls; [input validation](input-validation.md) owns representation checks, not entitlement.

## References

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011): historical investigative framing, not current platform defaults or prevalence.
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): least privilege, default-deny, per-request checks, contextual models, and static resources.
- [OWASP API3:2023](https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/): property read/write boundaries.
- [OWASP Transaction Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html): significant-detail binding, state transitions, and final execution checks; apply within the transaction's actual risk and policy.
- [RFC 8725, sections 3.8–3.12](https://www.rfc-editor.org/rfc/rfc8725.html#section-3.8): JWT-specific issuer/subject, audience and cross-purpose validation; not a universal token format or complete authorization protocol.
- [NIST CSRC separation-of-duty glossary](https://csrc.nist.gov/glossary/term/separation_of_duty): source-scoped separation of privileges and the two-person rule; deployment-specific independence still needs evidence.
- [NIST CSRC DAC glossary](https://csrc.nist.gov/glossary/term/discretionary_access_control): source-scoped definitions, distinct from unmatched-request defaults.
- MySQL 8.4 reference manual: [privilege scopes and file authority](https://dev.mysql.com/doc/refman/8.4/en/privileges-provided.html) and [loadable-function registration](https://dev.mysql.com/doc/refman/8.4/en/create-function-loadable.html). These are product-specific examples of separate grants, not universal database behavior.
