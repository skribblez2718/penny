# Wireless and provisioning decisions

## Applies when

Assessing owned access points, supplicants, provisioning, roaming, isolation or
wireless observation. These are network decision designs, not claims about current
vendor defaults or firmware. Read the [shared method](../method/method.md) and
[network contract](experiment-contract.md). Use owned devices, synthetic profiles,
authorized observation points and an RF-contained lab for active experiments.

## Comparison and evidence contract

Record AP and client hardware/build, effective configuration, identity/profile,
band/channel, route, prior association state, capture placement and date. Write
intended outcomes before activity. Pair each case below with a known-valid
association/event and a benign or intended-denied counterpart. Change only the
named variable, verify capture health and correlate AP, client and independent
observer evidence. A beacon advertises a capability; it does not prove the client
negotiated it or that the receiving implementation enforced it.

For each question, the null is the independently specified expected admission,
protection or state; the violation is a corroborated contradictory decision.
Intentional compatibility behavior can explain a weaker negotiation. Capture loss,
wrong channel, stale profile, hidden retries or instrumentation can mimic either
outcome. Block interpretation if a valid baseline or independent observer is absent.

Use inspection/passive evidence first. Any transmission, pairing, fault or
post-association experiment requires separate exact authorization, rate/effect
limits, owned peers and recovery ownership. Stop on unlisted peers, unexpected
identifiers, interference, degraded health or effects outside the RF fixture.
Restore profiles, keys, associations and queued work; account for frames already
transmitted and identifiers already observed, which rollback cannot retract.

The PoC records the minimized original case, baseline/counterexample, pre-state,
emitted interaction, response, independent effect and post-state, reproduction,
confounders, blocked cases, redaction and restoration. Separate reachability,
influence/control, benign mutation, effective identity and impact. Modified drivers,
monitor mode and test trust stores limit transfer to an unmodified client fleet.

<a id="family-sections"></a>

## Decision owners and evidence

<a id="wpa2-psk-wpa-tkip-wep-and-open-networks-opn"></a>

### Association policy at both endpoints

**Context:** WPA2-PSK, WPA-TKIP, WEP and open networks (opn).

Compare AP-advertised modes with the actual association under synthetic intended
and disallowed client profiles. The AP's association decision and the supplicant's
acceptance are separate owners; correlate negotiated protection at both ends.
A compatibility profile may intentionally accept a weaker mode; a missing handshake
in the capture may instead be observer loss. Claim only the measured pair/profile.

<a id="wpa3-sae-protected-management-frames-pmf-and-transition-mode"></a>

### Negotiated protection versus advertisement

**Context:** WPA3-SAE, protected management frames (PMF) and transition mode.

Hold client, AP and route constant while changing the fixture's permitted
transition/protection profile. Observe negotiated mode and acceptance independently
at both endpoints. Null: the declared protection requirement remains enforced;
violation: a valid disallowed combination is accepted. Do not infer enforcement
from an advertised capability or transfer one implementation's result to another.

<a id="wpa-enterprise-8021x-and-eap-methods"></a>

### Validate the authentication server before trusting access

**Context:** WPA-Enterprise (802.1X) and EAP methods.

Compare a valid owned authentication server with an owned wrong-name or untrusted
certificate counterpart while preserving method, realm and synthetic identity.
Observe supplicant validation, server authentication and resulting access
independently. A local trust exception is an alternative explanation; a cached
session can hide full authentication. Use no real credentials or public rogue AP.

<a id="wps-and-easy-connect-dpp-provisioning"></a>

### Enrollment windows and credential grants

**Context:** WPS and Easy Connect (DPP) provisioning.

Compare a permitted enrollee and a synthetic unauthorized peer inside and outside
the declared enrollment window. Observe registrar decision and resulting credential
or access state, not merely an enabled setting. A physically approved enrollment
can be intended; a stale pairing record can mimic fresh enrollment. Use only test
keys, restore enrollment state and do not perform uncontrolled guessing.

<a id="wi-fi-easymesh-mesh-and-wi-fi-direct-iot-provisioning"></a>

### Peer-role admission versus later capability

**Context:** Wi-Fi EasyMesh, mesh and Wi-Fi Direct / IoT provisioning.

Compare owned authorized and rejected peer roles through onboarding, backhaul and
subsequent data access. Observe the controller's identity mapping and actual peer
capability separately. A preauthorized peer can legitimately reconnect; stale
controller inventory can misattribute a new session. Do not include vendor-cloud
or neighboring devices without separate scope.

<a id="passpoint-hotspot-20-openroaming-and-captive-portals"></a>

### Network identity versus destination authority

**Context:** Passpoint / Hotspot 2.0, OpenRoaming and captive portals.

Compare intended and disallowed synthetic network identities and pre/post-login
destinations. Observe client network trust, federation/AAA decision and actual
owned-destination delivery. An intentionally public pre-login endpoint is not an
authorization failure; browser cache or automatic retries can hide the deciding
request. A portal result does not establish federation-wide policy.

<a id="roaming-6-ghz-and-multi-link-operation-mlo"></a>

### Policy continuity across path changes

**Context:** Roaming, 6 GHz and multi-link operation (MLO).

Compare the same owned client before and after a controlled AP/band/link transition
with the expected identity and protection policy fixed. Correlate client, AP and
independent path evidence. Null: required policy survives the transition; violation:
a lower-trust link gains the disallowed capability. Steering to a different intended
profile and missed link captures are competing explanations. Claim only measured
links, transitions and firmware, not a fleet property.

<a id="wi-fi-reconnaissance-wardriving-and-tooling-reconnaissance-setups-hardware-drivers-monitor-mode-on-android-via-nexmon-tools-reference"></a>

### Observation completeness against known events

**Context:** Wi-Fi reconnaissance, wardriving and tooling (reconnaissance setups, hardware drivers, monitor mode on Android via nexmon, tools reference).

Compare an independently known owned AP/client event set with the retained survey
observations within the approved area/window. Record collection provenance and
sensor/driver limits. Observed RF presence or reception does not establish ownership or scope;
channel gaps and driver filtering can hide devices. Minimize identifiers and do not
retain other people's traffic merely to improve the apparent survey denominator.

<a id="wi-fi-dos-management-frame-and-post-association-attacks-client-isolation"></a>

### Independent enforcement, service and forwarding oracles

**Context:** Wi-Fi DoS, management frame and post-association attacks, client isolation.

Keep three decisions separate in an RF-contained lab; no disruptive transmissions against shared networks.

- **Management-frame enforcement:** hold AP/client, association and declared protection policy fixed. Compare a known-valid protected management event with a disallowed unprotected or wrong-context synthetic event in an isolated simulator or approved fixture. Observe endpoint acceptance/state independently from attributable frame capture. H0: only policy-permitted events change state; H1: forbidden acceptance survives controls. Capability advertisements are not enforcement. Sleep, retries, missing observer coverage or a changed association confound results; restore association/keys and claim only measured event/profile pairs, not forwarding isolation.
- **Availability:** start with inspection or an isolated resource model. With separate written owner acceptance, compare a known-healthy baseline and one owner-bounded synthetic resource condition while preserving identity/configuration. Independently observe useful client service, AP resource accounting and post-condition recovery; H0: declared service/recovery bounds hold, H1: attributable loss exceeds those bounds. Ordinary RF loss, background work and observer delay are competing explanations. Stop at accepted effect limits, restore queues/resources and verify healthy control service. A modeled or fixture result proves no production outage; no flood or deployable disruption procedure.
- **Forwarding isolation:** compare permitted and denied synthetic client paths; independently observe delivery at both peers and the enforcing AP. Loss, sleep or observer failure is not proof of isolation. Restore client/forwarding state; management-frame enforcement and availability do not establish client isolation.

<a id="wi-fi-privacy-tracking-and-side-channels"></a>

### Linkage claims against labeled ground truth

**Context:** Wi-Fi privacy tracking and side channels.

Use synthetic device profiles across declared visits/networks and an independently
labeled same-device/different-device control set. Compare retained linkage claims
with that ground truth and observe what the collector actually stores. A stable
lab configuration can intentionally link a test device; missing or misassociated
captures can distort error rates. Do not infer a real person's identity or a third
party's retention practices from the lab result.

<a id="wi-fi-pcap-analysis-wids-and-defence-monitoring"></a>

### Ingestion, evaluation and operator evidence

**Context:** Wi-Fi pcap analysis, WIDS and defence monitoring.

Compare a known owned event with a benign counterpart using a healthy capture and
an independent event timeline. Observe ingestion, rule evaluation and the operator
record separately. A raised alert proves only the event/path tested; no alert may
mean loss, deduplication, disabled routing or timing. Include failed detection cases
and actual observation coverage, not only emitted alerts.

<a id="fragattacks-class-aggregation-and-fragmentation-behaviour"></a>

### Reassembly state versus downstream effect

**Context:** FragAttacks-class aggregation and fragmentation behaviour.

Use a disposable, RF-isolated implementation and harmless logical records with
known complete, fragmented and incomplete forms. Observe reassembly and resulting
consumer state at AP and client independently. Null: only the declared complete
message produces its permitted effect; violation: a contradictory state survives
validated controls. Driver repair, stale fragments and capture gaps are confounders.
No historical affected/fixed firmware range is asserted. A crash is not execution;
a clean association does not establish all reassembly variants were tested.

<a id="practice-wireless-observers"></a>

## Validate the receiver chain

Reconcile the authorized sensor inventory and observed radio/channel coverage with
an independently known event. Trace one labeled event through capture, transport,
export and parsing; compare original and summary representations. Two interfaces
sharing one radio may miss the same event. Receiver retuning, drops and incorrect
clock or location joins can mimic silence or misleading attribution. Bind each
claim to the observed link, time and frame class. Minimize retained identifiers.

<a id="practice-wireless-state"></a>

## Separate negotiation, state and effective role

Use existing policy, endpoint records and synthetic state histories to compare
permitted and denied transitions. Identify the decision owner at each stage:
profile and peer selection, key or credential grant, controlled port, forwarding
role and application authorization. Compare old and new associations around roam,
reset, revocation or dependency loss; correlate applied VLAN/ACL and receiver
outcomes. Existing flows surviving a refresh do not establish fresh admission.
A compatibility flow, intended cached access or incomplete observer coverage can
produce an apparent contradiction. Keep pre-authentication work, authentication
outcomes, negotiated protection, and actual service availability separate. Attribute
countermeasure scope from independently recorded state and recovery, not tool
options or frame counts. Treat a build-specific randomness concern as distinct
from a protocol-level decision and retain the endpoint role as unknown without
qualified evidence.

## Defensive owners

After the assessment decision is supported, route repair to
[cryptography](../../coding/cryptography.md), [authentication](../../coding/authentication.md),
[configuration](../../coding/configuration.md),
[client data and permissions](../../coding/client-data-and-permissions.md),
[logging and monitoring](../../coding/logging-monitoring.md) or
[deployment conventions](../../../coding/deployment-conventions.md). Retest observations
belong with the PoC; repair procedures remain with those owners.
