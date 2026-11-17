# Anti-Automation and Abuse Resistance

## Applies when

An action is susceptible to brute force, enumeration, scraping, spam, replay, distributed abuse, or cost amplification.

## Security properties

- Sensitive and costly business flows resist repeated and distributed abuse without treating all automation as malicious.
- Controls retain useful account, source, and global visibility for escalation.
- Friction, identity proof, authorization, defect remediation, and legitimate-user availability remain separate claims.

## Requirements

- Model abuse by operation and cost. Combine identity/account, source/device/session, route, concurrency, and global controls rather than relying on IP alone.
- Use generic responses, progressive delay, quotas, anomaly signals, challenges, and human review/escalation where proportionate.
- Make controls abuse-aware but accessible; do not assume CAPTCHA or a client fingerprint proves intent.

## Accounting scope and freshness

Define the harmful outcome: credential verification at scale, existence disclosure, accepted spam, extraction, reservation hoarding, replayed benefits, or downstream expense. A technically authorized action can still be abusive in aggregate. Count relevant attempted and accepted operations, not just HTTP envelopes, successful logins, or visible puzzles. Cover login, recovery, signup, credential changes, exports, and other sensitive flows through their actual entry points. [API security](api-security.md) owns equivalent-interface coverage and [resource limits](resource-limits.md) owns technical admission and cost accounting.

Account-targeted guessing, distributed attempts against one account, and a few guesses across many accounts stress different controls. Per-account suspension alone does not address population-wide spraying; IP-only limits can miss distributed activity and block unrelated users behind a shared address. Session/device/source signals can help correlate activity but do not prove a durable identity. Derive thresholds and recovery behavior from actual policy and applicable authenticator requirements under [authentication](authentication.md), not historical examples or a standards ceiling treated as a recommended default.

Keep authoritative failure history independent of a client's ability to reset it. For a client-carried counter, separately examine tamper resistance, rollback of an older valid value, omission, expiry, session replacement, and association across accounts. Encryption does not establish integrity or freshness; even authenticated encryption does not by itself prevent replay. In a controlled fixture, compare reset/rollback cases with independently known server history. Either a resettable counter or independent server accounting could explain acceptance; an encrypted cookie alone establishes neither a bypass nor resistance. [Cryptography](cryptography.md) owns construction choices, and [session security](session-security.md) owns authenticated-state lifecycle.

## Aggregation policy and evidence

Distinguish unauthorized object access, excessive returned fields and harmful aggregation
of intentionally public or otherwise permitted records. Authentication alone does not
authorize another user's record; predictable identifiers alone do not prove a defect.
[Authorization](authorization.md) owns object/field policy and [authentication](authentication.md)
owns recovery disclosures. Rate controls do not repair missing object checks or unnecessary
credential/metadata disclosure. Conversely, individually permitted records can create an
aggregate harm without an object-authorization failure.

Establish the product's permitted fields, audiences, bulk uses and harmful outcomes before
selecting anti-abuse controls. Compare synthetic owner/non-owner and role fixtures with a
separately known field-policy oracle, then model permitted aggregation separately. For a
public catalogue fixture, successful retrieval of each permitted item can coexist with a
bulk-use policy violation; an unexpected private field instead calls for field minimization.
Demonstrate scale only with synthetic, non-sensitive fixtures under approved resource
policy, recording attempted/accepted records and work, legitimate completion and control
intervention. A small sample proves neither all-account exposure nor population-wide
control effectiveness. Derive thresholds from the actual product policy, not a universal
rate, and do not harvest real records to make the evidence look stronger.

## Calibrate the observation oracle

An oracle is an observable distinction used to infer a hidden condition. Before interpreting candidate results, establish separately known synthetic existing, nonexistent, inaccessible, and malformed cases as relevant. For credential checks, use controlled valid/invalid proofs and known account/suspension states. A distinction may identify syntax rejection, object existence, entitlement, credential validity, or only an outer detector. These are different conclusions.

Compare status, redirects, normalized content, headers, timing, and independently authorized state observations as applicable. Normalize only understood dynamic noise; do not erase the property being measured. Match session validity, workflow state, representation, cache/proxy path, and request/control history. Timing needs matched repeated controls and uncertainty analysis, not a single slow response; caches, load, delayed work, and defensive throttling are competing explanations. No fixed sample count establishes reliability for every operation.

For example, a suspended test account may reject both the right and wrong password yet return a stable distinction between them. That can expose credential validity without granting a session. Conversely, identical messages do not exclude timing or downstream side channels. A small unsuccessful burst does not prove absence of every control, and a candidate range does not establish a complete identifier population. An existence signal is not permission to access the object; [authorization](authorization.md) owns that boundary.

## Reactive controls and collateral effects

Delays, filtering, challenges, and forced logout can interrupt probing without repairing the underlying defect. Correlate the request history, session validity, control events, and affected operation to distinguish detector intervention from application validation or infrastructure failure. Disappearance of a symptom after session termination is not remediation evidence. Reauthentication changes state and may invalidate a comparison.

Evaluate defense effectiveness and assessment coverage separately. Any detector relaxation, exemption, or reauthentication automation for investigation requires explicit authorization and a controlled configuration; do not silently evade controls to obtain a result. Record whether the observation came from representative enforcement or an approved assessment variant. [Security verification](security-verification.md) owns coverage and remediation evidence; [session security](session-security.md) owns actual revocation.

Check legitimate-user costs as well as blocked work: account-targeted lockout, recovery-request flooding, shared-source collateral denial, challenge accessibility, added latency, support burden, and the capacity consumed by the control itself. A recovery request must not alone lock its victim out. Provide proportionate recovery/escalation without making the alternate channel a weaker authentication bypass. Generic outward failures should not distinguish protected account states through codes or timing, but internal events must still support diagnosis under [logging and monitoring](logging-monitoring.md) and [error handling](error-handling.md).

## Challenge integrity, lifecycle, and economics

A challenge is conditional friction, not identity, legitimate intent, or authorization. Inspect distinct failure mechanisms rather than judging visual difficulty:

- **Answer confidentiality:** using a synthetic challenge with a separately known answer, inspect delivered markup, assets, alternate responses, and debugging data for an answer-equivalent value. An opaque reference is not automatically an exposed answer; the server's acceptance rules matter.
- **Lifecycle:** specify attempted/accepted-use, retry, expiry, action/session binding, and concurrent-consumption policy. Compare fresh, attempted, consumed, expired, and replayed fixtures against that policy. A reusable solution can amortize its cost across accepted work; do not prescribe a universal retry rule without considering the mechanism and legitimate users.
- **Exceptions:** authorized machine clients may need a distinct path. Authenticate and authorize that entitlement independently; client-controlled request shape, a special header, or a different representation cannot alone grant an exemption. An intentional, correctly scoped exception is not itself a defect.
- **Effective cost:** for visual challenges, image preparation, segmentation, and recognition are separate assumptions; success at one stage does not establish end-to-end effectiveness. Distinguish recognition difficulty from image/dataset reuse, automated or delegated completion, partial success, retries, and accepted business work. Imperfect solving can still support material abuse, while a high solve rate alone does not measure throughput under binding, account, cost, and global controls. Use current measured outcomes for the actual mechanism, not historical solver forecasts, prices, named tools, or assumed recognition capabilities.

A useful comparison reports accepted harmful work and legitimate completion under the full policy, alongside challenge failures and resource cost. Test accessibility and false positives with an appropriate authorized evaluation. No deceptive workflow, external solving service, or live solver exercise is implied by this guidance.

## Sustainable controlled automation

Automate only within the approved target, identities, operations, data, effect, and resource scope. Start from calibrated known cases and valid preconditions; otherwise automation merely amplifies an unreliable oracle. Use synthetic identities and reversible effects where possible. Distributed patterns can be modeled in a controlled environment without rotating real identities or sources to evade a control.

Set request cost, concurrency, pacing, retry/backoff, cancellation, and inactivity behavior from actual operator/service policy and measured responses. Follow available backpressure and reduce or pause work when control activation, errors, latency, or uncertain side effects invalidate the comparison or threaten the approved boundary. Do not blindly renew sessions, retry mutations, or change exemption paths. Preserve enough redacted request/state/control context to reproduce the observation and distinguish a new result from repeated noise.

Continue useful authorized work while trusted progress and required safeguards hold; stop or seek clarification when authorization, containment, reliable observation, or actual policy no longer permits it. Do not invent a finite investigation, model-step, call, or correction quota. This is not permission for unbounded external traffic: [resource limits](resource-limits.md) preserves independently enforced input, shared-service, cost, and containment limits. No automated run's completion proves exhaustive coverage.

## Failure modes

- Blocking every automation request or treating IP rate limiting as sufficient.
- Protecting login but not recovery, signup, enumeration, export, scraping, replay, or expensive business flows.
- Making challenge success an authorization decision.
- Mistaking control-induced logout or delay for a repaired defect, or reporting an oracle without calibrated known cases.
- Optimizing puzzle difficulty while leaving replay, resettable accounting, exemptions, accepted-work economics, or collateral denial unexamined.

## Verification

- Simulate repeated, distributed, account-targeted, and cost-amplifying flows; verify false-positive handling and escalation.
- Measure control effectiveness and global saturation behavior.
- In authorized controlled fixtures, compare counter reset/rollback, account versus population scope, valid/invalid proofs during suspension, and challenge disclosure/lifecycle/exemption cases. Verify denied access does not retain an unintended credential or existence oracle.
- Record legitimate completion, selective denial, accepted harmful work, cost, session validity, and control intervention separately. Report unexercised identities, states, representations, and observation channels; do not label a live-target or accessibility check passed from documentary review alone.

## Related guidance

- [Resource limits](resource-limits.md) owns technical budgets.
- [Authentication](authentication.md), [API security](api-security.md), and [logging and monitoring](logging-monitoring.md) own adjacent controls.

## References

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011): historical framing for comparison, counter freshness, and challenge failure mechanisms, not current thresholds, tool capabilities, or solver economics.
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html): discrepancy factors, throttling scope, lockout denial-of-service risks, and CAPTCHA as defense in depth. Concrete policy still needs application and authenticator context.
- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), section 3.2.2: assurance-scoped throttling, not a universal recommended attempt count.
- [OWASP API6:2023](https://owasp.org/API-Security/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/): business-flow harm and machine-interface exposure. Suggested fingerprint/challenge mechanisms are not identity proof or universally suitable policy.
