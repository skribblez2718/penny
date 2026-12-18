# XSS Delivery and Rendering Contexts

Companion detail for [Cross-Site Scripting Prevention](xss.md). The canonical overview retains stable anchors for these sections.

## Separate path, execution, and impact

Reflected and stored describe delivery and persistence; DOM-based describes client-side processing. These dimensions can overlap: a stored value can reach a DOM sink, or a reflected insertion can consume additional client-local data. Do not force a flow into one exclusive category.

Keep separate evidence for:

- **Influence:** who controls which input, and how it reaches each output occurrence.
- **Interpretation:** which consumer parses it, under which syntax, origin, policy, and activation conditions.
- **Delivery:** whether another user's supported browser can produce the required request or stored state and encounter the relevant consumer.
- **Impact:** what that execution or markup change can actually read, submit, display, or persist with the viewer's authority.

A harmless unique marker can identify propagation without making an execution claim. Examine every occurrence independently; the same value may be safe text in one and unsafe syntax in another. A response header, redirect, or protocol-construction issue belongs to its own sink analysis, not automatically to XSS. A request from an image element proves neither document rendering nor script execution. An authentic application URL and certificate likewise do not establish the integrity of injected page content.

## Trace producers and consumers

Map external producers to eventual renderers: query/body/path data, processed cookies and request metadata, profile and business fields, file names and file contents, imports, mail, integration responses, and logs. Data in an internal database or generated diagnostic is not trusted merely because the last hop is internal. Review error templates independently of normal pages; console-oriented diagnostics reused as HTML need an output boundary too.

For stored flows, establish that the workflow committed the value, then follow delayed processing, derived lists, caches, and role-specific views. A search value may be displayed immediately and later promoted into a popular-search list. A tenant field may be inert in the tenant UI yet enter a shared administrative dashboard with different rendering and authority. Use distinguishable benign markers for fields whose later provenance would otherwise be ambiguous.

A missing marker can mean an incomplete workflow, moderation, a derived-content threshold, a stale representation, an unvisited consumer, or no propagation. Compare completed and incomplete states, intended viewer roles, and the actual stored/rendered representations before treating absence as negative security evidence. Ordinary use may encounter stored content without any crafted-link interaction.

## Establish browser-deliverable input

A manually edited request demonstrates server behavior, not what a victim browser can send. Treat request issuance, credential eligibility, server acceptance, response consumption, and activation as separate prerequisites. Record method, field/source precedence, session state, redirects, referrer policy, and relevant origin/embedding restrictions.

Compare a method or source alias only where authorized: a query parameter, body field, and cookie with the same name need not be equivalent. POST-only processing is not automatically unreachable, and conversion to GET need not preserve the vulnerable operation. A cookie or `Referer` field editable in a request tool is not proof that another user's browser can supply that value; establish an actual cookie-setting or browser-generated referrer path. Do not assume plugin-assisted header control.

Structured endpoints add two independent questions: can the browser send a body the endpoint accepts, and will the response be consumed in an active document/rendering context? Form serialization, separators, line endings, character encoding, and endpoint content-type dispatch can invalidate an otherwise valid hand-built XML or JSON request. Do not generalize a particular form construction to arbitrary structured messages or assume all XML contains a usable separator. Parsing a response as application data is not equivalent to navigating to it.

Application-generated messages are a separate delivery path. Where a sharing or feedback feature sends messages through the organization's own system, establish the caller's control over the sending feature, reachable recipients and content, and the recipient's subsequent interaction with a link or renderer. Authentic organizational delivery does not make attacker-controlled content trustworthy or prove execution. Review message-generation authorization and the eventual rendering boundary separately.

CORS governs response sharing, not all request transmission or rendering permissions. A failed preflight can prevent a subsequent request; conversely, some requests can be sent without permission for the initiating script to read their responses. Neither a CORS error nor a successful cross-origin read establishes XSS. Follow the actual read-to-render path.

## Match protection to the parser stack

Choose the boundary from the consumer, not from a list of forbidden characters. Do not encode a finished trusted template as a substitute for protecting its variable values: that also destroys intended markup.

| Destination                                       | Engineering boundary and discriminating observation                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ordinary text                                     | Prefer framework text binding, `textContent` on an ordinary element, or a text node. These insert text rather than HTML; do not pre-encode it. Check that later code does not serialize and reinsert it as markup. Text assignment to script or style content is not this safe-text case.                                                                  |
| Ordinary text attribute                           | Keep the element and attribute names fixed. Use the framework/library's encoding for a quoted HTML attribute in a template. Direct DOM assignment to a fixed ordinary text attribute is not HTML encoding. Inspect the parsed value, not just response spelling.                                                                                           |
| URL-valued attribute or navigation                | Parse and constrain schemes and destinations for the operation; encode individual components where required, and protect the enclosing HTML attribute when templating. Component encoding does not validate a whole URL. Observe the effective resolved destination and activation.                                                                        |
| Script or event handler                           | Avoid untrusted code, identifiers, expressions, and string-built handlers. Register trusted functions and pass data. If legacy inline string data is unavoidable, use a maintained encoder documented for both the inner JavaScript string and the enclosing HTML script/attribute context. Generic quote escaping or HTML encoding alone is insufficient. |
| Style                                             | Avoid arbitrary CSS source construction. Use fixed properties and property-specific constrained values; resource-bearing values need URL policy too. Neither HTML encoding nor a CSS API validates arbitrary styling intent.                                                                                                                               |
| Intended HTML, SVG, rich text, or Markdown output | Sanitize for the permitted language and resulting sink, including attributes and URL/style semantics. Verify converter, sanitizer, framework bypass, and later DOM/library mutation as one boundary. A tag allowlist alone is insufficient.                                                                                                                |

For inner JavaScript string data, a quote-only escaping scheme can fail if an attacker-controlled backslash changes how an inserted escape and the following quote are parsed, leaving the quote able to terminate the string. Compare the transformed string and its delimiters under the actual string grammar, independently of the enclosing HTML boundary. Avoid the boundary or use the maintained encoder with a documented contract for both contexts; do not turn this interaction into a handwritten universal encoding recipe.

HTML character references are context-sensitive syntax, not proof that a value is inert. An attribute can decode before a URL or event-handler interpreter consumes it. In inline script, protecting a JavaScript string alone does not establish protection against the enclosing HTML parser. A syntax error in one script does not establish that no other script or handler executes. Prefer removing these nested interpreter boundaries rather than hand-building a universal encoder.
