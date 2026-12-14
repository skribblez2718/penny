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

The detailed interpretation and control rules are in [Protected-value interpretation](cryptography-protected-values.md). The assessment workflow, authorization boundaries, evidence records, and independent-oracle method remain owned by the [cryptography, data and ledgers assessment overview](../testing/crypto-data/overview.md) and its [manual assessment procedure](../testing/crypto-data/manual-assessment.md).

The headings below remain as stable anchors for existing links.

### Representation and authentication

See [representation and authentication](cryptography-protected-values.md#representation-and-authentication).

### Context binding and replay

See [context binding and replay](cryptography-protected-values.md#context-binding-and-replay).

### Randomness and generator identification

See [randomness and generator identification](cryptography-protected-values.md#randomness-and-generator-identification).

### Unauthenticated encryption and error oracles

See [unauthenticated encryption and error oracles](cryptography-protected-values.md#unauthenticated-encryption-and-error-oracles).

### Password storage and decryption authority

See [password storage and decryption authority](cryptography-protected-values.md#password-storage-and-decryption-authority).

### Transport and the observation environment

See [transport and the observation environment](cryptography-protected-values.md#transport-and-the-observation-environment).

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

Dafydd Stuttard and Marcus Pinto, _The Web Application Hacker's Handbook_, second edition (2011), supplies historical investigative framing, not current defaults or implementation recipes.

- [RFC 5116](https://www.rfc-editor.org/rfc/rfc5116.html), Standards Track (2008), §§1–3 and 8: AEAD properties, context formatting, nonce requirements, and limits.
- [RFC 8439](https://www.rfc-editor.org/rfc/rfc8439.html), Informational (2018), §§2.4 and 4: stream-cipher behavior and nonce-reuse consequences, not general key recovery.
- [NIST SP 800-22 Rev. 1a](https://csrc.nist.gov/pubs/sp/800/22/r1/upd1/final), April 2010, with a 2022 decision to revise: statistical testing cannot replace cryptanalysis.
- [OWASP WSTG v4.2: Padding Oracle](https://owasp.org/www-project-web-security-testing-guide/v42/4-Web_Application_Security_Testing/09-Testing_for_Weak_Cryptography/02-Testing_for_Padding_Oracle): conditional oracle mechanisms and integrity/error controls.
- [Java SE 25: Random](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/Random.html): the base generator's non-cryptographic contract and subclass/delegation qualifications.
- OWASP living guidance: [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html), [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), and [Transport Layer Security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html). Recheck version-sensitive selections for the actual deployment.
