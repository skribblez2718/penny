# Assess Cryptographic Constructions

## Construction and framing

Record the input fields, typed values, canonical bytes and actual consumer. Compare two distinct synthetic tuples with a valid, uniquely framed reference. Separate ambiguity of byte serialization from a collision in the hash and from loose comparison of a digest. Separate digest identification, password verification and message authentication. Incremental API calls are not field delimiters. For a structured construction, use reference vectors for empty fields, field order, domain labels and key representation. Match the construction actually selected; a primitive name is not evidence of correct framing or authorization.

## Password verification boundary

Compare the intended password policy with the bytes passed to the verifier, including wrapper processing and byte limits. Distinguish accepted, rejected and truncated input under the same supported build. Inventory stored verifier format, salt and cost separately from account reuse or reachability. A potentially exposed helper does not establish that it accepts or affects another account. Use test-only credentials and retain policy outcomes, not plaintext or recovered secrets.

## Key generation and mathematical assumptions

Use independently generated test-key records or public, authorized inventories. For RSA, distinguish common modulus, shared factors, structure indications, encoding, exponent role and repeated-message assumptions. A regular bit pattern is an indicator, not proof of weak generation; compare against an independently characterized ordinary control. Check byte and limb units in the generator and distinguish entropy loss from a parser or display artifact. Separate ECDSA nonce reuse, bias, and partial information; validate point membership and subgroup requirements against the exact protocol. Tool availability or a theoretical prerequisite is not evidence of private-key recovery. Do not develop recovery procedures.
