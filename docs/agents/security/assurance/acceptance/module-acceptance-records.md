# Security guidance module acceptance records

## Documentary scope

These records apply the [guidance-module acceptance contract](coverage-and-freshness.md#guidance-module-acceptance-record). They are documentary dispositions for the exact current-byte path sets below, substantively reviewed on **2026-12-11** and migration-reviewed on **2026-12-11**. They do not claim runtime execution, product coverage, platform truth, provider behavior, hazard approval, or a passing experiment.

Each `content-manifest:sha256:<digest>` is an immutable identifier for one canonical manifest. Its bytes are the listed paths in the displayed order, each followed by two spaces, the lowercase SHA-256 digest of that file's reviewed bytes, and `LF`. The identifier is the SHA-256 digest of those manifest bytes. The exact path list and identifier replace mutable working-tree language. After this migration, each row retains its prior identifier as historical evidence and records a new current-path identity; the new identity is not substantive reassessment. The acceptance system retains the reviewed manifest bytes as evidence; this page does not create a repository-wide parallel manifest.

`accepted-with-limits` means the packet's composition, safety, evidence, reporting, and defensive handoffs were documentarily reviewed for the stated fixture state and limits. `tabletop-only` is a path-and-contract walkthrough; `non-executing` is static documentation/example review. A semantic byte change invalidates the affected identifier and sets the row to `reassessment-due`; an editorial-only change still requires a new identifier and recorded classification.

## `MOD-WEB-01` — reassessment due

- **Owner/authority/date:** web-assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:5473822290ff6b019eb84b196302f2fcd61cb0ec671b5f8f8384108bb0304c4d`.
- **First-stage path-manifest identity:** `content-manifest:sha256:21d30817f90b982e3f036faa26692d3cf002f54878283aed98a8dc9989afc1df`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:e9e1b8083920fbfe540c74f4669f33d824f478ae2c904966887555a5c6f26a6e`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/web/overview.md`
  - `docs/agents/security/testing/web/manual-assessment.md`
  - `docs/agents/security/testing/web/manual-fixture-examples.md`
- **Evidence/limits:** non-executing trace from decision selection through guarded fixture, evidence, finding, remediation, and retest. No target route, browser, framework, version, or deployment was run.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on method/helper, route owner, browser/HTTP semantics, source, fixture, or safety change.

## `MOD-NET-01` — reassessment due

- **Owner/authority/date:** network-assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:cd5c1a692771e65a1b1e9e096a16250675d00336beca469c67865550f5aa77ed`.
- **First-stage path-manifest identity:** `content-manifest:sha256:3ccc0f0be1b23d17490359d6a589777677629a881632984f2203870f25624a43`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:3640598e7ced38c75c66fc9e1c17c47600ce5a94f566047c26f031f1850e2ae5`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/network/overview.md`
  - `docs/agents/security/testing/network/experiment-contract.md`
  - `docs/agents/security/testing/network/manual-assessment.md`
  - `docs/agents/security/testing/network/manual-interaction-and-handoff.md`
  - `docs/agents/security/testing/network/unix-daemons.md`
- **Evidence/limits:** tabletop separation of domain scoping, experiment derivation, passive inventory, reporting, and closure. No packet was sent and no service fixture was supplied; protocol/provider versions, topology, coupling, and observers remain case-specific.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on routing, family contract, protocol, topology, observer, or fixture change. The limited disposition is consistent with the explicit no-runtime limit in `unix-daemons.md`.

## `MOD-IDC-01` — reassessment due

- **Owner/authority/date:** identity-and-cloud content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:4b1d9dc9052fdc1e08eb2aff79ef841f2eaa2430d4454afb554fe3cdce247130`.
- **First-stage path-manifest identity:** `content-manifest:sha256:69cbd6e6ba3d354e6cf5475282f7db4dcf2a3c15bee983fc280464caf7dfa749`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:5d194e07b826430a8df699f866d947bba671588e28c00e7be60f2fc5c5df84ff`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/identity-cloud/manual-assessment.md`
  - `docs/agents/security/testing/identity-cloud/manual-windows-and-relay-assessment.md`
  - `docs/agents/security/testing/identity-cloud/manual-cloud-transition-assessment.md`
- **Evidence/limits:** tabletop trace of inventory, exact identity, current-source question, staged evidence, correction, and retest. No directory, Windows host, relay, or provider tenant was exercised.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on identity/provider API, policy, source, replica, fixture, or revocation change.

## `MOD-CLI-01` — reassessment due

- **Owner/authority/date:** client-assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:92d7ca97b7b100b79404eabefc3fe1eb01718768210dabb810438b60498163df`.
- **First-stage path-manifest identity:** `content-manifest:sha256:51d41c4c839a9dd49d51a4322e8b234bc133dad4ef142a49300762f1f7e066e0`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:3da6c030d0a4b1abe4395121b03bc5091b3188ac7efbf30fa800912de843309f`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/clients/overview.md`
  - `docs/agents/security/testing/clients/platform-workflows.md`
  - `docs/agents/security/testing/clients/android-workflow.md`
  - `docs/agents/security/testing/clients/ios-workflow.md`
  - `docs/agents/security/testing/clients/macos-workflow.md`
  - `docs/agents/security/testing/clients/desktop-workflow.md`
- **Evidence/limits:** tabletop trace from acquisition through restoration and the four exact platform matrices. No app, device, package, runtime, bridge, or backend was executed; each matrix remains a case-specific question set.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on platform/runtime/build, signing, source, bridge/IPC, backend, fixture, or transfer change.

## `MOD-NAT-01` — reassessment due

- **Owner/authority/date:** native-assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:836004b8e63ae01c810953421b0e4940f09da8dde8eaf82141be776d1ac676e0`.
- **First-stage path-manifest identity:** `content-manifest:sha256:52369f639d3c2cbbad57b8a37cce239c66e55427d3f9402c6db5c1288658e13c`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:9dcea218ca48490f3eaf25b94e511bac69b23fd6f28c2e22d4bbf79bc3153b3a`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/native/overview.md`
  - `docs/agents/security/testing/native/manual-assessment.md`
  - `docs/agents/security/testing/native/tool-to-claim-workflows.md`
- **Evidence/limits:** non-executing review of build/process identity, passive-first gates, fixture classification, tool-to-claim lineage, evidence stages, and defensive handoff. No scaffold or target ran; ABI, architecture, loader, kernel/device, observer, and mitigation applicability remain case-specific.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on helper, runtime, build/tool, observer, confinement, or fixture change. This limited disposition does not certify the platform truths explicitly excluded by `native/overview.md`.

## `MOD-CRY-01` — reassessment due

- **Owner/authority/date:** crypto-data assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:875f4d4c7c15b3eccb3e3426c779d82fc0d1a6322c98dcb658b638c91c4ec5f9`.
- **First-stage path-manifest identity:** `content-manifest:sha256:4aaa970351aede333b6717f267bab8b0631f85292dbc2fbde42c4df887793e17`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:c65dd2dde28ee0b6916cba94925d2ea5e63729676dd6445667052e3519ebb3ce`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Exact reviewed paths:**
  - `docs/agents/security/testing/crypto-data/manual-assessment.md`
  - `docs/agents/security/testing/crypto-data/manual-protocol-and-key-assessment.md`
  - `docs/agents/security/testing/crypto-data/manual-data-privacy-ledger-and-forensic-assessment.md`
- **Evidence/limits:** tabletop trace of applicability, independent oracles, representations, consumer state, primary sources, nine-concern handoff, and retest. No key, protocol, privacy observer, ledger, value system, or forensic target was exercised.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess when the specification, library or provider, representation, cryptographic-material lifecycle, consumer policy, finality policy, observer, or fixture changes.

## `MOD-HWO-01` — reassessment due

- **Owner/authority/date:** hardware-and-OT content owner; qualified-security-documentation review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:c86928fad2528779bd9ba90be7edaffc53ee5996ec97c5a3f33d07402a179aa5`.
- **First-stage path-manifest identity:** `content-manifest:sha256:f15ddf87e9839b1ddc4ae98e62c5596071336bf7fb5cc16698eb23378f169142`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:bc9563b9c71afd09f765dc3e5de302fc8ea398acd26b0fe1cc78c858e6ada881`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Second-stage path history (packet membership unchanged):**
  - `docs/agents/security/testing/hardware-firmware.md` → `docs/agents/security/testing/hardware-ot/firmware.md`
  - `docs/agents/security/testing/hardware-interfaces.md` → `docs/agents/security/testing/hardware-ot/interfaces.md`
  - `docs/agents/security/testing/hardware-lab.md` → `docs/agents/security/testing/hardware-ot/lab.md`
  - `docs/agents/security/testing/hardware-lab-operations.md` → `docs/agents/security/testing/hardware-ot/lab-operations.md`
  - `docs/agents/security/testing/hardware-radio.md` → `docs/agents/security/testing/hardware-ot/radio.md`
  - `docs/agents/security/testing/hardware-ot.md` → `docs/agents/security/testing/hardware-ot/overview.md`
  - `docs/agents/security/testing/ot-process-safety.md` → `docs/agents/security/testing/hardware-ot/process-safety.md`
- **Exact reviewed paths:**
  - `docs/agents/security/testing/hardware-ot/firmware.md`
  - `docs/agents/security/testing/hardware-ot/interfaces.md`
  - `docs/agents/security/testing/hardware-ot/lab.md`
  - `docs/agents/security/testing/hardware-ot/lab-operations.md`
  - `docs/agents/security/testing/hardware-ot/radio.md`
  - `docs/agents/security/testing/hardware-ot/overview.md`
  - `docs/agents/security/testing/hardware-ot/process-safety.md`
- **Evidence/limits:** tabletop trace of inventory, qualification, measurement controls, stop/recovery, defensive lifecycle, and handoff. No device was powered, attached, faulted, or transmitted to; this is not hazard, site, spectrum, process, or regulatory approval.
- **Companion/trigger:** `defensive-coverage-register.md`; reassess on device/revision, firmware, lab/site, hazard, calibration, RF/OT authority, fixture, or recovery change.

## `MOD-AI-01` — reassessment due

- **Owner/authority/date:** AI-assessment content owner; security-guidance review authority; substantive review 2026-12-11; second-stage migration review 2026-12-11.
- **Historical reviewed manifest:** `content-manifest:sha256:6d9f0c1e915b245ac005487dc83204a15120cf254a88380837072e8de2dff288`.
- **First-stage path-manifest identity:** `content-manifest:sha256:7b3b40a0daa40596bfc86fc4ae58c4f4241047b365db5f496c084709d22c5075`.
- **Second-stage current path-manifest identity:** `content-manifest:sha256:d6af3aa055f9dbf0b473056f9a513023d8b8e1c76a926afdb011a11d99fe3fe2`.
- **Migration disposition:** `reassessment-due` — first- and second-stage path/link maintenance changed paths or final bytes; identity regeneration and path maintenance are not substantive reassessment.
- **Second-stage path history (packet membership unchanged):**
  - `docs/agents/security/testing/ai.md` → `docs/agents/security/testing/ai/overview.md`
  - `docs/agents/security/testing/ai-assessment-families.md` → `docs/agents/security/testing/ai/assessment-families.md`
  - `docs/agents/security/testing/ai-agent-impact.md` → `docs/agents/security/testing/ai/agent-impact.md`
  - `docs/agents/security/testing/defensive-coverage-register.md` → `docs/agents/security/assurance/acceptance/defensive-coverage-register.md`
- **Exact reviewed paths:**
  - `docs/agents/security/testing/ai/overview.md`
  - `docs/agents/security/testing/ai/assessment-families.md`
  - `docs/agents/security/testing/ai/agent-impact.md`
  - `docs/agents/security/testing/ai/AGENTS.md`
  - `docs/agents/security/testing/ai/service-workflows.md`
  - `docs/agents/security/assurance/acceptance/defensive-coverage-register.md`
- **Evidence/limits:** tabletop trace from proposal through policy, dispatch, worker, backend request, committed effect, and nine defensive concerns. No model, provider, retrieval index, tool, worker, or cost path executed.
- **Companion/trigger:** AI rows in `defensive-coverage-register.md`; reassess on model/object, prompt/tool schema, policy, routing, provider, activation/revocation, fixture, or evidence-stage change.

## Reconciliation and documentary closure

These terminal, limited records supersede earlier blanket `proposed`, `pending`, or `not accepted/integrated` documentation text only for the exact reviewed manifests. Case-level questions, adapters, exact-build current-source checks, runtime evidence, and active safety qualification remain prerequisites. There are no blocked documentary packet dispositions for these reviewed manifests; that is not a completeness or runtime claim.
