# Native tool-to-claim evidence workflows

Tools are replaceable observers. Retain exact input/build/process, tool version/settings, transformations, case/time, baseline/control/changed case, original output, oracle, perturbations, cleanup, and claim limit.

### Sanitizer lineage

Bind instrumented bytes/symbols, compiler/runtime/options, allocator, libraries, and shipped-build differences. Prove valid/control cases. Retain first diagnostic, operation, object generation, extent, thread, stack, transformations, and input; corroborate bounds/lifetime. This supports that build's invalid operation, not shipped reachability, arbitrary access, execution, authority, or impact. A clean run covers only exercised instrumentation.

### Core lineage

Prefer an existing artifact. Record custody, PID/start, signal, executable/mappings, truncation, digest, and data handling. Match process/build/chronology/input; separate abort, assertion, resource or mitigation faults, and external termination. Preserve original before derivatives. Captured stop-state does not prove cause, repeatability, control, or a primitive. Do not broaden shared-host core capture.

### Debugger lineage

Prefer offline fixture-core work. For authorized live use, record launch/attach, phase, symbols, conditions, thread/scheduler effects, signals, and resume. Trace the smallest disputed transition with valid/control cases and confirm effects separately. A hit, register, or resume is not target control. Do not weaken ptrace, mitigations, or credentials; observer-induced timing/layout limits transfer.

### Syscall lineage

Record process/thread, namespace, vantage, filter, window, clock/loss, and observer authority. Prove observer health. Retain entry/result, layer-visible arguments, object/effective identity, and input correlation. Separate attempted, denied, partial, restarted, completed, and undone operations; inspect state separately. This supports boundary reach and kernel result, not application meaning, authorization, persistence, escape, or impact. Tracing can invalidate race timing.

### Loader lineage

Bind executable/interpreter, ELF/ABI, object identities, search configuration, sanitized environment, working directory, namespace/mount view, and mappings. Compare candidates with the object actually opened. In an unprivileged fixture, use an inert local marker; observe open, mapping, intended entry, identity, and return separately. Writable search metadata is only candidate evidence. Never alter privileged environment, objects, services, plugins, or host loader configuration.

### Record-replay lineage

In an isolated synthetic fixture, bind format, bytes/libraries, kernel assumptions, architecture, initial state, schedule coverage, and nondeterminism. Retain digest, event range, omissions, and failures. Replay without external/shared effects; preserve divergence and validate through source or separate observation. This supports captured chronology, not the same schedule, timing, kernel/device effect, or deployment. Record and replay are one lineage.

### Fuzz lineage

Define hypothesis, grammar, seeds/corpus digests, generator/mutator, dimensions, selection, limits, deduplication, and stops. Verify serialized input and faithful initialization. Link each candidate to parent, bytes, build/state, result, and observer. Reproduce in a fresh fixture and minimize against baseline/control. Corpus, coverage, crashes, and signatures are candidates; findings need exact-build reachability, root operation, oracle, and bounded claim. Minimization/replay add no independence.
