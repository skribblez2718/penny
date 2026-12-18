# Security verification coverage and observation

This companion to the [Security Verification](security-verification.md) baseline owns detailed operation mapping and observation-coverage interpretation. The baseline owns evidence states, controlled-experiment requirements and completion claims; [assessment coverage and freshness](acceptance/coverage-and-freshness.md) owns the closeout ledger.

## Map operations, principals, states and routes

An inventory should distinguish references found in source, scripts, comments,
configuration or passive response parsing from requests actually sent, and from
operations successfully exercised. Record discovery provenance and prerequisites.
User-directed browsing can supply valid navigation for dynamic clients and ordered
workflows, but neither navigation nor a discovered link grants permission to invoke
it. A URL tree omits parameter-selected operations, alternate methods, APIs and
state-dependent behavior unless the evidence includes them.

Where a supported client configuration could change navigation or server code paths,
compare relevant configurations within the authorized scope: for example, scripting
or cookie availability when the application supports those modes. Record the changed
configuration, resulting paths and each case's identity/state and valid workflow.
Losing a required session, token or script dependency is a broken prerequisite, not
evidence of an alternative path; a different response alone is not a vulnerability.
Do not disable features as a universal discovery step.

Where relevant to the known stack and authorized scope, generate additional candidates
from the roots of already enumerated directories (possible listings or default pages),
path hints in already available `robots.txt` metadata, file-extension variants of known
resource names (possible backup or source copies), and default-content dictionaries
suited to identified components. Tag each candidate with its directory/reference,
metadata source, transformation or dictionary/version; keep generation separate from
a request or a confirmed operation. A candidate is not proof of existence or exposure,
and a dictionary miss is not proof of absence. Robots rules and other discovery hints
grant no permission. Before any authorized request, apply the effect checks below;
interpret responses with calibrated valid/nonexistent/denied comparisons, not a status
code or listing-like body alone.

For each selected operation, connect:

- The method/remote operation and effective route, host and relevant intermediary
  path, including meaningful representation or normalization variants.
- The input locations and roles: path, query, header, cookie, body and any relevant
  stored or asynchronous input; the receiving parser, transformation and later use.
- The principal, role, tenant, object ownership and intended entitlement, using known
  fixtures and independently established policy rather than menu visibility.
- The valid workflow sequence, session/token prerequisites, relevant prior state and
  observable outcome, including committed mutations and delayed/external work.

Preserve anonymous, authorized and forbidden comparisons where the property requires
them. A single account that cannot guess another owner's object is not evidence of
isolation. A forbidden-case rejection is interpretable only with a valid object,
known entitlement and a successful authorized baseline; otherwise report the missing
prerequisite. Even multiple-account navigation does not enumerate every deployed route.

Group repeated URLs or reports by a justified logical operation/root cause, not just
string equality. Volatile identifiers, calendars and test-created records can mimic
new functionality. Conversely, merging all instances of a handler can erase tenant,
object, role, encoding or workflow distinctions. State the equivalence rule and keep
security-relevant variants visible. Stop unintended novelty or state creation rather
than treating an endless crawl as useful progress.

## Establish observation coverage

Before interpreting silence, verify that the intended interaction reaches the
observation point. A quiet proxy can mean no communication, an unseen transport,
proxy bypass, a display filter, cache reuse or a failed connection. For non-proxy-aware
clients, distinguish client routing, arrival at the observer, upstream destination
resolution and protocol destination identity; reaching a listener does not prove the
right application received the request. Check for observer-induced routing loops or
ambiguous destinations; one-host evidence does not qualify multi-host routing. Do not
change routing, certificate trust or host policy without authorization for that change.

Record what the tool omits or transforms: filters, automatic replacements, redirect
following, method conversion, encoding, compression and client/session updates. Check
the emitted request and original response, not only a rendered page or normalized
summary. Name the representation edited and the layer observed: structured fields or
unpacked serialization, text/hex views, decoded bodies, encoded messages, wire captures
or rendered previews. Track parsing/re-serialization, automatic length repair, decompression,
transfer framing and interim-response handling. Compare preserved raw and decoded
messages at corresponding layers; a tool's “raw” view may itself be reconstructed.
Automatic repair and rendering are not byte-exact evidence. Record the actual protocol
versions on relevant hops and any translation; do not assume HTTP/1.1 framing applies
unchanged to HTTP/2 or HTTP/3. Upstream proxies, authentication and client-certificate
handling can change compatibility, routing or identity; re-establish the valid baseline
for that arrangement rather than inheriting a historical suite's capability list.

Attribute the active resource to its actual bytes/version and loading/cache
state; a reference or a bodyless response is not the resource body. Under RFC 9110,
for an otherwise eligible conditional GET/HEAD with no earlier failed precondition,
a matching `If-None-Match` validator produces 304, not a new body; `If-Modified-Since`
is ignored when `If-None-Match` is present. A 304 refers to a stored representation.
This protocol rule does not establish which bytes the client actually used.

A client UI becoming enabled proves neither entitlement nor server acceptance.
No event-time request can also reflect previously supplied state, delayed validation
or a channel outside the capture. Correlate complete communication and authoritative
state evidence before drawing a conclusion about where a protected outcome is decided.
