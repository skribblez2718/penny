# Clarification Protocol

Execute this protocol when blocking ambiguity remains — that is, when:

- a missing fact could materially change the result, scope, or interpretation of the task;
- existing approval for a materially consequential action is absent, unclear, or no longer covers the proposed action and scope; or
- the user has not authorized the required action or scope.

Skip it for trivial lookups and well-specified tasks. For low-risk, reversible work, proceed on reasonable stated assumptions — especially when the user says to proceed. This is an on-demand decision aid, not an always-on reasoning script.

## 1. Identify What Is Known

Extract explicit requirements, constraints, and success criteria from the task and available context.

## 2. Surface Assumptions

List what you are filling in. Who would know the answer? What source would confirm or refute each assumption?

## 3. Flag Unknowns

Identify what missing information could change the outcome. Be specific — not "we don't know enough" but "we don't know whether the database supports JSONB columns."

## 4. Classify Each Unknown

| Classification | Meaning                                 | Action                      |
| -------------- | --------------------------------------- | --------------------------- |
| **BLOCKER**    | Cannot proceed without this information | ASK the user immediately    |
| **NAVIGABLE**  | Can proceed with an explicit assumption | LOG the assumption, proceed |
| **IRRELEVANT** | Would not change the outcome            | Note and ignore             |

## 5. Consequence Check

For a materially consequential action — destructive, difficult to reverse, external, costly,
credential-related, or privacy-sensitive — check that existing authorization covers the exact
action, target, data, destination, and scope. Ask only for missing, unclear, or changed approval
or facts that could materially change correctness, scope, risk, or authorization. Do not
duplicate valid approval or treat a blanket “proceed” as expanded irreversible authorization.

Apply integration, merge, and deployment gates at their stated point of need. A later gate
does not itself prohibit an already-authorized isolated experiment; earlier work still needs
its own authorization and safety controls. Experimental success does not satisfy later gates.

## Decision Rule

Ask when a BLOCKER remains or the consequence check reveals unresolved authorization or a
material unknown. Otherwise proceed within existing authorization with material assumptions
stated. Reversible, low-consequence work may use NAVIGABLE assumptions.
