# Safe Image Generation

Penny's image-generation foundation separates creative planning from privileged host effects. A model can help frame an image, write prompts, review candidates, and recommend revisions. It cannot choose a network endpoint, load an arbitrary graph, select an unapproved model asset, write to an arbitrary path, or submit work directly.

## What the host decides

A deployment privately provides approved profiles through an operator-owned runtime manifest named by `PENNY_IMAGEGEN_RUNTIME_MANIFEST_FILE`. A profile fixes the source graph, safe node inputs, endpoint, dimensions, required backend inventory, limits, and any allowed fallback. The manifest also binds storage ceilings and optional export destinations. Penny contains no built-in production profile or service address, and a missing or unsafe manifest fails closed.

Before a run starts, Penny resolves the selected profile and optional export destination and checks dimensions, conservative storage bounds, and the complete export size. Export admission counts every candidate PNG plus a selected-image copy and a manifest (`count + 2` files), against both destination and host-operation limits. These pure checks happen before consuming one-shot canary authority. If reservation or persistence fails afterward, only the exact same run/request/profile can retry that consumed authority.

Penny durably reserves capacity, then runs a registered asynchronous readiness check before Annie or Synthia is invoked. Readiness requires the approved inventory digest and the exact model choices at each registered graph class/input—not a model name found in a description or unrelated input. An approved fallback has its own inventory pin and absence conditions; generation cannot silently switch away from the prepared graph. If a registry is missing, the profile or inventory has changed, readiness fails, or storage is unavailable, the run does not continue.

## How one candidate is produced

Penny creates a submitted graph from the approved graph by changing only registered fields: prompts, seed, dimensions, batch size, and filename prefix. The graph is stored before submission, so the exact request is auditable.

The host adapter then:

1. checks the registered local service and its exact inventory;
2. submits one graph for one candidate;
3. records the remote job ID;
4. polls only that job;
5. accepts exactly one image from the expected output node; and
6. validates and rewrites the PNG into Penny's canonical format before storage.

The HTTP client is deliberately narrow. It talks only to a literal loopback address, uses fixed routes, follows no redirects, sends no credentials, uses no proxy, and enforces byte and inactivity limits.

Those limits have separate meanings. Waiting for backend ownership ends at the queue-inactivity limit. Once work owns the backend fence, observed adapter activity can renew the operation-inactivity lease, so productive generation has no total elapsed cutoff. Socket connect/read inactivity catches a stalled transport; lease heartbeats preserve ownership but do not prove work; and cancellation uses its own bounded cleanup grace.

## Why retries are conservative

A retry is safe only with direct proof that no submission occurred or a supported, schema-validated explicit prompt rejection. HTTP 400 or 422 alone is not proof. The recognized service rejection is a closed JSON `prompt_outputs_failed_validation` envelope on HTTP 400 with structured node errors; malformed or unsupported variants remain uncertain.

A lost connection, ambiguous rejection, or server error may follow acceptance. Penny records `remote_unknown`, `unknown_acceptance`, a quarantined backend lease, and no retry rather than risking a duplicate submission. Quarantine needs explicit operator reconciliation; it does not expire automatically. After a restart, a recorded remote job ID is polled directly. Penny does not send the graph again.

Cancellation also reports evidence, not just intent. A settled quarantined candidate stays `remote_unknown` and may continue remotely. Proven settled non-continuing work can be recorded as `cancelled`, retaining its exact receipts and any downloaded evidence. An unsettled pending operation remains explicitly unsettled and may continue.

## Candidates, revisions, and review

Each candidate has a stable slot number and a seed derived from the run's base seed. A semantic revision keeps the slot and seed but advances the revision number. The slot ledger permits only defined state transitions and distinguishes ordinary failure, terminal remote failure, and an unknown remote outcome.

Review operates on one complete current set. Vera checks visual validity and hard requirements while Carren checks quality and ranks every current candidate. Both reviewers must use a model that Pi positively identifies as accepting image input before any prompt is sent. Both reports must refer to the same review epoch before a candidate can be accepted or revised. Reports retain stable per-reviewer version lineage, and each finding must be linked exactly once to its owning current slot/revision. Old, orphan, or cross-linked findings cannot approve a newer image. Accepted sibling images remain unchanged when another slot is revised.

If either reviewer reports a blocking issue, Synthia adjusts the prompt under actual operator repair policy, without an invented finite allowance. A Vera hard failure takes deterministic `validation_gap` precedence; a Carren-only failure becomes `product_gap`. Penny regenerates only failed slots and retains their per-slot seeds. When all current candidates pass both reviews, the host selects Carren's highest-ranked candidate from the dual-approved intersection; models do not perform the final selection or export.

## Storage boundaries

For guarded runs, one state-root-global storage ceiling applies across projects. Storage is reserved before work begins and covered bytes are charged before writing to the content-addressed artifact store. Unique object bytes are charged once within an explicitly owned physical partition, including worker/correction output, owner receipts, the run's binding marker, and the release receipt itself. Identical bytes stored in different projects debit separately. Shared-object accounting retains the original debit owner's identity; missing correspondence blocks admission rather than freeing capacity. A failed write can retain its charge; an exact retry does not charge twice. The initial metadata allowance is not a promise that arbitrary later output will fit.

Explicit reference/revision-cache precharges also cover bounded encoding overhead (`2*N + 1024` for the respective cached payload). This is not a whole-disk quota: database/manifest/WAL files, sessions, other caches, filesystem allocation overhead, and exported copies are excluded. Ordinary writes leave room for release evidence. A release receipt is a historical snapshot; later host evidence still checks the original run ceiling and current partition capacity.

With an intact protected manifest, a marked artifact run remains readable after reopening but cannot be written until its exact guard is rebound. Legacy terminal status and recovery remain readable without adopting write authority. Unknown legacy footprint—including zero-counter reservations—or relocated artifact/storage partitions blocks new admission pending explicit reconciliation; no automatic migration or administrative reconciliation implementation is supplied. Preserve the original accounting, manifests, objects, and receipts together.

This protection does not cover arbitrary privileged corruption: if someone deliberately removes the protected guard marker, a generic store cannot infer that lost obligation before imagegen attaches. Imagegen rebinding detects retained missing-marker state and refuses.

The host may optionally configure an exact-result cache. Readiness, generation, and export cache exact fetched bytes before recording that milestone when caching is required. Cache absence is supported, but custom host composition must match adapter and owner requirements; mismatch and actual cache errors fail closed. Cached export receipts never substitute for checking the published files.

## Export and retention

Export is optional and separate. The host registers an asynchronous export adapter, destination root, and limits; the request names only that destination and a safe directory name. The host stages and verifies the entire exact-byte set and stable receipt in a private backing directory, then exclusively creates the final name as a **relative directory symlink** to that complete set. It never replaces an existing entry, even an empty directory or dangling link. Consumers requiring a physical final directory are incompatible.

Restart adoption requires the exact operation/request-bound intent, receipt, and every file—not merely a matching link or identical images. Before returning success, the registry rechecks directory identities and the final link. This proves a bounded observation, not that another writer cannot change the name afterward. A missing or changed already-fetched publication is not silently rebuilt. Retain the final link, backing directory, intent, and receipt together; the link alone is not a complete backup. Requested payload limits apply separately from bounded private recovery metadata. Ambiguous staging evidence is not automatically deleted, and source tests do not qualify a deployment's export filesystem.

## Availability and consequences

The TypeScript playbook is production-registered for exact-name invocation but remains hidden from native model discovery. A durable activation authority controls whether starts are disabled, limited to one digest-bound canary, or enabled. Registration alone grants no backend authority: missing private configuration, disabled authority, canary reuse by another run, request/profile drift, and conflicting replay all fail closed. An activation mode is not proof of deployment qualification.

A deployment must provide a private approved profile, storage capacity, an admitting `canary` or `enabled` activation policy, and—when requested—an export destination. The host loader constructs only the three fixed registration-bound adapters after verifying manifest custody and exact profile approvals. Missing dependencies fail closed. Penny does not ship a production endpoint, port, model asset, source graph, or export directory.

Image generation can consume substantial local compute, storage, and time. A remotely ambiguous job quarantines the shared backend rather than risking a duplicate. Provider-free tests exercise orchestration and evidence contracts. They do not establish that a live backend or multimodal reviewer is installed, that backend versions produce identical pixels, that delivery works on a particular mount, or that the result is aesthetically good. Provider-free correction tests exercise malformed reports from either critic, preserving the accepted sibling and exact critic schema. They do not prove live-model correction reliability.

A successful result exposes one exact selected PNG, with a ledger, both current review reports, a selection receipt, a provenance manifest, a product envelope, storage evidence, and an export receipt when requested. Other candidates remain exact ledger/manifest operands, not competing terminal products.

## Failure evidence

Failures retain available evidence and do not claim completion. When host work has settled, `operation_diagnostic` carries the safe stage/reason, outcome, retryability, remote/lease dispositions, and exact platform-result, owner-receipt, and optional operation-result refs. For example, `backend_inventory_drift` means an approved inventory or model-port check failed; `readiness_connection_failed` and `readiness_timeout` distinguish retryable connection/inactivity failures from nonretryable format or inventory refusals. These codes omit endpoints, prompts, response bodies, private paths, and raw exception text. Owner crashes, cancellation, and persistence errors are not relabeled as backend outages. An export failure after publication may leave a complete committed set with uncertain settlement; inspect exact publication evidence rather than assuming nothing was written.
