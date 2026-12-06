# Choose a skill’s model lineup

A model profile is a **complete lineup for one registered skill**. It chooses which configured provider and model each eligible worker uses, without editing the shared agent definitions. It does not run extra workers, provision providers, bypass mandatory models, or change tools and permissions. Standalone and chained direct agents do not use skill profiles.

## Inspect and choose

Ask Penny to list model profiles for a skill, show its `example`, or preview a particular lineup. The `skill_model_profiles` tool handles those requests. A preview lists the skill’s phases, eligible roles, model sources, and known blocks. A phase may not be reached; availability may be unknown. Preview does not dispatch work, check live availability, or bind a run.

Each skill’s files live in `$PROJECT_ROOT/.pi/skills/<skill-name>/resources/profiles/`, even when the work targets another project. `example.profile` is a tracked, read-only template. It is never selected and does not qualify any provider. `default.profile` and named files are local and Git-ignored. Do not put keys, endpoints, or other secrets in any profile.

- Omit `model_profile`, or specify `model_profile: "default"`, to use that skill’s optional local `default.profile`. Only a genuinely absent default restores the ordinary phase and agent defaults. A broken default is an error.
- Use `model_profile: "alternate"` to select `alternate.profile` by exact name. It works independently of the default, and never reads or falls back to it. Names use lowercase letters, digits, hyphens, or underscores and start with a letter or digit.
- The existing `model` option still overrides all workers under its existing restrictions and reads no profile. Specify **either** `model` **or** `model_profile` at any one level.
- A chain or parallel step inherits the group selector only if it supplies neither field. Any explicit step selector replaces the group selector; `default` clears either inherited kind. The same name can select different files in different skills. An implicit internal child uses its own default or ordinary settings, not the parent’s profile. Existing legacy `model` propagation is unchanged.

## Create, compare, and roll back

Ask Penny to show the example and publish a completed local default with your choices. Each line has three columns: `agent provider model-id-or-alias`. Blank lines and `#` comments are allowed. Include every eligible role once, even a role only needed on some paths. Column three accepts an exact configured model ID or exact, case-sensitive model name alias (for example, `sol` or `terra`) within the explicit provider. Exact ID matches take precedence over name matches; missing or ambiguous matches refuse rather than choosing the first provider or a near match. Keep each value whitespace-free; aliases containing spaces are not supported in this format. Wildcards and URLs are not selectors. The same provider/model pair can appear on several rows.

For a one-role experiment, ask Penny to copy the entire default to a name such as `alternate` and change just one role. Review the proposed choices and supply any that are missing. Run that skill with `model_profile: "alternate"`; select `default` to leave the experiment. To return to the original agent and phase defaults, deliberately remove `default.profile` before the next eligible start or resume.

For manual publication, stage a full copy in the same profile directory under a non-selectable name such as `.lineup.tmp`. Validate the complete staged text for the intended target using the tool’s `validate` action. Check the target is the intended regular file (or a genuinely absent name), not a link. Replace it with one same-directory rename. Managed publication validates the candidate and target and performs this replacement for you. Readers see either the old complete file or the new complete file; arbitrary in-place edits do not have that guarantee.

## Refusals and evidence

- If the selected file is missing (named selection), unreadable, unsafe, stale, or invalid, none of its rows apply. Fix the indicated field or missing or obsolete row and publish the complete lineup. When an active run resumes, a currently invalid file refuses outstanding work; completed attempts and their receipts are not rewritten.
- A valid pair that is temporarily unavailable blocks only work that actually needs it. Restore its availability or explicitly publish a complete replacement lineup. An unused conditional role does not fail the lineup just because its provider is unavailable. A mandatory phase conflict also refuses affected work rather than substituting a model.
- Aliases resolve to concrete provider/model IDs at interval binding. The physical lineup stays fixed through uninterrupted work, retries, and fan-out, even if local aliases change. Publication and show retain the authored alias text. A fresh start or eligible resume reads the current file for remaining work; a new chain step is a fresh start. Publishing a fix does not automatically retry a run. Polling or replaying a completed result does not reselect.
- A requested profile, bound lineup, and observed session identity are different evidence. A confirmed wrong model is a failure, not permission to retry or switch. A missing trustworthy observation is **unverified**, not a match or a mismatch; gates that require verification still refuse it.
