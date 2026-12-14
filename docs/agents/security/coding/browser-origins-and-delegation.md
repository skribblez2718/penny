# Browser Origins, Delegation, and Cross-Origin Sharing

Companion detail for [Browser Security](browser-security.md). The canonical overview retains stable anchors for these sections.

## Boundary model

For ordinary HTTP(S) URLs, an origin consists of scheme, host, and effective port. A path is not an origin boundary. A site is a different grouping, ordinarily based on scheme and registrable domain: two HTTPS sibling hosts can be same-site but cross-origin, and different ports can remain same-site. Account for opaque origins in sandboxed and other special contexts rather than applying hostname shorthand to every URL.

Cookie delivery is not execution isolation ([RFC 6265, §8.5](https://httpwg.org/specs/rfc6265.html#section-8.5)). Domain/host and Path affect delivery; cookies do not isolate by port. Path restrictions do not prevent same-origin document access across paths. `Secure` constrains transport and `HttpOnly` prevents ordinary script access to the cookie, but neither proves request intent. `SameSite` concerns site context, not origin equality. Choose cookie attributes and lifecycle through [session security](session-security.md), and mutation defenses through [CSRF](csrf.md).

## Client components and delegated authority

Trace what the server actually uses, not merely what the UI permits. Hidden fields, roles in storage, feature flags, compiled code, serialized requests, public client methods, and locally checked counters remain client input. Validate all client-provided data again at the server; independently derive protected prices, permissions, and transitions where appropriate.

In an authorized controlled comparison, distinguish a submitted price being rejected, ignored, or accepted from a price independently recalculated for the current customer. A visible UI change proves none of those outcomes. Likewise distinguish client-maintained game state, unauthorized operations, and receipt of other users' concealed information: rejecting a forged result does not repair excessive disclosure.

A wrapper or encryption routine being callable independently of its local validator does not establish a valid server claim. Trace transformations to authoritative verification. Native integration, obfuscation, sandboxing, or WebAssembly changes available capabilities and inspection methods, not automatically trustworthiness to a service. A device-backed proof can have independently verifiable provenance; identify its verifier, binding, freshness, and resulting authority rather than asserting that every client proof is forgeable. Use [authentication](authentication.md) and [authorization](authorization.md) for those decisions.

Inventory actual extensions, managed-client settings, native bridges, and exported methods when present. An origin check at a bridge cannot distinguish legitimate page code from injected code executing in that same origin. A host-compromise capability, an altered client assertion, and an application authorization defect are different findings. Do not infer current capabilities from historical applet, Flash, Silverlight, ActiveX, trust-zone, or browser-filter examples; nor treat those products as present-day fallbacks.

Where an exposed bridge or client component exists, trace who can invoke each sensitive method, which untrusted arguments reach it, and what authority or client-side effect can result in the receiving user's client. Distinguish unsafe delegated operations from implementation flaws reached through invocation data. A callable method or suspicious method name alone establishes neither a vulnerability nor compromise; server verification of client assertions addresses a different boundary.

A demonstrated browser or extension flaw can expand the capability boundary beyond ordinary page script. Treat this as a separate conditional hypothesis: require evidence of the actual component and version, applicable flaw, reachable invocation path, and resulting capability. A script hook or command channel alone does not establish that expansion, and a historical plugin example does not establish current binary or non-HTTP access.

Delegating to an origin trusts the parties that can publish active content there. This applies to CORS grants, messaging peers, imported scripts, and native bridges. A compromised trusted publisher is not made harmless by an exact origin match. Rehosting unrelated active documents under one proxy origin can collapse their original separation; identify the actual serving/execution origin and isolate untrusted publishers by an appropriate separate origin or deliberately restricted sandbox. Proxying public content does not automatically forward the user's authenticated session at its original site.

For a widget, ad slot or other executable import that can change after release, identify who can publish into each placement, including downstream publishers. Provide a way to disable that placement without falling back to a more privileged source. Recheck actual bridge and device access when the supported client, embedded viewer or managed policy changes, even if the application did not. Use [client data and permissions](client-data-and-permissions.md) for user-mediated transfers, capture, opt-out and queued work across account changes.

Use [privileged client integrations](privileged-client-integrations.md) when page-facing code talks to a component with greater rights. It covers direct grants that bypass the bridge, permission increases across updates, and the difference between hiding an integration and withdrawing its authority.

## CORS sending preflight and reading

Use CORS as an explicit browser-response-sharing policy, never as server authorization. Keep these observations separate:

| Question                                            | Discriminating evidence and limit                                                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Could the browser dispatch this request?            | API, mode, method, headers, destination, and browser policy matter. Form-compatible requests may be sent without CORS permission to read the response.                                           |
| Was a preflight required and permitted?             | Inspect the OPTIONS exchange or applicable preflight-cache state. A failed required preflight can stop the subsequent request; a successful one does not authorize the user or prove a mutation. |
| Which credentials were eligible and attached?       | Record credential mode and actual cookie/authentication delivery separately. `include` does not override cookie eligibility, SameSite, partitioning, or browser privacy policy.                  |
| Was the response shared with the initiating script? | Confirm actual script-visible data in the relevant browser. A returned header or a raw HTTP client result is not proof of browser readability.                                                   |
| Did an application action occur?                    | Check controlled server state independently of the read result; follow [CSRF](csrf.md) for action integrity.                                                                                     |

Return an allowlisted, exact serialized origin for origin-specific sharing, not a comma-separated origin list, hostname substring, or blindly reflected input. Include-mode sharing cannot use `Access-Control-Allow-Origin: *`, even when no particular cookie is sent; credentialed sharing also requires the corresponding credentials grant. Do not broadly trust the literal `null` origin: unrelated opaque contexts can serialize that way. If the response varies by requesting origin, configure the appropriate `Vary: Origin` and cache behavior.

A `no-cors` fetch is restricted. A successful cross-origin `no-cors` response is opaque to script; a same-origin response can be `basic`. This mode does not bypass response-read restrictions. A CORS console error can follow an already dispatched request. Conversely, no OPTIONS observed does not prove a preflight bypass: the request may be safelisted or a permission cached. Check method/header grants and the actual response, not OPTIONS alone. [Fetch](https://fetch.spec.whatwg.org/) defines these boundaries; endpoint authorization remains necessary for browser and non-browser callers alike.

## Executable imports and response interpretation

Response reading, resource embedding, and script execution are distinct. A permitted external classic script executes with the importing page's authority, not a separate sandbox merely because its URL has another origin. Script categories, MIME checks, credentials, and cross-origin blocking can change whether an import is accepted; identify the actual loading mode before drawing a conclusion.

Keep sensitive data on an authorized, non-executable data path, parsed as data rather than evaluated. If a response intentionally invokes a callback or assigns useful values in its importing context, examine who controls that callback/context and whether authenticated data can actually be delivered there. A JSON-looking endpoint, POST-only rule, or response prefix is not by itself a general confidentiality or CSRF proof. Check raw response interpretation, delivery methods, authorization, and credentials independently.

For any reachable alternate consumer, compare the response's intended context with that consumer's actual acceptance, interpretation, and observability. These are separate checks: delivery does not prove resource acceptance; acceptance does not prove a useful parsed result; a parsed rule or value does not prove that the requesting principal can observe it. Account for authentication, MIME checks, origin restrictions, and supported-browser behavior at each step. Text harmless in its intended display context is not by itself evidence of safety in another consumer, nor proof of disclosure.

Serve deliberate MIME types and appropriate `X-Content-Type-Options: nosniff`. Its Fetch blocking algorithm for script-like and style destinations is not a promise to block every harmful response in every context. Download disposition and an isolated serving origin protect different properties; an attachment can still be unsafe when opened, and a different path is not a different origin. See [file handling](file-handling.md) and [XSS](xss.md) for serving and rendering controls. Do not reuse obsolete stylesheet-capture, array-constructor, or E4X recipes as current browser behavior.
