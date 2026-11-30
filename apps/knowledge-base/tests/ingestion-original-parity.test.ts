import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, vi } from "vitest";
import type { CaptureOriginal, CapturePin } from "../src/ingestion/capture.js";
import {
  checkOriginalParity as checkPair,
  type OriginalLocatorEvidence,
  type OriginalParityInput,
  type OriginalParitySample,
  type OriginalReadAccess,
  type OriginalReadAuthority,
  type OriginalReadBinding,
  type OriginalReadPort,
} from "../src/ingestion/original-parity.js";

type OriginalParityArm = "clean" | "incremental";
type ReadAccess = OriginalReadAccess<OriginalParityArm>;

function checkOriginalParity(
  input: OriginalParityInput,
  access: Readonly<Record<OriginalParityArm, Omit<ReadAccess, "arm">>>,
  authority: OriginalReadAuthority<OriginalParityArm>
) {
  return checkPair(
    input,
    [
      { ...access.clean, arm: "clean" },
      { ...access.incremental, arm: "incremental" },
    ],
    authority
  );
}

function original(key: CapturePin["key"], text: string, role: CapturePin["role"] = "source") {
  const bytes = Buffer.from(text);
  const pin: CapturePin = {
    key,
    revision: "synthetic-r1",
    role,
    byteLength: bytes.byteLength,
    digest: createHash("sha256").update(bytes).digest("hex"),
  };
  return { pin, original: { ...pin, bytes } };
}

function sampleFor(pin: CapturePin, path: string, prefix: string, excerpt: string) {
  return {
    pin,
    locator: {
      path,
      digest: pin.digest,
      start: prefix.length,
      end: prefix.length + excerpt.length,
      byteStart: Buffer.byteLength(prefix),
      byteEnd: Buffer.byteLength(prefix + excerpt),
      startLine: 2,
      endLine: 2,
    },
  } satisfies OriginalParitySample;
}

/** Two separately wired in-memory arms, not deployment or live access evidence. */
function syntheticBenchmark() {
  const vocabularyTitle = "# Term\r\n";
  const vocabularyExcerpt = "A synthetic definition.\r\n";
  const vocabularyPath = "docs/agents/synthetic-terms.md";
  const vocabulary = original(
    { namespace: "penny", path: vocabularyPath },
    vocabularyTitle + vocabularyExcerpt,
    "vocabulary"
  );
  const packageTitle = "\uFEFF# Package 😺\r\n";
  const packageExcerpt = "Exact 😺 bytes.\r\n";
  const pkg = original(
    {
      namespace: "package",
      packageName: "@earendil-works/synthetic",
      packageVersion: "1.2.3",
      path: "docs/reference/guide.md",
    },
    packageTitle + packageExcerpt + "Outside the excerpt."
  );
  const unsampled = original(
    { namespace: "penny", path: "docs/agents/unsampled.md" },
    "# Extra A\n"
  );
  const sample = [
    sampleFor(
      pkg.pin,
      "package:@earendil-works/synthetic@1.2.3/docs/reference/guide.md",
      packageTitle,
      packageExcerpt
    ),
    sampleFor(vocabulary.pin, vocabularyPath, vocabularyTitle, vocabularyExcerpt),
  ];
  const originals = [vocabulary.original, unsampled.original, pkg.original];
  const manifest = { kind: "release", members: [vocabulary.pin, unsampled.pin, pkg.pin] } as const;
  const input: OriginalParityInput = { manifest, originals, sample };
  const approvedScope = structuredClone({ manifest, sample });
  const current: Record<OriginalParityArm, string | null> = {
    clean: "clean-access-r1",
    incremental: "incremental-access-r1",
  };

  function simulatedPort(arm: OriginalParityArm, contents: readonly CaptureOriginal[]) {
    const sources = contents.map((entry) => ({ ...entry, bytes: Uint8Array.from(entry.bytes) }));
    const port = {
      readInventory: vi.fn((binding: OriginalReadBinding<OriginalParityArm>): unknown => {
        if (!portAllows(binding)) throw new Error("synthetic access refused");
        return sources;
      }),
      readLocator: vi.fn(
        (
          binding: OriginalReadBinding<OriginalParityArm>,
          selector: OriginalParitySample
        ): unknown => {
          if (!portAllows(binding)) throw new Error("synthetic access refused");
          const found = sources.find((entry) => isDeepStrictEqual(pinOf(entry), selector.pin));
          if (!found) return null;
          const { byteStart, byteEnd } = selector.locator;
          return {
            ...selector,
            bytes: found.bytes.slice(byteStart, byteEnd),
          } satisfies OriginalLocatorEvidence;
        }
      ),
    } satisfies OriginalReadPort<OriginalParityArm>;
    function portAllows(binding: OriginalReadBinding<OriginalParityArm>) {
      return binding.arm === arm && canReadOriginals(binding, port);
    }
    return port;
  }

  const clean = simulatedPort("clean", originals);
  const incremental = simulatedPort("incremental", [...originals].reverse());
  const verifiedPorts = { clean, incremental };
  const access = {
    clean: { accessRevision: "clean-access-r1", port: clean },
    incremental: { accessRevision: "incremental-access-r1", port: incremental },
  } satisfies Record<OriginalParityArm, Omit<ReadAccess, "arm">>;
  function canReadOriginals(
    binding: OriginalReadBinding<OriginalParityArm>,
    port: OriginalReadPort<OriginalParityArm>
  ) {
    return (
      verifiedPorts[binding.arm] === port &&
      current[binding.arm] === binding.accessRevision &&
      isDeepStrictEqual(binding.scope, approvedScope)
    );
  }
  const authority = { canReadOriginals: vi.fn(canReadOriginals) };
  return { input, originals, sample, current, access, authority, clean, incremental, unsampled };
}

function pinOf({ key, role, revision, byteLength, digest }: CaptureOriginal): CapturePin {
  return { key, role, revision, byteLength, digest };
}

const blocked = { status: "not-verified" };

describe("benchmark whole-original parity", () => {
  it("verifies the same release and exact package/vocabulary locators through each approved port", () => {
    const f = syntheticBenchmark();
    expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual({ status: "verified" });
    for (const arm of ["clean", "incremental"] as const) {
      const { port, accessRevision } = f.access[arm];
      const binding = {
        arm,
        accessRevision,
        scope: { manifest: f.input.manifest, sample: f.sample },
      };
      expect(port.readInventory.mock.calls).toEqual([[binding]]);
      expect(port.readLocator.mock.calls).toEqual(f.sample.map((selector) => [binding, selector]));
      expect(f.authority.canReadOriginals).toHaveBeenCalledWith(binding, port);
    }
  });

  it.each(["missing", "modified", "revision changed", "digest changed", "extra"] as const)(
    "refuses a %s unsampled original despite an unchanged sample",
    (change) => {
      const f = syntheticBenchmark();
      const unsampled = f.unsampled.original;
      const changed = {
        ...unsampled,
        bytes: Buffer.from("# Extra B\n"), // Keep the claimed digest and length to require a byte check.
      };
      expect(changed.bytes.byteLength).toBe(unsampled.byteLength);
      const inventory = f.originals.flatMap((entry) => {
        if (entry !== unsampled) return [entry];
        switch (change) {
          case "missing":
            return [];
          case "modified":
            return [changed];
          case "revision changed":
            return [{ ...entry, revision: "synthetic-r2" }];
          case "digest changed":
            return [{ ...entry, digest: "0".repeat(64) }];
          case "extra":
            return [entry, { ...entry, key: { namespace: "penny", path: "docs/agents/extra.md" } }];
        }
      });
      f.incremental.readInventory.mockReturnValue(inventory);
      expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
      expect(f.incremental.readInventory).toHaveBeenCalledOnce();
    }
  );

  it("checks bytes outside the requested locator in a sampled original", () => {
    const f = syntheticBenchmark();
    const [selector] = f.sample;
    const inventory = f.originals.map((entry) => {
      if (entry.key.namespace !== "package") return entry;
      const bytes = Buffer.from(entry.bytes);
      bytes[selector.locator.byteEnd] ^= 1;
      expect(bytes.subarray(0, selector.locator.byteEnd)).toEqual(
        entry.bytes.subarray(0, selector.locator.byteEnd)
      );
      expect(bytes).not.toEqual(entry.bytes);
      return { ...entry, bytes };
    });
    f.clean.readInventory.mockReturnValue(inventory);
    expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
    expect(f.clean.readInventory).toHaveBeenCalledOnce();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
  });

  it("does not treat matching arm results as the reference snapshot", () => {
    const f = syntheticBenchmark();
    const shortened = f.originals.filter((entry) => entry !== f.unsampled.original);
    f.clean.readInventory.mockReturnValue(shortened);
    f.incremental.readInventory.mockReturnValue(shortened);
    expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
  });

  it.each([null, "incremental-access-r2"])(
    "reads neither port when incremental access is withheld or rotated (%s)",
    (current) => {
      const f = syntheticBenchmark();
      f.current.incremental = current;
      // Evidence with a self-asserted approval is never consulted for the read decision.
      f.incremental.readInventory.mockReturnValue({ authorized: true, originals: f.originals });
      expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
      expect(f.clean.readInventory).not.toHaveBeenCalled();
      expect(f.incremental.readInventory).not.toHaveBeenCalled();
      expect(f.clean.readLocator).not.toHaveBeenCalled();
      expect(f.incremental.readLocator).not.toHaveBeenCalled();
    }
  );

  it("rejects two ports claiming the same arm before consulting access policy", () => {
    const f = syntheticBenchmark();
    expect(
      checkPair(
        f.input,
        [
          { ...f.access.clean, arm: "clean" },
          { ...f.access.incremental, arm: "clean" },
        ],
        f.authority
      )
    ).toEqual(blocked);
    expect(f.authority.canReadOriginals).not.toHaveBeenCalled();
    expect(f.clean.readInventory).not.toHaveBeenCalled();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
  });

  it("does not accept a port shared between arms or exchanged for the verified port", () => {
    const f = syntheticBenchmark();
    const shared = { ...f.access, incremental: { ...f.access.incremental, port: f.clean } };
    const swapped = {
      clean: { ...f.access.clean, port: f.incremental },
      incremental: { ...f.access.incremental, port: f.clean },
    };
    expect(checkOriginalParity(f.input, shared, f.authority)).toEqual(blocked);
    expect(checkOriginalParity(f.input, swapped, f.authority)).toEqual(blocked);
    expect(f.clean.readInventory).not.toHaveBeenCalled();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
  });

  it("stops before another read when an access revision changes midway", () => {
    const f = syntheticBenchmark();
    f.clean.readInventory.mockImplementationOnce(() => {
      f.current.incremental = "incremental-access-r2";
      return f.originals;
    });
    expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
    expect(f.clean.readInventory).toHaveBeenCalledOnce();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
    expect(f.clean.readLocator).not.toHaveBeenCalled();
  });

  it("discards valid bytes if access was revoked during the last locator read", () => {
    const f = syntheticBenchmark();
    const read = f.incremental.readLocator.getMockImplementation();
    if (!read) throw new Error("Missing synthetic locator implementation");
    f.incremental.readLocator.mockImplementation((binding, selector) => {
      const evidence = read(binding, selector);
      if (selector.pin.role === "vocabulary") f.current.clean = null;
      return evidence;
    });
    expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
    expect(f.incremental.readLocator).toHaveBeenCalledTimes(f.sample.length);
  });

  it.each(["pin swap", "coordinate swap", "wrong bytes", "unsupported", "unavailable"] as const)(
    "refuses %s from the exact-locator port even though both whole inventories match",
    (failure) => {
      const f = syntheticBenchmark();
      const read = f.incremental.readLocator.getMockImplementation();
      if (!read) throw new Error("Missing synthetic locator implementation");
      f.incremental.readLocator.mockImplementationOnce((binding, selector) => {
        const evidence = read(binding, selector);
        if (!evidence || typeof evidence !== "object" || !("bytes" in evidence))
          throw new Error("Missing synthetic locator evidence");
        switch (failure) {
          case "pin swap":
            return { ...evidence, pin: { ...selector.pin, revision: "synthetic-r2" } };
          case "coordinate swap":
            return { ...evidence, locator: { ...selector.locator, startLine: 1 } };
          case "wrong bytes":
            return {
              ...evidence,
              bytes: Buffer.alloc(selector.locator.byteEnd - selector.locator.byteStart),
            };
          case "unsupported":
            return { status: "unsupported" };
          case "unavailable":
            throw new Error("Synthetic protected original details");
        }
      });
      expect(checkOriginalParity(f.input, f.access, f.authority)).toEqual(blocked);
      expect(f.clean.readInventory).toHaveBeenCalledOnce();
      expect(f.incremental.readInventory).toHaveBeenCalledOnce();
      expect(f.incremental.readLocator).toHaveBeenCalledOnce();
    }
  );

  it("does not reuse a read decision for a different internally consistent release", () => {
    const f = syntheticBenchmark();
    const revision = "synthetic-r2";
    const manifest = {
      ...f.input.manifest,
      members: f.input.manifest.members.map((pin) =>
        pin === f.unsampled.pin ? { ...pin, revision } : pin
      ),
    };
    const originals = f.originals.map((entry) =>
      entry === f.unsampled.original ? { ...entry, revision } : entry
    );
    expect(checkOriginalParity({ ...f.input, manifest, originals }, f.access, f.authority)).toEqual(
      blocked
    );
    expect(f.authority.canReadOriginals).toHaveBeenCalledOnce();
    expect(f.clean.readInventory).not.toHaveBeenCalled();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
  });

  it("refuses a swapped reference locator before either arm reads it", () => {
    const f = syntheticBenchmark();
    const [pkg, vocabulary] = f.sample;
    const input = { ...f.input, sample: [{ pin: vocabulary.pin, locator: pkg.locator }] };
    expect(checkOriginalParity(input, f.access, f.authority)).toEqual(blocked);
    expect(f.authority.canReadOriginals).not.toHaveBeenCalled();
    expect(f.clean.readInventory).not.toHaveBeenCalled();
    expect(f.incremental.readInventory).not.toHaveBeenCalled();
  });
});
