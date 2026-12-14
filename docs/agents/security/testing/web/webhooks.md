# Inbound Webhook Authenticity and Replay

Apply the mandatory [shared method](../method/method.md). The local experiment and PoC fields below are domain-specific additions, not substitutes for its authorization, environment, reporting-state and retention requirements.

## Applies when

Use this page when an internet-facing callback accepts provider events that can change application state, transfer value, grant access, create records, start jobs, or send messages. User-configured outbound callback destinations are an egress/SSRF question, not this receiver-authenticity question.

## Falsifiable experiment

**Property.** The receiver accepts an event only when its origin and complete security-relevant contents are authenticated for the intended integration, time window, event identity, object, and operation.

**Null hypothesis.** Invalid authentication, signed content, freshness or context is denied before protected effects. Duplicate handling follows the declared idempotency policy: acknowledging a retry is legitimate if it repeats no unauthorized effect.

**Violation hypothesis.** With the valid event shape held constant, changing only authenticity, signed content, freshness, uniqueness, integration, or object binding produces a committed fixture effect that should require a valid provider event.

**Benign alternatives.** The provider may legitimately retry an idempotent event; a test environment may intentionally disable verification; a background job may create the same state; or a response may acknowledge receipt before later rejection.

**Measurement failures.** A framework may transform the body before capture, the test may sign different bytes from those emitted, a queue may delay the effect, or the inspected record may belong to an earlier event.

## Safe comparison set

Use a provider sandbox or an owned signer and an object created for the test. Establish one valid event and its committed effect. Then vary one condition at a time:

- missing, malformed, incorrect, or wrong-integration authentication;
- one changed security-relevant field with the original authenticator;
- equivalent parsed data serialized to different bytes when the scheme authenticates the original representation;
- an otherwise valid event outside its allowed time window;
- duplicate delivery of the same event identifier;
- a valid event rebound to another owned object, tenant, integration, or operation.

Observe the receiver’s original request bytes, verification result, queue/job identity, authoritative pre/post state, and audit event. HTTP success alone may mean only that the receiver accepted the message for later processing.

## Capability and impact boundary

1. Receiver reachability and event-format acceptance.
2. Authentication or replay decision for the exact emitted bytes.
3. Queue or worker acceptance under the resulting provider/integration identity.
4. One independently verified synthetic state change.
5. Bounded impact based on that exact operation and fixture authority.

Do not forge a real provider event, alter a real order or account, replay another user’s delivery, trigger a production deployment, or retain a live integration secret. Timing-comparison concerns require a separately designed oracle; source inspection showing an ordinary equality operator is not proof of a practical remote timing attack.

## Production-safe PoC

Retain the minimized event with secrets redacted, byte representation used for verification, integration and fixture identifiers, authentication/freshness/uniqueness condition, valid baseline, invalid control, queue chronology, committed effect, duplicate/retry behavior, cleanup, and maximum supported claim.

A forged fixture event establishes verifier weakness without a committed effect only when independent verification evidence shows an authentication decision contrary to policy. HTTP acknowledgement alone does not establish authentication, queue admission or verifier weakness. A committed fixture effect establishes the exercised operation. It does not establish every event type, another integration, or cross-tenant impact.

Route remediation to [cryptography](../../coding/cryptography.md), [authentication](../../coding/authentication.md), [authorization](../../coding/authorization.md), or workflow-state owners after the receiver and effect evidence is complete.
