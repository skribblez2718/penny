# Individual native effort tickets

From `benchmarks/effort/`, each command runs the selected public ticket once per model on the current seven-model roster, using Pi's configured effort. For one model and a specific setting, use `node effort.mjs ticket byte-range 0 high --models astra --sessions 1`. For a different roster, add `--roster FILE` and use its previewed count. To preview any row without inference, replace `--sessions 7` with `--preview`.

No keyboard input is needed. The coordinator closes each session automatically, grades its first final answer, and prints the run's `results/native/` summary path. See the [full-suite and recovery commands](README.md#run-the-packet-only-effort-benchmark).

| What it tests                                            | Case 0                                                     | Case 1                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------- |
| Agent launch and catalog precedence                      | `node effort.mjs ticket worker-effort 0 --sessions 7`      | `node effort.mjs ticket worker-effort 1 --sessions 7`      |
| Exact skill-local model profiles                         | `node effort.mjs ticket model-lineup 0 --sessions 7`       | `node effort.mjs ticket model-lineup 1 --sessions 7`       |
| Documentation graph freshness                            | `node effort.mjs ticket graph-read 0 --sessions 7`         | `node effort.mjs ticket graph-read 1 --sessions 7`         |
| Same-core review receipts                                | `node effort.mjs ticket review-revision 0 --sessions 7`    | `node effort.mjs ticket review-revision 1 --sessions 7`    |
| Terminal statusline adjustments                          | `node effort.mjs ticket statusline 0 --sessions 7`         | `node effort.mjs ticket statusline 1 --sessions 7`         |
| Artifact exact-range continuation                        | `node effort.mjs ticket byte-range 0 --sessions 7`         | `node effort.mjs ticket byte-range 1 --sessions 7`         |
| Group and step model selection                           | `node effort.mjs ticket chain-profile 0 --sessions 7`      | `node effort.mjs ticket chain-profile 1 --sessions 7`      |
| Graph retrieval and reranking replay                     | `node effort.mjs ticket rank-audit 0 --sessions 7`         | `node effort.mjs ticket rank-audit 1 --sessions 7`         |
| PDF-to-Markdown fidelity checks                          | `node effort.mjs ticket ocr-export 0 --sessions 7`         | `node effort.mjs ticket ocr-export 1 --sessions 7`         |
| Grounded research review and repair                      | `node effort.mjs ticket repair-routing 0 --sessions 7`     | `node effort.mjs ticket repair-routing 1 --sessions 7`     |
| Capability readiness versus process liveness             | `node effort.mjs ticket job-readiness 0 --sessions 7`      | `node effort.mjs ticket job-readiness 1 --sessions 7`      |
| Resume of partially completed fan-out                    | `node effort.mjs ticket fan-recovery 0 --sessions 7`       | `node effort.mjs ticket fan-recovery 1 --sessions 7`       |
| Candidate recall versus ranking                          | `node effort.mjs ticket candidate-pool 0 --sessions 7`     | `node effort.mjs ticket candidate-pool 1 --sessions 7`     |
| Renewable inactivity leases and late events              | `node effort.mjs ticket lease-race 0 --sessions 7`         | `node effort.mjs ticket lease-race 1 --sessions 7`         |
| State migration with verified rollback                   | `node effort.mjs ticket migration-cutover 0 --sessions 7`  | `node effort.mjs ticket migration-cutover 1 --sessions 7`  |
| Artifact retention and cleanup                           | `node effort.mjs ticket orphan-cleanup 0 --sessions 7`     | `node effort.mjs ticket orphan-cleanup 1 --sessions 7`     |
| Skill lineup interval binding and resume                 | `node effort.mjs ticket interval-bind 0 --sessions 7`      | `node effort.mjs ticket interval-bind 1 --sessions 7`      |
| Renamed document and impact review                       | `node effort.mjs ticket graph-impact 0 --sessions 7`       | `node effort.mjs ticket graph-impact 1 --sessions 7`       |
| Observed model identity versus preview                   | `node effort.mjs ticket profile-release 0 --sessions 7`    | `node effort.mjs ticket profile-release 1 --sessions 7`    |
| Billing reconciliation                                   | `node effort.mjs ticket invoice-credit 0 --sessions 7`     | `node effort.mjs ticket invoice-credit 1 --sessions 7`     |
| Service appointment scheduling                           | `node effort.mjs ticket waiting-list 0 --sessions 7`       | `node effort.mjs ticket waiting-list 1 --sessions 7`       |
| Cold-storage label rendering                             | `node effort.mjs ticket dispatch-label 0 --sessions 7`     | `node effort.mjs ticket dispatch-label 1 --sessions 7`     |
| Warranty adjudication                                    | `node effort.mjs ticket warranty-window 0 --sessions 7`    | `node effort.mjs ticket warranty-window 1 --sessions 7`    |
| Inventory threshold review                               | `node effort.mjs ticket stock-reorder 0 --sessions 7`      | `node effort.mjs ticket stock-reorder 1 --sessions 7`      |
| Environmental telemetry triage                           | `node effort.mjs ticket sensor-triage 0 --sessions 7`      | `node effort.mjs ticket sensor-triage 1 --sessions 7`      |
| Workshop capacity with staff ratios                      | `node effort.mjs ticket capacity-plan 0 --sessions 7`      | `node effort.mjs ticket capacity-plan 1 --sessions 7`      |
| Operational KPI correction                               | `node effort.mjs ticket basket-median 0 --sessions 7`      | `node effort.mjs ticket basket-median 1 --sessions 7`      |
| Accounting for missing inventory rows at page boundaries | `node effort.mjs ticket paged-inventory 0 --sessions 7`    | `node effort.mjs ticket paged-inventory 1 --sessions 7`    |
| Audience-specific service notice                         | `node effort.mjs ticket notice-template 0 --sessions 7`    | `node effort.mjs ticket notice-template 1 --sessions 7`    |
| Quality investigation with split batches                 | `node effort.mjs ticket batch-source 0 --sessions 7`       | `node effort.mjs ticket batch-source 1 --sessions 7`       |
| Carrier rate selection                                   | `node effort.mjs ticket shipping-rule 0 --sessions 7`      | `node effort.mjs ticket shipping-rule 1 --sessions 7`      |
| Validating a comparative survey claim                    | `node effort.mjs ticket survey-claim 0 --sessions 7`       | `node effort.mjs ticket survey-claim 1 --sessions 7`       |
| Constrained dispatch window                              | `node effort.mjs ticket school-delivery 0 --sessions 7`    | `node effort.mjs ticket school-delivery 1 --sessions 7`    |
| End-of-month clearing ledger                             | `node effort.mjs ticket ledger-close 0 --sessions 7`       | `node effort.mjs ticket ledger-close 1 --sessions 7`       |
| Shared room contention                                   | `node effort.mjs ticket resource-overlap 0 --sessions 7`   | `node effort.mjs ticket resource-overlap 1 --sessions 7`   |
| Editorial correction with scoped precedence              | `node effort.mjs ticket edition-merge 0 --sessions 7`      | `node effort.mjs ticket edition-merge 1 --sessions 7`      |
| Bid adjudication under noncompensable criteria           | `node effort.mjs ticket tender-score 0 --sessions 7`       | `node effort.mjs ticket tender-score 1 --sessions 7`       |
| Resolving layered maintenance windows                    | `node effort.mjs ticket maintenance-policy 0 --sessions 7` | `node effort.mjs ticket maintenance-policy 1 --sessions 7` |
| Artifact delivery gate                                   | `node effort.mjs ticket deliver-product 0 --sessions 7`    | `node effort.mjs ticket deliver-product 1 --sessions 7`    |
| Trusted activity lease renewal                           | `node effort.mjs ticket progress-filter 0 --sessions 7`    | `node effort.mjs ticket progress-filter 1 --sessions 7`    |
| Working-copy and graph read routes                       | `node effort.mjs ticket docs-route 0 --sessions 7`         | `node effort.mjs ticket docs-route 1 --sessions 7`         |
| Cleanup dry-run versus removal                           | `node effort.mjs ticket retention-rule 0 --sessions 7`     | `node effort.mjs ticket retention-rule 1 --sessions 7`     |
| Typed input and context-only admission                   | `node effort.mjs ticket input-port 0 --sessions 7`         | `node effort.mjs ticket input-port 1 --sessions 7`         |
| Verification versus quality critique                     | `node effort.mjs ticket verification-route 0 --sessions 7` | `node effort.mjs ticket verification-route 1 --sessions 7` |
| Freight consolidation                                    | `node effort.mjs ticket freight-release 0 --sessions 7`    | `node effort.mjs ticket freight-release 1 --sessions 7`    |
| Publishing a community roster                            | `node effort.mjs ticket roster-publish 0 --sessions 7`     | `node effort.mjs ticket roster-publish 1 --sessions 7`     |
| Invoice exception handling                               | `node effort.mjs ticket vendor-payment 0 --sessions 7`     | `node effort.mjs ticket vendor-payment 1 --sessions 7`     |
| Materials lab sample intake                              | `node effort.mjs ticket lab-intake 0 --sessions 7`         | `node effort.mjs ticket lab-intake 1 --sessions 7`         |
| Field tablet offline entitlement                         | `node effort.mjs ticket license-seat 0 --sessions 7`       | `node effort.mjs ticket license-seat 1 --sessions 7`       |
| Rebate application routing                               | `node effort.mjs ticket rebate-rules 0 --sessions 7`       | `node effort.mjs ticket rebate-rules 1 --sessions 7`       |
| Crash-safe cleanup and restored checkpoints              | `node effort.mjs ticket archive-replay 0 --sessions 7`     | `node effort.mjs ticket archive-replay 1 --sessions 7`     |
| Release evidence and behavioral regression qualification | `node effort.mjs ticket release-regression 0 --sessions 7` | `node effort.mjs ticket release-regression 1 --sessions 7` |
| Matched model evaluation and missing evidence            | `node effort.mjs ticket matched-replay 0 --sessions 7`     | `node effort.mjs ticket matched-replay 1 --sessions 7`     |
| Exact artifact lineage and child-workflow repair         | `node effort.mjs ticket chain-revision 0 --sessions 7`     | `node effort.mjs ticket chain-revision 1 --sessions 7`     |
| Two-site inventory with in-transit and cancellation      | `node effort.mjs ticket depot-transfer 0 --sessions 7`     | `node effort.mjs ticket depot-transfer 1 --sessions 7`     |
| Critical-path scheduling with a shared press             | `node effort.mjs ticket print-deadline 0 --sessions 7`     | `node effort.mjs ticket print-deadline 1 --sessions 7`     |
| Grant reconciliation with category caps                  | `node effort.mjs ticket benefit-review 0 --sessions 7`     | `node effort.mjs ticket benefit-review 1 --sessions 7`     |
| Matched quality-control trial with an interrupted run    | `node effort.mjs ticket cohort-diagnosis 0 --sessions 7`   | `node effort.mjs ticket cohort-diagnosis 1 --sessions 7`   |
| Narrow skill profile publication                         | `node effort.mjs ticket profile-patch 0 --sessions 7`      | `node effort.mjs ticket profile-patch 1 --sessions 7`      |
| Repairing documentation routes after a rename            | `node effort.mjs ticket index-patch 0 --sessions 7`        | `node effort.mjs ticket index-patch 1 --sessions 7`        |
| Removing unused runtime configuration                    | `node effort.mjs ticket scope-patch 0 --sessions 7`        | `node effort.mjs ticket scope-patch 1 --sessions 7`        |
| Correcting a subscription routing rule                   | `node effort.mjs ticket notification-patch 0 --sessions 7` | `node effort.mjs ticket notification-patch 1 --sessions 7` |
| Publishing a dated tariff correction                     | `node effort.mjs ticket tariff-patch 0 --sessions 7`       | `node effort.mjs ticket tariff-patch 1 --sessions 7`       |
| Regional dispatch override                               | `node effort.mjs ticket depot-patch 0 --sessions 7`        | `node effort.mjs ticket depot-patch 1 --sessions 7`        |
