# Resource Limits

## Applies when

Requests, uploads, jobs, queues, parsers, recursion, decompression, fan-out, compute, storage, or external calls can consume resources or money.

## Security properties

- Hostile/external or shared-service work has independently enforced finite resource limits per operation, identity/source, and service where those boundaries exist.
- Capacity exhaustion fails predictably without bypassing authority or corrupting state.

## Requirements

- Start with efficient algorithms, streaming or bounded batches, sensible worker/thread concurrency, cancellation, and retries controlled by actual policy and measured errors. Avoid busy-waiting, uncontrolled fan-out, and needless repeated work.
- Bound hostile/external input and shared-service consumption in bytes, parsed complexity, memory, duration, output, storage, concurrency and downstream cost according to the trust boundary. Keep independently enforced containment and useful worker safeguards. Derive values from actual operator policy, not test constants or model guesses. Use measured workload/failure evidence to assess whether those controls are effective, not to invent operator consent.
- Productive operator-local model work is not hostile/shared-service traffic merely because it loops. Do not mandate finite steps, agent calls, phase cycles, semantic repairs or correction attempts when operator policy supplies none. Cancellation, trusted progress/inactivity leases, measured errors, authorization/disclosure and honest exhaustion remain required. This does not relax input/output/schema/complexity limits or authorize hostile execution without containment.
- Do not infer a separate host-wide CPU quota, cgroup setup, or CPU-controller delegation
  from a generic checklist. Require stronger aggregate controls when per-operation/worker
  safeguards cannot meet a concrete security, shared-capacity, availability, or cost need,
  or a binding standard requires them. Locality does not exempt a workload from those needs;
  their absence is a blocker only where the corresponding requirement applies.
- For externally triggerable, shared, or multi-tenant services, apply admission control and independent request, identity/source, worker/queue, and service-wide budgets where those boundaries exist.
- Classify caller data versus caller-controlled executable behavior under
  [Untrusted Execution](untrusted-execution.md#classify-the-execution-surface).
  Untrusted code/capabilities still require independent containment; efficient application
  code is not a substitute for that boundary.

## Trace request cost to accepted work

A request count is not a work count. One admitted envelope can contain many batch operations, expand during decoding, trigger costly queries or transformations, occupy a queue/worker, produce large output, or fan out into billable downstream calls. Identify where cost is incurred and which authority owns each budget. Enforce admission before avoidable expensive work, account for nested operations and retries, and reconcile reserved versus actual usage where applicable. A later rejection does not refund CPU already spent or prove an external action did not occur.

Compare lightweight and costly valid fixtures with known input shape, batch size, expansion, fan-out, and output. Measure admitted work, worker/queue occupancy, downstream calls, and spend as applicable rather than inferring them only from response time or payload size. A compressed-body limit does not bound decompressed input; a page-size limit does not necessarily bound query work; one webhook or socket message can schedule multiple jobs. [API security](api-security.md) owns interface/representation equivalence and [input validation](input-validation.md) owns accepted structure and complexity. Specialized parser, archive, and egress controls remain with their owners.

Include warm/cold cache paths, concurrency, cancellation propagation, and uncertain retries in the cost model when relevant. A cache hit can hide backend cost; a timeout can leave work running; a retried or rejected action can still incur downstream expense. [Error handling](error-handling.md) owns partial-effect recovery and reconciliation. Spending alerts reveal risk but do not independently enforce a spending ceiling; record the residual exposure when the integration cannot enforce the required budget.

### Bound the work a write leaves for later readers

A cheap accepted write can add work to every later listing, aggregation or refresh. A write-rate limit does not cap that accumulated read cost. Identify the stored quantity that drives work, which readers pay for it, and whether one tenant can increase costs for others. Bound retained growth or redesign the read so ordinary requests need not process the entire accumulated history. A small response is not necessarily a cheap query.

Compare two small synthetic histories with the same visible page size. Inspect rows or objects examined and work queued by the next read, not just returned items or elapsed time. If the budget assumes bounded work per page, the plan or counters must support that assumption as history grows. Use cost estimates or a local fixture; production load is not required to check the design.

## Selective availability and business contention

Availability is scoped to users and operations, not only process uptime. A service may remain generally responsive while one tenant loses worker capacity, one account is repeatedly suspended, or a reservation flow is depleted. Compare separately known affected and unaffected synthetic users/workflows, their entitlements, shared-resource state, and accepted operations. Ordinary demand, legitimate scarcity, and intended priority rules are competing explanations; the symptom alone does not establish deliberate disruption or a defective budget.

Select controls for the boundary causing the harm. Admission and per-identity/service budgets can protect shared capacity, while fairly allocating scarce business inventory may require a business rule under [anti-automation](anti-automation.md) and [authorization](authorization.md). Authentication alone does not prevent authorized-but-abusive contention. Equally, a business quota does not contain a hostile parser or an untrusted worker. Measure the limits' collateral effects: a shared-source limit, global cap, challenge, or expensive delay can deny unrelated legitimate work even when total server health looks normal.

Use controlled, non-destructive workload comparisons within approved policy; do not create a real outage to confirm a hypothesis. Record both the protected operation and the legitimate work displaced. These shared-service controls do not turn productive operator-local model activity into hostile traffic or justify invented productive-work quotas; the distinctions in Requirements remain binding.

## Failure modes

- Using one request-per-minute constant as a universal defense.
- Bounding a request body while leaving decompression, query, queue, fan-out, or output unbounded.
- Charging limits after expensive work already occurred.
- Turning generic resource guidance into a host-reconfiguration prerequisite without a demonstrated need.
- Measuring only HTTP envelopes or total uptime while batch cost, continuing jobs, downstream spend, or selective denial remains invisible.
- Treating a cost alert as an enforced limit, or treating every contention symptom as an attack.

## Verification

- Test boundary, concurrency, timeout, cancellation, queue, expansion, output, and degradation behavior.
- Measure operation cost and inspect the controls actually required by the workload. Do not demand unrelated host-controller probes or claim unenforced quotas exist.
- Compare relevant encoded/expanded, single/batch, cache, retry, and concurrent paths against independently known workload facts. Verify admission, accounting, cancellation/cleanup, and downstream effects where those boundaries exist.
- Inspect per-user/per-operation outcomes as well as global saturation, including legitimate-user and control-overhead costs. A negative result establishes only the workload and state exercised, not an unrestricted capacity guarantee.

## Related guidance

- [Anti-automation](anti-automation.md) owns business-flow abuse policy.
- [Untrusted execution](untrusted-execution.md), [file handling](file-handling.md), and [SSRF and egress](ssrf-egress.md) own specialized resource consumers.

## References

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011): historical framing for selective application-level unavailability, not present-day workload limits or product behavior.
- [OWASP API4:2023](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/): batch, output, concurrency, and integration-cost boundaries. Its deployment examples do not mandate a container or host-wide quota for every workload.
- [OWASP API6:2023](https://owasp.org/API-Security/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/): business-flow depletion can harm legitimate users without a general service outage.
