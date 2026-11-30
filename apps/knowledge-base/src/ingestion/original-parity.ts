import { isDeepStrictEqual } from "node:util";
import { isUint8Array } from "node:util/types";
import type { SourceLocator } from "../provenance-types.js";
import { denseList, isCaptureLocator, isCapturePin } from "./capture-contract.js";
import { captureInventory, type CaptureManifest, type CapturePin } from "./capture.js";

type ReleaseManifest = CaptureManifest & { readonly kind: "release" };

export interface OriginalParitySample {
  readonly pin: CapturePin;
  readonly locator: SourceLocator;
}

export interface OriginalReadScope {
  /** The binding presents membership in capture order, sorted by qualified path. */
  readonly manifest: ReleaseManifest;
  /** Nonempty, owner-selected exact excerpts, not the whole-inventory denominator. */
  readonly sample: readonly OriginalParitySample[];
}

export interface OriginalParityInput extends OriginalReadScope {
  /** Owner-supplied reference originals, validated against the independently pinned manifest. */
  readonly originals: unknown;
}

export interface OriginalReadBinding<Arm extends string = string> {
  readonly arm: Arm;
  readonly accessRevision: string;
  readonly scope: OriginalReadScope;
}

export interface OriginalLocatorEvidence extends OriginalParitySample {
  readonly bytes: Uint8Array;
}

/**
 * Trusted, owner-wired synchronous adapter. Enforce the exact named binding and current access
 * at each read; refuse unsupported, stale, unavailable or revoked access. Return plain data with
 * stable bytes or fail; no search, substitution, or fallback. Responses are evidence, not grants.
 */
export interface OriginalReadPort<Arm extends string = string> {
  /** Return the complete pinned inventory as CaptureOriginal[] (including vocabulary). */
  readInventory(binding: OriginalReadBinding<Arm>): unknown;
  /** Read the exact locator independently of the inventory result. Return OriginalLocatorEvidence. */
  readLocator(binding: OriginalReadBinding<Arm>, sample: OriginalParitySample): unknown;
}

export interface OriginalReadAccess<Arm extends string = string> {
  readonly arm: Arm;
  /** Owner's expected access revision, which must not be reused after change or revocation. */
  readonly accessRevision: string;
  readonly port: OriginalReadPort<Arm>;
}

export interface OriginalReadAuthority<Arm extends string = string> {
  /**
   * Independent current authorization for both read operations at this exact binding. Verify
   * the arm, actual port identity, access revision and full scope against trusted owner state.
   * Do not derive this decision from the port's evidence or from the requested binding alone.
   */
  canReadOriginals(binding: OriginalReadBinding<Arm>, port: OriginalReadPort<Arm>): boolean;
}

export interface OriginalParityResult {
  readonly status: "verified" | "not-verified";
}

function matchesLocator(
  evidence: unknown,
  sample: OriginalParitySample,
  expected: Uint8Array
): boolean {
  if (!evidence || typeof evidence !== "object" || Reflect.ownKeys(evidence).length !== 3)
    return false;
  const pin: unknown = Object.getOwnPropertyDescriptor(evidence, "pin")?.value;
  const locator: unknown = Object.getOwnPropertyDescriptor(evidence, "locator")?.value;
  const bytes: unknown = Object.getOwnPropertyDescriptor(evidence, "bytes")?.value;
  return (
    isCapturePin(pin) &&
    isDeepStrictEqual(pin, sample.pin) &&
    isCaptureLocator(locator) &&
    isDeepStrictEqual(locator, sample.locator) &&
    isUint8Array(bytes) &&
    bytes.byteLength === expected.byteLength &&
    Buffer.compare(expected, bytes) === 0
  );
}

/**
 * Owner-only benchmark preparation; not a tool or a transferable access receipt. The owner
 * selects and budgets the reference capture and sample and supplies separately verified ports.
 * No arm gets a read until both bindings are authorized. Failures disclose neither the arm nor
 * the cause, membership, counts, locators, or bytes. No I/O follows the final authority check.
 */
export function checkOriginalParity<Arm extends string>(
  input: OriginalParityInput,
  access: readonly [OriginalReadAccess<Arm>, OriginalReadAccess<Arm>],
  authority: OriginalReadAuthority<Arm>
): OriginalParityResult {
  const withheld = { status: "not-verified" } as const;
  try {
    if (input.manifest.kind !== "release" || !denseList(input.sample) || !input.sample.length)
      return withheld;
    const capture = captureInventory(input.manifest, input.originals);
    const excerpts = [];
    for (const { pin, locator } of input.sample) {
      const bytes = capture.resolveLocator(pin, locator);
      if (!bytes?.byteLength) return withheld;
      const exact = Object.freeze({
        pin: Object.freeze({ ...pin, key: Object.freeze({ ...pin.key }) }),
        locator: Object.freeze({ ...locator }),
      });
      excerpts.push({ exact, bytes });
    }
    const scope: OriginalReadScope = Object.freeze({
      manifest: Object.freeze({
        kind: "release",
        members: Object.freeze(capture.documents.map(({ pin }) => pin)),
      }),
      sample: Object.freeze(excerpts.map(({ exact }) => exact)),
    });

    if (!denseList(access, 2)) return withheld;
    const [first, second] = access;
    const bind = ({ arm, accessRevision, port }: OriginalReadAccess<Arm>) => ({
      binding: Object.freeze({ arm, accessRevision, scope }),
      port,
    });
    if (first.port === second.port || first.arm === second.arm) return withheld;
    const arms = [bind(first), bind(second)];
    if (
      !arms.every(
        ({ binding, port }) =>
          typeof binding.arm === "string" &&
          /^[a-z][a-z0-9_-]{0,63}$/u.test(binding.arm) &&
          typeof binding.accessRevision === "string" &&
          binding.accessRevision.length > 0 &&
          typeof port?.readInventory === "function" &&
          typeof port.readLocator === "function"
      )
    )
      return withheld;
    const allowed = () =>
      arms.every(({ binding, port }) => authority.canReadOriginals(binding, port) === true);

    for (const { binding, port } of arms) {
      if (!allowed()) return withheld;
      capture.assertOriginalParity(port.readInventory(binding));
    }
    for (const { binding, port } of arms) {
      for (const { exact, bytes } of excerpts) {
        if (!allowed() || !matchesLocator(port.readLocator(binding, exact), exact, bytes))
          return withheld;
      }
    }
    return allowed() ? { status: "verified" } : withheld;
  } catch {
    // Adapter and capture errors can include protected source or deployment details.
    return withheld;
  }
}
