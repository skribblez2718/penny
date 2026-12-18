# Consent and user intent

## Decision

Determine whether protected use matches the actual consenting principal, resource, action, recipient and lifetime. A prompt, entitlement, role, UI callback or enabled control is not the protected effect. Read the [overview](overview.md) and [shared method](../method/method.md).

## Grant-to-use comparison

Use synthetic content and two independently known grant states for an owned application. Establish a valid granted use and a known denied use with the same resource and action. Change one grant, recipient or lifecycle state while keeping app identity and request route constant. Observe actual resource consumption or the committed fixture operation through a separate channel.

The intended outcome denies use outside the grant. A correlated unauthorized read or synthetic action contradicts it. Previously copied data or a legitimately entitled deputy can explain apparent access. Empty frames/audio, the wrong device, cached policy and observer-triggered reads are distinct measurement failures. A permission API returning success does not settle actual resource use.

## Responsible principal and mediated access

Record signer, application identity, helper/fork/exec chain, session, responsible application and relevant policy store. Compare direct use with a specifically authorized mediated route. A same-looking name or bundle identifier does not establish the same grant; a copied policy database does not establish an effective identity-correct permission.

Keep privacy policy, filesystem access, sandbox, encryption, consent and backend authorization independent. A broad file grant need not overcome other layers. Automation approval is directional; UI control, synthetic events and permission to approve protected dialogs are separate decisions. Creating a new file does not prove reading an existing protected file.

## Selection, display and recipient variants

For file pickers, share sheets, extensions, clipboard and cross-device transfers, use uniquely labeled synthetic data. Compare selected with unselected objects, intended with alternate recipients, and fresh with expired or revoked grants. Inspect offered data and final delivery, not just the chooser UI. Data classification is not extraction of its value. Pair storage/lifetime claims with [resource lifetime](storage-and-lifetime.md).

For capture, accessibility, overlays, input methods and remote UI, establish the actual active component, selected device/window and user/session state. Separate installed, enabled, selected and exercised states. Treat misleading or obscured interaction as an intent question, not automatically a signature or platform-policy bypass. Never reproduce coercion against a real user.

## Authentication and lifecycle variants

Compare a local Boolean/callback with actual release of a synthetic protected operation or test key. Keep passcode, biometric policy, fallback, migration/synchronization and key accessibility distinct. Boot, unlock, relock, already-open, logout, reinstall and changed session can have different evidence contracts. Attribute residual authority rather than presuming deletion or reinstallation revokes it.

For managed policy, location stores, overlays, snapshots or privileged deputies, first establish the exact-build prerequisites and approved modification scope. A historical policy-write route, absent component or missing technical mechanism remains blocked. Use [modified fixtures](modified-fixtures.md) whenever a bypass changes the assessed environment.

<a id="practice-display-to-effect"></a>

## Trace displayed intent to the actual effect

Use inert records of expected and unexpected handoffs. Compare presented recipient,
service and action with authoritative origin, application provenance, prompt or
approval state and subsequent policy decision. In clipboard, download and device
linking cases, distinguish displayed text, selected data, copied data, accepted
artifact and effective execution or enrollment. An assistive tool, managed policy
or legitimate redirect can explain differences; incomplete browser or endpoint
records can hide transitions. A plausible interface or successful download is not
execution, a signature policy change, or user approval of a later operation.

## Claim and stop

State the exercised grant, actual recipient and protected effect; no universal privacy bypass follows. Stop on third-party content, unintended recipients, a real prompt/transaction or inability to restore policy. Withdraw fixture permissions and transfers, remove synthetic content, check delayed consumers and verify the baseline without retaining tokens or recordings of unrelated data.
