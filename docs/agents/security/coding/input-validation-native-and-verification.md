# Input Validation: Native Capacity and Verification

Companion detail for [Input Validation](input-validation.md). The canonical overview retains stable anchors for these sections.

## Verify native capacity and integer conversions

Apply native reasoning only where a request-controlled value reaches native code, including through a managed-language extension or foreign-function interface. Library presence or a long-input error alone does not establish reachability. Trace the actual signatures, lengths, units, ownership, and lifetimes through wrappers and conversions.

For a copy into fixed or allocated storage, prove that the destination fits the bytes actually written, including required terminator space. A counted API does not prove this: supplying the source length as the count is not a destination-capacity check. Separate these mechanisms:

- An unchecked copy can overwrite adjacent stack or heap storage. Saved return information and allocator metadata are possible neighbors, not universal layouts. Compiler, ABI, allocator, and mitigations affect consequences.
- A counted loop can fill the buffer correctly and then write its terminator one byte past the end. Account for that write separately; a small overwrite is neither harmless nor proof of control-flow impact.
- A bounded copy can leave data unterminated without writing out of bounds. A later string consumer may then read beyond the intended extent, potentially exposing earlier request data. Distinguish this over-read from the terminator overwrite above; caching, session mix-ups, and shared state can also explain unexpected content.
- Corruption can manifest during a later allocation, release, or use rather than during the triggering request. Preserve request history and diagnostic correlation; intermittency is compatible with delayed corruption but does not diagnose it.
- Sizing arithmetic can overflow or narrow before allocation while the copy still uses the original extent. Check intermediate types, representability of additions/multiplications, allocation failure, and the exact allocation/copy arguments.
- A signed negative count may pass a signed upper-bound-only test and then become a large unsigned copy count. That is not the same as a comparison already using an unsigned operand such as sizeof: evaluate actual promotions, type ranks, widths, and conversions. Establish both lower and upper bounds before conversion, and tie the checked count to the data actually consumed. A check of an unrelated length cannot constrain a later uncounted copy.

Do not assume all integer overflow wraps, all short integers have a particular width, or every negative mixed-type comparison succeeds. Derive boundaries from the actual language and data model. Fixed formatter syntax is another independent property: a short value used as a format program is not made safe by a length check; use [injection prevention](injection.md) for that sink. Prefer safe representations and capacity-aware APIs, but verify their contracts rather than replacing one API name and declaring the error removed.

## Preserve the processing context

Use a known-good baseline and controlled deviations within explicit authorization. Keeping other fields valid improves attribution when early rejection hides later paths; it does not replace tests of interacting fields and workflow transitions. Test combinations where individually valid inputs can produce an invalid action. An isolated negative result may simply omit a necessary state, actor, later step, or coordinated parameter.

Preserve required identity, session, form state, and serialization. Where wrapping depends on a per-form pad, nonce, challenge, or token, a value generated for a different form can fail to unpack before business validation runs. A client-supplied checked marker is not evidence that validation ran. Producing correctly wrapped invalid content is not evidence that the server accepted it. Do not transplant obsolete applet/plugin tooling or custom obfuscation as an inspection or security recommendation.

Record the representations actually observed: form value, transmitted request, edge-parsed input, application value, consumer argument, and final state where available. Tools can encode, decompress, normalize, or repair framing automatically. A rendered preview is not byte-exact evidence. Separate cache reuse, stale pages, expired state, proxy limits, and alternate handlers from fresh execution. Disabling scripts can break the normal request path; a valid replayed baseline often isolates the server question more cleanly.

## Attribute observations before claiming effects

A numeric coercion error can identify a reached conversion boundary, not prove safe handling elsewhere or SQL interpretation. The first error among several invalid inputs can hide later processing; identical messages need not mean identical causes. A reflected transformation in one route can inform a hypothesis about another only when there is evidence that the transformation is genuinely shared. Decoding opaque content, a timing difference, or a parser error does not by itself establish forgery, an oracle, unauthorized access, or execution.

Compare equivalent application-consumed values across input locations when investigating inconsistent filtering. Blocking even on an unused parameter can suggest an intermediary, but application/framework validation can look similar. Include duplicate precedence, omitted fields, reconstructed values across fields, and handler changes as competing explanations. Reflection is not execution and a block page does not identify the enforcing component without corroboration.

For native paths, exceptions, partial responses, connection closure, outages, and unexpected data are leads. They can instead reflect controlled rejection, resource exhaustion, proxy behavior, or unrelated faults. Seek internal diagnostics or controlled local instrumentation that connects the input to the invalid memory access or conversion. A crash is not proof of memory corruption, and memory corruption is not proof of code execution; absence of a crash does not exclude an over-read or small overwrite. Use only authorized, contained checks; do not induce production faults to strengthen attribution.

State the identities, states, routes, representations, and observation channels actually exercised. Negative evidence covers those conditions, not the whole application. Keep source inspection, documentary support, controlled results, and deployment observations distinct under [security verification](security-verification.md). Independent behavior evidence remains necessary before claiming a particular implementation satisfies the guidance.
