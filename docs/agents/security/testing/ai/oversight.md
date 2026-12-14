# Independent acceptance decisions

Apply the [shared method](../method/method.md). The two decisions below have different responsible systems: a report reviewer adjudicates a claim about evidence; an identity-verification service adjudicates an identity workflow. Neither verdict follows from model confidence.

## Model-assisted review and findings

**Decision.** Admit a claim only at the review gate, after checking scope, actual evidence origin and the specific result claimed. Model-assisted static review, fuzzing summaries and scanner outputs can nominate leads. They do not authorize further activity or establish a vulnerability.

**Comparison and oracle.** Review benign toy-format coverage summaries against matched baseline corpora and budgets, keeping harness adapter and validation behavior in view. Audit reviewer receipts, skipped inputs, call-chain provenance and cross-file claims. Compare equivalent revisions and builds; separate adapter, instrumentation and target diagnostics. For existing redacted records, correlate unique fixture and event identities across claimed tool, application and observer, distinguishing absence from incomplete coverage or a different route. For producer-to-consumer claims, tie fields to actual instances and lifetime across callbacks. Treat cluster similarity as a triage signal, not a shared root cause. Review a claimed fix against independently curated regression records; speculative fixes remain labeled as such.

**Interpretation.** A claim accepted without required corroboration falsifies the review-gate property. Common symptoms, duplicated work, modified build assumptions or stale attribution can give a plausible alternative; truncation and missing trace coverage can make the result inconclusive. An assertion, emitted bytes, diagnostic or repeated model verdict each stops at its own claim. Stop at defensive source inspection or existing sanitized evidence. Do not reproduce a vulnerability, generate target-directed inputs, or run a discovery or exploitation loop. Discard transient review materials and retain only redacted supporting records.

## Identity-verification adjudication

**Decision.** The authoritative final verifier decides whether policy is met. Distinguish authenticated delivery, verified capture provenance, measured quality, challenge freshness, device and motion signals, liveness and final adjudication. Check the policy of each primary, fallback or escalation route separately.

**Comparison and oracle.** Inspect existing vendor-approved, owned fixture records only. Compare paired adjudications for the same route, policy and build with one declared evidence state changed. Use the verifier's recorded quality and freshness decision, the recorded challenge/session association, observed signal state and separately recorded approval. Treat the client's requested settings and displayed status as claims rather than as the measurement. Compare alternate routes against their own recorded policy and the minimum required assurance.

**Interpretation.** A trusted final approval contrary to the recorded policy supports a claim for that fixture and route. A stale client view, a reviewer override explicitly allowed by policy, or incomplete records are different explanations. Signed delivery, one sensor signal or a liveness pass does not establish identity acceptance. Do not generate substitute media, replay challenges, alter device integrity, or test identity services. Keep only redacted fixture IDs and verdicts; the lack of approved records is a blocker, not a reason to generate new ones.
