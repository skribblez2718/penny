# TypeScript Coding Standards — Contracts and authoritative gates

## Scope and authority

This standard applies to every Penny-owned `.ts`, `.tsx`, and `.d.ts` file under the roots
configured by `typescript:inventory` in the root `package.json`: runtime source, tests, fixtures,
helpers, smoke tests, configuration source, and declarations.

The inventory is discovered from the live filesystem, including non-ignored untracked files; it is
not a frozen allowlist or count assertion. Every owned file must have type-aware ESLint and
strict-program coverage; every test or smoke file must be reachable from a package `test:all`.
A new file must be discovered automatically and acquire the same coverage.

## Local verification

Apply [change-aware verification](conventions.md#change-aware-verification) before
selecting commands. For a localized TypeScript change, from the repository root run
`node_modules/.bin/prettier --check` and
`node_modules/.bin/eslint --max-warnings=0 --report-unused-disable-directives`,
each with explicit changed paths it supports. Never omit the paths. Run the owning
strict project typecheck and focused tests through the package's configured runner.

Confirm both scripts exist in the owning manifest. Bun can resolve a missing script
at the workspace root, where `typecheck` and `test:unit` run workspace-wide checks.
From the repository root, specify the package directory on each command. For
example, for a change affecting the enhance input hook and transcript:

```sh
bun run --cwd .pi/extensions/enhance typecheck
bun run --cwd .pi/extensions/enhance test:unit tests/unit/extension.test.ts tests/unit/transcript.test.ts
```

Use the affected package and its own test paths. Verify the runner reports the
requested files and tests. A package's `test:all` already includes typechecking
and may include other suites.

For `.pi/lib`, which has no
package manifest, use root `bun run typecheck:lib` and
`bun run test:lib <test-file>`. Expand to affected consumer projects and suites
when a shared contract changes.
Rebuild [affected orchestration outputs](#generated-orchestration-builds).
For file discovery, project membership or test mapping changes, check
`bun run typescript:inventory` and verify affected runner enrollment. For changes
to guarded seams such as SDK imports, registrations, suppressions or package
contracts, run `bun run typescript:architecture`, which includes inventory findings.
Changes to the detectors, their fixtures or their behavior require
`bun run typescript:guard-tests` even when focused tests pass. Otherwise reserve
detector self-tests for full qualification.

## Authoritative root commands

These are repository-wide commands. Select them by impact for local work.

| Command                           | Contract                                                                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run typescript:inventory`    | Discovers the configured owned roots; verifies effective type-aware ESLint, strict-program membership, declaration checking, syntax, and runner mapping.                                                 |
| `bun run typescript:architecture` | Applies the full AST, suppression, SDK, registration, package, and extension-runtime policy to that inventory.                                                                                           |
| `bun run typescript:guard-tests`  | Runs generated positive and negative tests for every guard detector and verifies temporary-fixture cleanup.                                                                                              |
| `bun run lint`                    | Runs inventory, architecture, then the sequential type-aware ESLint runner with zero warnings.                                                                                                           |
| `bun run typecheck`               | Runs inventory, architecture, then every extension, library, application, orchestration test, and orchestration smoke project.                                                                           |
| `bun run test:typescript`         | Builds orchestration first so its declarations resolve in a clean checkout, then runs the TypeScript guards, library and Node-updater tests, and Vitest configs reachable from `test:all`.               |
| `bun run format:check`            | Checks TypeScript, JavaScript, and JSON formatting without writing.                                                                                                                                      |
| `bun run format:check:markdown`   | Advisory in CI. For local Markdown edits use [documentation checks](../documentation/agents-md-standard.md#finish-an-indexed-documentation-change) and targeted Prettier.                                |
| `make verify-publication`         | Runs frozen Bun/uv installs; format, lint, strict checks, guards, mapped TypeScript and root tests, builds, Make checks, and staged secret scan—without staging, remote access, or live-model execution. |

CI may compose the equivalent Penny-owned primitives through `ci:typescript:static`,
`test:typescript:root`, and `ci:typescript:test-shard` to avoid repeating inventory, architecture,
setup, or support-test work across jobs. Full CI and publication checks remain required
at their respective boundaries. Local results do not qualify either gate.

`bun run lint` does not launch one repository-wide type-aware ESLint process. After the two guards,
`scripts/system/checks/typescript-lint.mjs` assigns each live TypeScript file to exactly one configured
tsconfig partition and runs those partitions **sequentially** with `--max-warnings=0` and
`--report-unused-disable-directives`; JavaScript is linted in a final partition. Missing projects,
unmatched files, multiply matched files, and empty configured partitions fail before delivery. Use
`bun run lint:fix` only when a requested code change authorizes edits; it runs the same sequential
runner with `--fix`, then reruns inventory and architecture.

The guard itself keeps type-aware suppression audits out of its architecture-checker process.
Each file containing an ESLint suppression is checked by a fresh, sequential
`scripts/system/checks/typescript-eslint-worker.mjs` child using the same effective configuration.
Parser caches are released when that child exits; the parent retains live inventory and architecture
coverage. Missing, malformed, fatal, timed-out, or signaled worker results fail the guard. Each audit
has a two-minute timeout, a 16 MiB source envelope, and a 1 MiB diagnostic envelope; exceeding an
envelope fails explicitly rather than truncating or skipping the check.

`bun run pi:update` builds orchestration declarations for each baseline and candidate graph before
running architecture, the compiler-only `typecheck:all`, runtime compatibility tests, and extension
loading. Architecture includes the inventory findings, so this sequence preserves coverage without
repeating the full guard through root `typecheck`. Normal root commands retain their documented
interfaces.

Normal root commands pass no migration baseline. Do not create, check in, or rely on a TypeScript debt
baseline: any current finding fails the applicable command, and a baseline-aware migration pass is not
full compliance.

## Generated orchestration builds

The agent that changes an orchestration build input owns the rebuild. After the final change,
run `bun run build:orchestration` from the root of the checkout being handed off. Record the
result; a passing typecheck, source-only test, or build in another checkout does not establish
that this checkout's `dist` is current. A failed or skipped rebuild is a blocker, not a routine
step to leave to the operator.

This applies to orchestration source and build scripts, bundled helpers, and any manifests,
lockfiles, or other files recorded in build provenance. Use an isolated checkout if live Pi or
workers are using the original. Do not replace their compiled files mid-session. When applying
the change to the destination checkout, wait until its consumers have stopped and rebuild there
before reporting it ready. The operator can then start a fresh process with plain `pi`; `/reload`
does not replace a generation already loaded in memory.

## Canonical type-aware ESLint matrix

Every owned file resolves every rule below to `error`:

| Rule                                           |
| ---------------------------------------------- |
| `@typescript-eslint/no-explicit-any`           |
| `@typescript-eslint/no-non-null-assertion`     |
| `@typescript-eslint/no-unsafe-assignment`      |
| `@typescript-eslint/no-unsafe-argument`        |
| `@typescript-eslint/no-unsafe-call`            |
| `@typescript-eslint/no-unsafe-member-access`   |
| `@typescript-eslint/no-unsafe-return`          |
| `@typescript-eslint/no-unsafe-enum-comparison` |
| `@typescript-eslint/no-unsafe-unary-minus`     |
| `@typescript-eslint/no-unsafe-type-assertion`  |

The architecture guard independently rejects explicit `any`, postfix non-null expressions,
definite-assignment assertions, unsafe single/double assertions, broad ESLint disables,
contract-rule suppressions outside the exact test-host registry, unused disables, `@ts-nocheck`, and
`@ts-ignore`. A used `@ts-expect-error` is allowed only in test/smoke/fixture source with a
same-line description identifying a negative compile/type contract, or for an upstream typing defect
whose same-line description includes `removal condition:`. Missing/short descriptions, other purposes,
and unused directives fail.

## Strict project vector

Every owned file must be an actual member of an invoked no-emit project whose effective compiler
options make all of these `true`:

- `strict`
- `noImplicitAny`
- `strictNullChecks`
- `strictFunctionTypes`
- `strictBindCallApply`
- `strictPropertyInitialization`
- `useUnknownInCatchVariables`
- `noImplicitThis`
- `alwaysStrict`
- `noEmit`

A child config or CLI flag may not downgrade the vector. Owned declarations must be checked in a
qualifying project without hiding their diagnostics behind `skipLibCheck`. Production build configs
may emit only when a separate invoked strict/no-emit project covers the same owned source.

## Contracts and boundaries

- Give durable state, public/cross-module results, and mutually exclusive variants named types or
  schema-derived discriminated unions.
- Treat JSON, HTTP, filesystem, database, environment, process, dynamic-import, and host/plugin data
  as `unknown` at entry. Validate once with a TypeBox schema, parser, or type guard, then pass a precise
  domain type inward.
- Explicit `any`, postfix `!`, and definite-assignment `!:` are prohibited in all owned source,
  including tests and fixtures.
- Avoid `as` assertions. Assertions that narrow or escape the source type and `as unknown as` bridges
  fail unless they are one of the exact central test-host seams below.
- Test doubles use `Pick`, small local interfaces, typed factories, `Parameters`, `ReturnType`,
  `satisfies`, or fail-fast narrowing. Malformed fixtures stay `unknown` until the real parser handles
  them. Never use optional chaining or defaults to turn an absent expected value into a false-green
  test.

## Shared Pi test fixtures

Use `createTestExtensionApi` and `createTestToolInfos` from
`.pi/lib/tests/pi-test-host.ts` for Vitest extension fixtures. The host obtains API shape and tool
metadata from the installed SDK through `vi.importActual`, so consuming tests can mock their own SDK
boundaries without breaking fixture initialization. Only modeled behavior is usable; unmodeled SDK
capabilities throw, including when accessed through property descriptors. Add a deliberate test
behavior rather than delegating to the disposed template session.

Template initialization uses disposable directories, in-memory settings and stores, disabled model
network access, and a faux model without prompting or executing tools. It disposes the session and
removes its directory before returning fixtures. Keep SDK initialization out of
`.pi/lib/tests/test-narrowers.ts`: those plain narrowing helpers are also used by real subprocesses
without Vitest. Do not copy complete SDK interfaces or tool metadata into individual tests.

`bun run test:pi-harness` exercises these fixtures and the registration adapter. It is part of
`test:pi-compat`, so the updater runs the harness against both baseline and candidate SDKs.

## Exact partial-host test seams

The centrally registered partial-host sites are listed below. This is a closed registry, not a
pattern authors may copy:

| Path                                                   | Exact asserted expression     | Guard rule         |
| ------------------------------------------------------ | ----------------------------- | ------------------ |
| `.pi/extensions/powerpoint/tests/helpers/contracts.ts` | `guardedHost as ExtensionAPI` | `UNSAFE_ASSERTION` |
| `.pi/extensions/questionnaire/tests/helpers.ts`        | `guardedHost as ExtensionAPI` | `UNSAFE_ASSERTION` |
| `.pi/extensions/questionnaire/tests/helpers.ts`        | `guardedTui as TUI`           | `UNSAFE_ASSERTION` |
| `.pi/extensions/questionnaire/tests/helpers.ts`        | `guardedTheme as Theme`       | `UNSAFE_ASSERTION` |

Each record binds one path, exact AST site, guard rule, immediately preceding
`eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion`, rationale, removal condition,
and exact focused-test name. Matching local documentation and the focused test must exist. A moved,
renamed, duplicated, undocumented, or newly added site fails. New partial-host assertions are
prohibited unless the central policy and focused contract evidence are deliberately changed together.

## Pi extension and package contract

- Import host APIs only from the supported packages: `@earendil-works/pi-agent-core`,
  `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, and `@earendil-works/pi-tui`.
- Import TypeBox from `typebox`, never `@sinclair/typebox`; derive reusable static types with
  `Static<typeof Schema>`.
- Pass the exact schema to `registerTool` from `.pi/lib/pi-tool-registration.ts`. It is the sole raw
  `pi.registerTool` compatibility seam and preserves schema-derived callback parameters.
- In an extension manifest, every used Pi package and `typebox` belongs in `peerDependencies` with the
  exact range `"*"`, not in extension `dependencies` or `devDependencies`. The root pins every used Pi
  SDK package, `typebox`, and TypeScript to exact versions for workspace typechecking.
- Every extension has its own manifest, workspace registration, strict/no-emit `tsconfig.json`,
  `typecheck` script, and `test:all` that runs typecheck before its test commands. `package-lock.json`
  is prohibited; use Bun and `bun.lock`.
- Extension runtime code uses the shared logger instead of `console.log`, `console.warn`, or
  `console.error`, and reads `process.env` only inside the factory or a runtime callback.

## Test execution and the live-model gate

Test coverage is configuration-derived, not inferred from filenames alone. Inventory fails any test
or smoke file not matched by a real Vitest configuration reachable from its package `test:all`.
`bun run test:typescript` then discovers those reachable configurations and runs each distinct config
through one package script.

Live-model configs are permanently routed only through explicit aggregate scripts.
`apps/orchestration/vitest.child-workflow-model-smoke.config.ts` runs through
`test:child-workflow-model-smoke:aggregate` and skips unless
`PENNY_CHILD_WORKFLOW_MODEL_SMOKE=1`. The variable authorizes only its declared, bounded cohort; offline/default TypeScript gates do not run it. Browser-backed suites
and live YouTube transcript checks are also explicitly external: set
`PENNY_BROWSER_TESTS=1` or `PENNY_YOUTUBE_NETWORK_TESTS=1` only when their
Chromium/network dependencies are deliberately authorized.

Use `node scripts/system/checks/typescript-tests.mjs --check` to inspect enrollment without
launching the full aggregate. CI may run a deterministic one-based partition with
`node scripts/system/checks/typescript-tests.mjs --shard=N/M`. Sharding changes only where a
configuration executes: every shard performs complete repository discovery, preserves permanent
live-model gate mappings, and derives membership from the same sorted full enrollment. Configurations
within a shard run sequentially.

## Delivery checklist

For implementation in the owned scope above. Review/diagnosis assesses available
evidence and gaps; planning specifies required evidence under
[Coding Conventions task modes](conventions.md#task-modes). Do not claim unrun gates passed.

- [ ] [Local verification](#local-verification) covers changed files, affected strict projects and consumers.
- [ ] Formatting and zero-warning lint pass. Tests prove the changed behavior and affected integrations.
- [ ] Applicable inventory and architecture checks pass. Report any skipped external or live-model checks.
- [ ] Package, schema, boundary, assertion, and exact test-host policies remain satisfied.
- [ ] Run `make verify-publication` when the requested scope requires the aggregate local publication gate.
