# Cross-Site Scripting Prevention

## Applies when

Untrusted data can reach browser markup, script, style, URL, rich-text, template, Markdown, or unsafe rendering APIs. Include immediate responses, persisted data, imported content, errors, and client-only flows.

## Security properties

- Untrusted content cannot execute script or alter browser authority in its rendering context.
- Dangerous sinks are centralized, justified, and protected by context-aware encoding and defense in depth.
- Content remains within its intended display, resource, navigation, and submission permissions, including when script execution is blocked.

## Requirements

- Prefer framework escaping and safe DOM APIs; select protection for the actual HTML, attribute, URL, CSS, or JavaScript context, including enclosing parsers. Input validation supplements rather than replaces output safety.
- Treat rich text and Markdown conversion as a privileged sanitization boundary with explicit sanitizer ownership, configuration, and tests. Define permitted elements, attributes, URL destinations and style semantics; use a maintained sanitizer and test downstream mutation and reparsing.
- In Lit, `unsafeHTML`, `unsafeSVG`, `unsafeStatic`, `.innerHTML`, and related raw rendering APIs are privileged sinks: never pass untrusted values without an explicit, reviewed sanitizer boundary.
- Deploy CSP as defense in depth; use report-only rollout and consider Trusted Types where browser support and architecture justify it. Neither certifies the content or repairs unsafe application rendering.
- Verify every reachable renderer, not just the original input form. Reassess a value whenever another consumer changes its interpretation.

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

| Destination | Engineering boundary and discriminating observation |
| --- | --- |
| Ordinary text | Prefer framework text binding, `textContent` on an ordinary element, or a text node. These insert text rather than HTML; do not pre-encode it. Check that later code does not serialize and reinsert it as markup. Text assignment to script or style content is not this safe-text case. |
| Ordinary text attribute | Keep the element and attribute names fixed. Use the framework/library's encoding for a quoted HTML attribute in a template. Direct DOM assignment to a fixed ordinary text attribute is not HTML encoding. Inspect the parsed value, not just response spelling. |
| URL-valued attribute or navigation | Parse and constrain schemes and destinations for the operation; encode individual components where required, and protect the enclosing HTML attribute when templating. Component encoding does not validate a whole URL. Observe the effective resolved destination and activation. |
| Script or event handler | Avoid untrusted code, identifiers, expressions, and string-built handlers. Register trusted functions and pass data. If legacy inline string data is unavoidable, use a maintained encoder documented for both the inner JavaScript string and the enclosing HTML script/attribute context. Generic quote escaping or HTML encoding alone is insufficient. |
| Style | Avoid arbitrary CSS source construction. Use fixed properties and property-specific constrained values; resource-bearing values need URL policy too. Neither HTML encoding nor a CSS API validates arbitrary styling intent. |
| Intended HTML, SVG, rich text, or Markdown output | Sanitize for the permitted language and resulting sink, including attributes and URL/style semantics. Verify converter, sanitizer, framework bypass, and later DOM/library mutation as one boundary. A tag allowlist alone is insufficient. |

For inner JavaScript string data, a quote-only escaping scheme can fail if an attacker-controlled backslash changes how an inserted escape and the following quote are parsed, leaving the quote able to terminate the string. Compare the transformed string and its delimiters under the actual string grammar, independently of the enclosing HTML boundary. Avoid the boundary or use the maintained encoder with a documented contract for both contexts; do not turn this interaction into a handwritten universal encoding recipe.

HTML character references are context-sensitive syntax, not proof that a value is inert. An attribute can decode before a URL or event-handler interpreter consumes it. In inline script, protecting a JavaScript string alone does not establish protection against the enclosing HTML parser. A syntax error in one script does not establish that no other script or handler executes. Prefer removing these nested interpreter boundaries rather than hand-building a universal encoder.

## Compare transformations and composed inputs

Record the representation at ingestion, after decoding/normalization/filtering, after storage or conversion, and immediately before the final sink. Track charset and byte-versus-character length rules. A rejected request, an accepted encoded value, and a truncated value are different outcomes. Status or page-shape changes may come from a WAF, application validation, an ordinary error, identity state, a proxy, or a cache; they do not by themselves locate the control or prove rendering safety.

Keep server transformation separate from browser parsing. An extra URL decode or a lossy/best-fit translation after validation can change the characters sent to the sink; establish that the actual stack performs it, rather than assuming a historical framework behavior. Compare transmitted input bytes, server-transformed values, response bytes, decoded response text, and the constructed DOM in the supported browser and parse context. The general representation-at-validation invariant belongs to [input validation](input-validation.md). HTML parser recovery, including any surplus-bracket handling, is a different hypothesis: inspect the resulting nodes and attributes, not just malformed response spelling. Accepted markup or a repaired DOM is not proof of script execution; later application mutation can also explain a DOM difference.

Charset selection is another boundary, not another HTML escape. For byte-based HTML, establish whether input can influence the response charset and how the supported client resolves a byte order mark, transport `Content-Type`, and in-document declarations; a request's charset parameter has influence only if the application uses it. Compare actual bytes with the effective decoder's characters before analyzing HTML structure. Where separately checked fields join one output byte stream, examine decoder state and adjacent template delimiters across the joins, varying each field alone and then together. Do not assume a leading byte consumes an adjacent quote: current decoder rules constrain invalid-sequence handling. A string-fed DOM sink instead starts with characters and does not rerun transport charset selection.

Produce and declare UTF-8 consistently for new content, reject invalid input according to its declared contract, and retain context-safe output construction; an encoding choice is not a sanitizer. Historical UTF-7, high-byte ASCII, UTF-16, Shift-JIS/EUC-JP/Big5 payload outcomes, Unicode-to-ASCII translations, and Firefox/E4X behavior are not current compatibility evidence. Verify any required legacy encoding against its current decoder and supported client rather than importing those results.

A lexical filter and a browser parser can recognize different token boundaries. Where relevant, distinguish bytes lost by an upstream/native string processor from bytes retained but interpreted differently by the final parser. Do not import historical NUL tolerance, malformed-token acceptance, or alternate-language syntax as current facts.

Where a script-capable context is actually reached, distinguish these mechanisms rather than treating every changed spelling as equivalent:

- **Lexical representation:** permitted escapes can change the source spelling of an identifier or string while preserving its interpreted value. Identifier, keyword, and string rules differ; an escape legal in one token category need not be legal in another.
- **Runtime construction or decoding:** concatenation or a decoder can produce a value absent in literal form from the checked input. Establish the actual operation and resulting value; constructing a string alone does not execute it.
- **Dynamic execution:** a constructed string may reach a code-evaluating API through an indirect call or alias. Identify the reached callable, arguments, execution scope, and policy; absence of a direct call spelling does not exclude this path.
- **Property lookup:** a computed property name may select the same member as a fixed dotted reference. Inspect the receiver, effective key, and later use; lookup alone does not prove code execution or sensitive access.

Any claimed equivalence needs support from the actual language, execution mode, transformations, and reached sink. Prefer data-only APIs and fixed, reviewed dispatch over lexical keyword blocking. These distinctions do not validate the historical alternate-language examples.

Look for transformation-order failures rather than collecting spelling variants. First-occurrence-only removal, incomplete handling of reconstructed expressions, or a later removal/decoding pass can create syntax an earlier pass never examined. A sanitizer guarantee can be invalidated by subsequent interpolation, conversion, or reparsing. More passes do not imply greater safety, and absence of a forbidden keyword does not imply absence of equivalent runtime behavior.

Evaluate the final composition as well as individual fields. Short, restricted fields can jointly affect the same parser context through their output order and intervening template text. A small insertion may also reference longer client-local or remote data. Length limits remain useful input/resource constraints, but are not an execution-safety boundary. Compare fields independently and together, preserving legitimate content, and identify the secondary source and policy before inferring capability.

For example, if a title and description pass separate checks but become adjacent template fragments, compare their parsed combined result with each field varied alone. If no additional interpretation occurs, the mere presence of two controlled fields is not a composed-injection finding.

## Prove client-side reachability

Review standalone, embedded, and framework-generated client code for reachable flows from URL/location/referrer data, fragments, messages, fetched content, and browser storage into raw-markup, dynamic-code, or navigation sinks. Include static pages with no visible form or query parameter. A source reference or dangerous-looking API call is a candidate, not a vulnerability: establish attacker control, branch conditions, transformations, actual overload, sink context, and execution/activation path.

Server and client parsers may disagree about extraction boundaries, repeated values, decoding, or parameter names. Substring matching can capture a longer name or an entire URL tail instead of the intended parameter. Fragments are not sent in the HTTP request but can still reach client code. Server validation therefore cannot cover client-local data it never sees, nor a different extraction algorithm. Use structured parsing and verify agreement where the safety argument depends on it.

Inspect actual APIs, not historical name lists. Distinguish a timer supplied a code string from one supplied a trusted function, and a value assigned to a member from its later rendering use. Branch selectors, event timing, authentication, and delayed loads can explain a negative test. Dynamic tracing can establish a particular reached source-to-sink path; it does not certify unvisited paths. Response searches cannot exclude DOM-only execution.

For example, compare a fragment-only marker with the server response and the live DOM. An unchanged response with a changed DOM supports client-side processing; it does not alone prove executable interpretation. Follow the inserted value through its final sink.

## Review secondary consumers and media types

A representation accepted for one purpose must not silently inherit trust for another. A file validated as an image may later be fetched as text and passed to an HTML sink; the relevant failure is the retrieval-to-render transition, not proof that the browser executed it as an image. Cross-origin read permission does not authorize treating the returned bytes as application markup.

For mail or other imported content, compare what the producer submitted, what transport/gateways delivered, and what the renderer received. Sender normalization or sanitization can explain a negative result that says nothing about recipient safety. MIME and charset conversion, preview generation, storage, and later DOM insertion are separate transformations; use authorized fixtures, not assumptions about a sending client.

For uploads, downloads, and structured responses, record actual response `Content-Type`, charset, disposition, request destination, document mode/namespaces, effective origin, embedding/sandbox policy, and final consumer. HTML/JSON/XML labels or extensions alone do not establish inertness. Direct document navigation, an application data parser, and raw HTML insertion are different consumption modes.

For XML consumed as a browser document, inspect the relevant elements' namespace URIs and local names, not just prefix spelling or the XML label. HTML elements retain their HTML element interfaces in XML documents; this is namespace-sensitive element interpretation within XML, not a switch of the whole response to the `text/html` parser. The HTML Standard describes XML parsers with XML scripting support enabled or disabled, including preparation of `script` elements when enabled. Execution still depends on the actual element or handler, document scripting state, activation conditions, and applicable policies; a namespace declaration or a parsed node alone proves no execution.

Compare the intended data-processing path with any reachable document navigation or later insertion: identify the selected parser, resulting namespace-qualified nodes and attributes, effective origin, scripting/sandbox state, and policy. An inert data parse does not establish safety after those nodes or bytes reach an active consumer. Keep data-only XML on a data-processing path; where rendering is required, apply the explicit sanitization and authority boundaries for the permitted elements and attributes. These are conditional document-processing questions, not proof that an incomplete historical response executes in a supported browser.

Serve untrusted content with intentional types and disposition, and isolate active content from application authority where required. `nosniff`, attachment disposition, and serving origin address different boundaries: the cited Fetch nosniff blocking algorithm covers script-like and style destinations, not every possible consumer. Attachment handling does not establish safety after opening or later reinsertion. A different URL path is not a different origin; scheme, host, and port determine the ordinary origin distinction. Coordinate file-serving controls with the file-handling owner.

## Bound authority and persistence claims

Execution impact depends on effective origin, viewer identity, session controls, exposed operations, readable data, and reachable write paths. A low-privilege field entering an administrator's renderer crosses a different boundary from same-user display. Neither case proves session theft or complete administration by itself. A self-visible field becomes a cross-user issue only with an established alternate writer, encounter path, or other composition; do not assume an authorization or CSRF flaw exists.

Separate readable-credential theft and replay from actions through an already authenticated browser. Failure to read a cookie does not exclude same-origin actions or response access; conversely, code execution does not prove useful replay, arbitrary access to the user's internal network, native control, or every action available to the human user. Check actual authorization and independent confirmation requirements. Requests attributed to a victim account do not alone identify who caused them.

For consequences beyond browser execution, require separate evidence for each bridge: whether administrative changes can expose a writable upload destination for executable publication, whether the serving configuration actually permits execution there, whether a deceptive credential-entry surface actually captures credentials, and whether a separate system accepts those reused credentials under its own authentication controls. Administrative writes alone establish none of these outcomes. Use configuration/source inspection and authorized synthetic evidence, not real credential collection or reuse; constrain publication destinations and credential exposure through the linked file-handling, authorization, and session controls. A source-reported incident is not verification of that incident or of this chain in another system.

A CSRF token check can block the initial request needed to reach a reflected rendering defect. Code that has already executed may be able to read and submit same-origin tokens, but that post-execution possibility does not prove the initial path is reachable. Stored execution and an unprotected alternate entry path need separate analysis; neither “XSS defeats every CSRF defense” nor “the token removes the rendering defect” follows.

When considering an attacker-known token for the initial reflected request, compare its actual binding with the browser state that would reach rendering. A user-bound token might match an induced login to the attacker's account; a session-bound token instead needs the corresponding accepted session, not merely the same account. Require evidence of login-forgery or cookie-setting authority, token validity in that state, and a reachable rendering path; rotation, scope, or other request checks may interrupt the composition. Execution in the attacker's account or session does not establish access to the victim's account: any later account change needs a separate document-lifetime, origin, and authentication bridge. Protect login/session transitions and repair rendering independently.

A public route can run in a browser that is already authenticated. Claims that execution survives later login, framed navigation, or page replacement need observed document lifetimes, origin relationships, and policy evidence. Propagation additionally needs a reachable write and redistribution path, not just execution. Keep these chain conditions separate from historical incident narratives.

Markup-only injection also matters. Changes to displayed facts, credential-entry UI, resource destinations, or effective form actions can violate content integrity or disclose data without attacker script execution. Keep two disclosure hypotheses distinct:

- **Later text entering a resource URL:** depending on parser state and intervening delimiters, later sensitive response text can become part of an unfinished URL-valued attribute before a resource fetch. Compare the parsed attribute, effective resolved URL, and any actually transmitted synthetic data, accounting for browser restrictions and resource policy. A fetch attempt or accepted attribute alone does not establish that sensitive text was sent.
- **Form-field submission:** markup can instead affect which form owns later fields and where they are submitted. Compare the resulting form ownership, effective action, required user submission, and transmitted synthetic fields under the applicable submission policy. This is not the resource-URL data flow.

An accepted form element or unterminated attribute is not proof of disclosure: intervening syntax, parser restrictions, and resource/submission policy can prevent it. Constrain permitted markup and destinations even when script is blocked. Do not infer a particular historical dangling-markup result on a current browser.

## Verify conditional defense in depth

CSP and Trusted Types supplement safe rendering; they are not blanket safety labels. Use report-only rollout to find compatibility and resource issues, then verify enforcement separately. Inspect the policy actually delivered on the affected path, including errors, previews, and cached responses. A report-only policy does not enforce restrictions, and missing reports do not prove safe content.

For a suspected base-URL change, compare the effective document base and resolved relative dependencies before and after the controlled change. Existing base elements, tree order, URL selection, and policy can change the result. Successful base manipulation is not yet proof that an attacker-controlled dependency loaded or executed; verify permitted destinations and the applicable resource policy. Constrain base selection and resource loading deliberately where the application requires it.

Where Trusted Types is adopted, assess browser support, the covered sinks, policy creation, default/fallback behavior, and the validation or sanitization performed by each policy. A typed value is not intrinsically safe; an overly permissive policy can bless unsafe content. The cited Trusted Types Working Draft specifies enforcement for its DOM XSS injection-sink group, not universal coverage of all browser interpretation. Test unsupported-browser behavior rather than assuming a compatibility shim supplies equivalent native sink enforcement.

## Verification and evidence limits

Use authorized, controlled comparisons selected for the actual boundary, not a mandatory attack order or a payload catalog. Test context-specific delimiter/encoding cases, composed fields, rich-text/Markdown sanitization, dangerous-sink call sites, delayed and role-specific consumers, and CSP reporting/enforcement and Trusted Types rollout where used. Include legitimate-content preservation and a known-safe comparison so a broken workflow does not masquerade as protection. Confirm invalid or transformed input cannot regain executable interpretation downstream.

Record the browser/version, route, input origin and representation, viewer/session state, policy, reached sink, observed outcome, and scope of the conclusion. Reconcile cache/proxy state, delayed processing, charset, sender transformations, and activation before interpreting differences. A scanner-negative result, no literal reflection, no dialog, or a script error is not an application-wide nonexecution proof. A blocked instance may establish a working policy boundary for that instance while leaving unsafe rendering present.

Review browser support and fallback behavior before making a Trusted Types requirement. Distinguish source inspection, a reached data flow, a controlled browser result, a deployment header check, and an impact demonstration. Standards explain intended behavior; only relevant observations establish the behavior of the implementation under review. Keep unavailable deployment or victim-delivery evidence explicit.

## Legacy and incomplete example limits

Historical browser filters, Flash/ActiveX/Java applets, VBScript and proprietary encoded scripts, executable CSS features, compatibility modes, and kiosk/native controls are not modern baseline assumptions or recommended test dependencies. Retain the general lessons about parser mismatch, delivery prerequisites, and execution authority; do not reuse the old payloads, prevalence estimates, or claimed availability. For an explicitly supported legacy environment, obtain version/configuration evidence and independent documentation before making a capability claim. Rejecting an example for present guidance does not establish that its historical account was false.

An XML example without its actual media type and browser configuration cannot establish a reproducible namespace-based execution result. Exclude that particular historical result as current evidence, without discarding the independently documented conditional namespace-aware active-document mechanism above. Keep direct document consumption separate from application data parsing, and establish the actual parser, namespace-qualified elements, scripting/activation conditions, origin, and policies. Do not guess a missing `Content-Type`, substitute a modern browser result for historical fidelity, or claim all XML inert or executable. Missing figures, commands, URLs, or incomplete handwritten encoders likewise do not authorize reconstructing demonstrations; use independently documented APIs for the supported boundary.

## Related guidance

- [Browser security](browser-security.md) owns general browser policy, origins, storage, and messaging.
- [Input validation](input-validation.md) constrains inputs; [injection prevention](injection.md) owns non-browser interpreter and protocol construction.
- [File handling](file-handling.md) owns upload/storage/serving controls; [PWA service workers](pwa-service-worker.md) covers cached browser execution.
- [Authorization](authorization.md), [session security](session-security.md), and [CSRF](csrf.md) own authority, credential lifecycle, and browser-state transition controls.
- [Error handling](error-handling.md) and [security verification](security-verification.md) cover diagnostics and evidence boundaries.

## References

Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011), supplies historical investigative framing, not current browser defaults or verified incident outcomes.

- [WHATWG DOM: textContent](https://dom.spec.whatwg.org/#dom-node-textcontent) and [HTML: innerHTML](https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#the-innerhtml-property) distinguish text construction from markup parsing (Living Standards).
- [OWASP XSS Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html) supplies mutable advisory guidance on contexts, safe sinks, sanitization, and defense in depth.
- [WHATWG HTML: parsing and input bytes](https://html.spec.whatwg.org/multipage/parsing.html#the-input-byte-stream) distinguishes decoding, encoding selection, tokenization, and tree construction; its parse-error rules are not execution evidence (Living Standard).
- [WHATWG Encoding: security background](https://encoding.spec.whatwg.org/#security-background) and names/labels describe producer/consumer disagreement and current decoder constraints, not continued applicability of historical quote-masking examples (Living Standard).
- [WHATWG HTML: XML syntax and parsing](https://html.spec.whatwg.org/multipage/xhtml.html#parsing-xhtml-documents), [elements in the DOM](https://html.spec.whatwg.org/multipage/dom.html#elements-in-the-dom), and [scripting conditions](https://html.spec.whatwg.org/multipage/webappapis.html#enabling-and-disabling-scripting) describe namespace-sensitive element interfaces and conditional XML/document scripting, not a universal XML execution result or browser-support matrix (Living Standard).
- [WHATWG HTML: base](https://html.spec.whatwg.org/multipage/semantics.html#the-base-element) defines base selection and URL resolution (Living Standard).
- [CSP Level 3](https://www.w3.org/TR/2026/WD-CSP3-20261027/) and [Trusted Types](https://www.w3.org/TR/2026/WD-trusted-types-20261007/) are the cited Working Drafts, not proof of browser support or policy quality.
- [WHATWG Fetch: CORS](https://fetch.spec.whatwg.org/#http-cors-protocol) describes response sharing, credential modes, and preflight conditions (Living Standard).
- [WHATWG Fetch: nosniff](https://fetch.spec.whatwg.org/#should-response-to-request-be-blocked-due-to-nosniff?) and [MIME Sniffing](https://mimesniff.spec.whatwg.org/#mime-type-sniffing-algorithm) describe distinct, scoped algorithms (Living Standards).
- [RFC 6266 section 4.2](https://www.rfc-editor.org/rfc/rfc6266.html#section-4.2) describes attachment disposition (Standards Track); [RFC 9110 section 4.3.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-4.3.1) defines origin (Internet Standard).
- [ECMAScript lexical grammar](https://tc39.es/ecma262/multipage/ecmascript-language-lexical-grammar.html#sec-literals-string-literals), [property accessors](https://tc39.es/ecma262/multipage/ecmascript-language-expressions.html#sec-property-accessors), and [eval processing](https://tc39.es/ecma262/multipage/global-object.html#sec-eval-x) distinguish token-specific escape rules, member selection, and conditional string-to-code interpretation (TC39 living draft, not a browser-support guarantee).
- [WHATWG HTML: quoted attribute parsing](https://html.spec.whatwg.org/multipage/parsing.html#attribute-value-(single-quoted)-state) and [image processing](https://html.spec.whatwg.org/multipage/images.html#update-the-image-data) support separate attribute-to-resource URL analysis; neither establishes a historical data leak on a current browser (Living Standard).
