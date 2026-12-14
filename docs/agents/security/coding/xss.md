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

Detailed guidance: [Separate path, execution, and impact](xss-delivery-and-contexts.md#separate-path-execution-and-impact).

## Trace producers and consumers

Detailed guidance: [Trace producers and consumers](xss-delivery-and-contexts.md#trace-producers-and-consumers).

## Establish browser-deliverable input

Detailed guidance: [Establish browser-deliverable input](xss-delivery-and-contexts.md#establish-browser-deliverable-input).

## Match protection to the parser stack

Detailed guidance: [Match protection to the parser stack](xss-delivery-and-contexts.md#match-protection-to-the-parser-stack).

## Compare transformations and composed inputs

Detailed guidance: [Compare transformations and composed inputs](xss-transformations-and-client-flows.md#compare-transformations-and-composed-inputs).

## Prove client-side reachability

Detailed guidance: [Prove client-side reachability](xss-transformations-and-client-flows.md#prove-client-side-reachability).

## Review secondary consumers and media types

Detailed guidance: [Review secondary consumers and media types](xss-transformations-and-client-flows.md#review-secondary-consumers-and-media-types).

## Bound authority and persistence claims

Detailed guidance: [Bound authority and persistence claims](xss-impact-and-defenses.md#bound-authority-and-persistence-claims).

## Verify conditional defense in depth

Detailed guidance: [Verify conditional defense in depth](xss-impact-and-defenses.md#verify-conditional-defense-in-depth).

## Verification and evidence limits

Detailed guidance: [Verification and evidence limits](xss-impact-and-defenses.md#verification-and-evidence-limits).

## Legacy and incomplete example limits

Detailed guidance: [Legacy and incomplete example limits](xss-impact-and-defenses.md#legacy-and-incomplete-example-limits).

## Related guidance

- [Browser security](browser-security.md) owns general browser policy, origins, storage, and messaging.
- [Input validation](input-validation.md) constrains inputs; [injection prevention](injection.md) owns non-browser interpreter and protocol construction.
- [File handling](file-handling.md) owns upload/storage/serving controls; [PWA service workers](pwa-service-worker.md) covers cached browser execution.
- [Authorization](authorization.md), [session security](session-security.md), and [CSRF](csrf.md) own authority, credential lifecycle, and browser-state transition controls.
- [Error handling](error-handling.md) and [security verification](security-verification.md) cover diagnostics and evidence boundaries.

## References

Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), supplies historical investigative framing, not current browser defaults or verified incident outcomes.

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
- [WHATWG HTML: quoted attribute parsing](https://html.spec.whatwg.org/multipage/parsing.html#attribute-value-%28single-quoted%29-state) and [image processing](https://html.spec.whatwg.org/multipage/images.html#update-the-image-data) support separate attribute-to-resource URL analysis; neither establishes a historical data leak on a current browser (Living Standard).
