# Browser Extension for Penny

Browser automation tools for the Pi/Penny agent runtime. Provides 54 operations plus one local loader
across capability groups, all using the `playwright` npm package and
typebox schemas.

## Configuration

For a new checkout, follow `make setup` to install the complete locked dependencies and lockfile-matched Chromium, then check the disposable headless engine before builds and binding readiness. Setup resolves Playwright from this workspace, not a globally installed CLI or a root-level binary shim. It does not install host libraries. See [Penny setup](../../../SETUP.md#activate-services-and-verify-live-capabilities).

### AMD64 and ARM64 provisioning

Supported hosts use Playwright's native platform selection. With Playwright **1.60.0**, Ubuntu **26.04 AMD64/ARM64** selects the matching `ubuntu24.04-x64` / `ubuntu24.04-arm64` download as a narrowly version-bounded fallback: that installed SDK has native downloads for both architectures but no Ubuntu 26.04 entry. Setup prints a warning; this is not upstream qualification of the OS/build combination. Other platforms and SDK versions receive no automatic Penny override; unsupported combinations retain upstream errors. An explicit non-empty `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE` takes precedence and is reported.

The automatic override applies only to the installer subprocess; no `.env`, runtime configuration, dependency, or persistent-profile compatibility guard is modified. Do not map ARM64 to AMD64 or keep this workaround after an SDK update without reassessment.

From the project root:

```bash
# Inspect provisioning without downloading or launching anything:
bash scripts/setup/init-external-tools.sh --dry-run
make setup # includes provisioning and the disposable engine check
# Repeat the explicit launch of a disposable headless browser with synthetic in-memory HTML:
make check-browser
```

Installation and verification are separate phases of canonical setup; the check can also run independently. `check-browser` reports the actual launched version, verifies title/text, and closes the browser; it does not select a retained profile or navigate to remote pages. Page requests are blocked, but this is not an OS-level guarantee against Chromium background traffic. Missing libraries or launch errors fail the check; no OS packages are installed automatically. The check does not qualify the Penny tool adapter, headed mode, or persistent browsing. Test the actual extension separately using a local synthetic page, `browser_snapshot`, and cleanup.

On a host without a graphical session, set `BROWSER_HEADLESS=true` for normal extension use before starting Pi; the extension's default remains headed. The ARM64 fallback has passed a headless engine and basic extension smoke check on Ubuntu 26.04; AMD64 runtime verification remains separate. Persistent ARM64 profiles remain unqualified: the observed ARM64 runtime version differs from the launcher's pinned qualified version. Do not loosen that guard or open retained profiles to test this fallback.

All config is read from environment variables (with `.env` fallback). See
`config.ts` for the full list. Most relevant:

| Env Var                     | Default                        | Description                                          |
| --------------------------- | ------------------------------ | ---------------------------------------------------- |
| `BROWSER_HEADLESS`          | `false`                        | Run browser in headless mode                         |
| `BROWSER_TIMEOUT`           | `30000`                        | Default timeout in ms                                |
| `BROWSER_EXECUTABLE_PATH`   | (none)                         | Path to Chromium binary                              |
| `BROWSER_NETWORK_ALLOWLIST` | (none)                         | Immutable process destination ceiling (syntax below) |
| `BROWSER_DOWNLOAD_DIR`      | `/tmp/penny-browser-downloads` | Download location                                    |
| `BROWSER_OUTPUT_DIR`        | `/tmp/penny-browser-output`    | Screenshot/video output                              |
| `BROWSER_ENABLE_VISION`     | `false`                        | Pre-enable coordinate tools                          |
| `BROWSER_ENABLE_DEVTOOLS`   | `false`                        | Pre-enable highlight/tracing                         |
| `BROWSER_ENABLE_NETWORK`    | `false`                        | Pre-enable route/proxy tools                         |
| `BROWSER_ENABLE_STORAGE`    | `false`                        | Pre-enable storage tools                             |

### Configuration admission and namespace changes

Browser reads the first existing fallback: `<evaluation cwd>/.env`, otherwise
`<home>/.pi/.env`. The files are alternatives, not merged. A defined process
value, including an empty string, wins over the selected file. Assignment parsing
retains trimming, paired quotes, first `=` and last repeated assignment; it does
not evaluate shell syntax or interpolate variables. `loadConfig` explicitly
refreshes a frozen snapshot; `getConfig` returns the last successful snapshot.

The sixteen owned settings use `BROWSER_*`; the executable setting is exactly
`BROWSER_EXECUTABLE_PATH`, not `BROWSER_BROWSER_PATH`. Boolean truth remains
case-insensitive `true` or exact `1`; timeout retains base-10 `parseInt` behavior.
Proxy username/password/bypass without a server do not create a proxy.
`BROWSER_ALLOW_UNSAFE` defaults to `false` and is not an authority grant.

At initialization and existing explicit refresh boundaries, presence of any of
the 21 exact old keys in `config-keys.ts` refuses Browser configuration: sixteen
old settings, two old test opt-ins and three old logger overrides. Empty, disabled,
dual, repeated and process-shadowed fallback assignments still refuse. Only the
same selected fallback content is inspected; an unreadable selected file refuses
without trying another file. Diagnostics name keys and replacements, not values
or private paths. Failed session refresh fences callbacks, local loading, commands
and dispatch even though Pi reports and swallows event-handler errors. Cleanup
remains available. This is snapshot admission, not a filesystem watcher.

Logger components are `browser`, `browser:config` and `browser:browser`, with
`PI_LOG_LEVEL_BROWSER`, `PI_LOG_LEVEL_BROWSER_CONFIG` and
`PI_LOG_LEVEL_BROWSER_BROWSER` overrides. Shared logger precedence and caching
are unchanged; unrelated extensions do not reject old Browser overrides.
Upstream settings such as `PLAYWRIGHT_BROWSERS_PATH` remain supported upstream
variables, not Penny legacy keys.

New disposable profiles use `/tmp/penny-browser-profile-<generated suffix>`;
the independent trace default is `/tmp/penny-browser-output/trace-<timestamp>.zip`.
Explicit configured paths are not rewritten. No profile, binding, database,
checkpoint, output custody or historical artifact is moved or adopted by the
namespace change. Changed catalog members and effective defaults can invalidate
existing generation/settings/management bindings. No reset/rebind/migration API
is provided; affected retained state requires separately authorized assessment
and a supported disposition, or stays refused.

## Browser Network Policy

`BROWSER_NETWORK_ALLOWLIST` is an immutable, process-level ceiling over
browser request destinations. It is parsed and canonicalized before any browser
context or page can be created.

- **Absent or empty:** unrestricted behavior, preserving existing installations.
- **Non-empty:** only destinations matching a listed pattern are permitted.
- **Empty effective intersection:** deny all network destinations. This is
  different from an absent/empty configured list.
- Entries are comma-separated. Limits are 64 entries, 512 characters per entry,
  and 8,192 total characters. Malformed or over-limit configuration fails
  closed during extension initialization.

### Pattern grammar and canonical matching

| Pattern                         | Meaning                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `example.com`                   | Exact host, any supported network scheme and port           |
| `*.example.com`                 | Proper subdomains only; it does **not** match `example.com` |
| `example.com:8443`              | Exact host and port, any supported network scheme           |
| `https://example.com`           | HTTPS exact host on its default port, 443                   |
| `wss://*.example.com:9443`      | Secure WebSocket subdomains on port 9443                    |
| `127.0.0.1:8080` / `[::1]:8080` | Canonical IPv4 or bracketed IPv6 literal                    |

Supported schemes are `http`, `https`, `ws`, and `wss`. Scheme matching is
case-insensitive; DNS names are lowercased and internationalized names use URL
punycode canonicalization. URL paths, queries, fragments, credentials, regexes,
and partial-string wildcards are invalid in patterns. Ports are decimal
integers from 1 through 65535. A scheme without an explicit port means that
scheme's default port. Matching is against the parsed URL authority, never a
substring, and no private-network or loopback exception is implicit.

### Registered per-invocation narrowing

Per-invocation narrowing is implemented only for catalog-agent phases executed
by Penny's TypeScript orchestration host. A phase may carry an optional
`browser_network_allowlist` in its immutable `PlaybookRegistration`. The list
must already be frozen, canonical, sorted, and duplicate-free; an explicitly
empty registered list means deny all. Ordinary shipped registrations omit the
field and retain their existing browser behavior.

The canonical registration digest includes the exact list when registered and
preserves the prior digest shape when absent. One pure versioned contract,
`apps/orchestration/src/browser-policy-contract.ts`, owns pattern parsing,
canonicalization, list bounds, carrier shape, and the 128-character identity
bound for both host and consumer. `WorkerExecutor` projects the same immutable
list into worker invocation metadata and, immediately around
`ModelClient.runAgent`, binds a host-generated run scope and worker invocation ID
in a shared Node `AsyncLocalStorage` carrier. `PiAgentClient` requires that exact
registration/state/owner/worker/list binding before resource loading or
`createAgentSession`; a missing, foreign, widened, or forged carrier fails before
session creation. No test-only carrier is accepted by production code.

Pi's Browser extension captures the same binding while the session is created
and uses it for every tool/page action through session shutdown. Local disposable
sessions receive separate browser processes, contexts, pages, and tab lists.
Persistent registered workers instead share an explicitly provisioned own-role
host only when its immutable policy matches their effective policy. Every local
runtime captures its own callback/cleanup scope, including callers without a
registered policy; neither ordinary nor persistent shutdown closes sibling scopes. A
browser/tool close retains the immutable binding so a live scope cannot widen;
only host-owned session retirement reclaims it. Completed sequential sessions
do not consume the manager's bounded set of 128 concurrent bindings.

Task or prompt text, tool arguments, trust profiles, page content, runtime state,
and environment mutation cannot select or alter this phase policy. Direct Pi
sessions and non-orchestration subagent paths do not gain a per-invocation policy
from this mechanism. The effective restricted policy is always `process ceiling
∩ registered invocation policy`, so registration cannot widen the process
setting and an empty intersection denies all.

### Enforcement coverage

Restricted contexts install the effective policy before external navigation.
Playwright context routing mediates direct HTTP(S) navigation, subresources,
and frames. A per-page Chromium DevTools Protocol request guard independently
checks every redirect hop; popup requests use bounded one-hop mediation until
that guard is attached. `routeWebSocket` separately mediates WebSocket
handshakes.

Service workers are blocked, and dedicated/shared workers are refused in
restricted contexts. This is deliberate fail-closed behavior: Playwright can
route ordinary worker fetches but cannot reliably disable worker-realm
WebTransport before worker code runs, so the extension does not claim a worker
egress boundary it cannot enforce. Persistent downloads are disabled, and
page-level WebRTC and WebTransport constructors are disabled and verified on
the bootstrap page before external navigation. Restricted policy installation
and per-page CDP attachment each have a five-second admission bound.

Each scope retains Chromium's real `ChildProcess` handle through one validated
Playwright implementation boundary and observes browser disconnect and process
exit. A per-scope single-flight launch and lifecycle mutex serialize bootstrap,
page/context mutation, restart, and cleanup without serializing different
scopes. Concurrent first use therefore shares one launch. Cleanup closes
admission before waiting for an in-flight launch or page operation, then checks
every process owned by that scope before retiring it. Launch fails closed before
context creation if process ownership cannot be established. A setup failure
retires only that launch's owned resources. If graceful cleanup exceeds five
seconds, cleanup sends `SIGKILL` through every live owned process handle and
waits for exit. A scope is not removed and cleanup is not reported complete when
termination cannot be confirmed; the retained state can be retried and blocks
further scope use.

Operations that can bypass or supersede these controls are refused while the
current invocation is restricted:

- page request route/unroute tools (page routes outrank context routes);
- proxy mutation and raw proxy reachability probes;
- arbitrary unsafe Playwright/Node.js execution and raw-browser access;
- restricted browser launch when any process/runtime proxy is configured.

Staged tool loading remains additive. Loading a network or unsafe tool does not
authorize it: the policy is checked again at execution time.

### Residual boundary

This is an enforceable **browser request URL-authority** boundary, not an
operating-system network sandbox. In particular, it does not pin DNS answers or
claim to mediate Chromium's own launch/background traffic, speculative DNS or
socket setup that carries no HTTP request, external protocol handlers, proxy
transport, browser vulnerabilities, or other processes. A permitted DNS name is
therefore authorized regardless of the IP address to which it resolves. Use an
OS/container egress firewall and controlled DNS in addition to this policy when
the physical remote IP or all process traffic must be constrained.

Denials use bounded structured reason codes and log only canonical
scheme/host/port destinations plus a hashed scope tag—never URL credentials,
paths, queries, fragments, request bodies, or response payloads. Restricted
browser errors are similarly sanitized, and network-observation tools reduce
captured URLs to canonical destinations.

## Proxy Support

Route all browser traffic through an HTTP or SOCKS proxy for controlled test environments, traffic inspection, or corporate-network access.

| Env Var                  | Default | Description                                                              |
| ------------------------ | ------- | ------------------------------------------------------------------------ |
| `BROWSER_PROXY_SERVER`   | (none)  | Proxy server URL. e.g., `http://127.0.0.1:8080` or `socks5://proxy:1080` |
| `BROWSER_PROXY_USERNAME` | (none)  | Username for HTTP proxy auth                                             |
| `BROWSER_PROXY_PASSWORD` | (none)  | Password for HTTP proxy auth                                             |
| `BROWSER_PROXY_BYPASS`   | (none)  | Comma-separated domains to bypass proxy. e.g., `localhost,127.0.0.1`     |

## HTTPS Certificate Handling

By default, Playwright rejects invalid HTTPS certificates (self-signed,
expired, etc.). For security testing this is often too strict.

### Option 1: Install the proxy CA certificate (recommended)

Install the inspection proxy's CA certificate into the NSSDB used by Playwright Chromium, then verify the certificate is listed:

```bash
certutil -d sql:$HOME/.pki/nssdb -A -t "CT,C,C" -n "Local Proxy" -i "$PROXY_CA_CERT"
certutil -d sql:$HOME/.pki/nssdb -L
```

This preserves TLS verification while trusting the configured local proxy.

### Option 2: Disable TLS verification (fallback for security testing)

If you need to navigate to test environments with self-signed certs
that you don't want to install, set:

```bash
BROWSER_IGNORE_HTTPS_ERRORS=1
```

**Security warning:** this is a security risk in production. Enable it only for explicitly authorized test environments.

### Example: Route through a local inspection proxy

```bash
BROWSER_PROXY_SERVER=http://127.0.0.1:8080
```

Set it in `.env` at the project root, or export it before running Penny.

### Example: Route through an authenticated corporate proxy

```bash
BROWSER_PROXY_SERVER=http://proxy.corp.example.com:3128
BROWSER_PROXY_USERNAME=alice
BROWSER_PROXY_PASSWORD=hunter2
BROWSER_PROXY_BYPASS=localhost,127.0.0.1,*.internal.corp
```

### Proxy Tools

Three tools manage and inspect the proxy configuration:

- **`browser_get_proxy_info`** — Returns the current proxy config (server, username, bypass). Does not include the password.
- **`browser_check_proxy_reachable`** — TCP-probes the configured proxy and returns reachability plus latency.
- **`browser_set_proxy`** — Switches between direct browsing (`action="off"`) and an explicit proxy (`action="custom"`). Changing the proxy closes the current browser so the next navigation relaunches with the new setting.

These tools are always available regardless of `BROWSER_ENABLE_NETWORK`.
Proxy mutation and reachability probes are nevertheless refused in restricted
network-policy scopes; proxy information remains read-only and available.

### Graceful Degradation

If `BROWSER_PROXY_SERVER` is **not set**:

- Browser launches without a proxy (existing behavior, no breakage)
- `browser_get_proxy_info` returns `proxy: null`
- `browser_check_proxy_reachable` returns `reachable: false` with "No proxy configured"
- All other Browser tools work as before

If the proxy server is **set but unreachable**:

- Browser launch may fail (Playwright's default behavior)
- `BrowserManager.cleanup()` bounds graceful close, force-kills the owned
  Chromium child process on timeout, and fails truthfully if exit is unconfirmed

#Source changes require a matching orchestration rebuild and a **fresh Pi/service
process** before compiled-dependent tests or runtime qualification. `/reload` alone
does not establish replacement of cached compiled modules. Do not mix generations
or bypass the shipping guard. Package installation, browser execution, retained-state
access and activation each retain their separate authorization gates. The browser
engine is Chromium; Playwright remains the genuine controller library/CLI and
provisioning dependency.

## Architecture

The proxy is set when `BrowserManager` calls
`chromium.launch({ proxy: { server, username, password, bypass } })`. The launch
setting applies to all browser contexts and pages.

The configured environment proxy is the default. A runtime override set through
`browser_set_proxy` takes precedence and applies after the browser relaunches.

## Active Tool Loading

In a trusted, unmarked terminal session with Pi's `tool_search` active, the browser core and `browser_load_tools` start deferred. Search for a browser capability such as opening a page, or for the loader when you need an add-on group. The loader enables the browser core and the requested groups; add-on tools are not individually searchable. Load the narrowest needed group.

`BROWSER_ENABLE_NETWORK`, `BROWSER_ENABLE_STORAGE`, `BROWSER_ENABLE_VISION`, and `BROWSER_ENABLE_DEVTOOLS` add their corresponding groups when the loader runs in a discovery session. Without `tool_search`, the primary keeps the browser core and those configured groups active at startup as before. Existing browser runtime restrictions apply in both modes.

Spawned workers are not subject to the primary reduction. Their explicit tool allowlists remain authoritative and the loader never broadens them.

## Tool Categories

- **core** — navigation, tabs, snapshots, screenshots, resize, close, wait
- **interact** — click, hover, drag, text input, form controls, dialogs, batch form fill
- **diagnose** — page evaluation, console, request observation, assertions
- **storage** — localStorage, sessionStorage, cookies
- **network** — route interception and proxy control
- **files** — PDF export and file upload/drop
- **vision** — coordinate interaction
- **devtools** — highlights and tracing
- **unsafe** — arbitrary Playwright/Node.js execution; never load by default

## Screenshot metadata

`browser_screenshot` reports the encoded image's pixel width and height, not
CSS viewport dimensions. Full-page, element, fractional clipping and device-scale
captures may differ from the viewport. PNG/JPEG MIME type is checked against the
requested encoding; file path and size still describe the saved output.

The shared disposable/owner callback validates PNG signature, chunk boundaries,
CRCs, IHDR and terminal IEND, or JPEG segment/frame/scan boundaries through EOI,
before returning dimensions. It supports Chromium's non-interlaced 8-bit RGB/RGBA
PNG and 8-bit baseline/progressive Huffman JPEG. Malformed, truncated or unsupported
framing throws `SCREENSHOT_IMAGE_INVALID`, without viewport/zero fallback or recapture.
This is encoder-output metadata validation, not a general image decoder: compressed
pixels and optional metadata semantics are not decoded. Owner validation precedes
its authorized output sink; disposable Playwright may already have saved the capture
when validation fails. Existing output-path authorization and custody are unchanged.

The PRIMARY delivery adapter retains its narrower path/size/format result; it does
not expose the callback's dimensions, MIME type or generic details. The mapped
`tests/integration/screenshot-callbacks-live.test.ts` checks actual saved images with
Chromium's independent `createImageBitmap` / `Image.decode` APIs, native SDK callbacks,
device scales 1 and 2, owner refusals, and PRIMARY output retirement/sibling isolation.

## Accessibility snapshots

`browser_snapshot` returns the existing structured `SnapshotNode` tree using
Chromium's native accessibility roles, computed names and states, not a DOM tag map.
It uses Playwright's public `newCDPSession(exactPage)` and the fixed typed
`Accessibility.getFullAXTree` operation. The session detaches before the callback
settles, including on validation failure. No raw protocol operation or target ID is
exposed to callers, and persistent snapshots use the already-authorized owned Page.

The root is now Chromium's `RootWebArea`, not a synthetic `body`. Native ignored
containers are omitted and exposed descendants promoted. Chromium determines
accessibility-hidden membership, including CSS and `aria-hidden` ancestors; this
is not an on-screen/viewport visibility or clickability test. Hidden referenced
labels may still contribute to an exposed control's accessible name. Shadow content
is included; **iframe documents are not traversed**, even when same-origin. Names,
roles and exposed structure can differ across Chromium versions.

Capture is capped at **native AX depth 8** (root depth 0, including ignored
containers), not DOM depth. Output retains at most 30 exposed children per node,
500 nodes and 100 UTF-16 code units per text field. The optional `depth` further
limits the projected tree (`1` means root only). `nodeCount` counts the bounded
projection after this caller limit, not the whole document. `truncated` reports
structural frontiers, text clipping and caller-depth omissions. Validation refuses
more than 15,000 native nodes or malformed/duplicate/cyclic reachable data; this
check occurs after Chromium materializes the CDP response, not as a browser-memory
quota. Owner operation/output budgets still apply unchanged. Native query,
validation or detach failures return `tree: null` with the fixed safe
`snapshotError: SNAPSHOT_NATIVE_CAPTURE_FAILED`; there is no DOM fallback or retry.
Explicit `browser_snapshot` sets `isError: true` (owner outcome `ambiguous`,
code `BROWSER_TOOL_REPORTED_ERROR`), never successful empty-tree capture. Actual native
detach remains inside callback settlement.

Additive response metadata is shared by explicit snapshots and **all** embedded
navigation snapshots (`navigate`, back, forward, reload): `nodeCount` counts returned
nodes; `truncated` is always a boolean; `snapshotError` is present only on capture
failure. Capture failure has a null tree, zero nodes and `truncated: false` (no
projection), not a claim of complete coverage. A complete ordinary projection reports
`truncated: false`. Text and details agree in disposable and direct owner callbacks.
Navigation retains its existing `snapshot` tree field and navigation metadata shapes;
its details now also include the tree and capture status. The typed `NavigationResult`
models these payloads; manager `NavigateResult` remains action-only metadata.

A successful navigation remains successful even if its subsequent capture fails:
`snapshotError` is auxiliary, not a reason to replay navigation. Use a separate snapshot
if another capture is wanted. PRIMARY's existing generic adapter still omits details;
it preserves navigation metadata in text and maps an explicit owner-reported snapshot
failure to the same safe text status and `isError: true`. It does not recover private
wire diagnostics or alter other owner errors. All returned page strings remain
untrusted data.

The mapped `tests/integration/snapshot-callbacks-live.test.ts` cohort exercises fresh
SDK callbacks, an independent public ARIA snapshot and DOM observations, real hover
reveal, owner foreign/stale refusals, and PRIMARY/owner IPC with sibling isolation.
It also injects native query, validation and detach failures through real registered
SDK/owner callbacks, checks detach settlement and safe text/details, independently
counts exactly one loopback HTTP navigation after each capture failure, and checks
large real DOM truncation versus complete output across navigation/history/reload.
PRIMARY additionally exercises actual over-limit native validation failure.
It uses contained Chromium/loopback fixtures with model networking disabled.

## Sequential dialogs

Use separate, awaited calls; do not schedule a waiting handler in parallel:

```text
browser_handle_dialog({action:"accept", promptText:"example"})
browser_click({selector:"#prompt"})
browser_handle_dialog({action:"status"})
```

The first call returns promptly: `state: armed`, `armed: true`, `handled: false`.
It does **not** claim a dialog exists or has been handled. The next browser callback
consumes the arm, even if it finds no dialog. Any non-lifecycle callback on that exact
Page in the same caller/attachment scope can use it, including checkbox, select and
coordinate interactions. Reads also consume it; navigation, reload, tab creation/switch/close
and browser close cancel it before entry. Trigger immediately;
then query `status`, which does not arm or consume a policy. `not-observed` means the
nominated callback finished without an observed dialog; there is no future-dialog wait
or timer. Delayed dialogs arriving after that callback default to dismissal.

`accept`/`dismiss` replaces any unused arm; `cancel` explicitly clears it. Only the
first dialog on the armed Page during the trigger callback uses the policy; later
dialogs and other-page/out-of-callback dialogs dismiss. Explicit accept also supports
`beforeunload` when the browser actually emits it during the nominated callback (for
example, a user-gesture click that navigates). Navigation/reload tools still revoke the old
arm; ordinary close does not request Playwright's `runBeforeUnload` mode. This is explicit
first-dialog authority, not proof of causal attribution to the click: an unrelated page
script firing during the callback cannot be distinguished. Arm only when anticipating
a dialog on that page. Status describes the most recent page dialog:
`handled: true` only after the actual accept/dismiss acknowledgment, with `action`,
`dialogType`, `message` and `source: policy | default`. `idle`, `cancelled`,
`not-observed` and `failed` do not confirm handling. Already-dismissed dialogs cannot
be recovered: click-then-arm is not retrospective handling. No trigger is replayed.

Arming is Page/caller-local, never a profile/global-tab policy. Cancellation and
session shutdown/reload withdraw unused accepting authority; it cannot migrate to a new tab
or runtime. Cancellation does not undo an accept/dismiss already sent. Use serial calls
while armed. Parallel dialog control/armed callbacks refuse rather than substituting a target. Dialog acknowledgments are awaited within
the real trigger callback; action and dialog failures remain errors, including failures
after a possible effect. Other legitimate Page listeners are not removed; competing
handlers may cause a genuine error, not fabricated success.

Persistent control uses the existing operation/target authorization and one attachment-local
`PageDialogs`, never the process-global browser manager. The original arm's current grant,
target custody and signal, plus the trigger's current grant/custody and signal, are rechecked
at consumption. Removing the dialog grant through PRIMARY refresh therefore prevents a
previously armed accept. Status/cancel require the same exact live owned handles. Retention
removes old policy/listeners; transfer installs fresh idle state under fresh target IDs.
Caller retirement fences acceptance before cleanup and drains actual acknowledgments inside
the registry's existing callback lifetime. No grant, transport or deferred callback is added.
Existing accept/dismiss shapes mean **arm before trigger**; status/cancel are additive actions.

## File transfer

In disposable mode, `browser_file_upload` selects files in an ordinary file input.
`browser_drop` transfers readable regular files through Playwright's native path API
and dispatches one synthetic `drop` event with a DataTransfer. Binary, multiple and
zero-byte files retain native names, sizes, MIME types and modification times. MIME types
are browser metadata, not content validation. Paths must be absolute; directories and
nonregular files are refused. An empty path list dispatches an empty drop.

Drop preparation checks every file and drains native File streams sequentially without
whole-file JS/base64 buffering before dispatch. It releases detached temporary inputs and
handles on success or failure; it does not change ordinary input selection. This uses native
file references, not immutable snapshots: do not modify source files during transfer.
Success confirms event dispatch, not application/server acceptance. A dispatch/cleanup error
may follow an effect; no callback is automatically replayed.

Persistent `browser_file_upload` **and** `browser_drop` refuse before callback entry
or filesystem probes with `BROWSER_OWNER_FILE_GRANT_REQUIRED`. Tool grants and paths are
not owner file grants; there is no staging API, fabricated empty-file success or disposable
fallback. See the [owner file boundary](OWNER.md#owner-file-boundary).

## Opt-in PRIMARY persistent browsing

Default browsing remains disposable. PRIMARY Pi can use an explicitly provisioned,
already-started local host with `--browser-primary <binding-id>`; this is not an environment
role label or a profile path. The private canonical SQLite management record authenticates
admission and pins the actual config origin, settings and network policy. Missing,
unavailable or incompatible persistent selection refuses—never a fresh browser/account.
Extension loading does not provision, start, log in or stop the host.

Use `/browser-use persistent|disposable|check|test` to select ordinary persistent browsing,
a clean disposable context, clean application checking, or an explicit own-role test profile.
`test` additionally requires `--browser-test-profile <test-binding-id>`. Caller shutdown,
reload and tool close retire only its owned pages/output, not the shared browser. Browser-wide
stop is an explicit operator management operation, recoverable from a new authorized process.

See [owner provisioning, lifecycle and shared caller APIs](OWNER.md#primary-provisioning-recovery-and-selection)
for the exact typed operator workflow and required budgets. First navigation/snapshot has an
owned target without an extra `new_page` call. Staged loading preserves pages and the owner
checks fresh actual SDK grants on every action. PNG/PDF output is bounded, private same-host
temporary evidence, cleaned on caller retirement (including abrupt process death); copy needed
evidence to ordinary artifacts before closing/reloading. Persistent input uploads/file drops, caller-selected
output paths, unsafe code, proxy tools and tracing remain explicitly refused, without fallback.
Direct/subagent callers now consume this session's host-only dispatcher and resolve their own
already-provisioned role profile within the admitted PRIMARY namespace/config origin. The
PRIMARY profile is never forwarded to a role. Single, parallel and chain use the same owned
runner, with exact YAML tools and private-descriptor readiness before child connection.
Explicit clean/disposable workers remain separate disposable processes. Missing backing hosts
produce typed tool errors without changing YAML exposure or falling back to a fresh browser.
Closing direct leases stay session-tracked until revocation settles; rejected retirement remains
observable on shutdown. Shutdown awaits all child retirements even if PRIMARY/scoped cleanup
fails, then reports the original failure or an `AggregateError` retaining all failures. It never
reports clean shutdown merely because another cleanup rejected first.

### Registered same-process workers

The skill tool obtains the session-owned dispatcher from its actual SDK context and passes it
through private `OrchestrationServiceOptions.browserDispatcher` to the default `PiAgentClient`.
Generic children reuse that client. Independent services without a supplied dispatcher stay
disposable/unconfigured; anonymous custom clients without Browser tools do not
receive catalog browser identity. No capability enters prompts, checkpoints, environment or
model-visible tool parameters.

`BrowserDispatchLease.join()` returns worker-only `caller` and `ready(actualTools, signal)`;
the dispatcher retains activation/revocation custody. The caller is captured before extension
loading. Actual active tools and final conversational declarations must equal YAML, or exactly
the admitted registration subset, before activation/provider dispatch. Native tool-less
compaction and summaries retain their existing behavior. Unavailable hosts preserve the exact
tool surface and return typed call errors without fallback.

Lookup preserves DIRECT's exact-YAML rule. Registered lookup additionally checks the actual
immutable policy carrier against the process ceiling and selects only an already-provisioned,
own-role compatible record. Missing, ambiguous or incompatible records refuse. Explicit
registered `[]` is deny-all: persistent configuration currently cannot represent that policy,
so it refuses with `BROWSER_PERSISTENT_DENY_ALL_UNSUPPORTED`; clean/disposable deny-all remains
enforced. No role/policy is selected from task content, browser parameters or environment labels.

Native synthetic tests cover the real service/engine/worker/default-client path, four/six-worker
overlap, owned targets/popups, cancellation/readiness fences, policy/subset refusals, authenticated
test separation and local callback/shutdown isolation. Credential rotation and catalog operator
rebinding remain unimplemented. Catalog content/ctime changes still refuse pending operator
assessment; this join does not silently adopt an edited/recreated role. This is not real-account,
live-provider, production-capacity or full BW-004 qualification.

### Persistent launcher prerequisite

`persistent-launch.ts` remains a host-only launch prerequisite. Its owner establishes
exclusive directory custody and trusted context before use.

The adapter starts without restored pages, installs the same request guards as
`BrowserManager`, then creates a controlled blank page. It retains profile data;
recovery does not restore the old tab workspace. The private vendor argument
builder is isolated in `persistent-launch-compat.ts` because ordinary persistent
startup can restore requests before returning to the caller. The adapter checks
the installed Playwright version/core hash and prelaunch Chromium version and
refuses an unqualified combination rather than copying a switch list or falling back.
The configured executable/wrapper and its target must be trusted, stable across
probe and launch, and host-qualified. Before readiness, the launcher independently
checks the launched browser's reported version and returns that observation, not
the separate `--version` probe. Mismatch closes/retains the exact owned child and
quarantines the owner's directory with prior version evidence invalidated; even
confirmed exit does not permit automatic restart. This check cannot undo a profile
migration already performed by an incompatible executable.

Current tests qualify Linux, Playwright 1.60.0 and Chromium 148.0.7778.96 with
headless/headed startup, configured binary, authenticated HTTP proxy/bypass, TLS,
retained login/preferences, and compatible crash recovery. This is component
qualification, not support for every Chromium build or profile migration.

Populated state requires a supported browser-written `Last Version` or the
owner's record of the last successful launch of that exact directory. The SDK's
headless shell writes no `Last Version`, so its owner must persist the returned
`browserVersion` and supply `previousBrowserVersion` on restart. A requested
executable version or caller claim is not that evidence. Unknown versions refuse
before launch without rewriting profile data. Unrestricted profiles retain
stored service workers; restricted use refuses stored workers because the
installed registration block does not stop their existing network activity.

`close()` reports actual owned-child exit and browser disconnect, not merely a
signal attempt. The owner must retain custody when termination is unconfirmed
and quarantine `sdk-unobserved` launch failures. The component never steals a
browser lock, deletes profile state, or authorizes a raw context for workers.
The URL-authority and background-traffic limitations above still apply.

Run the controlled component tests separately from the existing release route:

```bash
PENNY_BROWSER_TESTS=1 bunx vitest run --config tests/vitest.integration.config.ts tests/integration/persistent-launch-browser.test.ts --retry=0
```

## Testing

The ordinary route reports browser-backed suites as skipped unless explicitly
authorized:

```bash
cd .pi/extensions/browser
bun run test:unit
bun run test:integration
bun run test:e2e
```

Browser integration/E2E requires exact `PENNY_BROWSER_TESTS=1`. The local SDK
shutdown/exit cohort independently requires exact `PENNY_BROWSER_LOCAL_EXIT_TESTS=1`;
neither enables the other or authorizes model/network qualification. Presence of
the corresponding old gate fails explicitly even when empty, disabled or dual.
Absent/disabled cohorts are **NOT RUN**, not qualification passes.

The release boundary has a separate fail-closed route:

```bash
PENNY_BROWSER_TESTS=1 bun run test:browser:release
```

`test:browser:release` fails when the opt-in flag or an executable Chromium is
missing. It runs the protected loopback integration and registered-tool E2E
files with retries disabled, so a first-attempt forbidden-sink leak cannot turn
green on retry. These tests use loopback servers only; the opt-in does not
authorize external network access.

Source changes require a matching orchestration rebuild and a **fresh Pi/service
process** before compiled-dependent tests or runtime qualification. `/reload` alone
does not establish replacement of cached compiled modules. Do not mix generations
or bypass the shipping guard. Package installation, browser execution, retained-state
access and activation each retain their separate authorization gates. The browser
engine is Chromium; Playwright remains the genuine controller library/CLI and
provisioning dependency.

## Architecture

```
index.ts (entry)
  └─ caller-adapter.ts           — original typed definitions; callback routing
       ├─ BrowserCaller → authenticated BrowserOwnerHost → owner executor/targets
       └─ BrowserManager        — captured disposable callback/cleanup scope
            └─ tools/           — reused tool modules
            ├─ navigate.ts
            ├─ core.ts
            ├─ click.ts
            ├─ tabs.ts
            ├─ evaluate.ts
            ├─ input.ts
            ├─ dialogs.ts
            ├─ storage.ts
            ├─ pdf.ts
            ├─ testing.ts
            ├─ routes.ts
            ├─ vision.ts
            └─ proxy.ts  (proxy configuration + reachability)
```

## Security Notes

- **Proxy password** is read from env and used in launch but **never returned** by `browser_get_proxy_info`.
- Proxy bypass list is optional; use it for internal hosts that should connect directly.
- If using a corporate proxy with NTLM/Kerberos auth, prefer the username/password fields over embedding in the URL.
