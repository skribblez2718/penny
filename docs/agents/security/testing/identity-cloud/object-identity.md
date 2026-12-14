# Object resolution and native request lifetime

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

A checked name, retained handle and later opened object may represent different authority. For native consumers also distinguish valid input, a reproducible defect, memory influence, a bounded primitive and effective capability.

## Decision contract

The property is that privileged operations preserve caller authorization, object identity, type, access rights, buffer bounds and lifetime through every transition. The null retains the checked object and safe request semantics; the violation accesses another fixture object or produces an independently attributable invalid native operation. For native acceleration, separately test preservation of cryptographic semantics and the accelerator interface's authorized input/output and memory scope; object binding alone cannot settle those properties.

## Comparison and oracle

Use a disposable instrumented host/build and synthetic objects. Establish an entitled and denied open/mutation. Record requested rights, actual handle rights, caller/impersonation context, kernel versus user request provenance, object type and immutable identity. Vary one path representation, reparse transition, retained handle, request branch or completion/cancellation ordering.

Compare check-time and use-time objects through independently collected handle/file/kernel traces. Include source and destination roots for rename/link/restore operations and every descendant for recursive cleanup. A stable pathname or successful initial check is not evidence of stable object binding.

For driver/registry/queue questions, establish exact build/symbols, device reachability, per-request authorization, lengths/types, initialized state and ownership across callbacks. Separate a crash, corruption, read/write primitive, protected-state effect and benign execution. Signed-driver admission does not prove safe IOCTL authorization; hidden inventory entries do not prove absence of execution.

For a cryptographic accelerator interface, use a disposable build, test keys and independently specified known-answer vectors, with a reference path whose expected outputs are established without the accelerator. Record the algorithm/parameters, ABI, input/output lengths and encodings, selected backend, caller context and permitted buffer/key scope. Hold those inputs constant and switch only the reference versus accelerated path; include independently labeled invalid inputs and instrumented boundary canaries. The null preserves known-vector outputs and rejects out-of-contract requests without touching protected fixture state. The violation is a reproducible semantic mismatch or independently traced out-of-scope access, not simply faster execution. Correlate output equivalence with a separately collected call/memory trace to confirm which backend ran and what it accessed; equal outputs alone do not prove scope confinement. Legitimate representation or optimized-path differences can explain a mismatch; a wrong ABI, fallback backend or observer timing can invalidate measurement. Stop on unexpected access, faults or loss of instrumentation, restore fixture buffers/configuration and retire test keys. Claim only the vectors, interface and scope actually observed, not general cryptographic assurance, side-channel resistance or production exploitability.

Use controlled ordering or instrumentation before timing sweeps. Record actual wait/completion events, pending work and resource growth under owner-defined bounds. Compare whole versus chunked transfer and cancellation with known pre-state; an acknowledgment may precede actual copying.

## Confounders and limits

Intended handle transfer can authorize access. Instrumentation delays, mismatched symbols, stale PIDs, incomplete traces, resource exhaustion and unrelated blocking can imitate the proposed defect. A process lineage change does not prove a token change.

Stop before production faults, uncontrolled kernel writes, real-data recovery or loss of snapshot recovery. Restore namespace, handles, callbacks, tasks and pending operations, not just file bytes. Record delayed effects and discard the fixture when integrity cannot be established. Bound all exploitability claims to separately observed stages and mitigations.

See [token context](token-context.md), [execution](execution-authority.md) and [observation](observation.md). Fix owners: [file handling](../../coding/file-handling.md), [untrusted execution](../../coding/untrusted-execution.md), [security verification](../../assurance/security-verification.md).
