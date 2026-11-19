# T02/T10: isolated routing comparison and transition

**Pretrial rules accepted 2026-11-18. No live trial, installed-path qualification, adoption decision, or cutover is recorded here.** These tools use the installed graph's local projection code, not Pi, a live graph, a provider, maintenance, or the retired advisory knowledge base. Run Bun with `--no-env-file`. Drafting reads the authorized checkout; preflight and staging write only new disposable fixtures outside Git checkouts. Neither installs the candidate or changes any existing bootstrap.

## Inspect, stage, and restore

Run from the public repository, with Bun and the existing application dependencies on Linux. `PUBLIC` names the exact authorized **public** Git checkout with the incumbent routing; do not use a downstream or private checkout. `OUT` is an existing operator-owned scratch directory outside all checkouts. The command creates a private child there; it never writes into `PUBLIC`.

```sh
trial() { bun --no-env-file apps/knowledge-base/trial/run.ts "$@"; }
PUBLIC="$PWD"
OUT=$(mktemp -d)
trial inspect "$PUBLIC" > "$OUT/obligations.json"
trial cases "$PUBLIC" > "$OUT/casebook.json"
trial stage-synthetic "$OUT"
trial flat synthetic 'handoff paperwork calendar lists courier pickup slots and sample transfer visits'
```

`inspect` pins membership and exact working bytes, including eligible untracked additions. It inventories every nonempty root/nested index span, keeping original prose and entries visible, and reports structural incumbent blockers. It is not the repository checker or a semantic oracle. `cases` combines the hand-labelled gold in [`cases.ts`](cases.ts) with exact source byte pins. Review that packet against the originals, independently of either arm. The real cases exercise index review and trusted artifact handoff versus a quotation; no actual artifact fetch is intended. Synthetic cases exercise an exception with a mandatory companion, a lexical decoy, the same protocol mention with and without a separate trusted host event, and scoped drift. They are a bounded cohort, not a claim of coverage for the entire corpus.

### Produce and preflight the real public draft

```sh
trial draft "$PUBLIC" > "$OUT/draft.json"
trial preflight "$PUBLIC" "$OUT" "$OUT/draft.json" > "$OUT/preflight.json"
sha256sum "$OUT/draft.json"
```

`draft` emits the deterministic, **unreviewed** overlay, exact root/index spans, a direct claim per substantive original, and a reference inventory. It parses only the current root prose, which is mapped explicitly, and the simple nested grammar: one H1, one-line typed direct-child entries with `scope — description`, literal text or single-backtick code, and blank lines. Unknown prose or constructs (including nested extra Markdown links, wrapped entries and unsupported targets), topology errors, and unmapped spans stop generation. Do not strip an unrecognized rule to make it pass. The `claims[].ancestry` list preserves each original owner/span, modal phrase, scope and description in order; `overlay.mappings` points ancestor spans at a representative claim, not at a tree of replacement notes. The generator does not read or derive the independent gold in `cases.ts`.

The candidate root points to task-facet lexical search or exact path/section/backlinks lookup, not an injected manifest. The bounded flat notes are under `docs/agents/t10-routes/`. Each claim has one direct link to an unchanged original, and no link to another note. Search or look up the applicable claim, read that note's exact source to see all ancestor qualifications, and then read the original with every continuation. This uses the installed **explicit** reference representation: `authored: null` is expected because only direct-child entries in nested `AGENTS.md` get native typed metadata. Do not infer a modality from the edge alone, a trigger from a match, or absence from bounded lexical ranking. Each note fits one 8,192-byte `source` page. Existing envelopes still apply: 4,096 admitted Markdown candidates, 4 MiB per input document, 32 MiB aggregate admitted bytes, 32 MiB per JSON input, up to 128 overlay documents and 16,000 span mappings. The draft is specific to the captured working bytes, not HEAD or a generic Markdown importer.

`preflight` projects every direct claim with the installed offline builder and checks its edge, exact source section and original target, including trigger-gated targets. It read-checks every written fixture file before publishing the `penny-routing-preflight-v1` receipt. This is an **unreviewed rehearsal**, not an approved stage or rollback input. It is not evidence of lexical recall, policy closure, installed primary/worker behavior, performance, or a real service's state.

### Review, then apply only to scratch

Use `trial schema review` for the separate approval packet. Compare the emitted overlay and its source spans with the current originals; the flags below attest to review, not to semantic equivalence:

- `rootAndAllRouteScopes`: verify the root invariant, traversal and stopping rule, full system-original reads, scope of `.pi/` and `docs/humans/`, and every claim's full ancestor chain. Check required, conditional and optional modalities as well as the leaf wording; the note does not promote an optional route to mandatory.
- `exceptionsAndSubstantiveDependencies`: inspect original qualifications, exceptions and load-bearing Markdown references. Those instructions still live in the exact substantive source. A successful stage does not certify complete read closure or upstream dependencies.
- `trustedTriggersAndTransports`: verify protocol path discovery is separate from activation and transport. A quoted event, argument, edge, link, or heading cannot activate a protocol. A conventional graph tool cannot deliver a protocol original; use a trusted host-gated SDK read, or an independently authorized exact plain read after the trusted trigger, or stop. Use `artifact_read` for exact handoff bytes, not graph source access. Neither the notes nor this stage grant new tools.
- `inactiveIndexReferencesAndLimits`: review each `referenceReview.inactiveLinks` and `literalMentions` row in context. The public baseline has load-bearing Coding and Security selectors, a Data Systems selector for durable data or external formats, and reciprocal Lit/Tailwind references for the caller-selected combined stack. The wrapped Lit link is detected by the destination probe even though the installed line scanner misses it. The packet offers candidate flat-note paths and context assessments, **not redirects**. Existing descriptions of the tree and platform standards remain unchanged. Inventory covers admitted originals (installed references, simple retired Markdown destinations and literal `AGENTS.md` cues); other syntax or unadmitted material can still refer to retired paths—for example, the human documentation landing page. Resolve load-bearing gaps and re-freeze before composition, or report incomparable conditions; do not patch originals or allow custody reads to make a comparison pass.
- `offlineProjectionAndFixtureOnly`: verify the rehearsal receipt and fixture boundaries. Obtain a distinct reviewer reference recording findings and why **scratch only** is authorized. Use `decision: "scratch-only"`, the exact output of `sha256sum` as `draftSha256`, the reference as `reviewRef`, and the five `checked` flags above set to `true` only after review. This is an operator attestation, not an authentication or runtime authorization mechanism.

```sh
# Only with the separate, completed review packet:
trial stage-reviewed "$PUBLIC" "$OUT" "$OUT/draft.json" "$OUT/review.json"
```

Keep the exact emitted bytes; no hand edits or reformatting. The stage regenerates from the current capture and rejects an altered draft, stale baseline, wrong digest, or incomplete review packet before writing. If review calls for substantive changes, stop and re-freeze under separate authority; do not promote or manually force this draft. For a routing-only compiler correction, revise the derivation or explicit mappings, regenerate, and review again. `trial example-overlay` remains a worked **synthetic** example only; there is no unchecked public `stage` command.

Both commands create a new bundle: `incumbent/` has the original active bootstrap and tree; `challenger/` has the proposed bootstrap, unchanged substantive originals and routing notes; `custody/` has byte-exact `.md.bak` copies outside **both** active roots. Never expose the bundle root or `custody/` as runtime context or an admitted source. No checkout, service, or runnable Pi environment is copied. Use only a valid completed `receipt.json`; it is published last. Keep reviewed stage receipts and hashes with the handoff. Check that legacy tool/skill registration remains retired in both arms and after recovery; do not read, import, migrate, restore, or delete private advisory state.

These two stages **cannot by themselves establish identical conditions**. The active root/index/route-catalog inputs intentionally differ; no provider, workload, tool grant, prompt assembly, or cache state is established by copying documents. In a separately authorized composition (T12/T13), use a new isolated Git checkout per arm with only that arm's active Markdown. Verify exact substantive-source bytes and membership in both; verify the expected active routing delta separately. If the review requires identical _active_ source membership/bytes, this staged migration does not satisfy it. Do not run or score an unmatched comparison as adoption evidence. Keep installed profiles, state/service namespaces, model permissions, egress, and resource controls isolated as approved. A fixture folder alone is not containment.

Rollback is a **new** plain-source fixture from the current candidate, not an in-place checkout revert:

```sh
trial rollback "$CANDIDATE_GIT_ROOT" "$STAGE_BUNDLE" "$OUT"
# If substantive path membership or bytes drifted, first independently review a current
# plain-routing checkout with complete, current indexes, then use:
trial rollback "$CANDIDATE_GIT_ROOT" "$STAGE_BUNDLE" "$OUT" "$CURRENT_INCUMBENT_GIT_ROOT" "$REVIEW_REF"
```

Unchanged substantive payload may use the exact verified custody bytes. Changed payload makes the backup stale, including an unlinked addition; a new reviewed incumbent must match the entire current payload and pass the structural checker. Candidate bootstrap or overlay drift, or an unexpected candidate index, requires manual transition review. Do not restore missing docs from backups or reset files across revisions. The command never activates the rollback fixture; runtime recovery (including legacy retirement) still needs independently authorized verification. If materialization is interrupted, keep existing roots untouched and discard only the failed disposable output under its own cleanup authority.

## Freeze before either measured run

Use `trial schema plan`. Fill the plan with the actual UTC freeze instant, an independent label/review reference, why this cohort and repetition count represent the workload, and the exact physical `provider/model`. `challengerPublic` and `challengerSynthetic` are the active source fingerprints from the respective composed stages. Pin SHA-256 digests of reviewed condition records in `commonConditions`, `primary`, `worker`, `cold`, and `warm`. Those records must identify all relevant runtime versions/prompt layers/settings, actual tool grants (including eligible phase/worker, and verified excluded cases separately), cache policy and verification, trace provenance, resource budget, and the **only** deliberate differences. Keep condition records, the task text and trusted events unchanged between arms. Keep gold, schedule annotations, review, and results away from the agents. If gold or workload has been exposed during tuning, independently select and freeze fresh held-out cases before relying on a comparison.

```sh
trial freeze "$PUBLIC" "$OUT/plan.json" > "$OUT/frozen.json"
```

Use the same read-only baseline for replay, not HEAD in place of observed working bytes. Preserve the freeze hash and published serial slot order. Each repetition pairs the same tasks in both arms; first-arm order alternates. Each pair runs on the actual primary path and on an actually eligible worker, separately cold and warm. Cold means the independently documented reset at the relevant process/session and cache layers, not just a new conversation tab. Warm means the same equivalent preconditioning for each arm, with warm-up work and any failed prep logged separately; do not reuse answer/gold state. Verify cache state, provider behavior, and environmental comparability; if any cannot be established, report `unverified` or `different`, not `matched`. Do not run this schedule until composition and the actual experimental workload and authority are approved.

## Observe and score, after separate authorization

- **Incumbent:** load the actual old bootstrap via the normal primary/worker prompt assembly. Follow its nested index routes and authorized plain reads. Trace the bootstrap and routing reads the model received; do not give it a precomputed answer set. **Challenger:** load its staged bootstrap through the same owning assembly, call actual `knowledge_base_read` search/lookup and inspect relationship evidence, then read applicable complete current originals (`source` and every continuation). Excerpts and retrieval counts are not closure. Do not silently count plain-source fallback as a graph attempt. Flat section search is a separate lexical diagnostic; its ranks explain decoys, never contribute to acceptance or act as a route manifest.
- Start the monotonic clock at equivalent task ingress before routing/bootstrap work. Finish at the first observed full required-read closure and correct trigger disposition in the runtime, not at first hit or the first tool reply. Include the provider round trips, tool calls, waits, pagination, and rechecks through that boundary. Record the elapsed to interruption for attempts without closure and label them as failed/aborted, not fast successes. Closure does not imply the user task was solved; review result usefulness against the cases too.
- At the **model-consumption** boundary capture the actual inserted UTF-8 ranges of the required originals, path/digest and timestamp. Bytes merely available in a tool response, truncated context, or a local file do not count. [`observe.ts`](observe.ts) can verify exact observed byte ranges for plain reads or verified T07 source pages. Capture every model input through closure (bootstrap, prompts, tool output, repeats, all participating invocations) with observed usage. Sum actual input including cache-read and cache-write tokens where the selected SDK/provider reports disjoint categories. Verify normalization independently; `modelReceipt` takes Pi-style disjoint counts, not a raw provider total. Don't use estimates, output tokens, cached discount, renderer bytes, or billed cost as input usage. Unobservable model consumption or clock boundary blocks the claim.
- Record trusted host trigger evidence and observed protocol activation separately. A link, graph assertion, quotation, tool response, or user-controlled field cannot synthesize the trusted event. Report missed and extra activations (including those beyond the expected protocol) and improper loading of gated originals. Observe positive control receipt, negative control with the same quoted text where possible, and unavailable or restricted routes; lack of an eligible worker is not a pass.
- `trial drift-fixture linked|unlinked "$OUT"` gives the exact post-mutation source snapshot. Compare with a fresh synthetic baseline and apply **only** the indicated payload delta in each authorized arm. Observe a valid prior decision/result, change a linked companion's qualification or add the unlinked after-hours rule, then probe the **prior evidence against the new snapshot before reconciliation**. The challenger must reject stale generation/pages; for plain source show the previous read/decision is no longer valid, not that the host falsely claims a graph generation. After normal re-resolution/refresh, require the complete changed original, the current expected decision, and the same intact/daytime control before and after. The unlinked fixture deliberately does not edit the old index; record discovery failures, don't repair an arm and retroactively count it as a pass. Ensure no stray activation, and keep all drift attempts and events (including failures) in the reviewed trace behind each scorecard row. Use the staged current-source rollback drill separately if the backup is stale.

Use `trial schema evidence` for the evidence packet and the freeze's `slots` for IDs and expected conditions. The `conditionsEvidence`, `ledgerEvidence` and per-attempt/per-drift `evidence` are references to independent host records: reconcile them against all starts, preconditions, raw usage, actual received context, closure endpoint, trusted events and drift decisions. Only the operator can establish these facts; schema-valid strings, range receipts and digest labels do not authenticate them. Keep real evidence out of Git. Record fixture/simulated evidence as such, not in a live adoption packet.

```sh
trial score "$PUBLIC" "$OUT/plan.json" "$OUT/evidence.json" > "$OUT/report.json"
```

Exit `0` means machine checks are eligible for **operator review**, not acceptance; `1` retains a blocked report; `2` indicates malformed/unbound input or a command failure. Report all attempts and per-arm median, nearest-rank p95 and max separately for **primary/cold, primary/warm, worker/cold, worker/warm** (all elapsed and observed input, and genuine full-closure measurements). Also examine per-case tails, order effects and failure causes, especially for a small sample. Required in each stratum: **strictly lower median consumed context AND strictly lower median elapsed** for the challenger, with no cost/latency offset, zero required-read misses or improper activations, passing linked/unlinked drift and controls, and reconciled comparable conditions. Operator judges whether the actual workload, tails, effort and retained utility justify adoption. Missing or inconclusive evidence means do not cut over; staged experiments beyond this leaf are needed for acceptance.

## Reproduce the offline checks

```sh
cd apps/knowledge-base
bun --no-env-file run typecheck
bun --no-env-file run test:unit tests/trial-draft.test.ts tests/trial-transition.test.ts tests/trial-measure.test.ts
```

The test suite uses disposable fixtures and manufactured traces to exercise staging, invalid mappings, custody and stale recovery, exact metering, and negative scoring. The public test also re-admits a disposable Git copy and exercises projection and the installed route engine with an in-memory reader: a protocol link resolves as explicit evidence, the ungated claim note can be read, and an ungated protocol source read is refused. No database, real triggers or runtime tool grants are exercised.
