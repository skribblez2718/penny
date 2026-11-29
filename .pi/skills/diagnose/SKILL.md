---
name: diagnose
description: "Create a durable reviewed causal diagnosis from supplied symptoms, observations, environment facts, constraints, non-goals, and uncertainty. Use when the caller needs supported, inconclusive, or not-applicable causal assessment with ranked plausible causes where justified and optional non-executed discriminating checks. Do not use to execute tests, perform remediation, plan changes, or mutate anything."
metadata:
  penny:
    engine: orchestration
    mempalace: false
    subagents: [annie, ida, demetri, vera]
---

## Liveness

Derive values from actual operator policy, not test constants or model guesses. Do not invent finite step, agent-call, phase-cycle, semantic-repair or correction-attempt caps.

Ordinary permitted work has no fixed wall-clock deadline at any layer. Productive execution may continue indefinitely while trusted activity or durable convergence renews its inactivity lease. A stall ends on inactivity expiry; explicit cancellation, errors, actual operator limits, and independent input/output/resource/containment limits remain enforceable.

## When to Use

- Diagnose a supplied symptom set against supplied observations and environment facts.
- Rank a complete bounded set of causal hypotheses with genuine alternatives where justified.
- Produce an honest `supported`, `inconclusive`, or `not_applicable` causal assessment.
- Propose discriminating checks without executing them when the request permits proposals.

## When Not to Use

- Execute tests, commands, probes, network requests, or filesystem inspection.
- Remediate, taskify, implement, deploy, mutate, or approve changes.
- Perform live external research or invent observations that the caller did not supply.

## Invocation Boundary

This is a model-visible, registered universal package. Pi native discovery and Penny's model-facing catalog may describe it, and explicit `skill` invocation is routed through the sole executable playbook registry with its bound contract. Model visibility does not bypass host-owned authorization or consequence boundaries.

<!-- PENNY:GENERATED-INVOCATION:START -->

## Invocation

This block is generated from the active runtime registration, its real caller constraints schema, and contract I/O. Do not edit it by hand.

<!-- prettier-ignore -->
```ts
skill({
  skill_name: "diagnose",
  goal: "Diagnose the reported startup failure.",
  constraints: {"environment_facts":[],"hard_constraints":[{"statement":"Do not execute tests."}],"known_uncertainties":[],"non_goals":[],"permitted_test_boundary":{"mode":"proposal_only"},"schema_version":1,"supplied_observations":[],"symptoms":[{"statement":"The service exits during startup."}]},
});
```

The request port is `penny.diagnosis-request.v1` v1. Returns a causal assessment and optional proposed checks; it executes neither.

### Contract I/O

- `diagnosis_request` — input/inline_request; schema `penny.diagnosis-request.v1` v1; 1..1 item(s).
- `diagnosis` — output/artifact; schema `penny.diagnosis.v2` v2; 1..1 item(s); artifact kind semantic-core.

See [Worker contract names](resources/reference.md#worker-contract-names) for phase result schemas. These are separate from caller constraints and product ports.

### Runtime constraints schema

<!-- prettier-ignore -->
```json
{
  "type": "object",
  "required": [
    "schema_version",
    "symptoms",
    "supplied_observations",
    "environment_facts",
    "hard_constraints",
    "non_goals",
    "known_uncertainties",
    "permitted_test_boundary"
  ],
  "properties": {
    "schema_version": {
      "type": "number",
      "const": 1
    },
    "symptoms": {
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
    },
    "supplied_observations": {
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
    "environment_facts": {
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
    },
    "permitted_test_boundary": {
      "type": "object",
      "required": [
        "mode"
      ],
      "properties": {
        "mode": {
          "anyOf": [
            {
              "type": "string",
              "const": "proposal_only"
            },
            {
              "type": "string",
              "const": "none"
            }
          ]
        }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

<!-- PENNY:GENERATED-INVOCATION:END -->

## Orchestrated Flow

```text
intake (host canonical request)
  → decomposing_causes (Annie)
  → generating_hypotheses (Ida)
  → adjudicating_diagnosis (Demetri)
  → sealing_diagnosis (host canonical seal)
  → verifying_diagnosis (Vera)
  ── Vera PASS + host validity receipt, integrity, and envelope ──→
     admitting_diagnosis (CompletionGate v2 admission)
  → complete
```

Vera returns `PASS` for a valid result, `FAIL` with a supported, repairable defect, or `UNVERIFIABLE` when she cannot verify the assessment. Unverifiable work ends incomplete without author repair. Engine-owned routes send specific upstream defects (`analysis_gap` and `evidence_gap`) to Annie, then Ida and Demetri; `diagnosis_product_gap` returns to Demetri. A missing observation alone is not a reason to rerun the chain. Every revision returns through host sealing and Vera verification. There is no Carren phase. Exhausted, stalled, malformed, or missing-exact-input work terminates honestly as `incomplete`; cancellation is `cancelled`. Typed engine faults remain out-of-band `error` results rather than Diagnose states.

## Exact Artifact Handoff

The host canonicalizes and persists `DiagnosisRequest`. All four worker phases, including routing-only repair, register `artifact_read` as their sole model-visible tool. `artifact_read` is mandatory for every needed exact workflow predecessor and workers continue through `next_range`; no other tool or channel may substitute for a missing predecessor ref. Read only exact artifacts assigned to the task. Nonbinding context is not supplied evidence; artifact IDs are addresses, not authorization. The tool list limits model-visible calls; it is not a process sandbox.

The request contains observations directly; Diagnose has no binding artifact input ports and performs no external acquisition. An exact accepted product can be supplied as nonbinding context, but cannot substitute for native request evidence or grant authority. Request, decomposition, hypotheses, draft, report, receipt, integrity, envelope, and feedback IDs are exact transport lineage, not independent semantic evidence. Normal permitted work has no model-turn, phase-admission, tool-call, external-call, or total elapsed-work quota; calibrated renewable inactivity leases stop stalled workers, host operations use independent renewable inactivity leases, and routing-only repair remains separate, governed by actual operator policy and measured-error/inactivity controls. Neither permits external acquisition or action beyond the request boundary.

## Product and Verification Truth

Demetri emits exactly one closed `DIAGNOSIS_CORE:<json>` line and one adjacent SUMMARY. The host validates request coverage, evidence indexes, hypothesis ranks/statuses, disposition invariants, proposed-check boundaries, and literal `tests_executed:false` and `remediation_started:false`, then seals canonical `Diagnosis` v2 bytes with exact request/Annie/Ida/Demetri lineage. Seal corrections follow actual operator policy, with no invented finite allowance when unspecified. Each rejected draft gets its own exact diagnostic; an identical rejection on unchanged inputs in the same epoch ends incomplete. Previous-epoch diagnostics are not current instructions. Product and diagnostic refs use separate draft-addressed version-1 operations. On failure `seal_diagnostics` names the exact rejected draft, not an accepted diagnosis, independently of semantic `repair_diagnostics` or a prior accepted best partial.

Vera independently verifies the current sealed product. The host mints `DiagnosisValidityReceipt` only from a signed current-run Vera PASS bound to that exact current subject. It then deterministically validates product integrity and emits `DiagnosisProductEnvelope` before CompletionGate v2 admission. Any revision makes older verification evidence stale.

`complete/met:true` means the causal assessment is complete and verified; it does not mean a cause was supported. Valid `inconclusive` and `not_applicable` products may complete. An inconclusive v2 assessment states the blocking uncertainty and explains a sparse hypothesis set or the lack of a useful permitted check, instead of inventing one. This registered workflow has no `await_user`, approval, action, or same-run response state.

## Consequence Boundary

This workflow analyzes supplied evidence only. It does not execute tests, probes, commands, remediation, mutations, tasks, deployments, or out-of-bound reads. The artifact-only tool list does not claim sandbox isolation.
