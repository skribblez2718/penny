# Privileged consumption and object resolution

Read the [overview](overview.md), [shared method](../method/method.md) and [host authority](host-privilege.md). Connect the lower-trust writer, exact object, real trigger, eventual consumer and independently observed authority. A writable file is only the first of those facts.

## Delegated consumers

Identify who can change a job, unit, script, configuration, plugin or administrative request and which principal eventually consumes it. Null behavior permits only intended actions and retains the intended identity, arguments, environment and object binding at activation. A violation is unauthorized influence over an authoritative operation, not merely permission to submit a request or inspect a rule.

In an owned fixture, compare the authorized path with a lower-trust synthetic change and a matched denied change. Use an inert marker or existing harmless action; independently observe consumption, process identity and resulting synthetic state. Include service activation, scheduler timing, wrappers, working directory, wildcard/argument interpretation, credential dropping and writable dependencies. Configuration may be stale, overridden or regenerated; delayed work may consume an older copy. A successful write or accepted job does not establish that it ran.

Group names, sudo rules and service labels are discovery evidence, not fixed privilege equivalence. Establish actual operations and effects on the assessed host. Keep session reuse and credential acceptance with [host privilege](host-privilege.md#credentials-and-sessions). Do not replace shared scripts, alter production services or trigger another user's job to qualify a hypothesis.

## Object resolution

Trace received spelling, decoding, normalization, base/search paths, links, mount view and final opened object. Null behavior binds the checked object and its authority to the resource used. The violation is a different or reauthorized resource reaching use because resolution, identity or lifetime changed.

Compare known authorized synthetic resources with equivalent spellings or a controlled transition in a disposable tree. Observe handle/object identity, owner, permissions and operation independently. Include relative paths, working directory, loader search order, environment sanitization, inherited descriptors, rename/unlink, hard links, mounted roots and reopen after check. Fresh creation and reuse are different contracts; a collision must not silently truncate the pre-existing object. A stale name or numerical descriptor can refer to a different generation.

Loader metadata and writable search directories nominate a path, but only an actual resolver trace identifies what the elevated consumer opened. Opening a library is not proof of intended entry/export invocation. A readable raw device, export or descriptor has authority distinct from the apparent path; check server-side identity mapping and operation rather than client-side labels. A different response can be a cache, missing parent, fallback or policy denial rather than access to a new resource.

## Interpreter boundaries

Identify the parser or evaluator that assigns meaning after filtering, expansion, loading or decoding. Null behavior keeps data inside the intended operation and capability set. A violation requires a reachable second interpretation or capability beyond that contract. A character filter, language label or accepted string cannot establish containment.

Use non-executing parse observations or a harmless owned fixture to compare intended meaning with the actual interpreter's result. Preserve quoting, splitting, globbing, substitutions, builtin/function resolution, encoding and version. For language sandboxes, distinguish reachable objects and callables from successfully exercised authority, and language restrictions from OS confinement. For stored bytes, record the later reader, interpretation mode and trigger. A fetch, include, load, parse difference or error is not by itself execution.

Report the precise changed meaning and maximum observed capability. Do not publish bypass strings or a deployable chain. Route memory-invalid parsing to [memory validity](memory-corruption.md), continuation to [exploitability](exploitability.md), and restoration or repeat activation to [lifecycle evidence](persistence-and-detection.md).
