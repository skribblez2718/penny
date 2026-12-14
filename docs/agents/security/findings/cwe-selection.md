# Root-cause-first CWE selection

## Applies when

Use this guide when a security finding needs a Common Weakness Enumeration (CWE) mapping. A CWE describes a weakness class; it does not prove that the application has that weakness, determine CVSS metrics, or replace source-to-sink analysis.

## Selection rule

Map from demonstrated root cause outward, not from payload, symptom, exploit name, consequence, technology, or scanner output inward. Prefer the most specific current CWE whose abstraction and behavior are supported by application evidence.

1. **State the failed security decision.** Name the expected invariant, authoritative component, actual behavior, and conditions.
2. **Trace the mechanism.** Identify the source, transformations, checks, state, decision/sink, and control failure. A response difference or impact without mechanism may support a finding but not a precise root CWE.
3. **Generate candidates from the mechanism.** Use the official CWE hierarchy and entry relationships; do not search only by the finding title.
4. **Check mapping eligibility.** On the current entry, record the abstraction and the material **Vulnerability Mapping Notes** as separate exact fields: `Usage` (`ALLOWED`, `DISCOURAGED`, or `PROHIBITED`), `Reason` (for example `Allowed-with-Review` or `Acceptable-Use`), `Rationale`, `Comments`, and any mapping suggestions. Never synthesize a compound Usage value from Usage and Reason. Category and View identifiers are never vulnerability mappings. Reject `PROHIBITED` and apply the `DISCOURAGED` policy below.
5. **Test each eligible candidate against evidence.** Check the entry's description, abstraction, behavior, relationships, and Mapping Notes. Record evidence for and against.
6. **Choose the narrowest supported root.** Prefer an eligible Base or Variant. Use an eligible Class only when no accurate Base or Variant exists, after reviewing its children and documenting why none fits. Do not force a more specific mapping whose distinguishing detail is unverified.
7. **Record relationships and uncertainty.** Keep contributing conditions and related weaknesses separate from the primary root.

## Relationship labels

- **Primary:** the best-supported root weakness that made the demonstrated violation possible. Use at most one unless the report format explicitly models independent co-primary roots and evidence proves both.
- **Contributing:** a separate weakness that enabled, amplified, or failed to contain the primary weakness but is not the principal root cause.
- **Related:** useful context, a downstream weakness, or another independently supported issue that should not be presented as the root.

For each mapping, record `CWE-<ID> — <current name>`, relationship, abstraction (`Variant`, `Base`, or justified `Class`), exact `Usage`, exact `Reason`, material Mapping Notes, evidence locator, selection rationale, rejected nearby candidates, and source access date. Link directly to `https://cwe.mitre.org/data/definitions/<ID>.html`.

## Eligibility policy

| Entry or label                        | Required disposition                                                                                                                                                                                                                                |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Variant or Base with `Usage: ALLOWED` | Use when the evidence fits; apply the exact `Reason` and satisfy every caution in the Mapping Notes. `Reason: Allowed-with-Review` adds review obligations; it is not a compound Usage label.                                                       |
| Class with an allowed label           | Use only when no accurate eligible Base or Variant exists; record the children reviewed, missing distinguishing evidence, and why the Class is still accurate.                                                                                      |
| `DISCOURAGED`                         | Do not publish as a confirmed mapping. Seek an eligible Base/Variant or accurate allowed Class; if none is supportable, leave the primary CWE not established and retain the discouraged entry only as a rejected candidate with its Mapping Notes. |
| `PROHIBITED`                          | Reject unconditionally. It cannot be primary, contributing, or related vulnerability mapping.                                                                                                                                                       |
| Category or View                      | Reject unconditionally: it is a collection/navigation structure, not a weakness mapping.                                                                                                                                                            |

An allowed label establishes eligibility, not correctness. A matching name does not override the Mapping Notes or application evidence.

## Do not infer a root from

- an exploit manifestation such as cross-account access, script execution, command execution, crash, or callback;
- confidentiality, integrity, availability, severity, priority, or a CVSS metric;
- a technology label such as SQL, HTTP, cloud, mobile, or AI;
- a tool rule, scanner category, advisory mapping, CVE mapping, or copied report title;
- the remediation alone: using a safe API may address several distinct root failures;
- any Category or View, regardless of whether an entry-level weakness is supported.

A consequence may help describe why a weakness matters, but it does not identify what failed. Likewise, the same exploit manifestation can arise from different roots, and one root can produce several manifestations.

## Evidence-limited cases

Use an explicit unresolved statement instead of false precision:

> **Primary CWE: not established.** The behavior demonstrates `<bounded violation>`, but available evidence does not distinguish `<candidate A>` from `<candidate B>` because `<missing source/configuration/runtime evidence>`. Record both only as candidates, not confirmed mappings.

If source is unavailable, configuration, framework binding, runtime trace, or authoritative state evidence may still support a root mapping. Explain why that evidence discriminates the candidates. If it only proves the outcome, leave the root unresolved.

When several findings share one root, preserve separate affected routes/evidence but link them to one root-cause group. Do not merge findings when authorization, impact, owner, fix, or retest differs materially.

## Review checklist

- The mapping follows the mechanism and failed control.
- The chosen entry is current, specific, and no more precise than the evidence.
- The abstraction, exact `Usage` and `Reason` fields, material Mapping Notes, and access date are retained.
- Category, View, `PROHIBITED`, and `DISCOURAGED` test cases receive the required rejection; a Class mapping documents why no accurate Base/Variant exists.
- Primary, contributing, related, and candidate mappings are not conflated.
- Rejected neighbors and missing evidence are visible when ambiguity matters.
- The CWE name and direct MITRE link were checked on the recorded access date.
- CWE does not drive CVSS, priority, title inflation, or unsupported remediation claims.

## References

- [MITRE CWE](https://cwe.mitre.org/) is the authoritative catalog and relationship source; record the access date because entries can evolve.
- [Finding report](finding-report.md) owns placement and application-specific evidence.
- [Defensive remediation](../remediation/defensive-remediation.md) owns the correction and retest handoff.
