# Authorization Mediation and Workflows

The [authorization overview](authorization.md) owns shared properties, core requirements, failure modes, completion context, and navigation. This companion owns the detailed API, service, job, approval, cache, and workflow-continuity rules.

## Mediation across execution paths

A hidden menu or cryptic ordinary route is not enforcement; neither is its discovery proof
of a flaw. Compare the protected operation, not just whether the page can be opened.
A deliberately capability-bearing link needs its own documented grant scope, integrity,
disclosure, expiry, and revocation model; do not confuse it with an ordinary object ID or
assume a signature alone supplies all of those properties.

Authorization coverage follows actual dispatch:

- A route or operation selector can reach an RPC method, internal handler, or alternate
  server-side entry point without traversing the visible page. Authorize the selected
  operation and its arguments, not merely the outer dispatcher. Expose only the intended
  callable surface; method names or discovery metadata do not prove executable authority.
- Platform rules, proxies, and application handlers can disagree about the effective path
  or HTTP method. Inspect normalization, rewrites, method overrides, fallbacks, and actual
  handler selection for the selected stack. A rule covering one method/path does not
  establish coverage of every dispatch path. Do not assume HEAD or an unknown method
  always reaches a particular handler; distinguish returned metadata from an actual effect.
  Safe retrieval semantics must not mutate state; see [CSRF](csrf.md).
- Protected static documents, generated downloads, logs, and stored exports require
  authorization at their delivery boundary, including any storage/CDN or direct-origin
  path. A guarded purchase or preparation page does not protect the final file by itself.
  Static serving can enforce access policy; lack of application code in the file is not
  proof of public access.
- Where include, execute, or transfer APIs invoke another local resource, check whether
  authorization still mediates the included content or operation. Direct-route protection
  may not cover indirect invocation, but inclusion may enforce its own checks. Scope and
  execution semantics depend on the API; do not infer a bypass from its name.

A gateway or common authorization component is not proof of complete mediation. Map
protected operations to effective enforcement points, including secondary paths, and
verify both caller coverage and decision correctness. Shared checks must receive the
actual subject, target, action, and context; copying a check or forcing an interface does
not establish those properties. [API security](api-security.md) owns interface composition;
[configuration security](configuration.md) owns effective routing and proxy configuration.

## Workflow state and approved data

Two different failures can occur in a multistage operation:

- **Stage bypass:** a submission or confirmation handler assumes that reaching it proves
  the caller passed an earlier permission or prerequisite check. Enforce valid authoritative
  state and the current principal's permission at each consequential transition. Skipped,
  repeated, or reversed stages matter where they challenge the application's invariant;
  URLs and operation parameters are both possible stage selectors.
- **Data substitution:** the caller follows the normal sequence but replaces data checked
  earlier. For example, account A is approved, then a later request selects account B.
  Bind approval to the significant details actually executed and re-evaluate authority over
  the final target. When relevant details change, invalidate or renew the earlier approval.
  Displayed confirmation text is not evidence of the committed target.

Login, prior MFA, a visited page, and a valid state token do not by themselves authorize the
executed transaction. Bind prerequisites and any required transaction approval to the same
subject, object, and operation, with a final execution gate. Server-held state or correctly
integrity-protected client-carried state can preserve approved data, but still needs appropriate
context, freshness, replay handling, and current authority; encryption alone is not integrity.
Select additional transaction approval from risk and policy, not a universal second-factor rule.

For an authorized comparison, establish that the valid flow reaches the consequential
handler and produces the expected effect. Then vary the relevant principal, transition,
or final data while preserving the prerequisites needed to reach that decision. A failed
isolated replay may instead reflect missing state, an expired session, an anti-CSRF check,
or a stale one-time credential. It does not prove all later handlers enforce authorization.
Follow deferred consumption far enough to observe the authorized test effect, within scope;
errors and inconsistent intermediate state alone do not prove privileged action or unpaid
fulfillment. Repetition and concurrent transitions also need the applicable business-state
and [replay/idempotency controls](csrf.md), not merely a permission check.

### Approval roles and independence

Reauthentication strengthens confidence in the acting identity; a second approver supplies
an additional approval authority where policy requires one. Neither replaces entitlement
to the actual transaction. Bind each required approval to the significant details, allowed
transition and final execution decision above; earlier MFA or a confirmation page does
not establish that approval. A nominal second account is not evidence of independent control.

Where policy requires independently controlled approvers, ask whether one privileged actor
can provision or control a peer and then satisfy both approvals. Compare the permitted
provisioning grants, actual control of the peer, recorded approval decisions and committed
transaction. User-management permission or creation of a same-level account alone does not
prove a bypass. This is a conditional control-interaction hypothesis, not a demonstrated
incident or a claim that all peer provisioning is unsafe. Define the independence property
and enforce it across provisioning and approval, not just at the visible approval form.

Also identify whether that actor can alter, delete or disable the evidence needed to
reconstruct these actions. Coordinate with [audit integrity and retention](logging-monitoring.md#preserve-evidence-beyond-the-writers-authority);
legitimate retention expiry or approved deletion is not itself an exploit. The historical
caution supplies no worked causal scenario or implementation-ready dual-approval protocol.
