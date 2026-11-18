# File Handling

## Applies when

Accepting, creating, extracting, transforming, storing, serving, or deleting files, archives, paths, or temporary data. Apply the [security invariants](security-invariants.md) with this guide.

## Security properties

- File operations select authorized resources within approved storage boundaries, without unbounded parser, archive, or output work.
- Content handling and delivery do not turn untrusted files into executable or privileged content.
- Upload acceptance, storage permission, later interpretation, and retrieval authorization are separate decisions; success at one does not establish the others.

## Requirements

- Prefer application-selected storage names and object identifiers over caller-selected paths. Derive storage locations server-side; normalize and authorize paths, use race-safe temporary creation, and grant least-privilege permissions.
- Validate declared and detected content, size, count, archive paths, links, type, compression/expansion, recursion, metadata, and output before expensive processing. Do not extract archives until path, link, type, and expansion controls are in place.
- Define quarantine/scanning, retention, cleanup, serving disposition, and public/private storage boundaries according to risk. A scan result is not an authorization decision or a guarantee against every downstream interpreter.
- Apply file policy to creation, replacement, rename, copy, move, extraction, transformation, and final delivery, not just the initial upload. Keep untrusted writable content separate from executable code and configuration consumers.

## From an input to a file capability

A field named template, location, skin, or filename is a lead, not proof of filesystem access. It might select an allowlisted resource, become a path, or reach another file-capable component. A mode flag might change the permitted operation without changing the selected object; an unexplained version field remains unexplained until traced. An enabled editor does not establish write authority.

Follow the value through decoding, construction, storage, and the actual read, write, delete, or include operation. Some APIs only construct an object; a later consumer performs access. Search by operation as well as parameter name, including aliases and helper functions. With authorized local visibility, a harmless unique marker and correlated filesystem events can identify the consumer. Seeing the marker in a path establishes a sink, not a boundary escape.

Identify the backend filesystem, effective identity, mounts, permissions, and operation. The frontend operating system or the apparent filename does not determine a remote worker's path rules. A file-shaped argument may select local data, a remote stream, or executable source depending on the API and effective configuration. Check supported runtime documentation and configuration rather than transplanting historical wrapper lists or defaults. Remote reads also require [SSRF and egress controls](ssrf-egress.md); evaluation requires [injection prevention](injection.md) and [untrusted-execution controls](untrusted-execution.md).

## Resolve the resource, not just its spelling

Track the representations seen by each component: received bytes, decoded text, application-added base/prefix/suffix, resolved path, and resource actually accessed. Validation of one spelling does not authorize a different representation produced later. A textual prefix match can confuse a sibling directory with a descendant; it also says nothing about link following or a change between checking and opening. Require a directory-boundary-aware, link- and race-safe access policy suited to the selected filesystem APIs, backed by least-privilege storage confinement. A drive letter or a named confinement feature is not evidence that the boundary is enforced.

Equivalent-name comparisons can isolate normalization without testing escape. In a disposable fixture, compare a known authorized file with an alternative spelling that the actual resolver is documented to treat equivalently, and observe the opened resource. Equal public responses might instead be a cache, fallback page, or generic error. Unequal results might reflect an intermediate component that must exist or be a directory, separator rules, filters, or permissions. Do not assume nonexistent components are canceled before lookup or that excess parent components behave uniformly across backends.

Separate base/prefix checks, extension policy, decoding, and terminator handling. A failed compound input does not identify the blocking layer. Inspect the final operation or compare one supported representation change at a time within the authorized fixture. Historical NUL-truncation and malformed-encoding examples are not current runtime contracts: reject invalid/ambiguous representations and check the exact API's behavior. Never repair a transcription problem by inventing a working example.

Opaque names need the same resource analysis. A token may be an authorized object reference or merely an encoding of caller-selected path text. Different token lengths for equivalent names suggest a representation difference, not a particular decoder, integrity property, or exploitable truncation. Review issuance and consumption together: verify binding to the intended object and authority scope, rejection of invalid tokens, and authorization at delivery. A restricted write path must not become an issuer of broader read authority. Encoding secrecy and unguessability alone are not access control.

If an issuer encodes caller-selected path text before canonical resource resolution, a consumer that accepts a modified or truncated token may resolve an object different from the one permitted for the issuing operation. In an authorized disposable fixture or source trace, establish the issued text and object, actual decoder acceptance of the changed representation, the resource resolved by the consumer, and authorization for that subject, read operation, and object. Token acceptance or a response difference alone does not establish access to another object.

### Bind acquisition and use to the same object

Decide whether the operation requires a new object or may reuse an existing one. For fresh creation, require exclusive, race-safe creation with restrictive rights from the outset; setting permissions after publishing the name leaves an exposure window. If reuse is intended, establish the existing object's identity, type, ownership and effective rights without first truncating or otherwise changing it. Keep the verified handle through use where possible. Closing it and reopening the same name starts a new lookup, not a continuation of the original authorization.

Check a collision in a disposable store: the fresh-create path must leave the pre-existing object's bytes and rights unchanged, while a free name produces the intended object with the intended rights. A final permission check alone cannot establish that the object was never more widely accessible.

## Storage policy includes transitions

Use harmless disposable files to compare read and write authority separately. A failed write can mean missing parent storage, an existing object, wrong resource type, insufficient permission, or application validation; it is not proof of containment. A successful write does not imply overwrite, publication, or execution. Establish resulting resource identity and state through an independent local observation, without overwriting protected files or placing executable content in served directories.

For WebDAV or analogous file APIs, advertised methods and actual authorized operations are different evidence. Determine the subject, source and destination location, operation, resulting name, and final handler. A permitted upload followed by rename/move/copy must not produce a final state that direct creation would forbid. A method denied in one directory does not establish a server-wide restriction; a scanner's execution label is not execution evidence. Test supported transitions only in a controlled store and inspect final bytes, permissions, and policy enforcement.

Archives and transformations introduce additional transitions. Check member destinations and links before extraction and at access time as needed to prevent races; handle duplicate names, collisions, and partial failures deliberately. Enforce expansion, recursion, metadata, output, count, and cleanup limits, not only compressed input size. A converter or re-encoder processes hostile input itself and does not prove that every later consumer will treat its output as inert.

## Follow stored bytes to later consumers

A path read can cross a tier boundary without a database query: readable backups, configuration, logs, or mounted data may expose information outside database-account policy. Establish actual readability, storage format, encryption/key access, and mounts. Do not assume modern database files are readable text, readable by the web identity, or useful in isolation. Analyze the reverse direction separately; authority on a database host does not automatically grant application-host writes.

For a possible write-to-execution chain, identify the writer, attacker-controlled bytes, transformations, storage location, reader, interpretation mode, and trigger. Logs and file-backed session data are distinct possible persistence paths; either may be absent, encoded, inaccessible, or read only as data. Failure through one does not disprove the other. A local include becomes execution only if a reachable consumer evaluates sufficiently controllable bytes with useful authority. Blocking remote inclusion does not establish safe local inclusion; an outbound retrieval does not establish evaluation. Do not use real sessions, log contamination, or executable probes to establish this chain: inspect code/configuration and use non-executing controlled fixtures, reporting remaining uncertainty.

Validation by one format consumer is not proof of exclusivity against another. Accepted content can matter to a second parser only if that consumer is reachable and assigns consequential authority. Review actual consumers and transformed output, not just signature bytes. Historical GIF/JAR and browser-plugin examples do not establish a current working mechanism and must not be reused as test recipes.

## Final delivery has its own authority boundary

A protected purchase, listing, or upload workflow can terminate in a different file server, object store, CDN, preview service, or cache. Identify the component enforcing entitlement when bytes are delivered. Compare a synthetic protected object under entitled and non-entitled identities, controlling cache state, delivery capabilities, expiry, route, and object version. Distinguish a fresh server response from reuse of previously obtained bytes. A protected landing page, obscure filename, signed-looking URL, or file extension proves neither protected nor unprotected delivery. Check the actual capability contract rather than assuming a particular signed-delivery or cache default.

Directory listings concern discovery as well as access. A listing may be intentional and harmless; its consequence depends on what it reveals and whether those objects are authorized for that subject. An index page or disabled listing does not protect underlying logs, backups, or old artifacts. Compare intended deployment inventory and direct authorization using synthetic resources rather than collecting sensitive content.

For browser delivery, inspect the actual bytes, Content-Type, Content-Disposition, origin, preview transformation, and consuming context. Navigation, embedding, and opening a saved file can invoke different consumers. Upload acceptance and nominal image MIME do not establish rendering safety. `nosniff` has context-specific algorithms, not a universal guarantee against all active content; attachment disposition recommends saving rather than normal processing and does not make later opening safe. A different path on the same origin is not origin isolation. Where active user content is required, deliberately isolate its authority and verify viewer credentials and allowed interactions with the main application under [browser security](browser-security.md) and [XSS guidance](xss.md).

## Failure modes

- Trusting extensions, client filenames, archive members, MIME declarations, token appearance, or one successful parser alone.
- Writing caller paths directly, following archive symlinks, using predictable temporary files, or treating a pre-open string check as race-safe confinement.
- Treating read as write, upload as publication, publication as execution, or surrounding workflow protection as final delivery authorization.
- Serving untrusted active content as if attachment disposition or an alternate directory removed its authority.

## Verification

Use explicitly authorized disposable resources and least-privilege test identities. Select comparisons from the affected mechanism, not a mandatory attack sequence.

- Cover traversal, absolute/encoded paths, invalid representations, symlinks and races, archive expansion, duplicate names, MIME mismatch, oversized output, cleanup, and authorization. Use bounded synthetic archive cases, not resource-exhaustion payloads.
- Record the resource actually opened/created and effective permissions. Compare known in-bound success with controlled denial; a generic error or empty response alone cannot distinguish validation, missing data, and denied access.
- Inspect storage permissions, final transition states, handler mappings, and download/preview response headers on the actual route. For active-content questions, record supported browser/version and consumption context without assuming historical sniffing behavior.
- Check downstream consumers independently of upload checks. Missing access-time, deployment, browser, or race evidence remains a gap; negative results cover only exercised identities, operations, representations, states, and observation channels.

## Related guidance

- [Input validation](input-validation.md) owns boundary validation; [authorization](authorization.md) owns subject/action/object policy.
- [Resource limits](resource-limits.md) owns budgets; [configuration](configuration.md) and [secrets](secrets.md) cover storage isolation.
- [SSRF and egress](ssrf-egress.md), [injection prevention](injection.md), and [untrusted execution](untrusted-execution.md) govern non-file capabilities reached through file-shaped interfaces.

## References

- Dafydd Stuttard and Marcus Pinto, *The Web Application Hacker’s Handbook*, second edition (2011): historical investigative framing, not current runtime or browser defaults.
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html): defense-in-depth advice for validation, processing, storage, permissions, and retrieval; verify platform-specific examples separately.
- [WHATWG Fetch](https://fetch.spec.whatwg.org/#should-response-to-request-be-blocked-due-to-nosniff?) and [MIME Sniffing](https://mimesniff.spec.whatwg.org/#mime-type-sniffing-algorithm), Living Standards: context-specific media interpretation and blocking.
- [RFC 6266 §4.2](https://www.rfc-editor.org/rfc/rfc6266.html#section-4.2), Standards Track: attachment semantics; [RFC 9110 §4.3.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-4.3.1), Internet Standard: origin distinction.
