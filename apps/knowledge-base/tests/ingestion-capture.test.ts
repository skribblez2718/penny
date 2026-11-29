import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  captureInventory,
  type CaptureManifest,
  type CaptureOriginal,
  type CapturePin,
  type CaptureSourceKey,
} from "../src/ingestion/capture.js";
import { createWorkLedger, reopenWorkLedger } from "../src/ingestion/work.js";

function fixture(path: string): CaptureSourceKey {
  return { namespace: "fixture", path };
}

function penny(path: string): CaptureSourceKey {
  return { namespace: "penny", path };
}

function installed(path: string, name = "synthetic", version = "1.2.3"): CaptureSourceKey {
  return {
    namespace: "package",
    packageName: `@earendil-works/${name}`,
    packageVersion: version,
    path,
  };
}

function original(
  key: CaptureSourceKey,
  content: string | Uint8Array,
  role: CapturePin["role"] = "source",
  revision = "test-r1"
): CaptureOriginal {
  const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  return {
    key,
    role,
    revision,
    bytes,
    byteLength: bytes.byteLength,
    digest: createHash("sha256").update(bytes).digest("hex"),
  };
}

function manifest(kind: CaptureManifest["kind"], ...originals: CaptureOriginal[]): CaptureManifest {
  return {
    kind,
    members: originals.map(({ key, role, revision, digest, byteLength }) => ({
      key,
      role,
      revision,
      digest,
      byteLength,
    })),
  };
}

function present<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("Missing expected synthetic capture item");
  return value;
}

const buildPins = {
  baseline: "baseline-1",
  config: "config-1",
  corpus: "corpus-1",
  vocabulary: "vocabulary-1",
};

describe("offline inventory capture", () => {
  it("captures exact originals and disjoint heading sections without interpreting links", () => {
    const preamble = "\uFEFFIntro 😺\r\n\r\n";
    const parent = "# Parent\r\nA\r\n";
    const childHeading = "Child β\r\n-------\r\n";
    const child =
      childHeading +
      "```md\r\n# Not a heading\r\n```\r\n" +
      "[missing](not-enrolled.md)\r\n[external](https://example.invalid/no-fetch)\r\n";
    const sibling = "# End\rNo newline";
    const text = preamble + parent + child + sibling;
    const guide = original(fixture("closed/guide.md"), text);
    const dictionary = original(
      fixture("closed/terms.md"),
      "# Unit\nA synthetic definition.\n",
      "vocabulary"
    );
    const empty = original(fixture("closed/zero.md"), "");
    const trusted = manifest("fixture", dictionary, guide, empty);
    const capture = captureInventory(trusted, [empty, guide, dictionary]);

    const document = present(capture.documents[0]);
    expect(capture.documents.map((doc) => [doc.path, doc.pin.role])).toEqual([
      ["closed/guide.md", "source"],
      ["closed/terms.md", "vocabulary"],
      ["closed/zero.md", "source"],
    ]);
    expect(document).toMatchObject({
      text,
      digest: guide.digest,
      locator: {
        start: 0,
        end: text.length,
        byteStart: 0,
        byteEnd: Buffer.byteLength(text),
        startLine: 1,
        endLine: 13,
      },
    });
    const sections = capture.sections.filter((section) => section.documentId === document.id);
    expect(sections.map(({ heading, level }) => [heading, level])).toEqual([
      [null, null],
      ["Parent", 1],
      ["Child β", 2],
      ["End", 1],
    ]);
    expect(sections.map(({ locator: { startLine, endLine } }) => [startLine, endLine])).toEqual([
      [1, 2],
      [3, 4],
      [5, 11],
      [12, 13],
    ]);
    expect(sections.map(({ locator }) => capture.resolveLocator(document.pin, locator))).toEqual(
      [preamble, parent, child, sibling].map((part) => Buffer.from(part))
    );
    expect(capture.resolveLocator(document.pin, present(sections[2]).headingLocator)).toEqual(
      Buffer.from(childHeading)
    );
    expect(capture.resolveLocator(document.pin, document.locator)).toEqual(guide.bytes);
    const emptySection = present(capture.sections.at(-1));
    expect(emptySection).toMatchObject({
      heading: null,
      headingLocator: null,
      locator: { start: 0, end: 0, byteStart: 0, byteEnd: 0, startLine: 1, endLine: 1 },
    });

    const work = { pins: buildPins, documents: capture.documents, sections: capture.sections };
    const ledger = createWorkLedger(work);
    expect(ledger.coverage().dispositions.untouched).toBe(6);
    const reordered = captureInventory(manifest("fixture", empty, guide, dictionary), [
      dictionary,
      guide,
      empty,
    ]);
    expect(
      reopenWorkLedger({ pins: buildPins, ...reordered }, ledger.checkpoint()).coverage()
    ).toEqual(ledger.coverage());
  });

  it("keeps Penny and installed package originals in disjoint namespaces", () => {
    const local = original(penny("docs/agents/topic.md"), "# Local\n");
    const a = original(installed("README.md", "sdk-a"), "# SDK A\n");
    const b = original(installed("README.md", "sdk-b"), "# SDK B\n");
    const nested = original(installed("docs/reference/topic.md", "sdk-a"), "# Reference\n");
    const capture = captureInventory(manifest("release", a, b, local, nested), [
      local,
      nested,
      b,
      a,
    ]);
    expect(
      capture.documents.map(({ path, pin, locator }) => [path, pin.key.path, locator.path])
    ).toEqual([
      ["docs/agents/topic.md", "docs/agents/topic.md", "docs/agents/topic.md"],
      [
        "package:@earendil-works/sdk-a@1.2.3/README.md",
        "README.md",
        "package:@earendil-works/sdk-a@1.2.3/README.md",
      ],
      [
        "package:@earendil-works/sdk-a@1.2.3/docs/reference/topic.md",
        "docs/reference/topic.md",
        "package:@earendil-works/sdk-a@1.2.3/docs/reference/topic.md",
      ],
      [
        "package:@earendil-works/sdk-b@1.2.3/README.md",
        "README.md",
        "package:@earendil-works/sdk-b@1.2.3/README.md",
      ],
    ]);
    expect(
      createWorkLedger({ pins: buildPins, ...capture }).coverage().dispositions.untouched
    ).toBe(4);
    const readmeA = present(capture.documents[1]);
    const readmeB = present(capture.documents[3]);
    expect(capture.resolveLocator(readmeA.pin, readmeA.locator)).toEqual(a.bytes);
    expect(capture.resolveLocator(readmeB.pin, readmeA.locator)).toBeUndefined();
  });

  const offLimits: [CaptureManifest["kind"], CaptureSourceKey][] = [
    ["fixture", fixture("docs/penny/protocol.md")],
    ["fixture", fixture("closed/../guide.md")],
    ["fixture", fixture("closed/terms.json")],
    ["fixture", penny("docs/agents/guide.md")],
    ["release", fixture("closed/guide.md")],
    ["release", penny("docs/penny/protocol.md")],
    ["release", penny("docs/agents/../penny/protocol.md")],
    ["release", penny("docs/agents/%2e%2e/penny/protocol.md")],
    ["release", penny("docs/humans/guide.md")],
    ["release", installed("docs/penny/protocol.md")],
    ["release", installed("examples/tutorial.md")],
    ["release", installed("docs/examples/tutorial.md")],
    ["release", installed("docs/src/explanation.md")],
    ["release", installed("docs/code/tool.md")],
    ["release", installed("docs/src.ts")],
    ["release", installed("docs/guide.backup.md")],
    ["release", installed("README.md", "sdk", "latest")],
    [
      "release",
      {
        namespace: "package",
        packageName: "@elsewhere/sdk",
        packageVersion: "1.2.3",
        path: "README.md",
      },
    ],
  ];
  it.each(offLimits)("refuses off-limits %s input even if the caller pins %j", (kind, key) => {
    const outside = original(key, "# Synthetic\n");
    expect(() => captureInventory(manifest(kind, outside), [outside])).toThrow(
      "Invalid capture manifest member"
    );
  });

  it.each(["fixture", "release"] satisfies CaptureManifest["kind"][])(
    "requires exact %s membership and rejects renamed evaluator data",
    (kind) => {
      const key = (name: string) =>
        kind === "fixture" ? fixture(`closed/${name}.md`) : penny(`docs/agents/${name}.md`);
      const a = original(key("a"), "# A\n");
      const b = original(key("b"), "# B\n", "vocabulary");
      const trusted = manifest(kind, a, b);
      expect(() => captureInventory(trusted, [a])).toThrow("inventory size");
      expect(() => captureInventory(trusted, [a, b, a])).toThrow("inventory size");
      expect(() => captureInventory(trusted, [a, a])).toThrow("Duplicate capture original path");
      expect(() =>
        captureInventory(manifest(kind, a, { ...a, revision: "test-r2" }), [a, b])
      ).toThrow("Duplicate capture manifest path");

      const renamed = original(
        key("ordinary-guidance"),
        "# Synthetic assessor outcomes rewritten as Markdown\n"
      );
      expect(() => captureInventory(trusted, [a, renamed])).toThrow("manifest pin");
      const impersonated = original(b.key, "# C\n", b.role, b.revision);
      expect(() => captureInventory(trusted, [a, impersonated])).toThrow("manifest pin");
      expect(() => captureInventory(trusted, [a, { ...b, bytes: impersonated.bytes }])).toThrow(
        "digest mismatch"
      );
    }
  );

  it("rejects extra or invalid fields, bad bytes, and malformed UTF-8", () => {
    const valid = original(fixture("guide.md"), "# Hi\n");
    const trusted = manifest("fixture", valid);
    const item = present(trusted.members[0]);
    const variants: unknown[] = [
      { ...valid, roles: ["evaluator"] },
      { ...valid, role: "evaluator" },
      { ...valid, role: "vocabulary" },
      { ...valid, revision: "test-r2" },
      { ...valid, key: { ...valid.key, evaluator: true } },
      { ...valid, digest: "F".repeat(64) },
      { ...valid, bytes: [35, 32, 72, 105, 10] },
      { ...valid, bytes: new Uint8Array(0) },
      Object.defineProperty({ ...valid }, "note", { value: "extra" }),
    ];
    for (const variant of variants) expect(() => captureInventory(trusted, [variant])).toThrow();
    expect(() => captureInventory(trusted, Object.assign([valid], { notes: "extra" }))).toThrow(
      "inventory size or shape"
    );
    const badPin = { ...trusted, members: [{ ...item, notes: "extra" }] };
    const badManifest = { ...trusted, notes: "extra" };
    expect(() => captureInventory(badPin, [valid])).toThrow("Invalid capture manifest member");
    expect(() => captureInventory(badManifest, [valid])).toThrow("Invalid capture manifest");
    const invalidUtf8 = original(valid.key, new Uint8Array([0xc0, 0xaf]));
    expect(() => captureInventory(manifest("fixture", invalidUtf8), [invalidUtf8])).toThrow(
      "not valid UTF-8"
    );
  });

  it("resolves history only against its exact source pin and canonical coordinates", () => {
    const savedOriginal = original(installed("README.md"), "😺");
    const snapshot = captureInventory(manifest("release", savedOriginal), [savedOriginal]);
    const { pin, locator } = present(snapshot.documents[0]);
    const saved = structuredClone({ pin, locator });
    const bytes = present(snapshot.resolveLocator(saved.pin, saved.locator));
    expect(bytes).toEqual(savedOriginal.bytes);
    bytes.fill(0);
    savedOriginal.bytes.fill(0);
    expect(snapshot.resolveLocator(saved.pin, saved.locator)).toEqual(Buffer.from("😺"));
    expect(
      snapshot.resolveLocator(saved.pin, { ...locator, start: 1, byteStart: 1 })
    ).toBeUndefined();
    expect(snapshot.resolveLocator(saved.pin, { ...locator, byteEnd: 2 })).toBeUndefined();
    expect(snapshot.resolveLocator(saved.pin, { ...locator, endLine: 2 })).toBeUndefined();
    expect(snapshot.resolveLocator(saved.pin, { ...locator, path: "README.md" })).toBeUndefined();
    expect(snapshot.resolveLocator(saved.pin, { ...locator, end: 3 })).toBeUndefined();
    expect(
      snapshot.resolveLocator({ ...saved.pin, notes: "extra" }, saved.locator)
    ).toBeUndefined();

    const changed = [
      original(installed("README.md"), "😺", "source", "test-r2"),
      original(installed("README.md"), "😺", "vocabulary"),
      original(installed("README.md", "synthetic", "1.2.4"), "😺"),
      original(installed("README.md"), "😸"),
    ];
    const checkpoint = createWorkLedger({ pins: buildPins, ...snapshot }).checkpoint();
    for (const entry of changed) {
      const later = captureInventory(manifest("release", entry), [entry]);
      expect(later.resolveLocator(saved.pin, saved.locator)).toBeUndefined();
      expect(() => reopenWorkLedger({ pins: buildPins, ...later }, checkpoint)).toThrow();
    }
  });
});

describe("all-original parity for each arm", () => {
  it.each(["fixture", "release"] satisfies CaptureManifest["kind"][])(
    "checks every byte and every member in each %s arm",
    (kind) => {
      const guideKey = kind === "fixture" ? fixture("a.md") : penny("docs/agents/a.md");
      const termsKey = kind === "fixture" ? fixture("b.md") : installed("docs/terms.md");
      const guide = original(guideKey, "\uFEFF# Guide\r\nAn untouched sample.\r\n");
      const sampledPrefix = "# Term\r\nDefinition.\r\n";
      const vocabulary = original(
        termsKey,
        `${sampledPrefix}\r\nUnsampled note: A\r\n`,
        "vocabulary"
      );
      const capture = captureInventory(manifest(kind, guide, vocabulary), [vocabulary, guide]);
      const arm = () => [
        { ...guide, bytes: Uint8Array.from(guide.bytes) },
        { ...vocabulary, bytes: Uint8Array.from(vocabulary.bytes) },
      ];
      const control = arm();
      const alternate = arm().reverse();
      expect(() => capture.assertOriginalParity(control)).not.toThrow();
      expect(() => capture.assertOriginalParity(alternate)).not.toThrow();

      // The change is outside the sampled excerpt, within a different original.
      // Keep the claimed digest the same so a metadata-only check would pass.
      const drift = {
        ...vocabulary,
        bytes: Buffer.from(`${sampledPrefix}\r\nUnsampled note: B\r\n`),
      };
      const sampleBytes = Buffer.byteLength(sampledPrefix);
      expect(drift.bytes.subarray(0, sampleBytes)).toEqual(
        vocabulary.bytes.subarray(0, sampleBytes)
      );
      expect(drift.bytes.byteLength).toBe(vocabulary.byteLength);
      expect(() => capture.assertOriginalParity([guide, drift])).toThrow("parity byte mismatch");
      expect(() =>
        capture.assertOriginalParity([guide, original(drift.key, drift.bytes, drift.role)])
      ).toThrow("manifest pin");
      expect(() => capture.assertOriginalParity([guide])).toThrow("inventory size");
      expect(() => capture.assertOriginalParity([guide, guide])).toThrow(
        "Duplicate capture original path"
      );
      expect(() => capture.assertOriginalParity(control)).not.toThrow();
    }
  );
});
