# Executable selection and privileged consumption

Use the [shared method](../method/method.md) before designing any experiment. Its authorization, HYP and PoC requirements apply to the comparisons below; this page grants no testing authority.

The important chain is writer, selected content, consumer, trigger, execution context and bounded effect. A writable path, signed host, installed package or started service cannot substitute for evidence at the other links.

## Decision contract

The property is that loaders, installers, script hosts, brokers, update clients and scheduled consumers select only content and operations authorized for their effective identity. The null rejects lower-trust content or confines it to intended authority; the violation consumes it across the declared boundary and produces a harmless attributable effect.

## Comparison and oracle

- Record effective service/task/broker rights, exact executable/configuration bytes, import/search order, trigger, package admission, runtime architecture and actual process/thread identity. Compare a trusted benign fixture with a lower-trust non-executing marker first.
- Establish write, selection, load, entry-point/callback invocation, benign effect and resulting authority separately. A library can load without the relevant export running; a plugin can wait for an editor event. Record import evaluation and generated inputs for project/script hosts rather than trusting the visible entry file.
- For installers and updates, separate install authority, action impersonation, source authentication, metadata integrity, target approval, downloaded artifact verification, verified-to-consumed identity and rollback. Encryption, a digest or a signed parent is not proof of authorized content.
- For brokers/remoting, compare entitled and denied callers at each verb and endpoint. Peer image/signature checks do not establish operation entitlement. Endpoint access, argument safety, process creation and output retrieval have separate oracles.
- For script restrictions, compare the actual host/session and effective policy with an explicitly allowed and denied benign operation. Distinguish execution policy, language restrictions, inspection and event generation rather than calling them one boundary.

## Confounders and limits

A legitimate plugin grant may explain execution. Wrong trigger, stale environment, fallback imports, failed child launches and wrapper exit-code translation can mislead. Correlate consumer file operations, module loads, child identity and fixture effect independently.

Use disposable hosts for loader substitutions, autostart, installer repair or policy changes. No production persistence, service replacement, credential collection or security disabling. Restore exact files/settings and remove fixtures only after queued tasks, loaded-module locks and rollback work are settled. Same-user execution is not elevation; high integrity is not unrestricted system capability.

See [object identity](object-identity.md), [token context](token-context.md) and [observation](observation.md). Fix owners: [untrusted execution](../../coding/untrusted-execution.md), [supply chain](../../coding/supply-chain.md), [configuration](../../coding/configuration.md).
