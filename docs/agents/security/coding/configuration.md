# Configuration Security

## Applies when

Changing runtime settings, public/client configuration, CORS, trusted proxies, headers, debug behavior, error exposure, or startup validation.

## Security properties

- Runtime policy is explicit, typed, validated, least-privilege, and fails closed.
- Public and privileged surfaces, client-visible values, proxy trust, and error behavior are intentional.

## Requirements

- Use typed startup validation with safe production defaults and explicit environment separation; do not require a particular file layout.
- Separate public/client configuration from secrets. Define trusted proxies, CORS, headers, debug, logging, and feature exposure deliberately.
- Fail startup or disable unsafe capability when required controls/configuration are absent; review privileged/admin reachability separately from ordinary public traffic.

## Investigating effective runtime policy

Detailed guidance moved to [Effective configuration and routing policy](configuration-effective-policy.md#investigating-effective-runtime-policy).

### Rebuilds and temporary network rules

See [Rebuilds and temporary network rules](configuration-effective-policy.md#rebuilds-and-temporary-network-rules).

### Identity policy outside application code

See [Identity policy outside application code](configuration-effective-policy.md#identity-policy-outside-application-code).

### Handler selection and final resource

See [Handler selection and final resource](configuration-effective-policy.md#handler-selection-and-final-resource).

### Forwarded identity and edge attribution

See [Forwarded identity and edge attribution](configuration-effective-policy.md#forwarded-identity-and-edge-attribution).

## Transport completeness on the deployed path

See [Transport completeness on the deployed path](configuration-deployment-exposure.md#transport-completeness-on-the-deployed-path).

## Default content, debug and administrative authority

See [Default content, debug and administrative authority](configuration-deployment-exposure.md#default-content-debug-and-administrative-authority).

### Deployment operations are executable authority

See [Deployment operations are executable authority](configuration-deployment-exposure.md#deployment-operations-are-executable-authority).

## Exposure reduction and configuration authority

See [Exposure reduction and configuration authority](configuration-deployment-exposure.md#exposure-reduction-and-configuration-authority).

### Database file and extension policy

See [Database file and extension policy](configuration-deployment-exposure.md#database-file-and-extension-policy).

## Failure modes

- Hardcoding a configuration topology, provider, server, or default deployment command.
- Trusting forwarded headers from arbitrary sources, exposing debug/error internals, or shipping server configuration to clients.
- Using environment variables as the only configuration or secret mechanism.

## Verification

- Test invalid/missing configuration, production-safe defaults, client artifact contents, CORS/proxy behavior, headers, and privileged-surface reachability.
- Inspect effective runtime configuration rather than source templates alone; for deployed services, inspect the deployed configuration. Apply browser, ingress, and privileged-surface checks where those surfaces are affected.
- Preserve request context, missing-resource controls and response provenance for exposure findings; record cache, handler and edge confounders and the limits of negative results.
- Separate confirmed diagnostic/artifact disclosure, administrative reachability, credential state and operation authority. Recheck retained samples and configuration-changing privileges after relevant changes.

## Related guidance

- [Secrets](secrets.md) owns credential lifecycle.
- [Browser security](browser-security.md), [deployment conventions](../../coding/deployment-conventions.md), and [error handling](error-handling.md) cover related domains.

## References and applicability

Reference-specific applicability notes moved with the detailed controls to [Configuration transport, exposure and authority](configuration-deployment-exposure.md#references-and-applicability).
