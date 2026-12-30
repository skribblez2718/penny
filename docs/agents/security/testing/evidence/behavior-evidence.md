# Evidence for component behavior

Use retained records, static inspection and inert labeled fixtures. The
[shared method](../method/method.md) owns authorization and reporting. This guide helps
choose the record that settles a software behavior claim without reproducing a
vulnerability or running active content.

## Identify the component that made the decision

Tie the claimed property to the resolved bytes, build, dependency selection,
entry point and effective configuration. Compare a record from the applicable
component with one known to be out of scope. Build records can identify an
artifact; an independent load record or a pinned regression can establish
which implementation the observation concerns. A declared version, package
signature, installed file or feature flag alone does not establish runtime
selection. Allow for backports, shadowed dependencies and optional or fallback
paths. State whether the result establishes applicability, a reached decision,
or an observed effect. Do not load a suspect artifact to fill a gap.

## Locate the interpreter and its authority

Trace a labeled benign value from ingress through decoding and conversion to
its actual consumer. Identify where the consumer treats it as a literal value,
structured data, a reference or an instruction. Compare an intended data-only
path with a retained rejection or known differently typed input. Use static
receiver contracts and separately attributed decisions; a response echo,
diagnostic or rendered document is not host execution. Look for distinct checks
at secondary consumers, defaults and alternate representations. Stop at the
first record that answers the question. Use the [object admission
comparison](../web/object-reconstruction.md#challenge-root-nested-and-contextual-type-admission)
when the question is which types may be reconstructed.

For a helper, keep the argument contract separate from the resolved scratch
output; the latter needs [file path authority](../web/file-consumers.md#authorize-the-object-actually-opened-or-mutated).

## Distinguish logical data limits from allocation capacity

Use the owned data-structure specification to identify which elements are
valid for the operation in the recorded object state. Record that logical
range and the capacity of the backing allocation separately, in the same
units. Storage can be allocated without holding valid data for the operation.

Compare retained benign unit-test reports for an ordinary valid case and a
case that the specification labels outside the logical range while still
within the same allocation capacity. Check whether the tool distinguishes the
two using the specification as the oracle, not its own diagnostic. A clean
allocation-bounds report does not establish logical validity; an allocation
failure does not establish a logical rejection. If the reports do not separate
the two bounds, leave the tool's coverage of the logical invariant unresolved.
Use [work-limit evidence](#distinguish-work-limits-from-completion) for separate
questions about budgets, completion or resource failures.

## Distinguish work limits from completion

Compare configured work, output and lifetime bounds with recorded admission,
completion and cleanup for a known ordinary case and an already recorded
bounded or incomplete case. Separate parsing, allocation, queued work and
external effects. Independent accounting and service records distinguish a
rejection from a blocked observer, a canceled caller from an active worker, or
an application limit from a lower-level resource failure. Count timeouts,
unsupported inputs and missing observations separately. Do not increase load or
recreate an outage to infer where a limit applies.
