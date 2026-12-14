# Supply-Chain Security

## Applies when

Changing registries, install/build scripts, CI credentials, artifacts, provenance, SBOMs, publication, release workflows, or how a recipient accepts and activates updates.

## Security properties

- Build inputs, credentials, execution, artifacts, and release publication have traceable authority and integrity.
- Compromise can be scoped through artifact identity and recovered through revocation and known-good rebuilds.

## Requirements

- Constrain registry sources, build scripts, CI identities, artifact permissions, and publication authority to the least capability needed.
- Preserve lockfile/integrity data, artifact identifiers, and provenance/SBOM evidence where proportionate to the release risk.
- Separate build and release credentials; protect them from logs and untrusted jobs; define revocation and rebuild paths.

## Verify the recipient's acceptance decision

Publication is not installation. For automatic updates, have the accepting client verify that metadata comes from a key or delegated role trusted for this product and authorizes these exact bytes for this channel and target. Enforce freshness and rollback policy independently of the download location. A valid signature for another component, or an authentic old release, is not sufficient. Keep deliberately authorized recovery distinct from an automatic fallback that accepts an older release. Use a maintained update system rather than designing a new signing scheme; [The Update Framework's security model](https://theupdateframework.io/docs/security/) distinguishes file integrity, authorized roles and freshness.

With test releases, compare a permitted update with three independent rejection cases: a correct target signed by an unauthorized publisher, an intact but wrong-target release, and a disallowed older release. The permitted bytes should become the running build after any necessary reload; rejected bytes must not activate, and failure must leave a known recovery state. Check the component each host actually loaded, not just the version in the installer or on disk.

## Failure modes

- Treating dependency scanning as complete supply-chain assurance.
- Letting untrusted build input access publication credentials or mutable release artifacts.
- Publishing without a traceable artifact identity or recovery plan.

## Verification

- Review CI/workflow permissions, registry configuration, build-script changes, artifact provenance/identity, and release authorization.
- Test credential revocation and known-good rebuild/release recovery where feasible.

## Related guidance

- [Dependencies](dependencies.md) owns package admission.
- [Secrets](secrets.md), [incident response](../governance/incident-response.md), and [security verification](security-verification.md) own related controls.
