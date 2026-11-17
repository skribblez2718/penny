# Cryptography

## Applies when

Selecting or using encryption, signatures, password hashing, randomness, key derivation, or key lifecycle.

## Security properties

- Cryptographic purpose, protocol, parameters, randomness, key custody, rotation, revocation, and migration are fit for the actual threat model.
- Custom cryptography does not become a hidden security boundary.
- Representation, confidentiality, authenticity, authorization, and freshness are separate claims. Encoding supplies neither secrecy nor tamper resistance; encryption alone does not establish integrity, and a signature or MAC does not conceal its message.
- Evidence identifies the protected boundary and its preconditions, not merely an algorithm name or an opaque-looking value.

## Requirements

- Use current, established protocols and well-maintained libraries; select primitives by purpose instead of a universal recipe.
- Use cryptographically secure randomness where security requires unpredictability; handle nonces/IVs, authentication, serialization, interoperability, rotation, and migration according to the selected primitive.
- Document key ownership, storage, access, backup/recovery, revocation, and compatibility expectations.
- Use a maintained authenticated-encryption construction when both confidentiality and integrity are needed. Authenticated encryption with associated data (AEAD) also authenticates specified context that remains visible. It does not itself implement replay prevention or authorization.
- Do not release or act on unauthenticated plaintext. Use the library's authenticated-decryption interface and its documented failure behavior rather than assembling a new cipher/MAC protocol.

## Investigating protected values

Work from an authorized implementation review or an approved controlled environment with synthetic values and owned identities. Comparisons below are choices driven by the property in doubt, not a mandatory attack sequence or permission to probe other users.

### Representation and authentication

Identify the transport encoding, decoded byte representation, serialization, cryptographic construction, and consuming operation separately. Base64 or hexadecimal can carry cleartext, ciphertext, or a signed structure; readability does not tell which protections are enforced. Decoded bytes need not be text. Preserve the original value and document byte order, width, signedness, and decoding assumptions before interpreting a numerical pattern. Do not silently repair inconsistent example arithmetic or treat a plausible decoding as identification of an exact generator.

Client-carried page state illustrates the distinction. Where a deployed application actually uses ViewState, decoding may expose sensitive fields even when a MAC prevents modification. A failed random edit may instead reflect broken serialization, a context mismatch, expiry, or business validation. A parser's protection label or a fixed count of trailing bytes is not evidence that the server verifies a MAC. Compare independently valid serialized values and inspect the actual verification boundary before assigning the reason for rejection. Do not infer current framework defaults, algorithms, or per-page behavior from a historical screenshot.

Known or chosen plaintext with corresponding ciphertext does not generally recover the key of sound encryption or decrypt other properly protected messages. For a stream cipher, it exposes the corresponding keystream segment, not automatically the key. Nonce reuse, a defective construction, or a relevant oracle can change the result; each needs its own evidence. An application returning ciphertext for an allowed input is not, by itself, a cryptographic break.

### Context binding and replay

Determine which subject, tenant, object, operation, purpose, audience, lifetime, and reuse rules the consumer must enforce. Bind the relevant context using the established protocol's authenticated fields or AEAD associated data, then check it against the requested operation. Authenticate an unambiguous serialization: simple concatenation can otherwise give different field combinations the same bytes. Associated data is authenticated, not encrypted; exclude secrets that must remain confidential.

For example, an intact pricing value legitimately issued for one synthetic product must not authorize a different product merely because its cryptographic check succeeds. Compare valid values issued for distinct contexts separately from malformed values. A wrong-context rejection and a malformed-input rejection answer different questions; a rejection alone does not reveal which control fired. Where state must be single-use or monotonic, replaying an older authentic state must not restore already-consumed authority. Expiry restricts lifetime but does not establish single use. Ordinary session credentials, CSRF defenses, recovery tokens, and one-time resource grants need different reuse policies, owned by their respective guides.

A lower-trust feature that displays decrypted data or issues protected user-selected values can matter to another consumer only if keys, formats, authenticated contexts, and acceptance rules are compatible. Distinguish plaintext disclosure, issuance of a protected value, cross-consumer acceptance, and a resulting unauthorized operation. A shared algorithm name proves none of those connections. Prefer established purpose/key separation and explicit context validation; do not assume encryption or IP/device binding supplies replay resistance.

### Randomness and generator identification

Unpredictability is not character count, numerical width, synchronization, or a statistical score. Use a documented cryptographically secure generator, including its initialization and failure requirements. Cryptographically secure generators can be deterministic internally; calling something a PRNG does not alone classify its security. Conversely, concatenating outputs from a non-cryptographic generator or hashing public timestamps, counters, addresses, and headers does not establish independent secret entropy. Do not adopt an ad hoc request-mixing recipe or an unsupported input-order/avalanche claim as a repair.

Record what was issued, when, to which owned identity, by which instance, and under what collection conditions. Separate encoded structure from the unpredictable portion. Counters and clocks can produce different changes after a pause; skipped observations can also reflect collection loss, background issuance, caching, concurrency, or multiple generators, not necessarily other users. Compare independent sequences and held-out observations with the proposed explanation. A match in a local fixture supports that fixture; response length alone does not establish a valid session or another identity.

If decoded bytes plausibly represent fixed-width numbers, compare successive values in recorded issuance order and their differences, keeping byte order, width, signedness and subtraction direction consistent. Consider possible wraparound at that width explicitly rather than treating every numerical decrease as a reset. Missing observations can span several increments; interleaved generators can mimic or hide a progression. Test the proposed relation on independent sequences and held-out observations before calling it predictive. This comparison does not identify an exact generator or prove acceptance of a complete token or another identity.

Statistical tests can expose bias, correlations, formatting, or sampling defects. A pass does not certify unpredictability; a failure does not prove feasible prediction of complete accepted tokens. Per-position scores do not establish independent entropy or uniquely identify a PRNG. NIST SP 800-22 explicitly limits statistical testing; it is not a certification shortcut. Do not carry historical tool rankings, sample quotas, or claims of FIPS compliance into a new investigation.

Implementation evidence should identify the actual generator/API and version, seed and reseeding behavior, exposed output bits, transformations, state sharing, and restart behavior. For example, Java SE 25 documents the base `java.util.Random` construction as non-cryptographic; subclasses or delegated generators require separate identification. Its thread safety does not change that property. Neither one observed output nor a long assembled from successive outputs generally establishes complete state recovery or prediction of all sessions. Signed widening, shifts, addition, and serialization affect what is observable; do not turn an unanswered code exercise into a demonstrated prediction result.

Cloning and snapshot restore are lifecycle questions, not proof that cloud randomness is weak. Inspect the selected OS/runtime's initialization, restore handling, and independent reseeding evidence. Reproducing relevant generator state or rolling back a nonce counter under the same key can undermine protection; similar uptime or hardware attributes alone cannot establish that this occurs. Nonce/IV requirements are construction-specific: uniqueness and unpredictability are not interchangeable, and must hold across all instances using the relevant key. Do not compensate for a failed secure generator by silently falling back to predictable inputs.

### Unauthenticated encryption and error oracles

When reviewing legacy formats, distinguish mode properties from actual acceptance. ECB encrypts equal blocks under the same key equally and does not authenticate block order or context. Reuse of available blocks becomes an application-integrity problem only when alignment, available content, parsing, and missing authentication allow a meaningful altered message to be accepted. Repeated blocks or length jumps can motivate inspection, but do not alone identify ECB, CBC, or even encryption: encoding, compression, serialization, and padding can affect lengths.

CBC without secure authentication is malleable. Changing a ciphertext block can corrupt its corresponding plaintext block and predictably affect the next; changing an IV affects the first plaintext block differently. A useful application-level change still depends on block alignment, the fields actually consumed, tolerance of collateral corruption, padding, and the absence of effective integrity checks. An unknown-user response can indicate a changed lookup without proving impersonation. A failed mutation may reflect authentication, syntax, alignment, or an invalid value; it does not prove an integrity guarantee. Reject claims that a blind mutation technique almost always detects every vulnerable implementation.

A padding oracle requires attacker-influenced encrypted input to reach padding validation and a repeatable externally observable distinction tied to padding validity. Distinctions may appear in messages, status, downstream behavior, or timing. Compare failures at decoding, authentication, padding, parsing, and resource selection using authorized fixtures or safe internal diagnostic evidence. Control session state, expiry, proxy/cache behavior, rate controls, and timing noise before attributing a difference. A generic HTTP 500 is insufficient; identical error text does not rule out another side channel.

Do not generalize from CBC and a padding label to inevitable plaintext recovery, arbitrary forgery, key recovery, or configuration-file disclosure. Those conclusions require the specific construction, oracle behavior, controllable inputs, and downstream permissions. Reject derivations that confuse ciphertext with the block cipher's decryption output, assume every valid padding result means one-byte padding, or infer arbitrary whole-message control from an IV change. Use maintained authenticated encryption, prevent unauthenticated plaintext from reaching consumers, and make failures non-disclosing without merely hiding one error string.

Plaintext can also leak after successful decryption: an absent file may trigger a diagnostic containing its decoded name, while a value accepted in the wrong context may reach a database error. Distinguish deliberate display, downstream diagnostic leakage, and padding-validity leakage. Resource state and compatible context matter. Such disclosure is not automatically arbitrary decryption, token forgery, unauthorized file access, or an upload/browser-execution chain. Those additional boundaries require independent evidence and controls; encrypted resource names do not replace authorization.

### Password storage and decryption authority

Storage compromise creates an offline-guessing boundary that online login throttling does not protect. For password verification, use a maintained purpose-built salted password-hashing construction with current cost parameters and an upgrade path; a single salted SHA-256 digest is not an adequate replacement. Salt reduces precomputation and cross-account amortization, not the need for costly verification, write authorization, or account binding. It does not by itself prevent substitution of a complete stored credential record.

Inspect the actual storage format, salt generation, cost settings, verifier, and migration behavior with synthetic credentials. Equal stored values can motivate inspection but do not establish the full salt design; distinct values do not prove resistance. A returned existing password is meaningful exposure evidence only after excluding an input echo or a newly issued reset secret. Do not send real credentials or hashes to external lookup services, or assume the application database identity needs unrestricted credential-store read/write access.

For data that genuinely requires plaintext recovery, identify who can obtain keys, invoke decryption, or request a normally authorized operation that returns plaintext. Encryption at rest can protect ciphertext-only theft while offering little protection against a principal allowed to decrypt the same data. A remote key service can restrict key export without preventing abuse of the operations that principal is permitted to invoke. Conversely, application compromise does not prove access to every key, identity, or dataset. Evaluate custody and callable authority rather than assuming either universal protection or universal compromise. Secret exposure and response remain with the secrets owner.

### Transport and the observation environment

TLS protects a channel between its authenticated endpoints; it does not grant application authority, validate business input, or protect data after termination. Identify termination points and the protection of each hop. A certificate, scan badge, or compliance assertion does not establish application correctness or the scope of an assessment. Use current transport guidance for the selected stack; do not preserve SSL-era client choices, default ciphers, or prevalence claims.

Within authorized deployment verification, separate advertised/configured capability from a completed negotiation. Record endpoint, server name, route, negotiated version/suite, certificate/hostname validation, and any client-authentication requirements. A refused handshake is not proof that an advertised weak option is usable; a completed handshake establishes capability in those conditions, not a demonstrated downgrade or disclosure. Account for load balancers and different virtual hosts before generalizing the result.

An intercepting proxy terminates one protected connection and originates another, so it can see plaintext. A transport adapter may instead accept a local plaintext stream and establish one protected remote leg; this is not the same trust arrangement. Compare direct and mediated observations before blaming application logic for missing resources or failed connections. Trust stores, pinning, client certificates, routing, and upstream validation can change results. Trusting a test root changes endpoint trust and does not prove the proxy validated its upstream peer. Any trust-root installation or validation bypass needs explicit authorization and scoped lifetime/removal; do not weaken production trust for convenience. Protect local plaintext legs, listeners, captures, and proxy keys according to their exposure.

## Failure modes

- Implementing ciphers, signature schemes, password hashing, or randomness from scratch.
- Violating the selected construction's nonce/IV rules, leaving keys unmanaged or indefinitely static, or using a generic hash where password hashing or authenticated encryption is required.
- Treating an algorithm name as a complete key-management design.
- Treating opaque appearance, decoding success, a statistical pass, a parser label, or one rejected edit as proof of cryptographic security.
- Reporting key recovery, impersonation, or arbitrary resource disclosure without evidence of the relevant boundary crossing.

## Verification

- Use known-answer/interoperability tests where applicable and test failure, rotation, revocation, and migration paths.
- Verify library/version and parameter choices against current primary guidance.
- In the implementation under review, separately establish authenticated-decryption failure handling, context rejection, applicable replay policy, and absence of plaintext use or disclosure on failure. Known-answer success alone does not establish these integration properties.
- Record controlled comparisons, competing explanations, collection assumptions, observed identity/effects, and remaining unknowns. Failed or inconclusive observations are limits, not proof of absence; source review, documented library behavior, controlled tests, and deployed behavior support different claims.

## Related guidance

- [Secrets](secrets.md) owns secret lifecycle.
- [Authentication](authentication.md) owns identity proof; [security verification](security-verification.md) selects evidence.
- [Session security](session-security.md) owns authenticated-state lifecycle; [CSRF](csrf.md) owns browser request integrity.
- [Authorization](authorization.md) owns permission decisions; [input validation](input-validation.md) owns syntax and semantic validation.
- [Secure error handling](error-handling.md) owns failure disclosure; [file handling](file-handling.md) owns path and serving boundaries; [configuration](configuration.md) owns runtime and proxy policy.

## References

Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker's Handbook*, second edition (2011), supplies historical investigative framing, not current defaults or implementation recipes.

- [RFC 5116](https://www.rfc-editor.org/rfc/rfc5116.html), Standards Track (2008), §§1–3 and 8: AEAD properties, context formatting, nonce requirements, and limits.
- [RFC 8439](https://www.rfc-editor.org/rfc/rfc8439.html), Informational (2018), §§2.4 and 4: stream-cipher behavior and nonce-reuse consequences, not general key recovery.
- [NIST SP 800-22 Rev. 1a](https://csrc.nist.gov/pubs/sp/800/22/r1/upd1/final), April 2010, with a 2022 decision to revise: statistical testing cannot replace cryptanalysis.
- [OWASP WSTG v4.2: Padding Oracle](https://owasp.org/www-project-web-security-testing-guide/v42/4-Web_Application_Security_Testing/09-Testing_for_Weak_Cryptography/02-Testing_for_Padding_Oracle): conditional oracle mechanisms and integrity/error controls.
- [Java SE 25: Random](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Random.html): the base generator's non-cryptographic contract and subclass/delegation qualifications.
- OWASP living guidance: [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html), [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), and [Transport Layer Security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html). Recheck version-sensitive selections for the actual deployment.
