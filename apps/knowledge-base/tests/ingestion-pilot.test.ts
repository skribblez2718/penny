import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { Value } from "typebox/value";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256 } from "../src/provenance-source.js";
import {
  describeOfflinePilot,
  runOfflinePilot,
  type PilotReviewBaseline,
} from "../src/ingestion/pilot.js";
import { preparePilot, type PilotFixture } from "../src/ingestion/pilot-input.js";
import type { PreviewAccess } from "../src/ingestion/preview.js";
import { prepareRun } from "../src/ingestion/processor-input.js";
import { checkpointHeader } from "../src/ingestion/processor-replay.js";
import {
  planDependencyRecheck,
  type Evidence,
  type RecheckScan,
} from "../src/ingestion/recheck.js";
import {
  createReviewHistory,
  proposalIntent,
  type DecisionIntent,
  type ReviewIntent,
  type RevisionDraft,
  type RevisionRecord,
  type TermSense,
  type VerifiedActor,
} from "../src/ingestion/reviews.js";
import { openProcessorRunStore } from "../src/ingestion/run-store.js";
import { createWorkLedger, reopenWorkLedger } from "../src/ingestion/work.js";

const entry = fileURLToPath(new URL("../src/ingestion/pilot-cli.ts", import.meta.url));
const quote = "Écho <lamp> lights the room.";
const firstHeading = "\uFEFF# Lamp\r\n";
const oldQuote = "Écho lights the hall.";
const oldHeading = "# Historic lamp\n";
const definition = "Synthetic fake reply, not an assertion <script>";
function original(path: string, text: string, revision: string) {
  return { path, text, digest: sha256(text), byteLength: Buffer.byteLength(text), revision };
}
const source = original(
  "sample/lamp.md",
  firstHeading + quote + "\r\n# Bench\r\nA bench.\r\n# Door\r\nA door.\r\n",
  "next"
);
const historical = original(source.path, oldHeading + oldQuote + "\n", "before");
const terms = original(
  "sample/terms.md",
  "# Lamp\nSynthetic vocabulary definition only.\n",
  "terms"
);
const fixture = {
  runId: "pilot-test",
  namespace: "synthetic",
  config: "fixture-v1",
  policy: {
    maxSubmissions: 3,
    maxInputBytes: 16384,
    maxInputBytesPerSubmission: 4096,
    maxResponseBytes: 8192,
    maxProposals: 8,
    usageUnit: "fixture-unit",
    maxUsage: 0,
    maxUsagePerSubmission: 0,
    spendUnit: "fixture-spend",
    maxSpend: 0,
    maxSpendPerSubmission: 0,
  },
  historical: [historical],
  target: [source],
  vocabulary: { originals: [terms], entityTypes: ["lamp"], relationships: [], reviewedSenses: [] },
} satisfies PilotFixture;

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function owner() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "penny-pilot-test-"));
  roots.push(root);
  const json = (name: string, value: unknown) => {
    const path = join(root, name);
    writeFileSync(path, JSON.stringify(value), { mode: 0o600, flag: "wx" });
    return path;
  };
  const input = json("fixture.json", fixture);
  const call = (...args: readonly string[]) =>
    spawnSync(process.execPath, [entry, ...args], {
      cwd: root,
      env: {},
      encoding: "utf8",
      timeout: 10_000,
    });
  const database = join(root, "ingestion-runs", "checkpoints.sqlite");
  return { root, json, input, call, database, path: (name: string) => join(root, name) };
}

function commandResult(command: ReturnType<ReturnType<typeof owner>["call"]>, status = 0): unknown {
  expect(command.error).toBeUndefined();
  expect(command.status, command.stderr).toBe(status);
  if (command.stdout) return JSON.parse(command.stdout);
}

function request(index: number, input = fixture) {
  const { requests } = describeOfflinePilot(input);
  const result = requests[index];
  if (!result) throw new Error("Missing synthetic request");
  return result;
}

function replyFor(
  index: number,
  { withCandidate = false, inputPin = request(index).inputPin } = {}
) {
  const { section, requestRef } = request(index);
  const range = {
    start: Buffer.byteLength(firstHeading),
    end: Buffer.byteLength(firstHeading + quote),
  };
  const proposals = !withCandidate
    ? []
    : [
        {
          kind: "sense",
          id: "synthetic-lamp",
          label: "Écho",
          definition,
          scope: "room",
          entityType: "lamp",
          evidence: [
            {
              role: "support",
              sectionId: section.sectionId,
              path: source.path,
              digest: source.digest,
              quote,
              section: range,
              absolute: range,
            },
          ],
        },
      ];
  return {
    requestRef,
    responseText: JSON.stringify(
      { version: 1, namespace: fixture.namespace, inputPin, proposals },
      null,
      2
    ),
  };
}

function snapshot(root: string): unknown {
  const store = openProcessorRunStore(root, fixture.runId);
  try {
    return store.load(fixture.runId);
  } finally {
    store.close();
  }
}

async function inspect(root: string) {
  const result = await runOfflinePilot(fixture, root, { action: "inspect" });
  if (result.status !== "available" || !result.resumePoint)
    throw new Error("Missing preview point");
  return result.resumePoint;
}

function reviewQuote({ path, digest, text }: typeof source, excerpt: string) {
  const start = text.indexOf(excerpt);
  if (start < 0) throw new Error("Missing exact synthetic review quote");
  return { path, digest, start, end: start + excerpt.length, quote: excerpt };
}

function proposalLedger(disposition: "keep" | "qualify" = "qualify") {
  const { pin, delta } = preparePilot(fixture);
  const historyId = "synthetic-proposal-batch";
  const readReference = randomUUID();
  const issued = new Map<string, { intent: ReviewIntent; actor: VerifiedActor }>();
  const readable = new Set<string>();
  const terms = {
    subject: { term: "Écho", sense: "test-lamp", type: "entity" },
    predicate: { term: "lights", sense: "test-lighting", type: "relation" },
    object: { term: "space", sense: "test-space", type: "entity" },
  };
  const termApproved = vi.fn((term: TermSense) =>
    Object.values(terms).some((exact) => isDeepStrictEqual(exact, term))
  );
  const { corpusPin, vocabularyPin } = delta.target;
  const history = createReviewHistory(historyId, {
    verify(reference, intent) {
      const grant = issued.get(reference);
      if (grant && isDeepStrictEqual(grant.intent, intent)) return grant.actor;
    },
    canRead: (reference, target) =>
      reference === readReference &&
      target.historyId === historyId &&
      readable.has(target.pin) &&
      (target.action === "read-record" || target.corpusPin === corpusPin) &&
      target.vocabularyPin === vocabularyPin,
    current: () => ({
      corpusPin,
      vocabularyPin,
      sourceText: (path) => (path === source.path ? source.text : undefined),
      termApproved,
    }),
  });
  function issue(intent: ReviewIntent, who: "author" | "reviewer") {
    const reference = randomUUID();
    issued.set(reference, {
      intent: structuredClone(intent),
      actor: { principalId: who, controlId: `${who}-control`, capacity: "human" },
    });
    return reference;
  }
  function submit(draft: RevisionDraft) {
    const intent = proposalIntent(historyId, draft);
    if (!intent) throw new Error("Missing exact proposal intent");
    const revisionPin = history.appendRevision(draft, issue(intent, "author"));
    if (!revisionPin) throw new Error("Synthetic proposal was not admitted to the journal");
    readable.add(revisionPin);
    const record = history.read(revisionPin, readReference);
    if (record?.kind !== "revision") throw new Error("Missing recorded synthetic proposal");
    return record;
  }
  function decide(revision: RevisionRecord, decision: DecisionIntent["decision"]) {
    const intent: DecisionIntent = {
      kind: "review",
      historyId,
      revisionPin: revision.pin,
      previous: null,
      scope: revision.scope,
      corpusPin: revision.corpusPin,
      vocabularyPin: revision.vocabularyPin,
      disposition: revision.disposition,
      decision,
      reason: "Synthetic independent review",
    };
    const decisionPin = history.appendDecision(intent, issue(intent, "reviewer"));
    if (!decisionPin) throw new Error("Missing authenticated decision");
    readable.add(decisionPin);
    return decisionPin;
  }
  const historicalDraft: RevisionDraft = {
    ...terms,
    previous: null,
    scope: "synthetic-space",
    evidence: { support: [reviewQuote(historical, oldQuote)], context: [], contrary: [] },
    corpusPin: delta.historical.corpusPin,
    vocabularyPin: delta.historical.vocabularyPin,
    disposition: "add",
    reason: "Synthetic historical assertion",
  };
  const prior = submit(historicalDraft);
  const assertions = [{ revisionPin: prior.pin, decisionPin: decide(prior, "accept") }];
  const draft: RevisionDraft = {
    ...historicalDraft,
    previous: prior.pin,
    corpusPin,
    vocabularyPin,
    disposition,
    scope: disposition === "qualify" ? "synthetic-room-only" : prior.scope,
    reason: "Synthetic proposed assertion",
    evidence: { support: [reviewQuote(source, quote)], context: [], contrary: [] },
  };
  const revision = submit(draft);
  function examination(record: RevisionRecord, evidence = record.evidence): RecheckScan {
    const plan = planDependencyRecheck(delta, prior, record);
    if (!plan) throw new Error("Missing exact dependency plan");
    return {
      planPin: plan.pin,
      sources: plan.sources.map((original) => ({
        ...original,
        status: "checked",
        evidence: {
          support: evidence.support.filter(({ path }) => path === original.path),
          context: evidence.context.filter(({ path }) => path === original.path),
          contrary: evidence.contrary.filter(({ path }) => path === original.path),
        },
      })),
    };
  }
  const canRead = vi.fn(
    (reference: string, access: PreviewAccess) =>
      reference === readReference &&
      access.pin.buildId === pin.buildId &&
      access.pin.manifestDiffPin === pin.manifestDiffPin
  );
  const scan = examination(revision);
  function batch(record = revision, rechecks = [scan]) {
    return {
      history,
      readReference,
      assertions,
      proposedTarget: { revisions: [record.pin], rechecks, canRead },
    } satisfies PilotReviewBaseline;
  }
  return {
    history,
    draft,
    revision,
    decide,
    submit,
    scan,
    examination,
    batch,
    canRead,
    termApproved,
  };
}

async function startProposalPilot(root: string) {
  expect(
    await runOfflinePilot(fixture, root, {
      action: "start",
      sectionId: request(0).section.sectionId,
      readReply: () => replyFor(0, { withCandidate: true }),
    })
  ).toEqual({ status: "recorded", disposition: "results-awaiting-review" });
}

async function proposalPreview(root: string, review: PilotReviewBaseline) {
  const report = await runOfflinePilot(fixture, root, { action: "inspect" }, review);
  if (report.status !== "available" || !report.resumePoint)
    throw new Error("Missing protected proposal and its resume point");
  return { html: report.html, point: report.resumePoint };
}

function previewField(label: string, value: string | number) {
  return `<dt>${label}</dt><dd><bdi>${value}</bdi>`;
}

describe("owner-local ingestion pilot", () => {
  it("uses the actual Node CLI after restart: validates exact quoted bytes, renders proposed and pending states, and resumes only untouched work", () => {
    const { root, json, input, call, database, path } = owner();
    const describeFile = path("requests.json");
    expect(commandResult(call("describe", input, describeFile))).toEqual({ status: "available" });
    const described = readFileSync(describeFile, "utf8");
    expect(JSON.parse(described)).toEqual(describeOfflinePilot(fixture));
    expect(described).not.toContain(quote);
    expect(described).not.toContain(terms.path);
    expect(existsSync(database)).toBe(false);
    const first = request(0);
    const second = request(1);
    const reply = replyFor(0, { withCandidate: true });
    const fake = json("first-reply.json", reply);
    const prepared = prepareRun(preparePilot(fixture).input).sections.get(first.section.sectionId);
    if (!prepared) throw new Error("Missing actual processor request");
    expect(JSON.parse(prepared.body)).toEqual({
      version: 1,
      namespace: fixture.namespace,
      inputPin: first.inputPin,
      section: first.section,
      text: firstHeading + quote + "\r\n",
    });
    expect(prepared.body).not.toContain(definition);
    expect(commandResult(call("start", input, root, first.section.sectionId, fake))).toEqual({
      status: "recorded",
      disposition: "results-awaiting-review",
    });
    expect(snapshot(root)).toMatchObject({
      recorded: [
        {
          sectionId: first.section.sectionId,
          number: 1,
          responseBase64: Buffer.from(reply.responseText).toString("base64"),
        },
      ],
    });
    rmSync(fake); // Every later process must use the persisted bytes, never this response file.
    const before = readFileSync(database);
    const html = path("protected.html");
    const point = path("point.json");
    commandResult(call("preview", input, root, html));
    commandResult(call("inspect", input, root, point));
    expect(JSON.parse(readFileSync(point, "utf8"))).toMatchObject({
      pin: describeOfflinePilot(fixture).pin,
    });
    expect(readFileSync(database)).toEqual(before);
    const report = readFileSync(html, "utf8");
    expect(report).toContain("Pending candidates");
    expect(report).toContain("Écho &lt;lamp&gt; lights the room.");
    expect(report).toContain("Synthetic fake reply, not an assertion &lt;script&gt;");
    expect(report).not.toContain("<script>");
    expect(report).toContain("Edited: sample/lamp.md");
    expect(report).toContain("The comparison is a proposal.");
    expect(report).toContain("No assertion rows in this comparison.");
    expect(report).not.toContain("Current target (as observed)");
    const resultRef = report.match(/pending-candidate-v2:[a-f0-9]{64}/u)?.[0];
    expect(resultRef).toBeDefined();
    expect(lstatSync(html).mode & 0o777).toBe(0o600);
    expect(
      commandResult(call("resume", input, root, point, first.section.sectionId, fake))
    ).toEqual({ status: "existing", disposition: "results-awaiting-review" });
    expect(readFileSync(database)).toEqual(before);
    commandResult(call("start", input, root, first.section.sectionId, fake), 1);
    const secondFake = json("second-reply.json", replyFor(1));
    expect(
      commandResult(call("resume", input, root, point, second.section.sectionId, secondFake))
    ).toEqual({ status: "recorded", disposition: "valid-zero-awaiting-review" });
    commandResult(call("resume", input, root, point, second.section.sectionId, secondFake), 1);
    expect(snapshot(root)).toMatchObject({
      work: {
        entries: [
          {
            sectionId: first.section.sectionId,
            record: {
              attempts: [{ state: { kind: "finished", outcome: { resultRefs: [resultRef] } } }],
            },
          },
          {
            sectionId: second.section.sectionId,
            record: { attempts: [{ state: { kind: "finished", outcome: { resultRefs: [] } } }] },
          },
        ],
      },
    });
    const reopened = path("reopened.html");
    commandResult(call("preview", input, root, reopened));
    if (!resultRef) throw new Error("Missing candidate in preview");
    expect(readFileSync(reopened, "utf8")).toContain(resultRef);
  });

  it("refuses mismatched reply scope, fixture/point changes, ambiguous files and existing outputs", () => {
    const { root, json, input, call, database, path } = owner();
    const first = request(0);
    const second = request(1);
    const pointPath = path("point.json");
    commandResult(call("inspect", input, root, pointPath), 1);
    expect(existsSync(database)).toBe(false);
    commandResult(
      call("start", input, root, first.section.sectionId, json("wrong.json", replyFor(1))),
      1
    );
    expect(snapshot(root)).toBeUndefined();
    const malformed = json(
      "wrong-inner-pin.json",
      replyFor(0, { inputPin: second.inputPin, withCandidate: true })
    );
    expect(commandResult(call("start", input, root, first.section.sectionId, malformed))).toEqual({
      status: "recorded",
      disposition: "malformed",
    });
    const expected = readFileSync(database);
    commandResult(call("inspect", input, root, pointPath));
    const good = readFileSync(pointPath, "utf8");
    const fake = json("right.json", replyFor(1));
    const pinChanges = [
      { ...fixture, config: "changed" },
      { ...fixture, historical: [{ ...historical, revision: "changed-baseline" }] },
      { ...fixture, target: [{ ...source, revision: "changed-target" }] },
      { ...fixture, vocabulary: { ...fixture.vocabulary, entityTypes: ["other"] } },
      { ...fixture, target: [{ ...source, text: source.text + "unmatched bytes" }] },
    ];
    for (const [index, change] of pinChanges.entries()) {
      const result = call(
        "resume",
        json(`changed-${index}.json`, change),
        root,
        pointPath,
        second.section.sectionId,
        fake
      );
      expect(commandResult(result, 1)).toBeUndefined();
      expect(result.stderr).not.toContain(source.path);
      expect(readFileSync(database)).toEqual(expected);
    }
    const point: unknown = JSON.parse(good);
    if (!point || typeof point !== "object" || !("pin" in point)) throw new Error("Missing point");
    commandResult(
      call(
        "resume",
        input,
        root,
        json("changed-point.json", { pin: point.pin, checkpointRef: "other" }),
        second.section.sectionId,
        fake
      ),
      1
    );
    commandResult(call("preview", input, root, pointPath), 1);
    expect(readFileSync(pointPath, "utf8")).toBe(good);
    const symlink = path("symlink.json");
    symlinkSync(input, symlink);
    commandResult(call("describe", symlink, path("unused.json")), 1);
    chmodSync(input, 0o644);
    commandResult(call("describe", input, path("unused.json")), 1);
    chmodSync(input, 0o600);
    const duplicate = path("ambiguous.json");
    writeFileSync(
      duplicate,
      JSON.stringify(fixture).replace('{"runId":', '{"runId":"ambiguous","runId":'),
      { mode: 0o600 }
    );
    commandResult(call("describe", duplicate, path("unused.json")), 1);
    commandResult(call("inspect", input, root, path("unused.json"), fake), 2);
    expect(existsSync(path("unused.json"))).toBe(false);
    expect(readFileSync(database)).toEqual(expected);
  });

  it("reopens a persisted uncertain attempt without dispatch or rewriting its accounting", () => {
    const { root, input, call, database, path } = owner();
    const prepared = prepareRun(preparePilot(fixture).input);
    const ledger = createWorkLedger(prepared.work);
    const first = request(0).section.sectionId;
    const admission = ledger.beginAttempt(first, 1);
    if (admission.status !== "started") throw new Error("Missing in-flight fixture state");
    const store = openProcessorRunStore(root, fixture.runId);
    try {
      store.load(fixture.runId);
      store.save(fixture.runId, {
        runPin: prepared.scope.runPin,
        work: ledger.checkpoint(),
        recorded: [],
      });
    } finally {
      store.close();
    }
    const before = readFileSync(database);
    const html = path("uncertain.html");
    const point = path("uncertain.json");
    commandResult(call("preview", input, root, html));
    commandResult(call("inspect", input, root, point));
    expect(readFileSync(point, "utf8")).toBe("null\n");
    expect(readFileSync(html, "utf8")).toContain(
      "<dt>Attempts with uncertain usage or spend</dt><dd><bdi>1</bdi>"
    );
    expect(readFileSync(html, "utf8")).toContain("Unresolved");
    commandResult(
      call("resume", input, root, point, request(1).section.sectionId, path("no-fake.json")),
      1
    );
    expect(readFileSync(database)).toEqual(before);
    expect(snapshot(root)).toMatchObject({
      work: {
        entries: [
          {
            sectionId: first,
            record: { attempts: [{ state: { kind: "in-flight" }, usage: { uncertain: true } }] },
          },
        ],
      },
    });
  });

  it("fences two resumes of the same exact observation before the stale one can write", async () => {
    const { root } = owner();
    await runOfflinePilot(fixture, root, {
      action: "start",
      sectionId: request(0).section.sectionId,
      readReply: () => replyFor(0),
    });
    const point = await inspect(root);
    const second = request(1).section.sectionId;
    const third = request(2).section.sectionId;
    const nested = vi.fn(() =>
      runOfflinePilot(fixture, root, {
        action: "resume",
        point,
        sectionId: second,
        readReply: () => replyFor(1),
      })
    );
    const stale = await runOfflinePilot(fixture, root, {
      action: "resume",
      point,
      sectionId: third,
      readReply: () => {
        void nested(); // The competing process-equivalent handle persists dispatch intent synchronously.
        return replyFor(2);
      },
    });
    expect(stale).toEqual({ status: "storage-error" });
    const firstResult = nested.mock.results[0];
    if (firstResult?.type !== "return") throw new Error("Missing competing writer");
    await expect(firstResult.value).resolves.toEqual({
      status: "recorded",
      disposition: "valid-zero-awaiting-review",
    });
    const report = await runOfflinePilot(fixture, root, { action: "inspect" });
    expect(report).toMatchObject({ status: "available", attempts: 2, uncertainAttempts: 0 });
    expect(snapshot(root)).toMatchObject({
      work: { entries: [expect.anything(), { sectionId: second }] },
    });
  });

  it("admits only actual separately authenticated historical review records, never a current assertion", async () => {
    const { root } = owner();
    const { delta } = preparePilot(fixture);
    const historyId = "synthetic-review-history";
    const authorRef = randomUUID();
    const reviewerRef = randomUUID();
    const readerRef = randomUUID();
    const { corpusPin, vocabularyPin } = delta.historical;
    const term = { term: "lamp", sense: "fixture-lamp", type: "entity" };
    const draft: RevisionDraft = {
      previous: null,
      subject: term,
      predicate: { term: "lights", sense: "fixture-lighting", type: "relation" },
      object: { term: "hall", sense: "fixture-hall", type: "entity" },
      scope: "sample",
      evidence: {
        support: [
          {
            quote: oldQuote,
            path: historical.path,
            digest: historical.digest,
            start: oldHeading.length,
            end: oldHeading.length + oldQuote.length,
          },
        ],
        context: [],
        contrary: [],
      },
      reason: "Synthetic historical case",
      corpusPin,
      vocabularyPin,
      disposition: "add",
    };
    const propose = proposalIntent(historyId, draft);
    if (!propose) throw new Error("Missing synthetic review intent");
    const decisions = new Map<string, DecisionIntent>();
    const current = vi.fn(() => undefined);
    let readerAuthorized = true;
    const history = createReviewHistory(historyId, {
      verify(reference, intent) {
        if (reference === authorRef && isDeepStrictEqual(intent, propose))
          return { principalId: "author", controlId: "author-control", capacity: "human" };
        if (isDeepStrictEqual(intent, decisions.get(reference)))
          return { principalId: "reviewer", controlId: "reviewer-control", capacity: "human" };
      },
      canRead: (reference, target) =>
        readerAuthorized &&
        reference === readerRef &&
        target.historyId === historyId &&
        target.corpusPin === corpusPin &&
        target.vocabularyPin === vocabularyPin &&
        target.action === "read-record",
      current,
    });
    expect(history.appendRevision(draft, reviewerRef)).toBeUndefined();
    const revisionPin = history.appendRevision(draft, authorRef);
    if (!revisionPin) throw new Error("Missing authenticated revision");
    const decide: DecisionIntent = {
      kind: "review",
      historyId,
      revisionPin,
      previous: null,
      scope: draft.scope,
      corpusPin,
      vocabularyPin,
      disposition: "add",
      decision: "accept",
      reason: "Historical synthetic review",
    };
    decisions.set(reviewerRef, decide);
    expect(history.appendDecision(decide, authorRef)).toBeUndefined();
    const decisionPin = history.appendDecision(decide, reviewerRef);
    if (!decisionPin) throw new Error("Missing independently authenticated decision");
    await runOfflinePilot(fixture, root, {
      action: "start",
      sectionId: request(0).section.sectionId,
      readReply: () => replyFor(0, { withCandidate: true }),
    });
    const review = { history, assertions: [{ revisionPin, decisionPin }] };
    await expect(
      runOfflinePilot(
        fixture,
        root,
        { action: "inspect" },
        { ...review, readReference: decisionPin }
      )
    ).resolves.toEqual({ status: "withheld" });
    const report = await runOfflinePilot(
      fixture,
      root,
      { action: "inspect" },
      { ...review, readReference: readerRef }
    );
    if (report.status !== "available") throw new Error("Missing protected historical report");
    expect(report.html).toContain(oldQuote);
    expect(report.html).toContain("Historical baseline");
    expect(report.html).toContain("Change 1: omitted");
    expect(report.html).toContain("<dt>Recheck status</dt><dd><bdi>incomplete</bdi>");
    expect(report.html).toContain("Pending candidates");
    expect(report.html).not.toContain("Current target (as observed)");
    expect(report.html).not.toContain(readerRef);
    expect(current).not.toHaveBeenCalled();
    const readReply = vi.fn(() => replyFor(1));
    await expect(
      runOfflinePilot(fixture, root, {
        action: "resume",
        point: report.resumePoint,
        sectionId: request(1).section.sectionId,
        readReply,
      })
    ).resolves.toEqual({ status: "withheld" });
    expect(readReply).not.toHaveBeenCalled();
    await expect(
      runOfflinePilot(
        fixture,
        root,
        {
          action: "resume",
          point: report.resumePoint,
          sectionId: request(1).section.sectionId,
          readReply() {
            readerAuthorized = false;
            return replyFor(1);
          },
        },
        { ...review, readReference: readerRef }
      )
    ).resolves.toEqual({ status: "withheld" });
    expect(snapshot(root)).toMatchObject({
      work: { entries: [{ sectionId: request(0).section.sectionId }] },
    });
  });

  it.each([
    { disposition: "keep", change: "evidence-changed", scope: "synthetic-space" },
    { disposition: "qualify", change: "qualified", scope: "synthetic-room-only" },
  ] as const)(
    "compares the actually reviewed $change proposal without publishing it",
    async ({ disposition, change, scope }) => {
      const { root, database } = owner();
      const ledger = proposalLedger(disposition);
      const decision = ledger.decide(ledger.revision, "accept");
      const batch = ledger.batch();
      await startProposalPilot(root);
      const before = readFileSync(database);
      const { html, point } = await proposalPreview(root, batch);
      expect(html).toContain(`Change 1: ${change}`);
      expect(html).toContain(previewField("Scope", scope));
      expect(html).toContain(previewField("Revision ref", ledger.revision.pin));
      expect(html).toContain(previewField("Decision ref", decision));
      expect(html).toContain(previewField("Recheck plan ref", ledger.scan.planPin));
      expect(html).toContain(previewField("Recheck status", "complete"));
      expect(html).toContain(previewField("Sources checked", 2)); // Source and vocabulary original.
      expect(html).toContain("<h3>Recheck findings</h3>");
      expect(html).toContain(oldQuote);
      expect(html).toContain("Écho &lt;lamp&gt; lights the room.");
      expect(html).toContain(previewField("All comparison rows eligible (advisory)", "Yes"));
      expect(html).toContain(
        "The comparison is a proposal. It does not establish actual current state or authorize publication."
      );
      expect(html).toContain("Pending candidates");
      expect(html).toContain(previewField("Status", "Results awaiting review"));
      expect(html).not.toContain("Current target (as observed)");
      expect(html).not.toContain(batch.readReference);
      expect(JSON.stringify(point)).not.toContain(batch.readReference);
      expect(readFileSync(database)).toEqual(before);
      expect(ledger.history.eligibility(ledger.revision.pin, batch.readReference)).toEqual({
        status: "eligible",
        decisionPin: decision,
        disposition,
      });
    }
  );

  it("retains a complete recheck but does not turn absent or declined review into approval", async () => {
    const { root } = owner();
    const ledger = proposalLedger();
    const batch = ledger.batch();
    await startProposalPilot(root);
    const pending = await proposalPreview(root, batch);
    expect(pending.html).toContain(previewField("Recheck status", "complete"));
    expect(pending.html).toContain(previewField("Review eligibility", "pending"));
    expect(pending.html).toContain(previewField("Advisory outcome", "review-required"));
    expect(pending.html).toContain(previewField("All comparison rows eligible (advisory)", "No"));
    const decision = ledger.decide(ledger.revision, "withhold");
    const declined = await proposalPreview(root, batch);
    expect(declined.html).toContain(previewField("Decision ref", decision));
    expect(declined.html).toContain(previewField("Review eligibility", "withheld"));
    expect(declined.html).toContain(previewField("Eligibility reason", "declined"));
    expect(declined.html).toContain(previewField("Advisory outcome", "ineligible"));
  });

  it("binds proposal revision and recorded evidence separately to the point and rechecks access before using it", async () => {
    const { root, database, call, json, input } = owner();
    const ledger = proposalLedger();
    ledger.decide(ledger.revision, "accept");
    const batch = ledger.batch();
    await startProposalPilot(root);
    const { point } = await proposalPreview(root, batch);
    const before = readFileSync(database);
    const readReply = vi.fn(() => replyFor(1));
    const resume = {
      action: "resume",
      point,
      sectionId: request(1).section.sectionId,
      readReply,
    } as const;
    const alternateEvidence: Evidence = {
      support: [reviewQuote(source, "lights the room.")],
      context: [],
      contrary: [],
    };
    const alteredScan = ledger.examination(ledger.revision, alternateEvidence);
    expect(alteredScan.planPin).toBe(ledger.scan.planPin);
    const altered = ledger.batch(ledger.revision, [alteredScan]);
    const different = await proposalPreview(root, altered);
    expect(different.html).toContain(previewField("Recheck status", "complete"));
    expect(different.html).toContain(previewField("Advisory outcome", "review-required"));
    expect(different.point.checkpointRef).toBe(point.checkpointRef);
    expect(different.point.pin.comparisonId).not.toBe(point.pin.comparisonId);
    await expect(runOfflinePilot(fixture, root, resume, altered)).resolves.toEqual({
      status: "withheld",
    });
    commandResult(
      call(
        "resume",
        input,
        root,
        json("proposed-point.json", point),
        resume.sectionId,
        json("second-reply.json", replyFor(1))
      ),
      1
    );
    expect(readReply).not.toHaveBeenCalled();

    // Change the host's examined evidence after the first admission check, during reply loading.
    const replaceRecheck = vi.fn(() => {
      batch.proposedTarget.rechecks[0] = alteredScan;
      return replyFor(1);
    });
    await expect(
      runOfflinePilot(fixture, root, { ...resume, readReply: replaceRecheck }, batch)
    ).resolves.toEqual({ status: "withheld" });
    expect(replaceRecheck).toHaveBeenCalledOnce();
    batch.proposedTarget.rechecks[0] = ledger.scan;

    const gate = ledger.canRead.getMockImplementation();
    if (!gate) throw new Error("Missing synthetic owner gate");
    const exactAccess = { action: "resume", ...point } as const;
    ledger.canRead.mockImplementation(
      (ref, access) => gate(ref, access) && access.action === "preview"
    );
    await expect(runOfflinePilot(fixture, root, resume, batch)).resolves.toEqual({
      status: "withheld",
    });
    expect(readReply).not.toHaveBeenCalled();
    ledger.canRead.mockImplementation(gate);
    ledger.termApproved.mockImplementationOnce(() => {
      // Authorization is withdrawn during real journal eligibility, after the diff read began.
      ledger.canRead.mockReturnValue(false);
      return true;
    });
    await expect(runOfflinePilot(fixture, root, { action: "inspect" }, batch)).resolves.toEqual({
      status: "withheld",
    });
    await expect(runOfflinePilot(fixture, root, resume, batch)).resolves.toEqual({
      status: "withheld",
    });
    expect(readReply).not.toHaveBeenCalled();
    expect(readFileSync(database)).toEqual(before);

    ledger.canRead.mockImplementation(gate);
    await expect(runOfflinePilot(fixture, root, resume, batch)).resolves.toEqual({
      status: "recorded",
      disposition: "valid-zero-awaiting-review",
    });
    expect(readReply).toHaveBeenCalledOnce();
    expect(ledger.canRead).toHaveBeenCalledWith(batch.readReference, exactAccess);
    const refreshed = await proposalPreview(root, batch);
    expect(refreshed.point.checkpointRef).not.toBe(point.checkpointRef);
    const revised = ledger.submit({
      ...ledger.draft,
      previous: ledger.revision.pin,
      disposition: "keep",
      evidence: alternateEvidence,
    });
    const newBatch = ledger.batch(revised, [ledger.examination(revised)]);
    const newPreview = await proposalPreview(root, newBatch);
    expect(newPreview.html).toContain(previewField("Revision ref", revised.pin));
    expect(newPreview.html).toContain(previewField("Eligibility reason", "review-required"));
    expect(newPreview.point.checkpointRef).toBe(refreshed.point.checkpointRef);
    expect(newPreview.point.pin.comparisonId).not.toBe(refreshed.point.pin.comparisonId);
    await expect(
      runOfflinePilot(
        fixture,
        root,
        { ...resume, point: refreshed.point, sectionId: request(2).section.sectionId },
        newBatch
      )
    ).resolves.toEqual({ status: "withheld" });
    expect(readReply).toHaveBeenCalledOnce();
  });

  it("does not treat a different plan or a partial scan as coverage, and refuses ambiguous scans", async () => {
    const { root } = owner();
    const ledger = proposalLedger();
    ledger.decide(ledger.revision, "accept");
    await startProposalPilot(root);
    const { scan, revision } = ledger;
    const checked = scan.sources[0];
    if (!checked || checked.status !== "checked") throw new Error("Missing examined source");
    for (const rechecks of [
      [],
      [{ ...scan, planPin: "another-plan" }],
      [{ ...scan, sources: [checked] }],
      [{ ...scan, sources: [checked, checked] }],
    ]) {
      const { html } = await proposalPreview(root, ledger.batch(revision, rechecks));
      expect(html).toContain(previewField("Recheck status", "incomplete"));
      expect(html).toContain(previewField("Recheck reason", "coverage"));
      expect(html).toContain(previewField("All comparison rows eligible (advisory)", "No"));
    }
    const mismatched = ledger.examination(revision, {
      support: [{ ...reviewQuote(source, quote), quote: quote.toUpperCase() }],
      context: [],
      contrary: [],
    });
    const { html } = await proposalPreview(root, ledger.batch(revision, [mismatched]));
    expect(html).toContain(previewField("Recheck reason", "current-evidence"));
    expect(html).not.toContain("<h3>Recheck findings</h3>");
    for (const rechecks of [
      [scan, scan],
      [{ ...scan, sources: [checked, checked, checked] }],
      [
        {
          ...scan,
          sources: [{ path: checked.path, digest: checked.digest, status: "withheld" as const }],
        },
      ],
    ]) {
      await expect(
        runOfflinePilot(fixture, root, { action: "inspect" }, ledger.batch(revision, rechecks))
      ).resolves.toEqual({ status: "withheld" });
    }
  });

  it("withholds a reopened report if the persisted candidate body no longer matches the recorded refs", () => {
    const { root, json, input, call, path } = owner();
    const { section } = request(0);
    const reply = replyFor(0, { withCandidate: true });
    commandResult(call("start", input, root, section.sectionId, json("reply.json", reply)));
    const store = openProcessorRunStore(root, fixture.runId);
    try {
      const restored = store.load(fixture.runId);
      if (!Value.Check(checkpointHeader, restored)) throw new Error("Missing initial checkpoint");
      const work = reopenWorkLedger(
        prepareRun(preparePilot(fixture).input).work,
        restored.work
      ).checkpoint();
      // This is a valid store save; only the processor can detect the semantic mismatch.
      const responseBase64 = Buffer.from(
        reply.responseText.replace("Synthetic fake reply", "Different fake reply")
      ).toString("base64");
      store.save(fixture.runId, {
        runPin: restored.runPin,
        work,
        recorded: [{ sectionId: section.sectionId, number: 1, responseBase64 }],
      });
    } finally {
      store.close();
    }
    const output = path("corrupt.html");
    commandResult(call("preview", input, root, output), 1);
    expect(existsSync(output)).toBe(false);
  });

  it("records lost fake delivery as uncertain and keeps an earlier pending result after restart", () => {
    const { root, json, input, call, path, database } = owner();
    const first = request(0);
    const second = request(1);
    const firstReply = json("first-reply.json", replyFor(0, { withCandidate: true }));
    commandResult(call("start", input, root, first.section.sectionId, firstReply));
    const point = path("point.json");
    commandResult(call("inspect", input, root, point));
    const lost = json("lost.json", { requestRef: second.requestRef, interrupted: true });
    expect(
      commandResult(call("resume", input, root, point, second.section.sectionId, lost), 1)
    ).toEqual({ status: "unresolved", disposition: "unresolved" });
    const before = readFileSync(database);
    const report = path("recovered.html");
    commandResult(call("preview", input, root, report));
    const html = readFileSync(report, "utf8");
    expect(html).toContain("Écho &lt;lamp&gt; lights the room.");
    expect(html).toContain("<dt>Attempts with uncertain usage or spend</dt><dd><bdi>1</bdi>");
    expect(html).toContain("No resume checkpoint was supplied.");
    commandResult(call("resume", input, root, point, second.section.sectionId, lost), 1);
    expect(readFileSync(database)).toEqual(before);
  });
});
