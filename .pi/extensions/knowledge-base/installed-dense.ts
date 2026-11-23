import { createRouteDenseSeedPort } from "../../../apps/knowledge-base/src/dense-seeds.js";
import {
  NOMIC_MODEL,
  NOMIC_RECIPE,
  PackError,
  prepareVectorPack,
} from "../../../apps/knowledge-base/src/prepared-vector-pack.js";
import type { RouteDenseBinding } from "../../../apps/knowledge-base/src/route-hybrid.js";
import { readInstalledPack } from "./dense-pack-file.js";
import { ENCODER_MS, embedQuery, exactEncoderInstalled } from "./nomic-http.js";

const denied = { status: "refused", reason: "local-search-not-authorized" } as const;

/** Only conventional installed primary calls get this binder; it captures native context. */
export function installedDenseSeeds(
  root: string,
  allowed: () => boolean,
  modelAvailable: () => boolean
): RouteDenseBinding {
  return async (binding) => {
    const active = () => !binding.signal.aborted && allowed();
    try {
      if (!active()) return denied;
      const observed = await readInstalledPack(root, binding.corpus.worktreeId, binding.signal);
      if (!active()) return denied;
      if (!observed) return { status: "missing" };
      const { index, modelDigest } = prepareVectorPack(observed.bytes, binding);
      const stillCurrent = observed.stillCurrent;
      const port = createRouteDenseSeedPort(
        index,
        {
          encoderId: index.encoderId,
          async authorizeQuery({ query, signal, encoderId }) {
            const permitted = () => !signal.aborted && active() && modelAvailable();
            if (!permitted()) return undefined;
            const installed = await exactEncoderInstalled(
              modelDigest,
              AbortSignal.any([signal, AbortSignal.timeout(ENCODER_MS)])
            );
            if (!installed) throw new Error("Exact local encoder not installed");
            if (!permitted()) return undefined;
            const request = Object.freeze({
              model: NOMIC_MODEL,
              input: `${NOMIC_RECIPE.queryPrefix}${query}`,
              dimensions: NOMIC_RECIPE.dimensions,
              truncate: NOMIC_RECIPE.truncate,
            });
            const body = JSON.stringify(request);
            // The one-use capability captures the exact bytes for this checked index/encoder.
            const expires = performance.now() + ENCODER_MS;
            const dispatch = AbortSignal.any([signal, AbortSignal.timeout(ENCODER_MS)]);
            let used = false;
            const live = () => permitted() && !dispatch.aborted && performance.now() < expires;
            return async () => {
              if (used || !live()) throw new Error("Encoder grant refused");
              used = true;
              await binding.verifyBeforeDispatch();
              if (
                !live() ||
                !(await stillCurrent(dispatch)) ||
                !live() ||
                !(await exactEncoderInstalled(modelDigest, dispatch)) ||
                !live()
              )
                throw new Error("Encoder binding no longer verified");
              // No await between the last live-grant check and dispatch of the authorized bytes.
              const vector = await embedQuery(body, dispatch);
              if (
                !live() ||
                !(await exactEncoderInstalled(modelDigest, dispatch)) ||
                !live() ||
                !(await stillCurrent(dispatch)) ||
                !live()
              )
                throw new Error("Encoder binding no longer verified");
              return { encoderId, vector };
            };
          },
        },
        2 * ENCODER_MS
      );
      return { status: "ready", port };
    } catch (error) {
      if (error instanceof PackError) return { status: error.status, reason: error.reason };
      return { status: "unavailable", reason: "dense-pack-unavailable" };
    }
  };
}
