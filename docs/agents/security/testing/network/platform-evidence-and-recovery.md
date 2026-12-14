# Platform evidence and recovery

## Parser, protection and observation distinctions

- Compare literal/structured synthetic query inputs at every use site with DB traces and known predicates. Separate syntax control, wildcard/count inference, timing confounders and later file consumption; never extract real values.
- Use test-key vectors for confidentiality, signed fields, canonicalization, freshness, binding and semantic permission. Compare password/hash/invalid-secret acceptance offline. Independently label AAA sessions; test pre-auth errors/replay only in closed test-key topologies. Deobfuscation is not login; legacy results prove no TLS behavior.
- Use exact-build disposable instrumentation for parser/type-filter/error paths. Distinguish DTLS physical spans, logical assembly and cumulative capacity including saved headers/fragments. Rejection/reset/exhaustion may mimic faults; faults do not prove execution/privilege. Exploit artifacts are not passive detection.
- Reflection, file placement and logged markers are not execution. Compare harmless markers at the actual UI/interpreter/log consumer with independent effect/identity evidence. Compare synthetic packet access with namespace/capability policy; process visibility is not capture authority.

## Revocation, recovery and claim limits

Compare pre/post-revocation permission, not connection closure or upgrade. Use old/new credentials, active/inactive channels, pairing-key removal, restart state and fresh operations. Include impersonation after account disable/delete, durable enrollment and inherited roles. Compare immutable events with issuance/role/file/dispatch timelines; deduplicate channels and retain expiry/restart gaps. Missing logs do not prove inactivity.

Disposable models for post-removal event rules; isolated impairment for retry/recovery health observations. Neither authorizes persistence nor proves production availability.

Stop on unexpected data/principals, unlisted destinations, degraded health, lost attribution or physical coupling. Reconcile jobs, transfers, scheduled/log-triggered work, files, caches, routes, credentials and sessions before claiming restoration. Check both ends/restart state where applicable; rollback cannot retract disclosure or delivered effects.

The current transition map owns the eight retained Splunk question keys Q1–Q5/Q7–Q9; the historical companion is not current, while its supported designs and caveats remain represented here. Documentation disposition is accepted-with-limits for this revision. No runtime test occurred; source completeness, independence, applicability, and case-level hypothesis/fixture acceptance remain explicit prerequisites. No child migration is required.
