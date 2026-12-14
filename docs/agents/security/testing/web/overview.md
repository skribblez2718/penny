# Testing web applications, HTTP APIs and service boundaries

## Applies when

Assess web applications, HTTP APIs (including API-only systems) and applicable service boundaries under the [shared testing method](../method/method.md). This overview selects owners; it does not replace their experiment designs or grant test authority.

## Select the authoritative decision

Begin with the route, identity, object and deployment inventory. [Threat modeling](../../governance/threat-model.md#model-operation-authority-not-just-pages) maps operations to entry points. Missing scope, valid controls or independent observers means blocked or inconclusive, not a secure result.

| Assessment task                                                                        | Primary design                                        |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Route, object, field, tenant, workflow, payment or concurrency authority               | [Access control](access-control.md)                   |
| Assurance, credentials, recovery, tokens and federation                                | [Identity workflows](identity-workflows.md)           |
| Intent, cookies, cross-origin reads, navigation, messages and visible approval         | [Browser origins](browser-origins.md)                 |
| Query grammar and database capabilities                                                | [Query structure](query-and-structure.md)             |
| Representation agreement, XML and conversion                                           | [Parser transitions](representation-parsers.md)       |
| Template source, expression resolution and compiler authority                          | [Template and expression](template-and-expression.md) |
| Commands, arguments and executable selection                                           | [Command execution](command-execution.md)             |
| HTTP framing, cache identity and accepted work                                         | [HTTP boundaries](http-boundaries.md)                 |
| Schemas, RPC, GraphQL, WebSockets and signed operation binding                         | [API transports](api-transports.md)                   |
| Destination identity, fetchers and workload authority                                  | [Egress](egress-destinations.md)                      |
| Object construction, invocation and restored state                                     | [Object reconstruction](object-reconstruction.md)     |
| Files, transforms, publication, generated messages and viewers                         | [File consumers](file-consumers.md)                   |
| Final browser execution, DOM bindings and extension installation                       | [Browser execution](browser-execution.md)             |
| Extension runtime grants, packages and managed platform decisions                      | [Platform supply](platform-supply.md)                 |
| Calibrated observation, pools, scheduling/layout, caches and navigation-limit channels | [Browser observation](browser-observation.md)         |
| Numeric/native transitions, binding phases, callbacks and source correspondence        | [Browser runtime](browser-runtime.md)                 |
| Managed backend rules, helper/file grants, setup/recovery and verifier binding         | [Platform state](platform-state.md)                   |
| Inbound event authenticity and replay                                                  | [Webhooks](webhooks.md)                               |

## Supplemental designs and primary entry tasks

| Entry task                                                                                           | Supplemental design                                    |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| File admission, verdict consumption and processing cost                                              | [Upload verdict and cost](upload-verdicts-and-cost.md) |
| Identity issuance/redemption, recovery and relay binding                                             | [Workflow comparisons](workflow-comparisons.md)        |
| Session storage, external resolvers and native rendering                                             | [Parser comparisons](parser-comparisons.md)            |
| Deferred dispatch, request serialization, current-document DOM/method access and retained references | [Browser comparisons](browser-comparisons.md)          |
| Server branch latency or destination attribution                                                     | [Server timing](server-timing.md)                      |

Request intent and request-builder authority start at [browser origins](browser-origins.md#request-intent-and-ambient-authority); emitted method/headers/body use [request construction](browser-comparisons.md#request-construction). For navigation-related cross-origin DOM/method access use [current-document access](browser-comparisons.md#current-document-access-and-retained-references), not message delivery unless a message is sent.

## Common-family aliases to decision owners

- IDOR/BOLA, mass assignment, race/business logic → [access/workflow authority](access-control.md).
- GraphQL, SOAP, RPC, WebSocket, schema abuse → [API/message authority](api-transports.md).
- SQL/NoSQL/LDAP injection → [query structure](query-and-structure.md).
- Parameter pollution, coercion, XXE, parser differential → [parser transitions](representation-parsers.md).
- XSS, HTML/CSS injection, DOM clobbering → [browser execution](browser-execution.md).
- CSRF, CORS, postMessage, opener/navigation → [browser origins](browser-origins.md).
- SSRF, URL confusion, secondary fetch, metadata → [egress](egress-destinations.md).
- Webhook spoofing/replay → [webhooks](webhooks.md).
- Command/argument injection → [command execution](command-execution.md).
- Upload, traversal, archive/viewer behavior → [file consumers](file-consumers.md).
- Session/token/recovery/federation → [identity workflows](identity-workflows.md).
- Deserialization/prototype pollution/object hooks → [object reconstruction](object-reconstruction.md).
- Request smuggling/cache poisoning → [HTTP/cache boundaries](http-boundaries.md).

Aliases aid lookup; they are not findings or payload categories. Follow the decision and hand later stages to their owners.

## Follow the stage, not the symptom

A single input may cross several owners. File consumers own transformation and serving; browser execution owns final browser interpretation. Extension installation, runtime dispatch and visible approval are separate decisions. Preserve artifact/interaction identity between stages; a supporting link does not establish the next capability.

Older family pages are supporting lookup pages only. Start with the decision owner above. Version-specific facts need current primary evidence or controlled observation. No runtime result follows from these designs.
