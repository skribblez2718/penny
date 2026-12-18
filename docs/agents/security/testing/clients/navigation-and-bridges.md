# Navigation and content bridges

## Decision

Determine whether lower-trust content can choose an unintended recipient, destination or privileged action after parsing and forwarding. Handler discovery, routing, user intent, operation authorization and final effect are separate. Read the [overview](overview.md) and [shared method](../method/method.md).

## External delivery comparison

Use an owned sender, receiving application and synthetic action. Establish a genuine external handoff through the intended entry point, then compare a benign denied destination or operation while preserving valid lifecycle/session state. Record original bytes, each parsed representation, selected handler and actual effect. In-process parser invocation, self-opening and ordinary browsing are not substitutes for external delivery.

The null predicts only the intended recipient and authorized action. A correlated synthetic effect outside that scope contradicts it. A deliberately supported handler or prior user selection may explain a launch. Automatic redirects, duplicate parsing, missing caller context or testing the wrong scene can mislead measurement. A malformed case rejected before dispatch does not exercise downstream authorization.

## Dispatch and delegation variants

Compare cold, warm, secondary-scene and framework-forwarded entry points where they can select different logic. Inspect scheme/domain association, authority/path/query rules, normalization, duplicate values, nested callbacks and selectors as consumed. Handler availability is not destination authorization; a competing handler receiving a response is not proof that it can use it outside the bound transaction.

For intents, broadcasts, pending operations, providers and broker callbacks, preserve the authenticated sender, final recipient, object grant and lifetime. Validate the same structured object eventually launched. Typed wrappers and internal-looking sentinel fields do not authenticate sibling data. Complex arguments require their actual wire contract; scalar probes do not exhaust them. Pair this with [caller authority](caller-authority.md).

## Content-to-native comparison

For WebViews, browser extensions, MethodChannels and other host bridges, compare owned allowed and denied origins/frames using the same harmless native operation. Observe the host's operation authorization and committed fixture state independently of JavaScript output. Record redirects, new-window paths, custom handlers, content worlds and per-instance settings. A browser origin label does not establish which native capability the host granted.

Keep resource loading, filesystem reads/writes, outbound requests and native execution separate. Track replies back to the actual recipient page; a safe request path can still send results to the wrong page. [Storage](storage-and-lifetime.md), [network peers](network-and-peer.md) and [launch selection](launch-and-load.md) own supporting decisions, not automatic downstream impact.

## Documents and shared content

For imported documents, workflows, Quick Actions, extensions and previews, establish admission and the actual consumer before interpreting supplied metadata as inert or executable. A declared type, UI file icon or registration record is not a parsing contract. Use [parser evidence](parser-and-capability.md) for malformed content and [consent](consent-and-intent.md) for selected-data disclosure. Keep extension-specific privileges and lifecycle separate from the host.

## Bounded effect and restoration

Do not infer account takeover, arbitrary host execution or universal file access from one delivered link or bridge call. Stop on an unintended app, real authentication response, foreign origin/data or unbounded downstream action. Use only synthetic callback data and owned destinations. Withdraw test associations and grants, clear authorized queued callbacks and verify ordinary navigation and recipient selection after restoration.

## Separate renderer isolation from operation authority

For the exact client build, record the effective sandbox, host settings and bridge exports separately for windows, frames, workers and guests. Compare trusted and lower-trust callers against the same operation policy in code or retained decision records. Determine who owns any mutable object consulted by preload or host code. Isolation of global state does not authorize a bridge action, and a declared API may not be exposed in the assessed realm.

Trace a request and reply through host admission, final origin or object resolution, and the actual consumer. Distinguish display from readable bytes and dispatch from process activation. Use host-side identity and committed-effect records rather than an echoed message, and treat a launch or scope change as unknown if the necessary consumer records are missing.
