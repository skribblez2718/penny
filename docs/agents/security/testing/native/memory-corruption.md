# Memory validity and primitive extent

Read the [overview](overview.md) and [shared method](../method/method.md). Decide whether the actual operation violates its bounds, type or lifetime contract before assigning an exploitability label.

## Capacity and representation

The allocation, index, copy, decoder and serializer must agree on extent and units after every transformation. Trace external length through signedness, narrowing, multiplication, alignment rounding, prefix/terminator additions and pointer arithmetic to the first consuming operation. Check allocation capacity separately from logical length, initialized extent and available output space. Valid operands can produce an invalid sum or product; a valid encoded length need not describe decoded storage.

Compare a valid synthetic object with a boundary case that changes only the disputed extent. Observe calculated sizes and actual accessed range through an instrumented owned build, with a benign rejection control. For streams and ring buffers, include wrap, partial receive, cumulative totals, reset and reassembly; for strings and format consumers, distinguish data bytes from interpreted format directives, termination and expansion. Padding or uninitialized output can disclose bytes without granting a chosen-address read.

A parser rejection, deliberate assertion, allocation failure or observer truncation can resemble corruption. Corroborate the invalid operation with a matching trace, not only an exit status. State read/write direction, offset, size, fixed bytes, alignment, transformations and first consumer. Numeric wrap alone proves arithmetic behavior, not a memory-safety defect or execution.

## Primitive control extent

Classify the alleged primitive before calling it arbitrary read/write: record read/write direction, address range (object-relative, fixed or selectable), value control (fixed, transformed, partial or chosen), width, alignment, timing of the access and later consumption, and repeatability (conditional, single-use or repeatable). State the measured limits and unknowns for each dimension; one controlled field does not establish unrestricted control.

Use affected-code dataflow, bounds and an existing sanitized memory trace as bounded primitive evidence. Relate the input to the actual accessed object and operation, distinguishing intended in-bounds mutation from a demonstrated bounds or lifetime violation. Where separately authorized and necessary, compare a valid synthetic baseline, one changed variable and a benign rejection control in a disposable instrumented build; corroborate the accessed range and resulting bytes independently of a crash or marker. Record exact build, allocator, state, input transformations and observer changes. Relative, fixed-value, conditional or single-use corruption is a competing explanation to unrestricted write; assertions, stale observations or instrumentation artifacts can also mimic control. If the trace cannot distinguish these explanations, report the extent as unresolved.

Preserve failed cases, observed repeatability and untested ranges without probing beyond the authorized limits. A crash or one changed field establishes neither arbitrary write nor execution. Carry only the bounded, evidenced primitive to [dispatch and ABI](exploitability.md#dispatch-and-abi) and [effective mappings and mitigations](exploitability.md#mappings-and-mitigations); each later capability needs its own conditions and independent observation. Keep source/build qualifications and omitted operational details explicit; no overwrite construction, register-loading chain, re-entry sequence or address-recovery recipe is needed.

## Allocation and lifetime

Identify the allocation generation, allocator build, size class, owning references and actual release/reuse transitions. The null behavior preserves live ownership through use and releases exactly once, including failed construction, error cleanup and cancellation. The violation is a use after release, overlapping live ownership, invalid free, uninitialized use or mutation outside the authorized object—not merely a familiar allocator layout.

In a disposable instrumented build, compare a valid allocate/use/release trace with one controlled lifetime transition. Track object identity independently of its address; reused storage is a new generation. Include aliasing, borrowed versus transferred ownership, deferred work, reentrant callbacks and partial initialization where present. A changed allocation sequence, quarantine or debug allocator may prevent reuse without removing the underlying defect.

Bound any primitive by what storage can actually be influenced and when it is consumed. A repeated address is not proof of overlapping live objects. Metadata integrity checks, allocator version, surrounding allocations and synchronization can change whether a defect becomes a useful primitive. Do not generalize a named heap technique across builds or publish a shaping recipe. Carry demonstrated control to [exploitability](exploitability.md), not directly to an execution claim.

## Compiler and managed boundaries

At a foreign-function wrapper, JIT transition or optimized path, identify the type, extent, ownership and runtime-state assumptions on both sides. Null behavior preserves those assumptions through callbacks, deoptimization, garbage collection, exceptions and native reentry. Suspect a violation when a stale type/range fact or missing ownership/barrier transition permits an operation the current object state forbids.

Compare the same valid semantic operation through the wrapper and a faithful harness. Record compiler/runtime build, optimization tier, architecture, ABI, object movement and instrumentation changes. Force only separately authorized synthetic state transitions; observe the actual accessed object and machine operation. A decompiler type, solver model or source-level undefined behavior is not a demonstrated runtime primitive. A harness that omits application initialization, roots, locks or callback state cannot qualify the application path; use [analysis fidelity](analysis.md).

## Memory tagging (MTE) and pointer authentication

Identify the process, mapping, allocation class, tag-checking mode and authenticated branch or return path. Compare matched faulting and nonfaulting conditions; untagged storage, diagnostic modes and stale device aliases limit coverage. Pointer authentication is not authorization for the pointer's meaning. Runtime enforcement and benign continuation belong to [mitigation evidence](exploitability.md#mappings-and-mitigations); kernel backing and device aliases belong to [kernel and devices](kernel-and-devices.md).
