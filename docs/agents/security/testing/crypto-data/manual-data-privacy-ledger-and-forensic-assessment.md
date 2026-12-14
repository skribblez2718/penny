# Manual Data, Privacy, Ledger and Forensic Assessment

## Packet composition and example status

**Composition:** [method](../method/method.md) → [manual procedure](../method/manual-procedure.md) → [evidence](../evidence/evidence-capture.md) → [coverage](../../assurance/acceptance/coverage-and-freshness.md) → [finding report](../../findings/finding-report.md) → [remediation and retest](../../remediation/defensive-remediation.md). Domain pages select the decision and defensive owner; none of these links grants authority or proves coverage.

**Example classification:** The privacy and settlement cases are **target-specific templates**; a retained-record variant may be a **non-executing evidence procedure**. Before execution, record the fixture owner/implementation, exact target identity, operation and observer interfaces, reset/cleanup interface, expected output class, and prerequisites; otherwise classify the case `blocked/not-run`.

Use this domain companion with the [shared manual assessment workflow](manual-assessment.md). Its authorization, applicability, fixture, oracle, custody, remediation, retest, and primary-source requirements remain mandatory.

## Privacy observer and inference workflow

Define the claim as a tuple: protected field, named observer, vantage and access, phase/direction, time window, correlation sources, permitted retention, and inference to be tested. Inventory what the observer can see directly, derive with authorized auxiliary data, or not observe. Separate content confidentiality, metadata exposure, pseudonymity, unlinkability, anonymity, and application authorization.

Use synthetic same-context, independently unrelated, and legitimate-lookalike records. Preserve clock alignment, identifier lifetime/reuse, batching, retries, caching, provider sharing, route changes, and observer loss as possible confounders. For each proposed relationship, label every edge `observed`, `inferred`, or `absent from this sensor`; state the join fields and assumptions. Recurring metadata or a statistical association is not identity, beneficial control, intent, or attribution.

Compare the final consumer's interpretation under [consumer evidence](../evidence/consumer-evidence.md). A visible field at one hop does not establish its visibility at another, and protection of payload content does not establish protection of traffic metadata. Minimize retained identifiers, use pseudonymous fixture labels, and keep the authorized reference mapping under separate custody. Report an observer-specific result, never a universal privacy claim.

## Ledger, value, settlement, rollback, and finality workflow

Use a zero-value simulator, test network explicitly approved for the engagement, or non-executing retained synthetic records. Confirm the network, ledger, contract or payment-system identity and ensure the fixture cannot reach real assets or production credentials.

Trace funding, issuance, authorization, admission, ordering, execution, commitment, settlement, reconciliation, refund/reversal, recovery, and audit as separate stages. Record gross and net amounts, units and precision, fees, holds, shares, rounding, signed deltas, payer/payee or account binding, token/role scope, custody, threshold authority, and external obligations only where the governing specification and policy define them.

Before execution, define what `pending`, `accepted`, `committed`, `settled`, `final`, `reversed`, and `failed` mean for the exact protocol, provider, version, and operational policy. Verify those meanings from primary sources. Do not substitute a wallet display, gateway acknowledgement, transaction identifier, nominal confirmation count, block depth, or branding for finality.

For each synthetic transition, retain authoritative pre-state, signed intent or payment instruction, exact serialized representation, admission result, execution record, independent account/ledger state, downstream settlement or recipient record, and post-state. Model rollback and reorganization separately from application compensation or payment reversal. Record charges, fees, queued callbacks, external messages, duplicated state, caches, and derived indexes that rollback does not undo.

A negative-value, overflow, rounding, supply, conservation, or proof claim requires an independent high-precision accounting or specification model with explicit units and lifecycle rules. A solver result or branch visit is not the oracle. Stop before moving value, extracting value, testing concealment, or affecting another participant.

## Evidence custody and consumer agreement

Follow [evidence capture](../evidence/evidence-capture.md) and [forensic evidence](../evidence/forensic-evidence.md). Record evidence owner, authorization, collector, source identity, acquisition time and clock basis, format, byte length, digest where byte identity matters, tool/version/settings, errors and unavailable ranges. Bind original and working copy; make the original read-only where the approved store supports it. Record every decode, parse, normalization, redaction, crop, annotation, or conversion with source range/object, tool, output identity, and operator. A digest proves byte correspondence, not provenance, truth, consumer use, or finality.

Treat artifacts as untrusted. Isolate analysis from live credentials, network access, writable originals, active preview, and production wallets or key stores. Minimize collection; quarantine unexpected secrets, personal data, real value authority, or active content under the sponsor's incident path. Track access, custody transfers, retention, deletion, and supersession.

For consumer agreement, identify every parser and final consumer by artifact/build/version/configuration. Compare the same logical input and corresponding exact representations, then independently observe acceptance, rejection, normalization, use, and authoritative effect. Parser agreement is not consumer agreement when later policy or lifecycle state differs. Parser disagreement is not a vulnerability unless it changes a protected decision. If repaired, incomplete, stale, or version-mismatched data could explain the result, preserve that explanation and classify the check accordingly.

## Domain evidence matrix

Use one row per material decision and keep variants separate when role, route, representation, backend, key state, observer, settlement state, or version could change meaning.

| Domain decision          | Valid/control/changed comparison                                        | Independent evidence                                            | Common confounders                                                         | Maximum claim                                                  |
| ------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Embedded/container data  | Exact ordinary artifact, format-native control, inert marked derivative | Original bytes, parser result, final consumer decision          | Re-encoding, compositing, decompression, trailing data, repair             | Presence and interpretation in named representation/consumer   |
| Privacy/linkage          | Same-context, unrelated, legitimate lookalike                           | Named observer record and separately authorized fixture truth   | Clock drift, identifier reuse, batching, shared providers, missing sensors | Observer- and window-specific disclosure or inference          |
| Ledger/payment authority | Accepted and denied synthetic roles at each lifecycle stage             | Policy decision and independent committed account/ledger state  | Delegation, stale displays, retries, fees, asynchronous settlement         | Named authority and state transition, not beneficial ownership |
| Accounting/finality      | High-precision expected transition; pending/final/rollback cases        | Independent model and authoritative settlement/finality records | Unit mismatch, rounding, reorg, compensation, delayed effects              | Exercised invariant and finality state under verified rules    |
| Forensic/consumer        | Known-good artifact, benign incomplete counterpart, disputed artifact   | Original/derivative lineage and final consumer verdict          | Missing ranges, stale cache, parser revision, reconstruction error         | Interpretation and use by identified consumer                  |

## Safe synthetic examples

These are record shapes, not algorithms, configuration recommendations, or copy/paste probes.

**Privacy example.** Generate pseudonymous events for two synthetic participants with a separately held truth table. Give the assessed observer only the fields and vantage allowed by the claim. Compare a same-participant pair, an unrelated pair, and a legitimate lookalike pair while varying no hidden source. Record each observed field and inferred edge. Delete the truth table and observations according to the approved retention plan. This can measure that observer's inference under the fixture distribution; it cannot identify real people or establish population-wide anonymity.

**Settlement example.** In an isolated zero-value ledger or non-executing model, define one synthetic debit, credit, fee, and reversal using units and state definitions verified from the selected primary specification. Compare the independent accounting model with authoritative pre-state, admitted intent, committed state, a pending case, and an authorized rollback/finality simulation. Reconcile callbacks and indexes after restoration. This can support the exercised conservation and lifecycle claims; it cannot establish production finality or authorize real-value testing.
