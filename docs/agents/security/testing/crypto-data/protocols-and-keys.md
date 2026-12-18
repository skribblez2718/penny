# Separate Verification from Authority

## Negotiation and certificates

Compare intended policy, the actual handshake and independent endpoint diagnostics. Advertised features, negotiated features and downstream protection are distinct. For certificates, record the encoded object and parsed fields, selected anchor, chain, name, usage and constraints. Compare intended and wrong identity records under the same validator configuration. A valid client certificate is not a principal-to-account authorization decision. Transparency records are historical observations, not proof of current deployment. Identify key-bearing containers before conversion; do not export or retain secrets.

## Identify the protection provided by the selected key state

Compare existing redacted handshake and key-lifecycle records with an
independently characterized reference for the exact version, peer role and
phase. Distinguish encrypting data, authenticating it, authenticating the peer
and authorizing a later action. For a forward-secrecy claim, identify which key
classes actually contributed to the recorded handshake and which later
compromise assumption the protocol analysis addresses. An inventory or a lookup
is not evidence of key use. Keep random-generation concerns separate from a
protocol acceptance result; unexpected repeats can also come from duplicate
records, one-sided observation or incorrect decoding. Use test-only records;
leave missing key-state evidence unknown rather than attempting recovery.

## Signature and key boundaries

Trace import, signing, signature verification and effective action as distinct decision points. Compare ordinary and rejected key-import records and independently verify the intended semantics. An imported private signing representation has a different trust boundary from an untrusted public verification key. A verifying signature does not establish safe private-key validation, absence of leakage or current standards conformity. Record intended key role, scope, binding, recovery and revocation; use negative decisions to check what ceased to be effective rather than reading inventory alone. For shared-file encryption, separate recipient key provenance, recovered bytes, transport metadata and storage of plaintext copies.
