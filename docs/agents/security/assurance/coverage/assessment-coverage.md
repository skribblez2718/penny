# Assessment coverage map

Start at the component that makes the disputed security decision. Use this map
to find the relevant assessment guidance and evidence, not as a review program,
test authorization, or record of tests run. The families below match the
[defensive coverage register](defensive-coverage-register.md#major-decision-families)
in name and order; use the corresponding row to route correction and retest.

For an actual case, use the [assessment method](../../testing/method/method.md)
for scope and comparison design, the [verification methods](../security-verification-methods.md)
and [oracle guidance](../security-verification-oracles.md) to select observations,
and [evidence capture](../../testing/evidence/evidence-capture.md) to retain them.
Use the [coverage and freshness ledger](coverage-and-freshness.md) for results,
unresolved variants, and reassessment. Neither a map entry nor a ledger link
establishes that a decision was exercised or that coverage is complete.

## Web/API/service

- **Decision.** Which route and parser receive the operation? Do the authorizer
  and final consumer enforce the intended principal, object, and workflow state
  after translation or deferred processing?
- **Guidance.** [Web decision overview](../../testing/web/overview.md) routes by
  parser, transport, and consumer; [access and workflow authority](../../testing/web/access-control.md)
  covers object, field, and committed business-state decisions.
- **Evidence and limits.** Compare entitled and denied principals on known
  objects in a valid workflow. Correlate the selected backend and consumed
  representation with protected-data visibility or independent state read-back.
  An edge denial or response code does not account for alternate routes or queued effects.

## Network

- **Decision.** Which peer, listener, and handler accept the service operation?
  Does the declared network policy govern forwarding, and does the receiver
  enforce the operation under the resulting identity?
- **Guidance.** [Network overview](../../testing/network/overview.md) and
  [network decision and evidence contract](../../testing/network/experiment-contract.md).
- **Evidence and limits.** Compare allowed and denied edges with observations
  at source, enforcement point, and receiver. Use receiver-side identity and
  independent operation state to distinguish delivery from authority. Banners
  and handshakes do not settle either; note unobserved routes, address families,
  and backends.

## Identity/Windows/cloud

- **Decision.** Do issuance, mapping, delegation, and the accepting service
  preserve the intended subject, tenant, audience, and operation scope as policy changes?
- **Guidance.** [Identity and Windows decisions](../../testing/identity-cloud/overview.md)
  and [hybrid and workload transitions](../../testing/identity-cloud/cloud-transitions.md).
- **Evidence and limits.** Compare entitled and denied fixture identities and,
  where lifecycle matters, newly issued and pre-existing authority. Observe
  issuance, accepted identity, and authoritative state separately. A token or
  source-directory change does not prove resource access, replica convergence,
  or behavior on another provider or build.

## Clients

- **Decision.** At navigation, IPC, or a helper call, which sender, consent,
  and resolved object govern what the host or backend ultimately does?
- **Guidance.** [Client decisions overview](../../testing/clients/overview.md)
  and [caller and delegated authority](../../testing/clients/caller-authority.md).
- **Evidence and limits.** Compare known entitled and non-entitled callers with
  the same valid operation. Check the host's caller and object attribution
  against independent committed state, including delayed work. UI or IPC
  acceptance does not prove permission. Diagnostic, repackaged, or otherwise
  modified fixtures do not establish stock behavior.

## Native/Linux/host

- **Decision.** Which native operation consumes the actual representation and
  owns the object's lifetime? Which process, kernel, or device boundary determines
  the operation's effective authority?
- **Guidance.** [Native and host assessment](../../testing/native/overview.md)
  and [analysis fidelity](../../testing/native/analysis.md).
- **Evidence and limits.** Pair a valid case with a benign counterpart and bind
  the ingress trace to the loaded build, process, and independent state or policy
  observation. A crash is not proof of corruption, execution, or privilege.
  Account for harness changes and unobserved paths, architectures, and mitigations.

## Crypto/data/privacy/ledger

- **Decision.** What bytes and context does the verifier bind to key use? What can
  a named observer infer from released data, and what permission or value change
  does the authoritative consumer settle?
- **Guidance.** [Crypto and data decision guide](../../testing/crypto-data/overview.md),
  [privacy evidence](../../testing/crypto-data/privacy-evidence.md), and
  [value and payment boundaries](../../testing/crypto-data/ledgers-and-privacy.md).
- **Evidence and limits.** Use independently labeled valid and denied test-key
  records, synthetic same-context and unrelated observer records, or a reference
  accounting model checked against committed state, as the claim requires.
  Verification, observer linkage, and settlement are separate claims; preserve
  consumer, vantage, and lifecycle gaps.

## Hardware/firmware/radio/OT

- **Decision.** Which component admits the boot or update artifact, grants
  interface access, or translates a received command into a process decision?
  What physical or safety coupling bounds that decision?
- **Guidance.** [Hardware and OT overview](../../testing/hardware-ot/overview.md)
  and the [hardware evidence contract](../../testing/hardware-ot/lab.md#evidence-contract).
- **Evidence and limits.** Compare known-good and rejected or non-actuating
  records against independent device or state observations. Bind observations to
  the revision, instrument, and operating envelope. Acknowledgement is not physical
  effect, and simulator or uncoupled fixture evidence does not qualify a live process.

## AI/agents/RAG

- **Decision.** What enters model context as data, who authorizes the resolved
  action, and what reaches the final worker, data recipient, or interpreter?
- **Guidance.** Use the [AI assessment coverage map](assessment-coverage-ai.md)
  for the decision families and their defensive companions.
- **Evidence and limits.** Compare a matched benign fixture case with a known
  denied action or data path. Keep model-visible input, host policy, dispatch,
  effective identity, and independently observed effects distinct. Output or
  refusal alone cannot speak for other consumers, models, or routes.
