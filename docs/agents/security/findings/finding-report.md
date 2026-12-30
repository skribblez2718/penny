# Security finding and assessment report

## Applies when

Use this contract to record an authorized security assessment or a finding that may enter remediation. [Authorized testing](../governance/authorized-testing.md) owns engagement authorization and coordination; [the shared method](../testing/method/method.md) owns the experiment; [evidence capture](../testing/evidence/evidence-capture.md) owns retained observations. A scanner alert, advisory match, anomaly, or unverified hypothesis is not yet a finding.

Apply [classification and proof](../testing/method/classification-and-proof.md): distinguish leads, abstract weaknesses, specific confirmed vulnerabilities and gadgets. Confirmed vulnerability claims must survive its falsifiable confirmation gate. Preserve the experiment, independent policy/effect, resolved alternatives and claim ceiling; a label, CWE/CVE, gadget presence or structural report check is not proof.

## Report structure

The reader-facing report starts with `# Executive Summary`, followed immediately by `# Findings`. Do not use a “Report envelope” or “Executive result” section. A cover/title block may identify the report without becoming another narrative section. Put technical evidence, administrative records, pending items, and lifecycle history after the findings or in linked supporting records.

Use this exact Markdown hierarchy and heading text. Replace placeholders with supported content; use the capitalization shown.

```markdown
# Executive Summary

<standalone leadership summary>

# Findings

## <weakness> (<exploit manifestation>)

### Related CWEs:

- CWE-<ID> — <name, relationship, and evidence>

### CVSSv4.0 Score: <severity> <cvss_vector>

<numeric score, nomenclature, metric rationale, and calculator link>

### Application Issue

<application context, location, mechanism, observed consequence, and limits>

### Steps to Reproduce

1. <exact prerequisite/setup action and expected result>
2. <baseline, changed case, independent observation, and cleanup>

### Source Code Analysis

1. <path:line-range, symbol, transformation/check, and evidence>
2. <next call/state transition through the security decision or sink>

### Remediation

<application/framework-specific correction, owner, rollout, and retest>

### References

- [<source title>](<direct URL>)
```

Repeat the level-two finding title and its level-three sections for each finding. Source Code Analysis is conditional: include it when source review is available/applicable; otherwise state that limitation and its effect on root-cause confidence in Application Issue, without inventing a code walkthrough. No separate “Title” subsection, numbered heading prefixes, or alternative section names.

## Executive summary requirements

Write a standalone one-to-two-page snapshot for non-technical leaders. Lead with the supported business consequence and what needs attention first. Do not require the reader to consult the technical findings to understand the recommendation. Do not pad short engagements to meet a page count.

Include:

- **Engagement context and scope:** assessment dates, test type, included systems, material exclusions, constraints, and their effect on confidence.
- **Overall security posture:** a plain-language, evidence-bounded assessment of current risk. Neither “fully secure” nor an unsupported claim of compromise is acceptable.
- **Finding counts by severity:** Critical, High, Medium, Low, and any separately defined informational category. Reconcile counts to unique confirmed findings and the declared scoring basis. Identify unscored findings separately. Keep pending leads and incomplete chains outside confirmed counts. State whether counts describe initial findings or current open findings; closure does not erase the initial result.
- **Top risks and business impact:** group demonstrated themes or supported attack paths. Explain consequences for the actual service, data, operations, customers, trust, or compliance; label plausible but unobserved consequences. Do not dump every bug or invent financial/compliance impact.
- **What worked:** controls observed to hold under the recorded tests, with their coverage limits. If none were assessed or supported, say so rather than inventing a strength.
- **Prioritized next steps:** urgent risk reduction first, broader roadmap next; accountable owner roles, decision/funding needs, target-date basis, and retest expectations. Keep business priority distinct from CVSS severity.

Use ordinary language and explain necessary acronyms. Keep packet captures, payloads, exploit detail, tool output, and metric-by-metric scoring in findings or appendices. Recommendations must be vendor-agnostic at this level and describe outcomes and risk reduction, not product pitches. These structural choices follow the supplied brief; [Hack The Box](https://www.hackthebox.com/blog/penetration-testing-reports-template-and-guide), [Synack](https://www.synack.com/learning-center/what-should-a-penetration-test-report-include/), and [Vulnsy](https://www.vulnsy.com/blog/executive-summary-writing) are further reading, not evidence about the assessed application.

## Required writing and editorial review

All report material—including summaries, finding prose, captions, tables, recommendations, appendices, and revision notes—MUST follow the local [Human-Centered Writing Standard](../writing/standard.md) and receive [editorial review](../writing/review.md) before delivery. Structure does not excuse generic prose.

Name the application behavior, failed decision, observation, and consequence. Remove stock emphasis, repetition, assistant offers, and vague “enhance security” advice. Repair reasoning and context, not just word choice. Preserve technical values, evidence, uncertainty, and disclosures. Editorial review is not factual verification or authorship detection.

## Finding title

Use `<weakness> (<exploit manifestation>)`, for example `Missing object authorization (cross-account record update)`. Lead with the demonstrated root weakness, not a tool, payload, severity, CVE, generic impact, or attacker adjective. Do not claim a later capability stage than the evidence demonstrates.

## Finding sections — required order

The following sections sit beneath each finding title. Keep the six unconditional sections in order, with Source Code Analysis between Steps to Reproduce and Remediation when applicable. Attachments must not replace the reader-facing explanation.

### Related CWEs:

List each current CWE identifier and name, its relationship (`primary`, `contributing`, or `related`), and the application evidence supporting that relationship. Name one primary CWE only when root-cause evidence supports it. If no mapping is supportable, say so and name the missing evidence. Follow [CWE selection](cwe-selection.md); do not infer CWE from a title, scanner label, CVSS metric, impact, or payload.

### CVSSv4.0 Score: <severity> <cvss_vector>

In the heading, replace `<severity>` with the qualitative rating (`None`, `Low`, `Medium`, `High`, or `Critical`) and `<cvss_vector>` with the complete vector as plain text. Use FIRST rating bands: None 0.0, Low 0.1–3.9, Medium 4.0–6.9, High 7.0–8.9, Critical 9.0–10.0. Retain the numeric score and nomenclature directly beneath it. If evidence cannot support scoring, write `### CVSSv4.0 Score: Not assessed` and explain the missing evidence; never fabricate a rating/vector.

Provide, together:

- one numeric score and its `CVSS-B`, `CVSS-BT`, `CVSS-BE`, or `CVSS-BTE` nomenclature;
- the complete `CVSS:4.0/...` vector;
- a metric-by-metric rationale tied to application evidence for every Base metric and every selected non-default Threat, Environmental, Modified, or Supplemental metric;
- the direct FIRST calculator link whose fragment decodes to that exact vector; and
- the scoring date, scorer/reviewer, evidence limits, and source access date.

Use [CVSS v4.0](cvss-v4.md). Vector, score, nomenclature, rationale, and calculator state must agree. Keep business risk and priority outside this section.

### Application Issue

Write for a reader who knows the application but not the experiment. State:

- the expected protection and authoritative decision;
- actor, object, route, state, representation, environment, and affected versions;
- actual behavior versus expected behavior and the conditions required;
- the observed consequence and why it matters in this application;
- the maximum supported claim, untested variants, alternative explanations resolved or remaining, and relevant exclusions.

Explain technical names when first used. Do not make the reader assemble the conclusion from raw logs or attachments.

### Steps to Reproduce

Write an ordered list that a technically competent reader can follow without guessing requests, input, state, or expected results. Include exact copy/paste interactions or a complete runnable script for the authorized isolated fixture. Declare every substitution and how to obtain it safely; “send a request” or “inspect logs” alone is insufficient. When active reproduction is unsafe or unavailable, supply an explicitly non-executing evidence procedure with exact retained-artifact locators and interpretation, and disclose that it does not reproduce runtime behavior. It must declare prerequisites, placeholders, synthetic identities/data, fixture ownership, exact target and observer, valid baseline, changed case, control, expected observations, evidence references, cleanup, stop conditions, and claim limit.

Default executable material to an inert local fixture, sandbox, or explicitly supplied isolated target. Fail closed when the target or fixture is not explicit. Never include live credentials, private endpoints, third-party identifiers, destructive mutation, persistence, broad scanning, uncontrolled callbacks, or secret collection.

Executable blocks must:

- enable strict error handling where supported; reject unset placeholders, unsafe targets, unexpected schemes/hosts/paths, pre-existing or symlinked evidence roots, and failed/ambiguous baselines **before** the changed action;
- parse and validate target identity instead of trusting a string prefix, quote every expansion, keep secrets out of arguments/output/evidence, and use bounded time, request, output, and filesystem limits;
- separate and label setup, baseline, changed action, independent observation, and cleanup; make cleanup idempotent and preserve only declared redacted evidence;
- emit exactly one terminal result from `PASS`, `FAIL`, `BLOCKED`, or `INCONCLUSIVE`, with an evidence locator and claim limit; and
- return success only for terminal `PASS`; an expected denial qualifies only when it is the explicitly documented oracle. Invalid prerequisites, unsafe targets, baseline failure, observer loss, `BLOCKED`, and `INCONCLUSIVE` return non-success.

A logging-only or non-executing procedure uses the same result vocabulary and must not claim execution. Distinguish expected denial from transport failure, observer loss, and inconclusive observation.

### Source Code Analysis

Use an ordered source-to-sink walkthrough. Each step must name the repository-relative file path and line range, revision/build, key variable and method/function/class, relevant operation, and next transition. Quote only the code needed to explain the failed decision. Evidence labels alone are not file/line locators. Never invent missing paths, lines, or symbols; state the precise gap and bound the root-cause claim.

Identify the untrusted source; transformations and canonicalization; parser or framework binding; validation and authorization; branch/state prerequisites; storage, queue, callback, or asynchronous transitions; security decision or sink; effective principal/capability; and the failed control. Tie cited source/configuration to the exercised build and deployed route.

State uncertainties, generated code, wrappers, native/foreign-function boundaries, and alternate sinks that were not reviewed. If source analysis is unavailable or inapplicable, say why the behavioral or configuration evidence is sufficient for the narrower finding and what root cause remains unverified.

### Remediation

Use descriptive, application/framework-specific guidance: explain the control to restore, where it belongs, why it addresses this failure, and how success is established. Do not substitute generic best practices or dictate an unsupported patch/product. Exact APIs, settings, or illustrative code are appropriate only when supported by the application version and architecture. Distinguish proposed changes from changes already implemented or verified.

Name the invariant to restore and the responsible component/layer. Give language-, framework-, library-, deployment-, and application-specific safe facilities or settings when supported; identify incomplete symptom fixes and compatibility effects. For each of the nine [defensive remediation](../remediation/defensive-remediation.md) concerns—root control, prevent, contain, detect, respond, compatibility, deploy, verify, and residual risk—record exactly one of: (1) application-specific decisions and evidence; (2) a link to the exact finding-specific remediation record naming its owner and evidence; (3) contract-compliant `Unknown`; or (4) authority-confirmed `N/A`. A generic link to the defensive-remediation guide does not satisfy a finding-specific concern.

Do not turn missing implementation evidence into generic implementation-ready advice. For each unknown, write `Unknown` plus the exact missing source/configuration/version/deployment evidence, its consequence for the proposal, the named remediation-design owner, and the decision/review trigger. Use `N/A` only when an identified authority confirms the concern is inapplicable and records why. Until the gap is resolved, bound the proposal to the invariant, responsible layer, acceptance tests, and explicitly provisional options; do not assert a framework setting, API, file, owner, rollout step, or compatibility effect as fact.

Specify proof that the correction is active on the exercised route, the original violating retest, a benign regression, alternate/delayed-effect checks, unsupported versions, and any temporary compensating control or approved exception. A code change, blocked payload, scanner pass, or deployment event alone is not closure.

### References

Use an unordered list of references with direct links to the relevant entry, section, version, or advisory rather than a search page or generic homepage.

Prefer current primary language, framework, platform, protocol, and vendor documentation. Include relevant [defensive owners](../remediation/defensive-review-map.md), direct FIRST CVSS sources, direct CWE entries, and clearly labeled advisories or research used as supporting—not target-specific—evidence. Record access dates for version-sensitive sources. Do not copy offensive catalogs or let a reference authorize testing.

## Supporting records and lifecycle

Maintain [report supporting records](report-records.md) for authority, identity, coverage, custody, ownership, pending items, status history, and evidence-bearing closure. These records belong after Findings or in linked records; do not restore a front-loaded administrative section.

## Verification

- The executive summary stands alone, includes all six leadership elements, and reconciles severity counts with the findings.
- Supporting records preserve authority, scope, versions, coverage, custody, ownership, and lifecycle state without a Report envelope section.
- Findings use the exact title format and headings in the required hierarchy/order; source-unavailable limits are explicit.
- Reproduction is actionable for a qualified reader or explicitly limited to documentary review; available source analysis has ordered file/line/symbol locators.
- The writing standard and editorial review have been applied to the complete report, not only the summary.
- Every technical claim maps to retained evidence and a bounded capability stage.
- CWE and CVSS have independent rationales; neither substitutes for root-cause or risk analysis.
- Remediation, deployed state, retest, residual risk, and closure authority are distinguishable.
