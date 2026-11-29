import { addAbortListener } from "node:events";
import { Value } from "typebox/value";
import {
  receiptSchema,
  type ProcessorControls,
  type ProcessorSubmission,
  type ProcessorTransport,
} from "./processor-contract.js";
import type { SemanticResponse } from "./semantics.js";
import type { AttemptUsage } from "./work.js";
import { usageAdvances, usageSchema } from "./work-checkpoint.js";

export const zeroUsage: AttemptUsage = Object.freeze({
  knownUnits: 0,
  knownSpend: 0,
  uncertain: false,
});

export type TerminalResponse = SemanticResponse | { readonly status: "response-limit" };

type Exchange =
  | { kind: "terminal"; response: TerminalResponse; usage: AttemptUsage }
  | { kind: "withheld" }
  | { kind: "interrupted" };

/** The adapter has a single guarded transfer and a separate, monotonic metering channel. */
export async function exchange(
  transport: ProcessorTransport,
  submission: ProcessorSubmission,
  current: () => boolean,
  signals: readonly AbortSignal[],
  persistUsage: (usage: AttemptUsage) => void
): Promise<Exchange> {
  const controller = new AbortController();
  const stopped = Promise.withResolvers<undefined>();
  const stop = () => {
    stopped.resolve(undefined);
    controller.abort(); // Never relay a caller's abort reason to the adapter.
  };
  const listeners = signals.map((signal) => addAbortListener(signal, stop));
  let active = true;
  let started = false;
  let denied = false;
  let usage: AttemptUsage = { ...zeroUsage, uncertain: true };

  function permitted(): boolean {
    return !controller.signal.aborted && current() && !controller.signal.aborted;
  }

  function meter(sample: unknown, final: boolean): boolean {
    if (
      !Value.Check(usageSchema, sample) ||
      !usageAdvances(usage, sample) ||
      (!final && !sample.uncertain)
    )
      return false;
    usage = { ...sample };
    const fits =
      usage.knownUnits <= submission.usage.max && usage.knownSpend <= submission.spend.max;
    // Preserve a credible lower bound even when the transport reports crossing a ceiling.
    if (!final || usage.uncertain || !fits) persistUsage(usage);
    return fits && (!final || !usage.uncertain);
  }

  const controls: ProcessorControls = Object.freeze({
    signal: controller.signal,
    start(): boolean {
      if (!active) return false;
      if (started) {
        stop();
        return false;
      }
      if (!permitted()) {
        denied = true;
        stop();
        return false;
      }
      started = true;
      return true;
    },
    reportUsage(sample: unknown): boolean {
      if (!active || controller.signal.aborted) return false;
      try {
        if (started && permitted() && meter(sample, false) && permitted()) return true;
      } catch {
        // Storage or metering failure: do not let the adapter continue under this reservation.
      }
      stop();
      return false;
    },
  });

  try {
    if (!permitted()) return { kind: "withheld" };
    const reply = await Promise.race([transport.submit(submission, controls), stopped.promise]);
    if (!permitted() || denied) return { kind: started ? "interrupted" : "withheld" };
    if (!started || !Value.Check(receiptSchema, reply) || !meter(reply.usage, true)) {
      stop();
      return { kind: "interrupted" };
    }
    if (reply.status !== "complete")
      return { kind: "terminal", response: { status: reply.status }, usage };
    if (!(reply.bytes instanceof Uint8Array)) {
      persistUsage(usage);
      stop();
      return { kind: "interrupted" };
    }
    const response: TerminalResponse =
      reply.bytes.byteLength > submission.maxResponseBytes
        ? { status: "response-limit" }
        : { status: "complete", bytes: Uint8Array.from(reply.bytes) };
    return { kind: "terminal", response, usage };
  } catch {
    stop();
    return { kind: denied && !started ? "withheld" : "interrupted" };
  } finally {
    active = false;
    for (const listener of listeners) listener[Symbol.dispose]();
  }
}
