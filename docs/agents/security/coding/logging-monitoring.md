# Security Logging and Monitoring

## Applies when

Emitting security-relevant logs, audit events, metrics, traces, alerts, or diagnostic data.

## Security properties

- Security-relevant behavior is observable, attributable where appropriate, and usable for detection without exposing secrets or unnecessary sensitive data.
- Signals support triage, containment, and post-incident reconstruction.

## Requirements

- Define event coverage for authentication, authorization denials, privileged actions, configuration changes, abuse controls, egress, sensitive data access, security failures, and recovery actions as applicable.
- Use structured event schemas, correlation identifiers, retention/access controls, integrity expectations, and actionable alert thresholds appropriate to the service.
- Minimize and redact secrets, tokens, credentials, and sensitive payloads; treat diagnostic telemetry as a data flow.

For client-side instrumentation, apply [client data and permissions](client-data-and-permissions.md#minimize-collection-before-buffering) at collection time, before batching, offline storage or export.

## Evidence that remains useful

### Distinguish attempts from effects

Choose events for the security questions they must answer. Include relevant successful and failed authentication, logout, credential change/reset, suspension and recovery paths, as well as protected data access and consequential operations. A denial event can show an attempted action; it does not show that every alternate path denied it. A “request accepted” or pre-commit log does not show that the requested effect committed.

Record enough safe context to relate event origin, action, target, authenticated principal when known, result and reason to the operation. Distinguish caller-claimed identity from verified identity and any delegated authority. Preserve deferred or unknown outcomes rather than labeling every returned error a rollback or every success response a completed business effect. Correlate with authoritative state or independent downstream records when reconstructing a consequential result; [error handling](error-handling.md) owns uncertain partial effects and retry behavior.

Keep event time and collection time distinguishable when buffering or delayed delivery matters. Account for clock uncertainty, duplicate/replayed events, dropped records, sampling and retention gaps. A missing event could mean no action, a missing instrumentation path, collection failure or tampering. Absence becomes useful negative evidence only for an exercised path whose collection and observation channels were independently checked.

### Delegated identities and cross-tier correlation

For impersonation, record the original verified actor separately from the effective subject,
the permitted target and delegated scope, and the transition's outcome. Link the transition
to subsequent actions without replacing the actor with the impersonated account. An
account label claimed in a request is not verified attribution. [Authorization](authorization.md#delegation-administration-and-tier-boundaries)
owns whether the actor may delegate to that target; logging that choice does not grant it.

Across pooled connections and shared service principals, preserve a trusted association
between the application interaction, its subject/tenant context, the effective downstream
identity and the operation's result. A database query naming the application account alone
cannot identify the initiating end user; connection identity or state left by a prior request
cannot supply that missing association. Compare application and downstream events with
known request/state lineage and authoritative effects. Wrong-user output can reflect faulty
state association or a race as well as injection. If the association is missing, record the
attribution gap rather than inventing a user from timing proximity.

Use application-controlled, non-bearer interaction references and only the subject/target
identifiers needed for the approved purpose. Do not use passwords, access/session tokens
or complete sensitive query/request payloads as correlation material. Apply the existing
[session-correlation safeguards](#attribute-sessions-and-network-context-cautiously) and
[event-input protections](#treat-event-data-as-hostile-input) across collectors and recipients;
a common identifier links records but does not independently prove their truth.

### Attribute sessions and network context cautiously

An authenticated account, a session correlation value and a network address establish different associations, not the identity or intent of a person. A stolen session may be accepted as its account; shared addresses can group unrelated users, while one user may use multiple addresses. An invalid-token request may not identify an account at all. Distinguish guessing from stale clients, session rotation/expiry and deployment faults using failure classes, transitions, rates and operational context without retaining raw tokens.

Record the transport peer separately from any asserted client address. Forwarded headers are claims: accept attribution only through the deliberately configured trusted-proxy path and protected transport, not arbitrary client-supplied chains. Even a trusted proxy does not authenticate earlier client-supplied entries. Compare edge and application observations in a controlled check, including an untrusted forwarded claim, before relying on source-based alerts. [Configuration](configuration.md) owns the deployed proxy trust policy; an IP block is not an identity verdict.

Use a non-bearer support/correlation identifier rather than displaying a session credential. Where session-linked analysis is necessary, use an approved non-replayable reference or protected derived value, with access and lifetime limits; do not assume a raw token becomes safe merely because the log is internal. Trace actual recipients of URL credentials, including server/proxy logs, traces, analytics and support exports. Properly configured and authenticated HTTPS protects data in transit on the relevant hop, not the receiving systems' records. Navigation or referrer exposure depends on effective policy and client/intermediary behavior; neither universal leakage nor universal protection follows from a historical browser example.

### Treat event data as hostile input

Request headers such as User-Agent and Referer, URLs, user-entered identifiers, exception text and client-reported events remain untrusted when stored. A header can reach a persistent log or a later support view even when the original response does not reflect it. Trace the full path from collection through aggregation, search, dashboards and exports; immediate reflection and delayed stored effects are different observations.

Keep message templates and event structure under application control. Validate field types and sizes, encode values for the actual structured format, and handle delimiters/control characters without permitting forged records. Bound individual fields and total encoded event size, not only the number of characters in one value. Preserve a safe event with a rejected or replaced malformed field rather than losing the whole security signal. Structured logging and parameter placeholders do not by themselves make every downstream viewer safe: use context-aware output protection under [XSS guidance](xss.md) and safe construction under [injection prevention](injection.md).

Minimize before collection where possible. Test redaction not just at the application logger but at collectors, exception/crash reporting, dashboards, exports and backups. A state dump can expose credentials, keys, personal data or native memory without explicitly naming a password field. Use synthetic sentinels rather than real secrets to test these paths. Support permissions and diagnostic correlation must not confer impersonation capability; route exposure handling through [secrets](secrets.md).

### Preserve evidence beyond the writer's authority

Determine who can read, append, alter, delete or disable records at each stage, including privileged identities and the retention control plane. Protect transport, access and retained records; monitor unexpected deletion, alteration and collection stoppage. Legitimate retention expiry or approved deletion needs its own policy and accountability, not an assumption that all deletion is malicious.

When audit administration overlaps account provisioning or transaction approval, examine
[approval independence and combined authority](authorization.md#approval-roles-and-independence).
The possibility of weakening accountability is a hypothesis to check, not proof that a
privileged peer was created to bypass controls or that an incident occurred.

Where post-compromise reconstruction matters, preserve prior evidence outside the web workload's ability to rewrite it. A restricted append-only collection path or a database identity limited to inserting records can constrain deletion through that identity. It does not prevent fabricated future entries, omissions, misuse of other credentials or changes by a storage administrator. Establish the effective grants and independent retention controls before claiming integrity; intact storage is not proof that the recorded claim was true.

Independent egress restrictions and detection can limit damage or expose suspicious connections without removing the initiating flaw. Their enforcement and response are separate from a logging call: [SSRF and egress](ssrf-egress.md) owns network confinement, and [incident response](../governance/incident-response.md) owns containment. A compromised writer's log and a dashboard derived from that same log are not independent corroboration.

### Detect changes to deployed security controls

For critical application objects, inspect what is deployed as well as what the change log says was deployed. Choose the objects that affect a security decision, such as a policy file and the grants that determine who can replace it. Record the approved identity, contents and effective rights as applicable. The workload being monitored must not be able to rewrite the comparison baseline or silently approve a new one. Update the baseline through the authorized change path; a newly observed value is not automatically the new intended value.

Use three synthetic observations: an authorized revision, unchanged contents with an unexpected write grant, and an unavailable observation. The first should match the approved state; the second is drift even though the digest matches; the third is a loss of visibility, not a clean result. Route actionable drift or lost coverage to its owner. A detected change proves neither malicious intent nor prevention of its effects.

### Demonstrate detection, not just emission

Application context can distinguish object-ownership or sequence violations that generic string signatures cannot interpret. It is not inherently a guarantee of fewer false positives. Compare known violations with established benign cases and measure whether the chosen signal remains useful. An input that a browser's validation would have blocked can instead come from a supported script-disabled client, an old mobile version, stale state or a client defect. An attack-looking string, a modified field or an invalid-token burst is a signal, not proof of malicious intent.

Correlate and aggregate where useful without concealing high-impact individual actions. Choose thresholds from service risk and observed traffic, including shared-source and distributed behavior, not a universal request count. Distinguish event coverage, collector ingestion, analysis, alert delivery and an owned response. Check those stages with a known controlled event and a benign counterexample; no alert does not show no attack. Collecting more raw payloads to reduce uncertainty can itself create a disclosure incident.

For critical identity events, define administrator alerts and user notices according to risk, with safe contents, verified delivery and controls against notification flooding or information disclosure. A notice can aid investigation; it neither proves who acted nor reverses prior actions. Account suspension or source blocking needs proportionate, abuse-resistant response policy, not automatic punishment for one anomaly. [Anti-automation](anti-automation.md) and [incident response](../governance/incident-response.md) own those decisions.

Where risk and privacy justify it, provide authenticated, account-scoped in-band activity awareness, such as recent successful-login time and failed-attempt counts since then, with minimized source/network context where useful. This history is a different channel from out-of-band critical-event notification or an internal event log: emitting an event does not establish that the user can see it. Restrict access and retention, exclude credentials, and treat network addresses as context rather than personal attribution. Compare a known controlled event with the displayed account, time window, and activity; stale or incomplete history can mislead. Visibility may help users recognize unfamiliar activity, but does not establish that notices improve password choices or otherwise change behavior.

## Failure modes

- Logging secrets or full sensitive payloads in the name of observability.
- Recording only successful events, or collecting unactionable noise with no owner/response path.
- Treating an application log statement as monitoring coverage.
- Treating a trusted transport, immutable record, correlated dashboard or accepted session as proof of the truth or personal attribution of an event.

## Verification

- Test event emission, redaction, access controls, correlation, alert delivery, and failure handling.
- Perform a tabletop or controlled detection exercise for high-risk changes.
- Relate known successful, denied and uncertain operations to their actual effects and recorded outcome. Check separate identities and recipients, not just presence of an event name.
- Test untrusted headers, malformed/oversized fields, delayed and duplicate events, viewer/export encoding and synthetic secret redaction. Verify that unsafe fields cannot forge provenance or suppress the surrounding event.
- Check collector unavailability, permission/storage failure, retention/rotation, clock uncertainty and tampering visibility without allowing log flooding to exhaust the application. Define failure handling so telemetry failure cannot bypass a security control or leak diagnostics.
- Verify the chosen alert reaches its owner and that benign client/session/proxy variants do not cause unjustified responses. Record the exercised paths and unobserved stages; an event, a scanner result and a delivered alert support different claims.

## Related guidance

- [Error handling](error-handling.md) owns safe exceptional behavior.
- [Incident response](../governance/incident-response.md) owns containment and recovery; [secrets](secrets.md) owns confidentiality.

## References

- Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), provides historical investigative framing. Its full-request capture, actor-attribution and detection-effectiveness examples are not blanket modern requirements.
- [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) covers event purpose, untrusted sources, sensitive-data exclusion, collection, protection, monitoring and verification.
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) discusses user-visible session details and account activity history; apply the privacy and attribution qualifications above, not a guarantee of user response.
- [RFC 7239: Forwarded HTTP Extension](https://www.rfc-editor.org/rfc/rfc7239.html#section-8) explains forwarded-header integrity and privacy limits; deployment evidence is still needed for the actual trusted chain.
