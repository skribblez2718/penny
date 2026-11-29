---
name: assess
description: "Create one durable evidence-linked categorical assessment of a closed inline target against supplied required/advisory criteria and supplied evidence. Use when the caller wants strengths, gaps, uncertainties, and bounded improvement advice without external verification. Do not use to invent numeric scores, gather evidence, execute checks, start changes, write files, mutate anything, or assess an open/unsupplied target."
metadata:
  penny:
    engine: orchestration
    mempalace: false
    subagents: [annie, carren, vera]
---

## Liveness

Derive values from actual operator policy, not test constants or model guesses. Do not invent finite step, agent-call, phase-cycle, semantic-repair or correction-attempt caps.

Ordinary permitted work has no fixed wall-clock deadline at any layer. Productive execution may continue indefinitely while trusted activity or durable convergence renews its inactivity lease. A stall ends on inactivity expiry; explicit cancellation, errors, actual operator limits, and independent input/output/resource/containment limits remain enforceable.

## When to Use

- Assess one inline target or bounded set of target statements against explicit criteria.
- Use supplied evidence as caller-provided task material, with no independent verification claim.
- Return one categorical disposition, criterion-by-criterion outcomes, strengths, gaps, uncertainty, and bounded advice-only improvements.
- Preserve exact request, Annie analysis, Carren draft, Vera verification, and host-sealed product lineage.

## When Not to Use

- Gather, browse for, test, or externally verify evidence.
- Use numeric scoring, weighted totals, ranking theater, or invented precision.
- Execute improvements, start changes, write files, mutate systems, approve actions, or publish results.
- Assess a target or criterion set that is not supplied inline and closed at intake.

## Invocation Boundary

This is a model-visible, registered universal package. Pi native discovery and Penny's model-facing catalog may describe it, and explicit `skill` invocation is routed through the sole executable playbook registry with its bound contract. Model visibility does not bypass host-owned authorization or consequence boundaries.

<!-- PENNY:GENERATED-INVOCATION:START -->

## Invocation

This block is generated from the active runtime registration, its real caller constraints schema, and contract I/O. Do not edit it by hand.

<!-- prettier-ignore -->
```ts
skill({
  skill_name: "assess",
  goal: "Assess whether the supplied note satisfies the communication criteria.",
  constraints: {"criteria":[{"importance":"required","statement":"States the maintenance time clearly."}],"hard_constraints":[{"statement":"Do not externally verify the schedule."}],"known_uncertainties":[],"non_goals":[{"statement":"Do not rewrite or send the note."}],"schema_version":1,"supplied_evidence":[],"target":"Hello, team. The maintenance window is Tuesday at 09:00 UTC."},
});
```

The request port is `penny.assessment-request.v1` v1. Binding `input_artifacts` are rejected. Optional `context_artifacts` must be exact, accepted prior terminal products; they provide nonbinding context, not criteria, evidence or authority. Supply the complete request inline.

### Contract I/O

- `assessment_request` — input/inline_request; schema `penny.assessment-request.v1` v1; 1..1 item(s).
- `assessment` — output/artifact; schema `penny.assessment.v2` v2; 1..1 item(s); artifact kind semantic-core.

See [Worker contract names](resources/reference.md#worker-contract-names) for phase result schemas. These are separate from caller constraints and product ports.

### Runtime constraints schema

<!-- prettier-ignore -->
```json
{
  "type": "object",
  "required": [
    "schema_version",
    "target",
    "criteria",
    "supplied_evidence",
    "hard_constraints",
    "non_goals",
    "known_uncertainties"
  ],
  "properties": {
    "schema_version": {
      "type": "number",
      "const": 1
    },
    "disposition_semantics": {
      "type": "string",
      "const": "penny.assessment-disposition.v2"
    },
    "target": {
      "anyOf": [
        {
          "type": "string",
          "minLength": 1,
          "maxLength": 32768
        },
        {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "statement"
            ],
            "properties": {
              "statement": {
                "type": "string",
                "minLength": 1,
                "maxLength": 8192
              }
            },
            "additionalProperties": false
          },
          "minItems": 1,
          "maxItems": 64
        }
      ]
    },
    "criteria": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "statement",
          "importance"
        ],
        "properties": {
          "statement": {
            "type": "string",
            "minLength": 1,
            "maxLength": 8192
          },
          "importance": {
            "anyOf": [
              {
                "type": "string",
                "const": "required"
              },
              {
                "type": "string",
                "const": "advisory"
              }
            ]
          }
        },
        "additionalProperties": false
      },
      "minItems": 1,
      "maxItems": 64
    },
    "supplied_evidence": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "statement"
        ],
        "properties": {
          "statement": {
            "type": "string",
            "minLength": 1,
            "maxLength": 16384
          },
          "source_label": {
            "type": "string",
            "minLength": 1,
            "maxLength": 512
          }
        },
        "additionalProperties": false
      },
      "maxItems": 64
    },
    "hard_constraints": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "statement"
        ],
        "properties": {
          "statement": {
            "type": "string",
            "minLength": 1,
            "maxLength": 8192
          }
        },
        "additionalProperties": false
      },
      "maxItems": 64
    },
    "non_goals": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "statement"
        ],
        "properties": {
          "statement": {
            "type": "string",
            "minLength": 1,
            "maxLength": 8192
          }
        },
        "additionalProperties": false
      },
      "maxItems": 64
    },
    "known_uncertainties": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "statement"
        ],
        "properties": {
          "statement": {
            "type": "string",
            "minLength": 1,
            "maxLength": 8192
          }
        },
        "additionalProperties": false
      },
      "maxItems": 64
    }
  },
  "additionalProperties": false
}
```

<!-- PENNY:GENERATED-INVOCATION:END -->

## Orchestrated Flow

```text
intake (host canonical request)
  → analyzing_assessment (Annie; no final judgment)
  → authoring_assessment (Carren; complete subjective assessment draft)
  → sealing_assessment (host canonical Assessment with required-only effect graph)
  → verifying_assessment (Vera; objective contract/evidence/lineage verification)
  → admitting_assessment (host current-product validity receipt + integrity/envelope)
  → complete
```

Vera `analysis_gap` or `evidence_gap` returns through Annie and then Carren. `assessment_product_gap` returns directly to Carren. Every replacement draft is resealed and reverified. A deterministic draft rejection persists an exact seal diagnostic before a correction or negative terminal. Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic before another attempt or honest negative terminal; previous-epoch diagnostics are not current instructions. Product and diagnostic refs use separate draft-addressed version-1 operations, not a run-global version counter. A negative terminal labels its rejected draft via `seal_diagnostics`, separately from semantic `repair_diagnostics` and any accepted best partial. There is no separate Carren approval receipt because Carren authors the judgment.

## Exact Artifact Handoff

The host canonicalizes and persists `AssessmentRequest`. Ordinary workflow phases omit `allowed_tools`, so each phase uses its assigned catalog agent's exact YAML tool list. `artifact_read` remains mandatory for every needed exact workflow predecessor and workers continue through `next_range`; no other tool or channel may substitute for a missing predecessor ref. Memory, temporary files, repository search, historical sessions, and name-only pointers are never fallback handoff channels. Other YAML tools may be used only when materially relevant, permitted by the caller and task, and within the phase consequence boundary; they cannot enlarge the closed supplied-evidence boundary.

Normal permitted work has no invented model-turn, phase-admission, tool-call, or external-call quota; actual operator limits still apply. A calibrated renewable inactivity lease stops stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls and grants no authority to browse, externally verify supplied evidence, execute, or mutate. The owner captures and re-reads exact bytes before routing, and memory availability cannot affect correctness.

## Output and Terminal Truth

The canonical semantic core is `penny.assessment.v2`. It has exactly one outcome for every criterion index; categorical verdicts and disposition; exact supplied-evidence indexes; summary; strengths; major/minor gaps; bounded advice-only improvements; assumptions; uncertainties; complete request coverage; exact source lineage; confidence; and a host-authored versioned effect-evidence graph. Each of external action, filesystem write, test execution, and task change separately records the absence policy, worker/run/phase scope, observation status/coverage/result/evidence refs, and prevention control/scope. Unsupported facts are `unknown`; host artifact persistence is explicitly outside worker-effect assurance.

The default uses the five historical disposition rules. To opt in to the new rules, set `constraints.disposition_semantics` to `"penny.assessment-disposition.v2"`. The exact product then carries that selector. Use its summary and linked gaps alongside the disposition: `meets_requirements_with_major_advisory_gaps` is required-only success with a major caveat, and `advisory_only` means no criteria were required, not that all were met.

`complete/met:true` means the latest exact assessment product passed Vera's objective checks and the host's deterministic current-product integrity/admission checks. It does not mean the target meets the criteria: any valid disposition may complete. An observed policy violation blocks completion. Unknown effects may complete only with the terminal's explicit unknown-effect limitation. Even bounded no-violation evidence is scoped evidence, not full filesystem or process confinement. Exhausted, stalled, malformed, stale, or missing-exact-input work terminates honestly as `incomplete`; cancellation is `cancelled`.

## Recovery and Consequence Boundary

Host sealing and admission are idempotent, exact-run, and recovery-safe. Recovery reuses selected refs and never searches memory. Active V1 effect checkpoints are refused rather than silently resealed as V2 evidence. The absence policy forbids external verification, numeric scoring, actions, worker writes, tests, changes, approval, executable registration, and model discovery; absent observation or prevention evidence remains unknown.
