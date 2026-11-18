# Client data and permissions

Use this guide when a client shares a selection, captures input or sensor data, or delegates work that might outlive a user interaction. A platform grant describes what code *can* access. It does not establish what the user meant to share, which recipient may receive it, or how long the application may keep collecting it.

## Bind the grant to the transfer

- Show the data or device, recipient, purpose and duration at the point where the user decides. Use a surface the requesting content cannot silently replace. A genuine gesture is not enough if a different selection or recipient can be substituted before delivery. If either changes, invalidate the approval or ask again.
- For a one-time transfer, give the recipient the selected item, not access to the whole store. For continuous capture, show when it is active and provide a way to stop it. If the underlying platform grants access more broadly, narrow it again in the application; if the boundary cannot be enforced, do not offer that delegation to untrusted content.
- Verify with two distinguishable *synthetic* items and a test recipient. Cancellation delivers neither item; selecting one delivers only that item to that recipient. With a simulated device, distinguish grant, active use, stop, and revocation. No new samples should be collected or forwarded after authority ends; separately account for data already delivered. A dismissed prompt alone proves none of this.

### Establish who owns the confirmation

If the page asking for a high-risk grant is itself outside the trust boundary, that page must not also control the dialog that grants it. Identify who renders the prompt, who supplies the recipient identity, and who records the decision. Use an independently controlled client or host surface when the assurance depends on distinguishing the prompt from page content. If a supported embedded or fullscreen mode cannot present that surface, leave the grant unchanged and resume only through a trusted path. A screenshot of a convincing prompt is not evidence of who controls it.

Check two test recipients with the same display label. The trusted surface must distinguish them using verified context meaningful to the user, or decline the ambiguous transfer. Check confirmation, cancellation, and absence of the trusted surface; only confirmation may authorize delivery to the selected identity. An internal identifier can bind the operation without being a useful human-facing label. Do not depend on spelling, color or a familiar icon alone.

## Retire work with its authority

Bind subscriptions, outstanding requests and queued results to their initiating account and context. When the account, recipient or grant changes, stop the producer where possible and validate the binding again at delivery. Disconnecting the transport does not recall a queued result. For example, arrange for a synthetic preview from account A to finish after switching to B. B's own preview must still work. Inspect delivery and storage as well as the screen: A's result must not reach B's callback or cache, populate B's view, or trigger an action as B. A security decision at a remote service still needs [authoritative authorization](authorization.md).

## Minimize collection before buffering

Start from the event the recipient actually needs. Record that a form was submitted, for example, rather than collecting field contents and removing passwords later. Apply the rule to hidden or automatically populated fields, embedded components, local queues, retries and diagnostic exports. Inspect the earliest retained event **and** the receiver with synthetic values: a redacted server log says nothing about what a client queue held. Do not disable password managers to compensate for unnecessary collection.

Treat remotely supplied collection rules as requests, even when signed. Enforce a local ceiling on fields, recipients and purposes. An approved rule within the ceiling should work; an authentic rule asking for another field or destination must not expand collection. See [security logging](logging-monitoring.md) for evidence handling.

Review what each recipient can link across visits using the **combination** of client attributes, network metadata and retained identifiers. Do not restore an identifier from another store or fingerprint when the user resets the linkage or opts out of that purpose. In a clean fixture, compare normal operation with opt-out and restart: required functionality should remain available and the withdrawn linkage must not resume. This checks the stated privacy choice, not anonymity or erasure of every historical record.

Historical basis: Wade Alcorn, Christian Frichot and Michele Orrù, *The Browser Hacker’s Handbook* (2014), chapters 3–8. The [W3C Privacy Principles](https://www.w3.org/TR/privacy-principles/) distinguish minimization, purpose, transparency and withdrawal; these are design principles, not a claim about a particular client's permission model.
