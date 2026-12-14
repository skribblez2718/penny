# Evidence-backed CVSS v4.0 reporting

## Applies when

Use this guide to assess and publish Common Vulnerability Scoring System (CVSS) v4.0 technical severity for a demonstrated vulnerability. CVSS communicates vulnerability characteristics under selected conditions. It is not, by itself, business risk, exploit validation, asset priority, a remediation deadline, or proof that a product is affected.

This guidance is original and grounded in the five official FIRST sources listed below. Use FIRST's current definitions when a summary here is insufficient or a source changes.

## Required published record

Publish these items together:

1. **Score and nomenclature:** one numeric score labeled `CVSS-B`, `CVSS-BT`, `CVSS-BE`, or `CVSS-BTE` according to the explicitly assessed Base, Threat, and Environmental groups. Supplemental metrics do not add a nomenclature suffix.
2. **Complete vector:** `CVSS:4.0/` followed by every Base metric in canonical order and any selected Threat, Environmental, Modified, or Supplemental metrics in canonical order.
3. **Metric evidence:** an application-specific rationale for every Base metric and every explicitly selected non-default metric. Include the evidence locator and uncertainty where useful.
4. **Direct calculator link:** a FIRST calculator URL whose fragment decodes exactly to the reported vector.
5. **Assessment metadata:** affected product/application, route/use case, versions/builds, environment for consumer metrics, scorer/reviewer, scoring date, source access date, assumptions, and evidence limits. For each assigned metric group, record the assigning party, its supply-chain position (for example maintainer, assessment provider, penultimate product provider, threat-intelligence provider, or consumer), and whether the value is provider-supplied or locally reassessed.

A copied vendor, advisory, scanner, or database vector is a candidate input, not the assessment. Reassess it against the application and record material differences.

## Severity, risk, and responsibility

- **Base** metrics describe intrinsic characteristics under a reasonable worst-case scenario across environments. The maintainer/provider or an assessor acting for it is usually best placed to provide them.
- **Threat** metrics reflect changing exploit maturity. The consumer applies current, reliable threat intelligence and records its sources/date. An undefined Threat value uses the standard's worst-case default; it does not mean exploitation was observed.
- **Environmental** metrics adapt the assessment to a particular consumer deployment: security requirements and validated local characteristics or controls. The consumer owns these values. Do not place deployment-specific mitigations into Base metrics.
- **Supplemental** metrics are optionally assigned by a supplier/vendor or another scoring provider; the provider records the supporting facts. They do **not** change the numeric CVSS score. The consumer owns how—if at all—the supplied context affects local risk, priority, or response.

The `T` or `E` nomenclature letter means that group was explicitly assessed, not merely that its undefined defaults participated in calculation. Supplemental selection adds no metric-group letter or suffix. The only score nomenclatures are `CVSS-B`, `CVSS-BT`, `CVSS-BE`, and `CVSS-BTE`. Supplemental values remain visible in the vector and rationale; adding or removing only Supplemental metrics leaves the numeric score unchanged.

Keep **assignment provenance** separate from **response provenance**. Preserve each provider's identity, supply-chain position, date, vector, and rationale rather than silently replacing it. In particular, Provider Urgency is pass-through context: attribute it to the assigning provider (preferably identifying whether it is the penultimate product provider), and never relabel a consumer priority as `U`. Record the consumer's local interpretation, prioritization decision, decision authority, date, and other evidence separately.

Nomenclature mechanics: `8.7 CVSS-B` for `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N` remains `8.7 CVSS-B` if an evidenced Supplemental value such as `S:N` is appended. The vector and rationale reveal the enrichment; the numeric score and nomenclature remain unchanged.

## Establish the scored scenario

Before selecting metrics:

1. Confirm a vulnerability, affected implementation/version, and supported exploit path. CVSS does not require a CVE identifier.
2. Define the **Vulnerable System**: the system of interest containing the vulnerability whose security policy exploitation violates. Integral components that only serve the same coherent function/policy may belong to one system.
3. Define any **Subsequent System**: a different system whose security policy is violated because the Vulnerable System was exploited. A downstream inconvenience or secondary effect is not automatically Subsequent System impact.
4. Constrain impact to a **reasonable final outcome** that the evidence supports and an experienced analyst can reasonably foresee. Do not score an imaginative chain merely because it is possible. Do not stop before a directly supported final outcome.
5. Score only the increase caused by exploitation. Preconditions already held by the attacker are not impact.
6. If platforms, versions, or use cases materially differ, publish separate Base assessments with their applicability; if only one can be published, FIRST guidance calls for the highest applicable Base assessment.

For a vulnerability chain, keep each vulnerability and score identifiable. A separate chained assessment must name the combined vulnerabilities and rationale; do not silently import another vulnerability's capabilities.

## Base metric evidence

All eleven Base metrics are mandatory. Use canonical names and explain why competing values do not fit.

| Metric                                 | Evidence question                                                                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AV` Attack Vector                     | What path reaches the Vulnerable System: Network, Adjacent, Local, or Physical? Score the vulnerable boundary, not merely how content was delivered.                                    |
| `AC` Attack Complexity                 | Must the attacker evade/circumvent a built-in security-enhancing condition or obtain a target-specific secret? Do not use attempts, timing, or ordinary reconnaissance alone.           |
| `AT` Attack Requirements               | Does exploitation depend on a deployment/execution condition such as winning a race or being on-path? A configuration that merely makes the product vulnerable is not by itself `AT:P`. |
| `PR` Privileges Required               | What privilege must the attacker already possess on the Vulnerable System before exploitation? Self-service access and the method used to acquire credentials need careful separation.  |
| `UI` User Interaction                  | Must another human participate: None, Passive/involuntary normal use, or Active/conscious action or protection bypass?                                                                  |
| `VC` Vulnerable System Confidentiality | What new confidentiality loss occurs in the Vulnerable System at the supported final outcome?                                                                                           |
| `VI` Vulnerable System Integrity       | What new modification or repudiation impact occurs in the Vulnerable System?                                                                                                            |
| `VA` Vulnerable System Availability    | What service/resource availability loss occurs in the Vulnerable System, distinct from loss or alteration of data?                                                                      |
| `SC` Subsequent System Confidentiality | What confidentiality loss occurs across the defined system boundary? Use None when impact remains in the Vulnerable System.                                                             |
| `SI` Subsequent System Integrity       | What integrity loss occurs in a Subsequent System?                                                                                                                                      |
| `SA` Subsequent System Availability    | What availability loss occurs in a Subsequent System?                                                                                                                                   |

Treat `AC` and `AT` separately: security-enhancing challenges belong to complexity; enabling execution/deployment conditions belong to requirements. Do not use CVSS v3 `Scope` terminology or derive v4 values mechanically from a v3 vector.

Impact rationales must name the protected data/service, degree of loss, system boundary, attacker starting state, and evidence. If no supported impact exists for a metric, justify `None`; do not use `None` to mean unassessed.

## Threat, Environmental, and Supplemental evidence

- Justify every explicit `E` Exploit Maturity value with dated threat intelligence and its coverage limits. Revisit it as intelligence changes.
- For `CR`, `IR`, and `AR`, record the consumer's asset/data requirement and authoritative inventory or policy evidence.
- For each Modified metric, identify the effective local difference, validated control/configuration, affected deployment, and why it changes the corresponding Base value. A documented control that is absent, detection-only, bypassed, or untested does not justify a reduction.
- For Environmental safety (`MSI:S` or `MSA:S`), apply FIRST's specific human-safety conditions and consumer context; do not confuse it with Supplemental Safety.
- For Supplemental Safety, Automatable, Recovery, Value Density, Vulnerability Response Effort, or Provider Urgency, state who assigned it, that party's supply-chain position, assignment date, and supporting facts. Preserve Provider Urgency attribution end to end. Separately record the consumer authority and evidence for any resulting local response; repeat that Supplemental metrics do not alter the numeric score.
- Leave unknown optional metrics undefined. Do not choose a favorable value to compensate for missing evidence.

Threat and Environmental data may make the score more relevant to a deployment, but even `CVSS-BTE` remains an input to—not a replacement for—the organization's risk and prioritization process.

## Build and validate the vector

Canonical Base order is:

```text
CVSS:4.0/AV:/AC:/AT:/PR:/UI:/VC:/VI:/VA:/SC:/SI:/SA:
```

Replace each empty value with one allowed by the current FIRST specification. Then append selected groups in specification order: Threat, Environmental (requirements then Modified metrics), and Supplemental. Metric names and values are case-sensitive; include no duplicates; optional omitted metrics are Not Defined.

Validate as one atomic record:

1. Enter the complete vector in the official [FIRST CVSS v4.0 calculator](https://www.first.org/cvss/calculator/4.0).
2. Confirm the calculator accepts it and reproduces the reported score.
3. Confirm the nomenclature matches the Base, Threat, and Environmental groups explicitly assessed; Supplemental metrics must not add a suffix.
4. Compare every vector pair to the rationale table; verify all Base metrics and selected optional metrics are present once and ordered correctly.
5. Re-copy the calculator's canonical vector and independently review vulnerable/subsequent boundaries and reasonable final outcome.
6. Revalidate after any metric, scenario, affected-version, threat-intelligence, or environmental change.

## Direct calculator-link encoding

Construct the link by appending the **entire** vector as the URL fragment:

```text
https://www.first.org/cvss/calculator/4.0#CVSS:4.0/AV:.../SA:...
```

Do not append a second `CVSS:4.0` prefix and do not place the numeric score in the fragment. Preserve the vector's `/` and `:` characters in a normal Markdown link. If a renderer requires percent-encoding, the decoded fragment must equal the complete vector byte-for-byte; avoid double encoding.

Open the final rendered link, not only the source Markdown. Confirm the FIRST calculator loads the same vector, metrics, and score. A syntactically plausible link that opens a default or partial calculator state fails validation.

## Review failures

Reject an assessment when it:

- publishes a score without its vector or nomenclature;
- omits a Base rationale, uses generic prose unrelated to the application, or lets impact text substitute for metric evidence;
- conflates Vulnerable and Subsequent Systems, uses v3 Scope, or scores unsupported chains;
- treats a default Threat value as evidence of active exploitation;
- applies provider-owned Base assumptions as consumer Environmental facts, or vice versa;
- claims Supplemental metrics changed the score or nomenclature, adds a nonstandard suffix, or conflates provider assignment with consumer response;
- calls CVSS risk, priority, exploitability proof, or a patch deadline;
- has a calculator mismatch, malformed/duplicated/out-of-order vector, or stale scenario.

## Official FIRST sources

All accessed **2026-12-11**:

- [CVSS v4.0 Specification Document](https://www.first.org/cvss/v4.0/specification-document) — metric definitions, responsibility, nomenclature, vector rules, scoring, qualitative ratings, and reasonable outcomes.
- [CVSS v4.0 User Guide](https://www.first.org/cvss/v4.0/user-guide) — severity versus risk, system boundaries, final outcomes, scoring rubrics, libraries/platform variants, chains, and consumer context.
- [CVSS v4.0 Consumer Implementation Guide](https://www.first.org/cvss/v4.0/implementation-guide) — lifecycle, consumer enrichment, validated local controls, and Threat/Environmental/Supplemental use.
- [CVSS v4.0 Examples](https://www.first.org/cvss/v4.0/examples) — official metric-by-metric worked applications and boundary examples; examples inform reasoning but do not determine another application's values.
- [CVSS v4.0 FAQ](https://www.first.org/cvss/v4.0/faq) — clarifications on `AC`/`AT`, system boundaries, responsibility, defaults, supplemental use, differing assessments, calculator validation, and severity versus priority.

CVSS is owned by FIRST.Org, Inc. and used by permission. Recheck source versions and access dates when FIRST changes definitions, examples, calculator behavior, or implementation guidance.
