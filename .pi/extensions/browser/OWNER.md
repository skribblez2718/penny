# Persistent-profile owner component

The registered PRIMARY tools can opt in to an explicitly provisioned, already-started
persistent host. Without that configuration they retain the disposable path. Direct/subagent
and registered `PiAgentClient` callers join through the owning session's dispatcher.
This is local browser
infrastructure, not a workflow scheduler, production rollout or account-login service.
The owner supplies attachment-owned targets, reused callbacks and host attention retention.

## Host contract

- Provision explicitly with `provisionOwnerProfile(options, binding)`. Use Penny's
  canonical state root (the default) or an operator-configured private root outside
  tracked project content. The configured parent must exist. There is no raw path,
  namespace, role or purpose selector on the transport.
- `ProfileIdentity` binds namespace, provisioned role binding, purpose and logical
  profile ID. Its SHA-256 directory name is not an authority token. Role renames
  cannot adopt old authentication. Missing or replaced data directories are not
  recreated. Roots/directories require owner-only `0700`; SQLite, WAL and SHM use
  the existing `OwnerSqliteDatabase` custody checks and `0600` permissions.
- Compose the real `BrowserContextBoundary` from authoritative host records.
  `startOrReconnectProfileOwner()` requires its opaque capability before opening
  state and compares role/profile/purpose/policy/settings. Host `settingsId` must
  identify the actual immutable launch/security settings; do not reuse it for a
  changed executable, proxy, TLS or headless configuration. No capability may be
  reconstructed from JSON, environment identity, task text or a role claim.
- Run the winning owner in a host process whose lifetime is independent of Pi
  session replacement. An atomic SQLite transaction changes `stopped` to `starting`
  before launch. Other candidates return the existing generation and
  `lastKnownPhase`, **not proof of liveness or a new launch grant**. Request actual
  status from that exact endpoint. Startup may still be in progress; reconnect
  waits/cancellation belong to actual host policy, not an internal retry loop.
- `listenProfileOwner()` binds only a filesystem Unix socket below the private
  root. It never unlinks a pre-existing endpoint. Linux socket path length may
  require a shorter configured private root; there is no TCP/CDP fallback.
  `OwnerTransportPolicy` is mandatory host/operator input: frame bytes, concurrent
  short-lived connections, idle timeout and request timeout. It is not a browser
  worker cap, scheduler or whole-task queue.
- Host-only `transport.grant(authority)` delegates a random credential to an actual
  opaque capability held in memory. Deliver it over an already trusted host channel,
  never through model text, tool output or raw argv. Later adapters must bind this
  delegation to their exact admitted dispatch/grants and revoke it on retirement.
  Every message revalidates that capability against current host records. Revoking
  either the transport grant or dispatch invalidates further use. **The host MUST issue a
  distinct opaque authority per independent worker.** Multiple credentials for the same
  authority are aliases of one attachment lease, not independently revocable workers:
  revoking/detaching one retires their shared attachment. Do not grant such aliases to
  independent workers. This component does not redesign credential lifecycle.

## Narrow transport

The private client is `requestProfileOwner(options, credential, policy, operation,
attachmentId?, signal?)`. It derives the endpoint from validated private state and
checks socket type, owner and mode. Server identity comes from that protected local
endpoint plus the private generation/server credential; a local address alone is
not authentication. The supported messages are canonical UTF-8 JSON, one
newline-terminated frame per connection, **followed by request EOF** (client write-half-close).
The server retains its write side for the correlated reply, and neither side accepts
a frame prefix before EOF. Clients must send `socket.end(encodedFrame)`, not just
`write()`. Both fragmented and single-chunk extra records/data, duplicate keys,
additional fields, malformed encoding and oversized frames refuse before attachment
effects. Fragment buffering is bounded and linear; parsing happens once at EOF.
Sockets have host-supplied idle and total request bounds. Incomplete cancellation or
no-EOF timeout has no attachment effects. Cancellation after a complete frame and
EOF, including a full close that sends EOF, is unconfirmed: a lost response never
proves that a mutation did not happen.

Only `status`, `attach` and own-attachment `detach` exist on the wire. Attach uses
`owner.targets`, the same authoritative registry used by the local executor and host
boundary resolvers. Repeated attach on a live capability returns its same attachment;
independent workers require distinct host-issued capabilities. Detach fences the identity
before asynchronously closing only its owned targets. A later explicit attach gets a new
identity; stale/cancelled leases cannot silently rebind. Unknown/foreign/duplicate detach
refuses. Unconfirmed page closure reports `BROWSER_ATTACHMENT_CLEANUP_UNCONFIRMED`, not
success. No browser stop, profile reset, deletion or execution RPC is exposed. `browserFor(authority)` borrows live
resources for trusted host composition only; downstream target and tool layers must
still call the boundary's operation/target authorization and existing browser guards.

`await transport.revoke(credential)` revokes that delegation and retires its exact
attachment, including when the dispatch capability has already been revoked.
`transport.close()` withdraws exposure, revokes grants and retires their attachments
without releasing browser custody. Failed cleanup remains observable and retryable on
that transport object. The host may reopen exposure on the same owner. Caller process
exit/reload is not operator stop. Full-host shell/extension users are not isolated
by browser credentials or these filesystem checks.

## Target and execution composition

Construct one `OwnerTargetRegistry(retirementMs)` before issuing capabilities. Supply its
`resolveAttachment(id)` and `resolveTarget(id)` as the corresponding
`BrowserContextHost` callbacks, and pass that same registry as `ProfileOwnerOptions.targets`.
The winning `PersistentProfileOwner` binds it once to its exact generation/boundary.
Never reuse a registry in a replacement owner generation. The default `owner.targets`
can instead be referenced through host closures once the owner exists. Default retirement
waiting derives from the supplied launch timeout; a zero launch timeout still supports the
owner/launcher, but target attachment requires an explicit positive retirement policy.

Host/caller join points:

- `owner.targets.attach(authority)` returns an opaque in-host cleanup lease with
  `attachmentId`, `status()` and `retire(reason)`. Its reduced authority permits cleanup
  of that exact allocation after caller revocation, **not** further page operations.
  Retirement fences first, closes only owned pages and observes actual `isClosed()` state
  and native target absence. Confirmation also requires all admitted callbacks to settle:
  closing a page cannot cancel a captured shared `BrowserContext` mutation. The registry
  holds actual work lifetime even after execution timeout/cancellation returns. It returns
  `cleanup: confirmed | unresolved`; unresolved custody remains fenced and the exact lease
  can be reconciled after work settles. A timeout stops waiting, not the underlying work.
  Duplicate completed retirement refuses without effects.
- `activeTarget(authority, attachmentId)` returns only the caller's active ID or `null`.
  Closing the active page never silently chooses another page. IDs are random, never
  indexes; handles from closed pages/retired attachments cannot target replacements.
- `createOwnerToolExecutor(registry, config, policy)` consumes the original registrars
  through the browser-local `BrowserToolSink`, with a typed `BrowserToolManager` view.
  `tools/definition.ts` preserves exact TypeBox-derived parameters, details and update types
  while omitting the unused Pi `ExtensionContext` from browser callbacks only. Ordinary Pi
  registration still invokes the sole schema-preserving `registerTool` seam in
  `.pi/lib/pi-tool-registration.ts`; no other project callback contract is weakened.
  Schemas and callback behavior are reused, including tab/storage/error behavior.
  Snapshot/screenshot page algorithms are shared with disposable `BrowserManager`, not
  reimplemented; PDF uses the same callback with explicit host-selected owned output mode.
- `executor.execute(authority, request, params, signal?)` and each guarded
  `definitions[i].execute(authority, request, params, signal?)` need **no SDK context**.
  Request metadata uses the existing closed `BrowserContextRequestSchema`:
  `operation`, `correlationId`, `attachmentId`, `targetId`. Arguments are data-only cloned,
  bounded and validated against that operation's exact schema even for direct
  `definitions[i].execute(...)` invocation. Definitions expose only the guarded wrapper.
  Live owner, capability, actual operation grant and owned attachment/target are rechecked
  before dispatch and at manager access. No JSON identity becomes a capability.
- Low-level attach creates no page. PRIMARY, direct and registered host admission call the host-only
  `targets.initialize(authority, attachmentId)` once, creating an owned blank target without
  requiring a model-visible new-page call/grant. It is never a stale-target repair. Other
  low-level clients allocate with granted `browser_new_page` and `targetId: null`;
  page commands require their explicit returned target ID. List is attachment-local.
  Switch/close IDs must agree with control metadata. The launcher's initial blank page
  stays host-owned; neither it nor a mutable global active tab is a fallback.

`OwnerExecutionPolicy` requires actual host/operator `operationMs`, `maxInputBytes` and
`maxOutputBytes`; there are no default worker counts or whole-task profile queues. Calls
on independent attachments overlap. A command pins its target for its whole callback,
so reordered replies or concurrent active-tab changes cannot redirect it. Popup custody
comes from actual Chromium target/opener IDs, including nested and not-yet-published
popups. Fixed internal `Target.getTargetInfo`, `getTargets` and orphan `closeTarget`
operations reconcile late publication without trusting private Page fields or
caller-supplied native IDs. Public page enumeration only reconciles exact metadata
identities; it never selects a page by position. Closure is confirmed against fresh native
target metadata as well as observed Page closure. Existing launcher guards are reused;
no raw-CDP dispatcher is exposed. Independent top-level creation
and known window-name collisions are qualified on the installed Chromium, not promised
as a universal browser/script sandbox.

Persistent `browser_handle_dialog` reuses the sequential arm-before-trigger contract.
Each attachment owns a `PageDialogs` instance with exact Page observers. Its accepting arm
retains an owner-local revalidation closure, not a serialized grant: both the original
control request and the nominated trigger must still pass current operation, attachment
and target authorization when the dialog arrives. PRIMARY refresh cannot preserve accepting
authority for a removed dialog grant. Foreign/stale handles fail before entering the state.
`registry.run` wraps actual callback and dialog acknowledgment settlement together, inside
existing operation/correlation tracking; its outer timeout/cancellation wrapper remains
conservative. Retirement fences the manager synchronously and cleanup drains acknowledgments.
Attention retention detaches only the old manager's owned listeners and policy; transfer
adds fresh idle Page state under the recipient's new target IDs. Unrelated listeners and
sibling attachments survive. No request/grant/wire change, detached callback, future-dialog
wait or disposable fallback is introduced. See [sequential dialog semantics](README.md#sequential-dialogs).

Persistent execution refuses unsafe Node/raw-browser execution, all proxy-tool operations
(including proxy inspection/reachability) and context-wide trace start/stop with
`BROWSER_PERSISTENT_OPERATION_UNSUPPORTED` **before their callback runs**. Use a separately
authorized disposable browser for these capabilities; no privilege was added to the owner.
Proxy inspection stays refused because the existing callback reads a process-global override,
not necessarily the owner's actual immutable launch settings; a future host-derived sanitized
view is required before enabling it. Original restricted route/proxy/unsafe guards, immutable
policy intersections, launch proxy and TLS behavior remain authoritative. Cookies/localStorage intentionally share same-role
site/account state; independent tabs are not independent accounts or transactions.

### Owner file boundary

There is **no upload file-grant API or caller-path output capability** in this component.
Persistent `browser_file_upload` and `browser_drop` refuse with
`BROWSER_OWNER_FILE_GRANT_REQUIRED` before their callbacks or filesystem probes. An operation grant, valid schema,
absolute path, symlink, relative/traversal path or claimed file ownership grants no access
to owner files. Real file uploads require a later explicit host-owned staging/grant contract;
there is no fallback to reading the owner filesystem or synthesizing empty files from names.
Disposable `browser_drop` uses native path-based file transfer, including binary,
multiple and zero-byte files; it is deliberately unsupported in the owner until file grants exist.

Persistent screenshot (PNG/JPEG, including element capture) and PDF still work when `path`
is omitted. Any supplied `path`, including an empty string, refuses with
`BROWSER_OWNER_OUTPUT_PATH_DENIED` before rendering or file effects. Owned output mode
ignores `config.outputDir`: it renders to a Playwright buffer and exclusively creates a new
`0600` file in a fresh server-derived `0700` temporary directory (`penny-browser-output-*`).
It neither follows caller-selected symlinks nor overwrites existing files. Returned paths
identify these outputs only, not profile/private state roots. The host owns their retention,
storage budgets, authorized delivery and cleanup, including outputs from ambiguous or lost
responses. The streaming host supplies action-scoped opaque descriptors and bounded byte reads.
Authenticated `deliver-output` exposes only an exact server-derived local output path after
custody checks; it accepts no path. The caller verifies bounded chunks and PNG/JPEG/PDF signatures
before delivery. The host retains file/inode custody and cleans these temporary outputs on
retirement, including caller SIGKILL/disconnect. No caller copy can orphan a temporary file.
These paths are temporary same-host evidence, not durable artifacts or a general file service.
Disposable upload and caller-selected screenshot/PDF paths retain their original behavior.

### Outcome and callback lifetime

Execution returns correlated `known-not-applied`, `applied` or `ambiguous` outcomes.
Pre-dispatch rejection has no callback effects; successful callback completion is affirmative
callback evidence, not proof of a website transaction. Callback errors, timeout/cancellation
after entry and missing/oversized result observations are conservative ambiguity. Cancellation
and operation expiry retire only the originating attachment and return cleanup evidence.
Nothing retries a callback. Registry-wide in-flight admission covers every executor using that
registry, keyed by attachment/correlation. Duplicate delivery returns
`BROWSER_EXECUTION_DUPLICATE` with **ambiguous** outcome for the correlated original,
not a claim that the original was not applied. Pending correlation survives a raced wrapper's
return and target retirement until the actual callback settles. Owner authority is still
revalidated before pending-outcome inspection; that inspection grants no new execution.
`registry.run` must wrap the actual callback promise, never a cancellation/timeout race.
Retirement runs outside that scope so cancellation of a close cannot wait on its own wrapper.
Correlation IDs are **not** a durable exactly-once journal or safe mutation-replay key:
explicit sequential reuse after settlement can execute again. Response loss in the later
IPC join must preserve ambiguity and require authorized fresh observation before mutation.
Representation limits do not bound arbitrary JavaScript CPU/heap or all artifact sizes;
browser execution retains the existing browser sandbox and shared-role permissions.

### Human-needed targets

`await registry.retain(authority, request)` is an explicit **host-only** attention seam. It
withdraws worker access to the exact target's complete related opener group, preserving
those pages across retirement. Related windows may retain JavaScript opener references;
transferring just one would cross attachment custody. Retention refuses while a callback
or popup admission still holds that group's old custody. It never declares authentication
successful. `transfer(retentionId, authority, attachmentId)` explicitly transfers the retained
group within the same owner/profile, creating fresh target IDs and consuming the host-only
retention handle. Neither old target IDs nor repeated transfers rebind. Fresh successful
access observation and existing human-escalation/recovery contracts are still required;
there is no workflow checkpoint, automatic resumed-access claim or generic resume engine.

The PRIMARY caller supplies authenticated dispatch/grants, streaming execution, bounded local
output delivery, cancellation and per-caller retirement. The direct join now supplies scoped
bootstrap over a dedicated descriptor, exact SDK equality and parent-owned liveness cleanup.
Registered integration binds its admitted maximum/subset and immutable policy carrier through
the same session-owned dispatcher (see below). Keep unresolved cleanup observable
and explicitly reconcile it after underlying work settles. Do not enable upload or output
path overrides until host-authorized file capabilities are implemented and qualified. One-request socket
EOF is **framing**, not worker termination. The transport does not infer worker death from
its deliberately short-lived request sockets. Do not deploy this local executor as an
unauthenticated browser, generic code dispatcher or substitute for caller integration.

## Stop, recovery and disablement

`owner.stop()` is browser-wide **operator/host** authority, never worker shutdown.
It retains the launch resources until the launcher's actual child exit and browser
disconnect evidence succeeds. Only then does it persist `stopped` and exit evidence.
Call `disposeStopped()` after successful ordinary stop. If metadata fails, stop still
attempts close on the retained resource, rejects rather than claiming stopped, and
keeps the durable non-stopped fence and local admission closed. Retain the owner:
retry explicit `stop()` after metadata is repaired to reconcile the same child's
exit; do not start a replacement. A stale durable `ready` record is not liveness.
No production operation deletes a profile, removes native singleton locks or signals
a discovered PID.

The actual returned `browserVersion` is persisted against the pinned data-directory
device/inode before readiness and supplied as `previousBrowserVersion` on subsequent
launches. Populated unknown-version state cannot be called current. The launcher's
qualified Linux/Playwright/Chromium and stored-worker refusals remain unchanged.
The executable (including a configured wrapper and what it executes) must be trusted,
stable across probe/launch, and qualified by the host. The separate `--version` probe
is only a prelaunch gate (`PersistentLaunchPlan.probedBrowserVersion`), not recorded
browser evidence. The launcher checks the actual launched browser's reported version
before readiness and returns that observation as `browserVersion`. A postlaunch check
cannot undo migration already performed by an incompatible executable.

A launched-version mismatch closes/retains only the exact owned child, invalidates
prior version evidence for this directory and quarantines it, even after confirmed
exit. Explicit `stop()` can reconcile exit metadata but **cannot** clear that version
fence. Following that successful reconciliation, `disposeBlocked()` may close local
metadata; separately authorized operator assessment is required before reuse. There
is no automatic migration repair or permissive restart API.

Startup readiness also requires the same generation still be `starting`, no latched
unexpected exit, a live owned child and a connected browser. An exit observed while
a successful launcher result is in flight cannot be overwritten with `ready`, even
when the exit observer's metadata write failed.

- Known-not-started or confirmed setup exit records permit another start without
  silently replacing state. Existing native singleton artifacts refuse, even if
  apparently stale; the owner never asks Chromium to steal them.
- `sdk-unobserved`, unconfirmed termination and unexpected browser exit retain a
  durable fence. `ProfileOwnerStartError.owner` retains any observed resources for
  explicit stop/reconciliation. `disposeBlocked()` only closes metadata when there
  are no observed resources; it **does not clear quarantine**.
- An owner-process crash can leave the last durable phase `ready` even after the
  browser subsequently exits. Unreachable transport means unresolved custody, not
  recovery permission. There is deliberately no automatic PID adoption, lock
  stealing or quarantine-clearing API. Independent recovery evidence and separately
  authorized operator repair are needed; do not delete state to make it start.
- Disable by withdrawing exposure and explicitly stopping the host-owned browser.
  Retain private state and artifacts. Re-enable through the same provisioned binding
  and compatible launch. PRIMARY opt-in is explicit as described below; disabling its flag
  does not itself stop the browser.

Status/errors contain generation, phase, safe reason codes, version and exit metadata,
not cookies, credentials, profile contents, arbitrary exceptions or raw argv. The
existing URL-authority guards are not DNS/IP pinning or an OS egress sandbox.

## PRIMARY provisioning, recovery and selection

`owner-management.ts` is the private operator API. It stores immutable host configuration,
its actual config cwd/dotenv origin and a random management credential in canonical
`browser-hosts.db`, using `OwnerSqliteDatabase` (`0700` root; `0600` database/WAL/SHM).
The default root is `resolvePennyStateRoot()`; an explicitly configured private root is
also supported. No credentials are placed in argv, environment, prompts or diagnostics.
The logical binding ID is **not** a secret or a role claim.

Provision deliberately, outside extension loading:

1. Choose the private state root, namespace, actual config origin and full PRIMARY catalog
   maximum. Obtain actual launch/security settings from that origin with `loadConfig()`.
   Every channel/execution/output/retirement/representation/connection budget in
   `BrowserOwnerHostConfig` is an explicit typed operator input; there are no production
   fixture defaults or browser-worker concurrency caps.
2. `BrowserRoleBindings(options, "provision").provision({ kind: "primary" })` supplies
   the role binding. Put that exact role in the host profile identity, with a logical
   profile ID and `browsing` purpose. Use a separately provisioned `application-test`
   identity for authenticated checks, retaining the same PRIMARY role binding.
3. `provisionOwnerProfile({ stateRoot, identity }, browserOwnerProfileBinding(config))`
   provisions account-free private state. Then
   `BrowserOwnerManagement(stateRoot, "provision").provision(id, config, configOriginCwd)`
   admits its management binding. Repeating identical provisioning is safe; changes refuse.
   This does not launch, navigate, log in, install software or adopt existing real profiles.
4. Explicitly call `management.start(id, runtime)` with trusted absolute Node/TypeScript
   loader paths, host cwd, minimal non-secret environment and bootstrap channel policy.
   No shell is used. A detached host receives settings/credential only over a private
   descriptor; the launching controller can then disappear entirely.
5. Start primary Pi with `--browser-primary <id>`. Optionally supply
   `--browser-test-profile <test-binding-id>`. These flags select previously admitted
   private management records, not profile paths or accounts. The process config origin,
   launch/security settings and effective network policy must match exactly. Relative
   persistent executable paths refuse. A session's later cwd cannot choose owner settings.

Ordinary browsing with the primary flag uses the persistent host. With no flag, unspecified
browsing remains legacy/disposable. `/browser-use persistent` explicitly requires configured
admission and a live compatible host; it never silently falls back. `/browser-use disposable`
selects a clean disposable context; `/browser-use check` selects clean application checking
by default; `/browser-use test` requires the explicit same-role application-test binding.
Mode changes retire the previous caller/context before admission, not the shared browser.
No model-visible tool or provider alias was added. The existing unmarked-runtime environment
check only controls presentation; it never authenticates PRIMARY. Marked/restricted/scoped
workers cannot adopt PRIMARY admission through these flags or commands.

`management.connect(id)` rediscovers and authenticates the exact recorded generation endpoint;
`status(id)` queries that live host or reports durable stopped state (not liveness).
`reconcile(id)` retries retained caller cleanup. `stop(id)` is explicit browser-wide operator
stop, with exact browser exit/disconnect and durable stopped evidence; ordinary artifacts and
profile data remain. A newly launched authorized process can perform all these operations
without the original `BrowserOwnerHostProcess` object/lifecycle pipe. An unreachable owner
remains fenced; there is no discovered-PID adoption, lock deletion or automatic takeover.
Failed exact-resource stop retains the management listener for an authorized retry. Startup
failures before a listener exists retain the launch error's exact lifecycle handle when
available; its loss is unresolved custody, not restart permission. Management-credential
rotation/rebinding is not installed; suspected exposure requires stop and separate operator
assessment before re-enablement.

### Shared caller adapter and direct join

`apps/orchestration/src/browser-caller.ts` (explicit compiled export `browser-caller`) provides:

- `BrowserCaller.pending(prepared, expectedTools, outputPolicy, callerKind)`;
- `runWithBrowserCaller(caller, operation)` / `currentBrowserCaller()`, independent of the
  existing registered network-policy carrier;
- `activate(actualSdkTools)` only after actual SDK exact-set comparison, then `execute()`
  and `close()`. Captured pending/retired contexts refuse; they never use disposable fallback.

The direct child uses `BrowserCaller.scopedPending(workerBootstrap, expectedTools, outputPolicy)`;
its private authority contains no parent controller. `BrowserCaller.failed()` preserves typed
service failure without disposable fallback. Carrier storage is shared across native/Jiti module
identities and captured before resource loading.

The compiled `browser-dispatcher` export defines `BrowserDispatcher`, `BrowserDispatchLease`,
`requestBrowserDispatcher()` and the validated in-process event seam. The owning Browser
closure compares the actual captured SDK session-manager object and enforces retirement.
`BrowserRoleBindings.lookup()` and `BrowserOwnerManagement.catalog()` are read-only lookup APIs:
exact catalog file/generation/tools, namespace, config origin, role and purpose must match;
missing/ambiguous profiles refuse. `primaryTest()` enforces the ordinary/test PRIMARY pair.
Neither lookup provisions or starts anything.

`runSingleAgent(..., lifecycleScope?, browserDispatcher?)` owns each returned lease. The compiled
`browser-child-handshake` export supplies `serveBrowserOwnerChild()` and
`receiveBrowserOwnerChild()`: validated policy prelude, scoped bootstrap, exact-tool ready,
parent activation acknowledgement, child connection acknowledgement. The original one-shot EOF
helper is not reused for duplex readiness. `direct-agent-runtime.ts` retains native print mode
and gates the public `Agent.prepareRequest`/`Agent.streamFunction` seams after startup tool changes.
Cancellation/death before acknowledgement refuses without provider dispatch; every exit retires
only the child's resources. Reload/session replacement retires this non-transferable direct
attachment; subsequent guards refuse. DIRECT retains exact-YAML admission, independent of
registered maximum/subset and network-policy admission.

### Registered in-process join

The skill extension resolves `requestBrowserDispatcher(pi.events, ctx.sessionManager)` at the
actual tool invocation, not from its extension-local flags. Its existing private invocation
options carry the port through `OrchestrationServiceOptions.browserDispatcher` into default
`PiAgentClientOptions.browserDispatcher`. Children reuse that client; injected KB/custom clients
are not wrapped or assigned catalog identity. Independent services with no port remain local
and disposable, not implicit PRIMARY consumers.

A registered dispatch adds `registered: { browserPolicy }` to the closed catalog request.
`validateBrowserCatalogDispatch()` compares it with the actual context-local registration
carrier, including required absence and matching owner/worker identities. The client validates
registration provenance/subsets before requesting the port. DIRECT requests omit this field and
retain exact-YAML lookup/host validation. Registered lookup admits the selected YAML subset and
computes compatibility from the process ceiling intersected with the immutable carrier. It
filters only explicitly provisioned own-role/purpose/config-origin/current-generation records;
zero compatible records refuse, multiple compatible records are ambiguous. Provision/start,
policy widening, takeover and catalog rebinding are never lookup effects. Explicit deny-all has
no persistent configuration representation and refuses with
`BROWSER_PERSISTENT_DENY_ALL_UNSUPPORTED`; local deny-all remains supported and tested.

`BrowserDispatchLease.join()` is additive to the existing `channel/serve/close` contract. It
returns `BrowserInProcessJoin { caller, ready(actualTools, signal) }`, never the controller.
The pending scoped caller is installed before `createWorkerResourceLoader()` and retained
through session creation/prompt. Public SDK `prepareRequest` and `streamFunction` guards compare
actual active names and final projected conversational declarations before owner activation,
then recheck after readiness. Native compaction/branch and bug-report summaries may deliberately
declare no tools; they do not activate the browser. Original model/image/zero-tool guards remain.
Failed backing hosts return `BrowserCaller.failed()` so YAML tools remain visible with typed
errors. Early loader/model/session failure, prompt failure, cancellation, reload or replacement
retires only that join. Root retirement fences and awaits its outstanding leases. Rejected
cleanup remains observable, retaining the execution cause rather than reporting success.

WorkerExecutor owns a private `BrowserExecutionCleanup` scope, separate from invocation metadata
and the registration-policy carrier. Abort fences the captured caller synchronously; lease
acquisition and SDK setup cannot revive it. Cleanup observation does not depend on a cooperative
model promise or on reaching `PiAgentClient.finally`. Inactivity settlement uses the existing
five-second cancellation grace; caller cancellation does not gain a second grace interval.
The dispatcher also enrolls and closes partially acquired leases on abort, before returning them.

Negative terminals retain path-free `result.browser_cleanup` observations with exact worker,
state, branch and (when acquired) caller-scope IDs, `status: confirmed | unresolved`, and
`reason: settled | pending | failed`. Material unresolved cleanup also appears in `unresolved`;
the original cancellation/inactivity or typed no-replay cause remains. WorkerExecutor retains the
exact cleanup handle: `browserCleanup(runId)` inspects it and
`observeBrowserCleanup(workerId)` awaits that same work without retrying a callback or lease.
Observation may wait while cleanup is held; the runner's terminal wait remains bounded.
Later settlement can confirm the live observation but never rewrites the committed terminal or
replays its worker. Failed cleanup stays failed on that handle; explicit host
`management.reconcile(id)` may reconcile owner-retained resources, not manufacture confirmation
for a failed caller observation. On process loss, the stored unresolved diagnostic is not a
recoverable JavaScript capability: retain the browser owner's custody and use its existing
operator recovery path. No new cleanup journal, automatic takeover or browser-wide stop is added.

`BrowserCaller.disposable()` identifies only private invocation-local browser lifetime, not a
catalog role. `onClose()` enrolls local cleanup before loading finishes. `BrowserManager`
captures a binding with `captureCurrentScope(ownerScopeId?)` and executes callbacks with
`runInCapturedScope(handle, operation)`. Retirement fences that handle before cleanup. The
immutable registered network-policy carrier stays independent; absent-policy callers also get
separate scopes. Proxy overrides/restart cleanup are callback-scope-local, while raw host
management APIs preserve their existing process-wide behavior. No second manager or new tool
grant is introduced.

The browser-local `browserCallerToolSink()` consumes original definitions and registers them
through the sole Pi registration seam. Disposable callbacks execute unchanged; persistent
callbacks invoke the real owner executor. Wire result content is validated, but its unknown
`details` cannot assert each callback's generic detail type, so persistent SDK details stay
undefined. Temporary screenshot/PDF paths remain readable until caller retirement; export
wanted evidence to ordinary durable artifacts before closing/reloading.

PRIMARY admission permits an initial active subset of its explicitly provisioned maximum.
`refresh-primary` is authenticated controller-only and changes only grants on the existing
opaque authority/attachment. Every callback additionally obtains a one-use
`admit-primary-action` ticket from the controller using **actual current SDK tools**, bound
at the owner to operation/correlation. Raw worker RPC cannot exploit previously selected or
removed tools without that fresh admission. `browser_load_tools` remains local and refreshes
only after the SDK applies its change. No catalog-worker equality rule was weakened. This
also leaves catalog content/ctime binding conservative: an approved operator rebind procedure
is still required for catalog generation changes, not silently solved by this direct join.

The threat boundary is the private local dispatcher versus data-only worker operations,
foreign/stale target IDs and caller death. Same-UID full-host shell/extension actors are not
isolated. Upload/custom output-path/unsafe/proxy/tracing refusals remain; no hidden disposable
fallback or new file-grant authority is installed. Lost responses remain ambiguous and are
never replayed automatically.

## Focused verification

`tests/integration/primary-caller.test.ts` uses real native Pi SDK registration/context,
SDK reload, independent processes and contained Chromium/loopback pages, with model network
disabled. It exercises first navigation/snapshot, staged grants preserving pages, full launching
caller SIGKILL and replacement with the same browser PID/auth cookie, sibling survival,
foreign/stale targets, abort/close, separate clean/disposable/test purposes, bounded PNG/PDF
local delivery and cleanup (including killed callers), missing-admission no-fallback, and
recovered authenticated operator status/stop. Unit management tests cover config origin,
settings/policy drift, invalid selectors/budgets/paths, private permissions and unknown-owner
fencing. This is synthetic PRIMARY qualification, **not** an interactive user session, real
login, Cloudflare, production capacity, registered integration or full BW-004 acceptance.

`tests/integration/direct-caller.test.ts` separately exercises the actual `runSingleAgent`
subprocess and native SDK print path with deterministic provider fixtures, real owner/Chromium
and loopback only. It covers pending capture through Jiti, exact provider-visible tools,
first navigation without `new_page`, shared auth/PID with distinct owned targets and concurrent
progress, own-only completion/crash, purpose-separated own-role test selection, startup-set
mismatch, pre-abort and held-ready/ack cancellation/death, and unavailable-host/clean/disposable
behavior. It does not qualify live model/site behavior or the registered caller path.

`tests/integration/registered-caller.test.ts` exercises the actual `OrchestrationService` engine,
`WorkerExecutor`, default `PiAgentClient`, native/Jiti loading and real owner/Chromium loopback.
It covers exact YAML/subset/provider declarations and deferred execution; pending capture;
four/six-worker overlap and cancellation; role/test/clean separation; owned foreign/stale
and popup targets; unavailable-host typed errors; compatible versus incompatible/absent/empty
policy; early failure/readiness/root-retirement fences; and local ordinary/disposable/check/
independent callback and cleanup isolation from siblings and PRIMARY. These are synthetic
provider-free tests, not real-account, live-model or full BW-004 qualification.

`tests/integration/registered-settlement.test.ts` separately exercises non-cooperative native
prompt completion and real lease revocation held or failed across inactivity/cancellation grace,
held acquisition/SDK setup, immediate caller and captured-callback fencing, same-role siblings,
explicit retained cleanup observation and immutable terminal recovery. Its registered native
bug-report, compaction and branch-summary requests declare no tools and do not activate a browser;
empty ordinary conversational declarations still refuse. The local exit cohort now opens and
checks `about:blank` through native SDK browser callbacks, never an unscoped manager allocation.
Because navigation accepts HTTP(S) only, it uses the supported blank `browser_new_page` plus
`browser_get_current_url` callbacks without weakening navigation policy.

```sh
PENNY_BROWSER_TESTS=1 bunx vitest run --config tests/vitest.integration.config.ts tests/integration/registered-caller.test.ts tests/integration/registered-settlement.test.ts
```

```sh
PENNY_BROWSER_TESTS=1 bun run test:integration -- tests/integration/primary-caller.test.ts
```

From this extension directory, use only the selected cohorts:

```sh
bun run test:unit -- tests/unit/owner-state.test.ts tests/unit/profile-owner.test.ts tests/unit/persistent-launch.test.ts
PENNY_BROWSER_TESTS=1 bun run test:integration -- tests/integration/profile-owner-browser.test.ts tests/integration/owner-stop-browser.test.ts tests/integration/persistent-launch-browser.test.ts
```

The real-browser fixtures use private synthetic state and contained loopback sinks.
Independent Node processes race/reconnect through the real socket and Chromium.
They exercise auth/preferences across restart, caller replacement, native live-lock
refusal, owner/browser crashes, malformed/forged/revoked calls, cancellation and
retention after injected missing-exit observations. The failure-injection cohort
also exercises writes failing before stop and at final-state commit, and holds a
successful startup result until after the real child exits. The version mismatch
test faults the launched-browser report on real Chromium (not an installed alternate
binary); default headless and configured-wrapper success observe the real version.
Unconfirmed close retains a real live browser until actual close/exit reconciliation. Handle checks
use identity, not deep traversal of Playwright's cyclic objects.

These component tests do not qualify direct/registered adapters, production capacity,
representative accounts or site-side expiry. The PRIMARY native SDK cohort below separately
exercises its actual registered callbacks, SDK reload and complete caller replacement.
The owner target/execution cohort is
`tests/integration/owner-target-execution.test.ts`. It exercises four- and six-attachment
barrier overlap, shared synthetic auth, reused callbacks, foreign/stale/reordered handles,
nested/late popups, retirement/retention, direct-callback schema/grant refusals, cancellation,
operation/input/output bounds and unresolved cleanup. Permanent adversarial regressions cover
owner-only upload refusal and traversal/symlink/foreign/empty output-path refusal before effects,
private PNG/JPEG/PDF output, two-executor duplicate admission/ambiguity and explicit sequential
reuse, and held real-context `clearCookies` through retirement, cancellation, timeout and eventual
reconciliation while a sibling survives. A held close also checks retirement does not await its
own response wrapper. The gate is fault injection; shared cookies, pages and sibling context
are real synthetic Chromium state. Browser adapter unit tests verify schema-derived types and
reuse of Pi's existing optional-details/error bridge. This target/executor cohort is component evidence, not full BW-004 or direct/registered
caller acceptance. Broader loopback regression suites
can now run with `PENNY_BROWSER_TESTS=1 bun run test:all`; the separately gated
`session-shutdown-exit` cohort is not silently counted as run.

## Namespace-generation compatibility

The Browser source namespace does not migrate retained state. Editing a selected
catalog member changes its filesystem/content generation; restoring identical
text does not restore that identity. Primary identity remains namespace-based,
while current tool maxima, settings, policy, config origin, management and
registration/checkpoint checks remain independent. Incompatibility refuses
without overwriting records or taking custody. No catalog rebind/reset API is
implied. Affected existing-profile activation and state-aware rollback require
bounded, separately authorized preflight and a demonstrated supported disposition.

Compiled inputs must be rebuilt under the shipping contract, then admitted in a
fresh Pi/service process; neither source edits, a build nor `/reload` alone proves
that the replacement generation is loaded. All browser/lifecycle cohorts above
remain **NOT RUN** for an unqualified replacement generation.
