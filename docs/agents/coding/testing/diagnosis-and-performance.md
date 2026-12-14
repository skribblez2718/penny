# Diagnosis and Performance

## Applies when

Investigating a defect, unexplained behavior, intermittent failure, latency, throughput or resource-cost problem, or proposing an optimization.

## Diagnose from observations

State the symptom, expected contract, environment and available evidence. Reproduce with a controlled case when possible; preserve the smallest input and state that still exhibit the failure. Collect actual outputs, logs or traces before treating an explanation as fact. Separate observations from hypotheses and unknowns.

Use a debugger, tracing, differential run or targeted instrumentation to isolate where reality first differs from the contract. Choose a check that discriminates competing explanations. Change one relevant condition when that makes the comparison interpretable. Do not blame a compiler, library, operating system or network merely because it is unfamiliar.

Investigate the causal chain, not only the final exception. A queue timeout may originate in saturation elsewhere; a parsing error may follow an earlier schema mismatch. An absent error message is not evidence of success. Preserve useful diagnostic context while keeping secrets and unnecessary sensitive data out of logs and reports.

Fix the root cause within the authorized boundary where practical. A local containment may be safer when a broader correction needs separate scope; state the remaining cause and limitation. Add a regression oracle that would detect the observed defect. Re-run the reproducer and applicable surrounding checks, not just the newly added test.

For intermittent failures, examine schedules, shared state, timing, cleanup and environmental assumptions. Vary relevant concurrency or platform conditions when feasible. Do not dismiss a spurious failure without an explanation or represent a clean rerun as proof that a race is absent.

## Compare the same request context

For authorized request investigations, preserve the relevant request/response history and
redirect chain without retaining unnecessary secrets. Control identity, authorization state,
workflow state, method/body, content type and encoding when comparing a changed input with a
baseline. Account for client transformations, proxy routing/normalization, cache state and
timing; interleave valid controls where drift could explain a difference. Confirm that both
cases reached the intended operation rather than a login page, cache or error handler before
attributing the change to the selected parameter. Keep raw evidence distinguishable from
normalized comparisons so normalization does not erase the behavior being investigated.

Replay and browser confirmation establish different facts, not mandatory consecutive steps.
A replay client may follow redirects, attach credentials or send requests differently from
the affected browser. It does not reproduce all origin, cookie or execution policies. A
response containing markup is not proof of browser execution; a successful replayed mutation
is not proof that another user's browser can cause it. Where browser/user impact is the claim,
use an explicitly authorized controlled browser context and a harmless observable effect,
then record the actual identity, origin and policy conditions. See [XSS](../../security/coding/xss.md)
and [browser security](../../security/coding/browser-security.md) for the corresponding boundaries.
A browser failing to reproduce an effect does not erase a separately established server-side
fault, nor does transport reproduction by itself establish user impact.

## Interpret response-fed progress and termination

When each response supplies the next cursor, bound or test input, validate response status,
route, session and expected schema separately from extracting the next value. Failure to
extract the next value can mean exhaustion, but also a login redirect, failed operation,
changed format, encoding difference or suppressed diagnostic. Treat such a stop as unknown unless an
independent end condition establishes completion. Preserve the last valid state and failure
reason instead of reporting a partial result as complete.

For a synthetic ordered fixture containing duplicate values, a strict descending value bound
can visit every distinct value while still missing duplicate rows. Null handling, collation,
ordering, concurrent mutation and parsing assumptions can introduce other gaps. Compare with
separately known fixture contents or a reliable count/end signal appropriate to the contract;
progress through observed values alone does not establish all-row coverage. This reasoning
applies to pagination and response-driven experiments without reproducing historical data
extraction scripts.

Use the operator's actual progress, inactivity and cancellation policy for productive local
investigation; do not invent iteration or repair caps. This does not waive authorization,
containment, or [resource limits](../../security/coding/resource-limits.md) on hostile input, external
calls or shared-service work. A policy/resource stop, an invalid observation and successful
completion remain different outcomes.

## Optimize a demonstrated problem

Define the workload and target before tuning: representative inputs, request rate, data size, access pattern, latency distribution, throughput, memory or downstream cost. A count of machines or a small average latency does not identify a bottleneck. Include tail latency, contention, saturation and growth behavior where they matter.

Measure a baseline with an appropriate profiler or experiment. Distinguish algorithmic growth from constant costs, I/O from computation and cold from warm state. State the measurement environment and uncertainty. Optimize the constrained path rather than rewriting everything that looks inefficient.

Compare before and after under comparable conditions, including correctness and important edge cases. Preserve semantic guarantees such as ordering, evaluation count, durability and acceptable staleness. Hide justified optimization details behind a stable interface instead of burdening all callers with a fast path's internals.

Do not trade maintainability for an unmeasured benefit. Conversely, do not reject a necessary optimization solely because it is less elegant: name the measured tradeoff and retain tests and an explanation of the constraint. Avoid making a benchmark pass by changing its workload or weakening its oracle.

## Verification limits

A local benchmark establishes behavior under its stated workload, not general scalability or production reliability. A static warning, hypothesis or another model's diagnosis is not causal proof. If reproduction or measurement is unavailable, report the supported partial finding and a discriminating next check rather than inventing a result.

## Sources and scope

Historical replay and response-fed reasoning: Dafydd Stuttard and Marcus Pinto, _The Web
Application Hacker's Handbook_, second edition (2011). Tool interfaces and executable examples
are not current procedures. The [OWASP WSTG v4.2 foreword](https://owasp.org/www-project-web-security-testing-guide/v42/)
supports contextual, complementary investigation rather than exhaustive tool-based assurance.
The comparisons here are methodological guidance; they do not establish a particular browser,
server or deployment's behavior.
