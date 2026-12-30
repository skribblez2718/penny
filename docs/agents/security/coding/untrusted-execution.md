# Untrusted Execution

## Applies when

Code runs caller-influenced code, expressions, templates, plugins, subprocesses, workers,
or compute jobs. This trigger requires classifying the surface, not assuming arbitrary
caller-code execution. When launching trusted code across a privilege or resource boundary, apply the launch checks below; a trusted executable can still inherit unintended authority.

## Security properties

- Caller-controlled computation cannot access secrets, metadata, host files/processes, unrestricted network, or platform control surfaces beyond its explicit capability set.
- Escapes, failure, and resource exhaustion are contained.

## Classify the execution surface

Identify who controls executable behavior and which capabilities it can exercise. Trusted,
fixed SDK or worker code consuming caller text/audio as data is not automatically arbitrary
caller-code execution. The data remains untrusted: [input validation](input-validation.md),
bounded [file/media processing](file-handling.md), [dependency integrity](dependencies.md),
[injection-safe invocation](injection.md), and applicable authority/egress protections still
apply. Locality or trusted code alone is not a security exemption; parser flaws, dynamic
loading, or excessive authority can warrant stronger isolation.

Caller-supplied executable code, unsafe executable expressions/templates, and untrusted
plugins or executable dependencies require independently enforced containment. Input
validation, prompt instructions, tool allowlists, and timeouts alone do not provide it.

## Requirements

- Prefer a narrowly specified grammar/AST or declarative model over general-purpose evaluation when callers need programmable behavior.
- For untrusted execution, independently enforce capability and resource controls across filesystem, process, identity, network, metadata, time, memory, CPU, output, and concurrency as applicable. Deny capabilities the workload does not need; keep a separate boundary from the control plane, ephemeral state, and explicit input/output contracts.
- Select containment mechanisms for the actual threat and capability boundary under
  [proportionality](../assurance/evidence-principles.md#proportionality-outcomes-before-mechanisms).
  This guide does not itself require a particular sandbox/container, PID namespace, cgroup,
  or host-wide quota; [resource limits](resource-limits.md) owns workload-specific budgets.
- Do not infer an immutable copied runtime or independent driver attestation from a generic
  checklist. Require stronger runtime-integrity or independent verification controls when
  a binding contract requires them or a material execution-identity/evidence-integrity
  threat cannot be adequately addressed by simpler checks; justify the selected mechanism
  against that need.
- Treat templates, plugins, subprocesses, and workers as potential execution surfaces even when they are not named `eval`; inspect how caller input reaches executable behavior rather than classifying by name alone.

## Check what crosses a launch boundary

An isolated worker can still inherit an already-open resource its new identity could never open by name. Define the launch contract: effective and recoverable privileges, group or role memberships, open handles (including standard streams), environment, working directory and resource limits. Pass only the capabilities the child needs. Apply restrictions before handing over control; if a required restriction fails or is only partly applied, do not start the workload. In a concurrent launcher, check that a handle intended for one child cannot also be inherited by another.

Inspect the effective child state with a benign fixture that reports **which** test resources it received, not their contents. The intended input and output should work; an unrelated handle open in the parent must be absent. A changed account name or a failed attempt to open a pathname is not evidence that an inherited handle was closed.

If confinement depends on taking rights away _after_ the worker starts, check the [revocation cutoff for existing handles and copies](resource-authority-lifecycle.md#specify-the-revocation-cutoff) separately from launch-time inheritance.

## Trace data, code and capability separately

Follow caller influence through storage and deferred consumers, not just the request
handler. A profile field may be harmless when stored yet become executable syntax when
an export job later builds an expression or template from it. Fixed template source with
untrusted render values differs from compiling caller-controlled template source; objects
passed as render data may also expose powerful methods. Identify both who chooses the
instructions and what the invoked code can do. Safe syntax does not authorize a dangerous
operation, and a trusted component can act with excessive authority without memory corruption.

For inclusion and dynamic loading, distinguish selecting a resource, retrieving its bytes,
interpreting them and exercising a capability. A correlated fetch establishes retrieval,
not execution; a timeout may instead reflect egress denial or another dependency. Whether
content is executable depends on the actual loader, runtime, configuration and permissions,
including transformations such as appended suffixes. Review those contracts rather than
assuming historical include behavior. Resource selection still needs [file](file-handling.md)
and [egress](ssrf-egress.md) controls even when no code executes.

## Investigate execution and exposed authority

Use explicitly authorized, isolated comparisons with synthetic inputs and approved
observation channels. Distinguish literal reflection, parsing and evaluation: a response
marker or interpreter error alone does not establish execution. Compare a harmless computed
result with literal-data and rejected-input controls, and corroborate it through a separate
observation of the evaluation path or approved effect. Intended expression evaluation is not
proof of general-purpose code execution or an escape. Account for encoding, output suppression,
cache/state drift and whether a deferred trigger actually ran. A delay alone has competing
causes; no visible result does not prove that evaluation is absent. [Causal diagnosis](../assurance/evidence-principles.md#causal-diagnosis)
owns comparison design; [behavioral tests](../assurance/evidence-principles.md#independent-oracles) own independent oracles.

### Database-to-host capabilities

A database principal may reach host processes, files or other privileged interfaces
through intended features as well as flaws. Separate feature installation, configured
and effective enablement, execution grants, configuration-changing grants and the actual
service or proxy identity. For each reachable capability, identify caller influence,
its resource scope and who can restore it through the same or another administrative
path. A disabled feature is not an independent boundary against a principal allowed to
re-enable it. Conversely, database access or feature presence alone does not establish
host execution. Coordinate [authorization](authorization.md) with
[configuration](configuration.md#database-file-and-extension-policy).

As a version-scoped example, Microsoft's SQL Server documentation for `xp_cmdshell`
says it is disabled on new installations. `sp_configure` reports `config_value` separately
from `run_value`; changing a configuration option through it or running `RECONFIGURE`
requires `ALTER SETTINGS`, implicitly held by `sysadmin` and `serveradmin`. Do not confuse
that authority with permission to execute the feature. The Windows command facility can
use the SQL Server service identity or, for permitted non-sysadmin callers, a separately
configured proxy identity; verify the applicable grant and identity path rather than
assuming LocalSystem or host-administrator power. Registry effects and other host-facing
features need their own current evidence.

Use supplied or explicitly authorized read-only configuration, grant and service-identity
evidence to distinguish these cases. Do not enable a feature, alter grants, register a
library, retrieve credentials or execute an OS command to prove the boundary. Missing
inspection visibility is an evidence gap, not proof of disablement. File, extension and
host restrictions reduce possible impact but do not repair an injection path.

### Native and legacy interfaces

Separate a native memory-safety fault from intentional exposure of a privileged method.
For a deployed native component, establish its identity/version, reachable entry points,
caller restrictions and effective privileges. Include callable testing, update and obsolete
methods that are absent from normal page or UI calls. A dangerous-looking method name is a
lead, not proof of what it permits. Inspect argument authority and actual behavior; remove
unneeded interfaces and expose narrowly authorized operations rather than general file,
process or loading capabilities.

For a legacy scriptable control, installation, initialization and scripting eligibility are
separate questions. Microsoft's archived ActiveX documentation describes both category-based
registration and interface-based safety negotiation; an installation prompt or one registry
observation is not a universal activation oracle. Use documentation for the actual host and
policy, not old browser defaults. Caller-origin restrictions cannot protect against misuse
by already-compromised code in an allowed caller. Signed parameters establish only the
properties actually authenticated and checked, not the safety of every exposed operation.
Check which action, resource and caller are bound and whether required freshness/replay
conditions are enforced; do not infer them from the presence of a signature.

A managed-language wrapper does not establish native memory safety. Trace attacker influence
to the actual binding and inspect signatures, integer width/sign conversions, byte versus
character lengths, buffer capacity and termination, ownership/lifetime and formatter arguments.
A native library's presence does not establish request reachability. Supplied traces or
approved controlled instrumentation can distinguish rejection in the wrapper from entry
into the native call. A crash establishes a fault observation, not its root cause or arbitrary
code execution; resource exhaustion, signature mismatch and memory corruption are competing
explanations. Scope impact to the demonstrated cause, reachable authority and effective
mitigations rather than escalating a crash into an exploitation claim.

### Authority after a tenant compromise

Deliberately malicious tenant code and a compromised benign application can exercise the
same effective runtime authority. Review reachable files, database grants, process and network
capabilities across tenant boundaries; a shared account name alone does not prove access to a
neighbor's data. Conversely, reviewing uploaded code for benign intent does not establish
containment after compromise. Use independently enforced identities and permissions suited
to the boundary, including database access, and verify denied cross-tenant capabilities as
well as permitted own-tenant operations using synthetic test tenants.

Failure of one restricted runtime function does not prove that equivalent capabilities are
unreachable through another API, loader or configuration path. Partial function restrictions
are defense in depth, not an independent containment boundary. Historical PHP safe mode is
not a current mechanism to adopt: PHP's 5.4.0 release announcement records its removal. Assess
the complete effective capability set instead of trusting a mode name or reproducing old
configuration-disclosure diagnostics.

## Failure modes

- Replacing `eval` with another dynamic interpreter without isolation.
- Giving an untrusted worker application credentials, host mounts, container/cluster control access, or unrestricted outbound network.
- Assuming a timeout alone makes an evaluator safe, or that fixed worker code makes hostile media harmless.

## Verification

These checks need an authorized controlled environment; the guide does not grant permission
to probe real neighbors, secrets or external destinations. Use synthetic secrets/files and
test identities, approved denied-egress observations, and the workload's actual containment
and resource policy. A negative result covers only exercised paths, identities, states and
observation channels. Report untested equivalent APIs and deferred consumers explicitly.

- Verify the claimed data/code separation, actual capabilities, input/media limits, and dependency assumptions.
- For containment boundaries, attempt policy-escape, secret/file/network/metadata access, process-spawn, resource-exhaustion, output, and cleanup tests in a controlled environment.
- Inspect the actual isolation and network controls required by the surface, not only application-side validation or the name of a sandbox technology.

## Related guidance

- [Injection prevention](injection.md) covers code/data separation.
- [Resource limits](resource-limits.md), [SSRF and egress](ssrf-egress.md), [secrets](secrets.md), and [incident response](../governance/incident-response.md) cover related controls.

## Sources and scope

Historical investigative framing: Dafydd Stuttard and Marcus Pinto, _The Web Application
Hacker's Handbook_, second edition (2011). Legacy examples are not current platform defaults.

- [Jinja 3.1.x sandbox security considerations](https://jinja.palletsprojects.com/en/stable/sandbox/) distinguish template restrictions, exposed objects, resource limits and output context; these details are engine-specific.
- [CWE-120](https://cwe.mitre.org/data/definitions/120.html) describes unchecked buffer copies, including risks at native interfaces; possible consequences do not prove a target's exploitability.
- [Microsoft: Safe Initialization and Scripting for ActiveX Controls](https://learn.microsoft.com/en-us/previous-versions/windows/internet-explorer/ie-developer/platform-apis/aa751977%28v=vs.85%29) is archived Internet Explorer documentation, not a present-browser policy statement.
- Microsoft SQL Server documentation (version selector `sql-server-ver17`):
  [xp_cmdshell configuration](https://learn.microsoft.com/en-us/sql/database-engine/configure-windows/xp-cmdshell-server-configuration-option?view=sql-server-ver17),
  [sp_configure values and permissions](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sp-configure-transact-sql?view=sql-server-ver17),
  and [xp_cmdshell permissions and proxy identity](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/xp-cmdshell-transact-sql?view=sql-server-ver17).
  These describe SQL Server-specific contracts, not installed settings or identities.
- [PHP 5.4.0 release announcement](https://www.php.net/releases/5_4_0.php) establishes the historical removal, not containment in a selected deployment.
