# WSA scanner resources

Reusable inputs for a future WSA scanner phase. This directory does **not** register WSA or provide a working scanner adapter.

**Reproducing a preserved local test?** Start with the [JSA → WSA scanner recipe relocation guide](scanner-recipe-relocation.md). It gives the current paths for both ignored bundles without changing their archived recipes or checksums.

## One local rule collection

All selected Semgrep rules belong under **`semgrep-rules/`**, relative to this directory. That entire subtree is Git-ignored, including locally authored rules, provenance, license notices and quarantined candidates. There is no separate public rule pack.

The collection is provisioned locally and is **not included in a fresh clone**. A future adapter must report a missing collection rather than silently fetch registry rules or search other skills. Its private `inventory.json`, `selection.json`, `summary.json` and README describe the actual contents and review limits. They are inventories, not executable scanner configurations.

Git-ignore prevents ordinary Git inclusion, not forced staging, packaging, copying or publication. Do not redistribute the subtree. The [Semgrep Rules License v1.0](https://semgrep.dev/legal/rules-license) limits use to internal business purposes and prohibits distribution or making rules available to others as a service. Other providers have their own terms. Private storage does not establish permission for a particular assessment or service use; unresolved licenses remain quarantined.

Preserve distinct rule bodies even when IDs collide. Deduplicate storage only for byte-identical source files while retaining every source association and notice. Mark local modifications prominently, preserve verbatim originals separately and record source versus effective hashes. Qualified execution must select explicit candidate files, not recursively scan the collection root: it also contains inventories, notices, archival originals, tests and quarantine.

## Supporting data

[inventory.json](inventory.json) describes the distributable supporting files:

- `fingerprints/technologies.json`: the unchanged 3,911-entry database attributed to `wapalyzer-core` v6.11.0.
- [fingerprints/LICENSE.wapalyzer-core](fingerprints/LICENSE.wapalyzer-core): its MIT notice.

Local provenance and copy integrity were checked; equivalence to an independently fetched upstream release and fingerprint accuracy were not established.

## Integration still required

No rules have been activated as a WSA baseline. Four local upstream derivatives have no rule-level file-path exclusions, including the former `*bundle.js` exclusions. The Artifactory-token derivative repairs its accidental newline requirement, removes a neighboring SHA-label veto and narrows its PEM exclusion to a complete matching envelope. That exclusion remains a shape heuristic, not PEM validation. Original Penny candidate rules cover bounded JS/TS literals and static values, raw API-name text, JSON fields, HTML attributes, one-level serialized JSON and string-literal template interpolation. The last is explicitly lexical evidence, not general constant folding. The upstream generic detector retains its content filters; companions supplement it rather than falsely claiming it was repaired.

Offline Semgrep OSS 1.168.0 tests verify exact raw locations, repeated occurrences, negative controls, input inclusion and producer overlap. A retained combined regression uses nine explicit configuration files / ten producer IDs and covers all 718 frozen positive obligations across 616 variants. Its 126 context-ambiguous occurrences remain outside the positive/negative denominators. This is complete coverage of that synthetic oracle, not whole-catalog, real-corpus or production qualification. Per-rule gaps, encoded/folded placeholder uncertainty and other unsupported representations remain explicit. Candidate findings never authorize credential use.

Directory discovery skipped tested `.min.js` inputs despite `--no-git-ignore`; explicit file arguments scanned them. Future adapters must reconcile actual scanned paths against the corpus manifest instead of assuming removal of rule-level exclusions solves engine defaults. The combined regression respects native language applicability instead of forcing unknown extensions into syntax parsers, and treats parser failures separately from detection misses. Qualify detection quality, other rules, engine features, exact identities and real-corpus behavior before activation. Server, template and configuration rules require matching captured representations and context.

Do not import target-specific learned material or suppression policies, execute target-controlled configuration, fetch implicit registry packs, or validate credentials in this collection step. Learned-release custody and single-root consumption need later design reconciliation; no runtime data was migrated. Original files normally feed scanners, and scanner observations grant no substantive code-review credit.
