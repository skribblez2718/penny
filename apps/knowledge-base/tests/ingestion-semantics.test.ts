import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  parseSemanticCandidates,
  type SemanticCandidateResult,
  type SemanticContext,
  type SemanticEndpoint,
  type SemanticProposal,
  type SemanticSpan,
} from "../src/ingestion/semantics.js";

function source(sectionId: string, text: string, prefix = "", suffix = "") {
  const fullText = prefix + text + suffix;
  const path = `${sectionId}.md`;
  const digest = createHash("sha256").update(fullText).digest("hex");
  const byteStart = Buffer.byteLength(prefix);
  const pin = { sectionId, path, digest, byteStart, byteEnd: byteStart + Buffer.byteLength(text) };
  return {
    pin,
    original: { path, digest, text: fullText },
    span(quote: string): SemanticSpan {
      const offset = text.indexOf(quote);
      if (offset < 0) throw new Error(`Missing synthetic quote: ${quote}`);
      const start = Buffer.byteLength(text.slice(0, offset));
      const end = start + Buffer.byteLength(quote);
      return {
        sectionId,
        path,
        digest,
        quote,
        section: { start, end },
        absolute: { start: byteStart + start, end: byteStart + end },
      };
    },
  };
}

const ruleText =
  "For the keeper, the bench must not use Écho-7 when dark, except during rehearsal.";
const defaultText = "The bench uses Écho-7 by default.";
const eventText = "At noon the bench used Écho-7.";
const routeText = "Read the [lamp card](lamp.md) when testing.";
const lab = source(
  "lab",
  `Écho is a lamp.\n${ruleText}\n${defaultText}\n${eventText}\n${routeText}`,
  "# 🧪\r\n",
  "\n# End"
);
const music = source("music", "Écho is a chord.");
const aliasText = "The lab's Écho lamp is also named Glow.";
const mergeText = "For the spring edition, merge the Écho and Glow lamp entries into Glint.";
const splitText = "For the summer edition, split the old Glow entry into Écho and Glint.";
const catalog = source("catalog", `Glow is a lamp.\n${aliasText}\n${mergeText}\n${splitText}`);
const register = source("register", "Glint is a lamp.");

const context: SemanticContext = {
  namespace: "toy-corpus",
  inputPin: "selection-v1",
  originals: [lab.original, music.original, catalog.original, register.original],
  sections: [lab.pin, music.pin, catalog.pin, register.pin],
  vocabulary: {
    entityTypes: new Set(["lamp", "chord", "station", "person"]),
    relationships: new Map([
      [
        "uses",
        [
          {
            subject: { kind: "sense", entityType: "station" },
            object: { kind: "instance", entityType: "lamp" },
          },
        ],
      ],
    ]),
    reviewedSenses: new Map([["lamp-sense", "lamp"]]),
  },
  limits: { maxResponseBytes: 64 * 1024, maxProposals: 50 },
};
const binding = { namespace: context.namespace, inputPin: context.inputPin };

function envelope(proposals: readonly unknown[]) {
  return { version: 1, ...binding, proposals };
}

function payload(value: unknown, ctx = context) {
  return raw(Buffer.from(JSON.stringify(value)), ctx);
}

function raw(bytes: Uint8Array, ctx = context) {
  return parseSemanticCandidates({ status: "complete", bytes }, ctx);
}

function parse(...proposals: unknown[]) {
  return payload(envelope(proposals));
}

function candidates(result: SemanticCandidateResult) {
  if (result.status !== "candidates") throw new Error(`Expected candidates, got ${result.status}`);
  return result.candidates;
}

function support(span: SemanticSpan) {
  return { ...span, role: "support" } as const;
}

function contextOnly(span: SemanticSpan) {
  return { ...span, role: "context" } as const;
}

function ref(kind: SemanticEndpoint["kind"], id: string): SemanticEndpoint {
  return { kind, id };
}

function sense(id: string, entityType: string, label: string, scope: string, span: SemanticSpan) {
  return {
    kind: "sense",
    id,
    entityType,
    label,
    scope,
    definition: span.quote,
    evidence: [support(span)],
  } as const satisfies SemanticProposal;
}

const occurrence = lab.span("Écho");
const mention = {
  kind: "mention",
  id: "echo-mention",
  occurrence,
  referent: ref("sense", "echo-lamp"),
  evidence: [support(occurrence)],
} as const satisfies SemanticProposal;
const echoLamp = sense("echo-lamp", "lamp", "Écho", "lab", lab.span("Écho is a lamp."));
const echoChord = sense("echo-chord", "chord", "Écho", "music", music.span("Écho is a chord."));
const glow = sense("glow", "lamp", "Glow", "catalog", catalog.span("Glow is a lamp."));
const glint = sense("glint", "lamp", "Glint", "register", register.span("Glint is a lamp."));
const instance = {
  kind: "instance",
  id: "lamp-7",
  entityType: "lamp",
  label: "Écho-7",
  scope: "lab",
  identifier: lab.span("Écho-7"),
  sense: { kind: "reviewed-sense", id: "lamp-sense" },
  evidence: [support(lab.span(ruleText))],
} as const satisfies SemanticProposal;
const bench = sense("bench", "station", "bench", "lab", lab.span("bench"));
const keeper = sense("keeper", "person", "keeper", "lab", lab.span("keeper"));
const rule = {
  kind: "claim",
  id: "lab-rule",
  actor: ref("sense", "keeper"),
  subject: ref("sense", "bench"),
  predicate: "uses",
  object: ref("instance", "lamp-7"),
  scope: "lab",
  mode: "rule",
  force: "must",
  polarity: "negative",
  conditions: ["when dark"],
  exceptions: ["during rehearsal"],
  evidence: [support(lab.span(ruleText)), contextOnly(lab.span(defaultText))],
} as const satisfies SemanticProposal;

const fromEcho = { identity: ref("sense", echoLamp.id), anchor: lab.span("Écho is a lamp.") };
const fromGlow = { identity: ref("sense", glow.id), anchor: catalog.span("Glow is a lamp.") };
const fromGlint = { identity: ref("sense", glint.id), anchor: register.span("Glint is a lamp.") };
const alias = {
  kind: "identity-change",
  id: "alias",
  operation: "alias",
  scope: "lamps",
  from: [fromEcho],
  to: [fromGlow],
  evidence: [support(catalog.span(aliasText))],
} as const satisfies SemanticProposal;

function denied(proposal: unknown, reason: string) {
  expect(parse(proposal)).toEqual({
    status: "malformed",
    reason: "invalid-proposals",
    rejected: [{ index: 0, reason }],
  });
}

describe("offline semantic candidates", () => {
  it("preserves exact mention bytes, homonyms, concepts, and a separately sourced instance", () => {
    const result = parse(mention, echoLamp, echoChord, instance);
    expect(result.status).toBe("candidates");
    expect(candidates(result)).toEqual(
      [mention, echoLamp, echoChord, instance].map((proposal) => ({
        status: "pending",
        proposal,
        issues: [],
      }))
    );
    expect(occurrence).toMatchObject({
      quote: "Écho",
      absolute: { start: 8, end: 13 },
      section: { start: 0, end: 5 },
    });
  });

  it("preserves actor, direction, qualifications and distinct route, default, rule and event records", () => {
    const route = {
      kind: "route",
      id: "lamp-route",
      target: "lamp.md",
      actor: null,
      modality: "conditional",
      scope: "lab",
      conditions: ["when testing"],
      exceptions: [],
      evidence: [support(lab.span(routeText))],
    } as const satisfies SemanticProposal;
    const normal = {
      ...rule,
      id: "lab-default",
      mode: "default",
      actor: null,
      force: "asserted",
      polarity: "positive",
      conditions: [],
      exceptions: [],
      evidence: [support(lab.span(defaultText))],
    } as const;
    const event = {
      ...normal,
      id: "noon-event",
      mode: "event",
      conditions: ["at noon"],
      evidence: [support(lab.span(eventText))],
    } as const;
    const reversed = { ...rule, id: "reversed", subject: rule.object, object: rule.subject };
    const result = parse(rule, normal, event, route, reversed, instance, bench, keeper);
    expect(candidates(result).slice(0, 5)).toEqual([
      { status: "pending", proposal: rule, issues: [] },
      { status: "pending", proposal: normal, issues: [] },
      { status: "pending", proposal: event, issues: [] },
      { status: "pending", proposal: route, issues: [] },
      { status: "pending", proposal: reversed, issues: ["relationship-signature-mismatch"] },
    ]);
    denied({ ...event, force: "must" }, "invalid-shape");
    denied({ ...rule, exceptions: undefined }, "invalid-shape");
  });

  it("does not use a reviewed sense or the corpus namespace as a verified instance", () => {
    denied({ ...instance, identifier: undefined }, "invalid-shape");
    denied(
      {
        ...instance,
        evidence: [support(lab.span("Écho is a lamp.")), contextOnly(lab.span(ruleText))],
      },
      "invalid-evidence"
    );
    denied({ ...instance, sense: ref("instance", "lamp-7") }, "invalid-shape");
    const claim = { ...rule, actor: null, object: ref("instance", "lamp-sense") };
    const asSense = { ...claim, id: "as-sense", object: ref("reviewed-sense", "lamp-sense") };
    const asNamespace = {
      ...claim,
      id: "as-namespace",
      object: ref("instance", context.namespace),
    };
    expect(candidates(parse(claim, asSense, asNamespace, bench)).slice(0, 3)).toMatchObject([
      { status: "pending", issues: ["unknown-endpoint"] },
      { status: "pending", issues: ["relationship-signature-mismatch"] },
      { status: "pending", issues: ["unknown-endpoint"] },
    ]);
  });

  it("keeps unknown types, unknown endpoints and observed-but-unresolved mentions pending", () => {
    const unknownEntity = { ...bench, entityType: "novel-type" };
    const unresolved = { ...mention, referent: null };
    const unknownClaim = {
      ...rule,
      actor: ref("unresolved", "someone"),
      predicate: "unlisted-verb",
      object: ref("mention", mention.id),
    };
    expect(candidates(parse(unknownEntity, unresolved, unknownClaim))).toEqual([
      { status: "pending", proposal: unknownEntity, issues: ["unknown-entity-type"] },
      { status: "pending", proposal: unresolved, issues: ["unresolved-mention"] },
      {
        status: "pending",
        proposal: unknownClaim,
        issues: [
          "unknown-endpoint",
          "unknown-entity-type",
          "unresolved-mention",
          "unknown-relationship-type",
        ],
      },
    ]);
  });

  it("preserves cross-document alias, merge and split lineage without rewriting either identity", () => {
    const merge = {
      ...alias,
      id: "merge",
      operation: "merge",
      from: [fromEcho, fromGlow],
      to: [fromGlint],
      scope: "spring edition",
      evidence: [support(catalog.span(mergeText))],
    };
    const split = {
      ...merge,
      id: "split",
      operation: "split",
      scope: "summer edition",
      from: [fromGlow],
      to: [fromEcho, fromGlint],
      evidence: [support(catalog.span(splitText))],
    };
    const input = [alias, merge, split, echoLamp, glow, glint, echoChord];
    expect(candidates(parse(...input))).toEqual(
      input.map((proposal) => ({ status: "pending", proposal, issues: [] }))
    );
  });

  it("denies identity changes without separate support and flags unbound or missing sides", () => {
    denied(
      { ...alias, evidence: [support(fromEcho.anchor), support(fromGlow.anchor)] },
      "invalid-identity-change"
    );
    denied({ ...alias, operation: "split" }, "invalid-identity-change");
    denied({ ...alias, to: [fromEcho] }, "invalid-identity-change");
    const wrongSide = {
      ...alias,
      to: [{ identity: fromGlow.identity, anchor: music.span("Écho is a chord.") }],
    };
    expect(candidates(parse(wrongSide, echoLamp, glow, echoChord))[0]).toEqual({
      status: "pending",
      proposal: wrongSide,
      issues: ["unbound-identity-anchor"],
    });
    expect(candidates(parse(alias, echoLamp))[0]).toEqual({
      status: "pending",
      proposal: alias,
      issues: ["unknown-endpoint", "unbound-identity-anchor"],
    });
  });

  it("rejects altered Unicode, offsets, pin references and unpinned bytes, even with real context", () => {
    const variants = [
      { ...occurrence, quote: "E\u0301cho" },
      { ...occurrence, quote: "Àcho" },
      { ...occurrence, section: { start: 0, end: 4 } },
      {
        ...occurrence,
        section: { start: 1, end: 4 },
        absolute: { start: 9, end: 12 },
        quote: "cho",
      },
      { ...occurrence, absolute: { start: 0, end: 5 } },
      { ...occurrence, digest: "0".repeat(64) },
      { ...occurrence, sectionId: music.pin.sectionId },
      { ...occurrence, path: music.pin.path },
      {
        ...occurrence,
        section: { start: 0, end: 8 },
        absolute: { start: 0, end: 8 },
        quote: "# 🧪\r\n",
      },
    ];
    for (const span of variants)
      denied(
        { ...mention, evidence: [support(span), contextOnly(occurrence)] },
        "invalid-evidence"
      );
    denied(
      { ...mention, occurrence: { ...occurrence, absolute: { start: -1, end: 13 } } },
      "invalid-shape"
    );
    denied({ ...mention, evidence: [contextOnly(occurrence)] }, "invalid-evidence");
    denied(
      { ...mention, evidence: [support(occurrence), contextOnly(occurrence)] },
      "invalid-evidence"
    );
    denied(
      {
        ...mention,
        evidence: [support(occurrence), contextOnly({ ...occurrence, quote: "bogus" })],
      },
      "invalid-evidence"
    );
  });

  it("rejects stale originals and malformed coordinator section bounds even for zero proposals", () => {
    for (const invalidContext of [
      { ...context, originals: [{ ...lab.original, text: lab.original.text + "!" }] },
      { ...context, sections: [{ ...lab.pin, digest: music.pin.digest }] },
      { ...context, sections: [{ ...lab.pin, byteStart: 9 }] },
      { ...context, sections: [lab.pin, lab.pin] },
    ])
      expect(payload(envelope([]), invalidContext)).toEqual({
        status: "malformed",
        reason: "invalid-context",
      });
    expect(payload({ ...envelope([]), inputPin: "old-pin" })).toEqual({
      status: "malformed",
      reason: "pin-mismatch",
    });
    expect(payload({ ...envelope([]), namespace: "other-corpus" })).toEqual({
      status: "malformed",
      reason: "pin-mismatch",
    });
  });

  it("distinguishes transport states, malformed bodies, valid zero and partial proposals", () => {
    expect(parseSemanticCandidates(undefined, context)).toEqual({ status: "absent" });
    expect(parseSemanticCandidates({ status: "failed" }, context)).toEqual({ status: "failed" });
    expect(parseSemanticCandidates({ status: "withheld" }, context)).toEqual({
      status: "withheld",
    });
    expect(parseSemanticCandidates({ status: "partial" }, context)).toEqual({
      status: "partial",
      reason: "incomplete-response",
    });
    expect(raw(Buffer.from("{"))).toEqual({ status: "malformed", reason: "invalid-json" });
    expect(payload({ ...envelope([]), status: "reviewed" })).toEqual({
      status: "malformed",
      reason: "invalid-envelope",
    });
    expect(payload({ ...envelope([]), proposals: null })).toEqual({
      status: "malformed",
      reason: "invalid-envelope",
    });
    expect(payload(envelope([]))).toEqual({ status: "valid-zero", binding });
    expect(parse(mention, { ...echoLamp, approved: true })).toEqual({
      status: "partial",
      reason: "rejected-proposals",
      binding,
      candidates: [{ status: "pending", proposal: mention, issues: ["unknown-endpoint"] }],
      rejected: [{ index: 1, reason: "invalid-shape" }],
    });
    denied({ ...mention, referent: { ...mention.referent, approved: true } }, "invalid-shape");
    denied(
      JSON.parse(JSON.stringify(mention).replace('{"kind":', '{"__proto__":{},"kind":')),
      "invalid-shape"
    );
  });

  it("denies ambiguous keys and candidate IDs, invalid UTF-8, and excessive bytes, depth or count", () => {
    const zero = JSON.stringify(envelope([]));
    for (const bytes of [
      Buffer.from(zero.replace('"namespace":', '"namesp\\u0061ce":"other","namespace":')),
      Buffer.from(zero.replace('"proposals":[]', '"proposals":["\\ud800"]')),
      Buffer.from([0x22, 0xff, 0x22]),
      Buffer.from(zero.replace("[]", `${"[".repeat(12)}0${"]".repeat(12)}`)),
    ])
      expect(raw(bytes)).toEqual({ status: "malformed", reason: "invalid-json" });
    expect(parse(echoLamp, { ...echoChord, id: echoLamp.id })).toEqual({
      status: "malformed",
      reason: "invalid-proposals",
      rejected: [
        { index: 0, reason: "duplicate-id" },
        { index: 1, reason: "duplicate-id" },
      ],
    });
    const encoded = Buffer.from(JSON.stringify(envelope([echoLamp])));
    expect(
      raw(encoded, {
        ...context,
        limits: { ...context.limits, maxResponseBytes: encoded.byteLength - 1 },
      })
    ).toEqual({ status: "malformed", reason: "limit" });
    expect(
      raw(encoded, {
        ...context,
        limits: { ...context.limits, maxResponseBytes: encoded.byteLength },
      }).status
    ).toBe("candidates");
    expect(
      payload(envelope([echoLamp, echoChord]), {
        ...context,
        limits: { ...context.limits, maxProposals: 1 },
      })
    ).toEqual({ status: "malformed", reason: "limit" });
  });
});
