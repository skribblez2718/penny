# Privileged client integrations

Use this guide when less-trusted content can ask a client component to act with rights the content does not have. Examples include a document viewer with a host bridge or an extension that can read a user-selected local resource. The review question is **which effects remain possible if content controls every request the front end sends**. Authentic content delivery and isolation between scripting contexts do not answer it.

## Put authority on the receiving side

Separate the component that reads or presents content from the component that owns the privileged operation. Keep the content-facing side's direct grants narrow. An isolated script that reads a page-owned document tree still reads values the page can change. Treat those values, events and messages as requests, not evidence of caller identity, trusted selection or user approval.

For each privileged method, trace one request to its effect. Who selects the operation and resource? Where do the verified caller and any user grant come from? Can the front end reach the same resource directly? Keep the authority in the receiver and expose the smallest operation needed. For a preview, for example, return a preview of the item selected through a trusted picker; do not expose a generic file-reading method that accepts a caller-selected name. Keep returned data within the same grant. [Client data and permissions](client-data-and-permissions.md) covers how to establish and retire the user's selection.

In a fixture with two labeled items, allow a preview of the first and inspect which resource the receiver actually opens. A request from the same permitted front end for the second must yield neither its contents nor an unintended read. Check the front end's own effective grants as well as the receiver's policy. A correct denial at the bridge says little if the front end can read both items without the bridge.

## Treat a permission increase as a new decision

Compare the active grants before and after an update: accessible data and sites, reachable operations, and allowed recipients. Authenticating a newer build establishes who supplied it, not that it may read a new data class or send it to a new destination. Apply the deployment's approval policy to the increase; absent approval, keep the new right unavailable or decline activation. Compare a same-scope update with an otherwise valid update requesting an extra right. Inspect the active client's effective grants, not just the release notes. [Supply-chain security](supply-chain.md#verify-the-recipients-acceptance-decision) owns release authenticity and target selection.

## Verify withdrawal where the integration runs

Identify who can withdraw a faulty integration independently of its publisher and what that action disables. Blocking new installation, blocking activation on restart, and stopping currently running instances are different outcomes. Account for registered handlers, open channels and queued work. If clients can operate offline, state when they can learn of withdrawal and which effects an independent service can stop sooner. Do not promise an offline client has applied a policy it has not received.

Use a harmless integration with one granted action. After withdrawal, compare an already-running instance and a newly started one; inspect the receiver for protected effects. The integration must stop exercising the grant by the promised cutoff, without falling back to a broader handler. An unrelated permitted action should still work. If a restart or reconnection is required, report that exposure window rather than treating a hidden menu item as containment.

Historical basis: Wade Alcorn, Christian Frichot and Michele Orrù, *The Browser Hacker’s Handbook* (2014), chapters 1, 7 and 8. The component roles and checks are portable; whether a particular client supplies a broker, grant or withdrawal mechanism requires current evidence.
