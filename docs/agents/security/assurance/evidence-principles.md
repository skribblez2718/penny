# Evidence and verification design

## Proportionality: outcomes before mechanisms

Preserve binding safety outcomes, standards and operator constraints. Choose the simplest sufficient verification for the actual decision, threat and trust boundary. Justify any material complexity against a simpler option using safety benefit, operating cost and maintenance burden. Existing machinery, prior approval and a security label do not establish necessity, waive requirements or grant authority.

## Dependencies and composition

Name the claim, stage and exact inputs it consumes. Establish predecessor evidence and authorization before the step that needs them. Resolve shared-resource conflicts before parallel work. Component evidence does not qualify integration or deployment; give each join its own observable outcome. A later gap does not erase earlier independent evidence or allow it to substitute for the later check. Record supported results, stale evidence and unresolved gates separately.

## Context fit

Use the actual tool and operator limits. Account for source reads, verification, correction and handoff. If the work will not fit, narrow the claim or separate work at a verifiable boundary with sufficient declared inputs. Keep all agreed source coverage; do not truncate it or turn missing inputs into assumptions. Report supported partial results and what the next step needs. Do not impose arbitrary call or retry quotas or repeat an invalid case without a new basis for comparison.

## Causal diagnosis

Name the symptom, expected behavior, environment and smallest authorized comparison that could distinguish competing causes. Control relevant identity, state, representation, routing, redirects, timing and observer health. Check that each case reached the intended operation, not a lookalike response from another consumer. Change one relevant condition where practical, interleave valid controls if state may drift, and use independent traces or state observations to locate the first divergence. Keep raw evidence apart from normalized comparisons and protect secrets. When correcting a defect, add a regression oracle that would catch the original behavior and rerun the reproducer plus the affected surrounding checks. An absent signal, a replay, and an observed effect at the final consumer support different claims. Use [security verification oracles](security-verification-oracles.md) for experiment and observation design.

## Independent oracles

Define the expected state or behavior independently of the tool or component under review. Use comparable controlled cases, including known negatives and benign controls, and observe the authoritative boundary. An assertion must distinguish the intended result from a plausible defect or reverted implementation. An implementation's own answer or agreement between tools with shared assumptions is not independent evidence. Keep tool-evaluation cases separate from tuning, and report reachability, observation limits, skipped cases and failures alongside results. Use [security verification](security-verification.md) to choose stage-appropriate evidence; a static review does not certify a runtime or deployment.
