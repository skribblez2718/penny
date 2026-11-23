import { createServer } from "node:http";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { initializePennyState } from "../dist/state/setup.js";
import { OrchestrationService } from "../dist/service.js";
import { syntheticInventory, syntheticProfile } from "./helpers/imagegen-fixtures.js";
import {
  PROJECT_ROOT,
  temporaryRoot,
  manifest,
  writeManifest,
  serviceEnvironment,
  startRequest,
} from "./helpers/imagegen-service-fixture.js";
import { FileHostOperationResultCache } from "../dist/host-operations/result-cache.js";
import { canonicalJson } from "../dist/canonical-json.js";
import { requireValue } from "./helpers/narrowing.js";

// These checks exercise real loopback HTTP, unlike the network-denied conformance cohort.
describe("imagegen service readiness (loopback)", () => {
  it.each([false, true])(
    "binds service-composed readiness to its real owner's optional cache=%s",
    async (cached) => {
      const server = createServer((request, response) => {
        if (request.url !== "/system_stats" && request.url !== "/object_info") {
          response.writeHead(404).end();
          return;
        }
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(
            canonicalJson(request.url === "/object_info" ? syntheticInventory() : { ready: true })
          );
      });
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
      });
      let service: OrchestrationService | undefined;
      try {
        const address = server.address();
        if (address === null || typeof address === "string") throw new Error("fixture has no port");
        const root = temporaryRoot();
        const profile = syntheticProfile({ port: address.port });
        const filename = writeManifest(root, {
          ...manifest(root, { mode: "enabled" }),
          profiles: [profile],
          approved_profile_sha256_by_id: { [profile.profile_id]: profile.profile_sha256 },
        });
        const env = serviceEnvironment(root, filename);
        initializePennyState(PROJECT_ROOT, { env });
        const cache = cached
          ? await FileHostOperationResultCache.provision(path.join(root, "cache"))
          : undefined;
        service = new OrchestrationService({
          projectRoot: PROJECT_ROOT,
          env,
          playbookName: "imagegen",
          ...(cache === undefined ? {} : { hostOperationResultCache: cache }),
        });
        const directive = service.handle(
          startRequest("run-service-readiness-cache", "blue circle")
        );
        if (directive.action !== "invoke_host_operation")
          throw new Error("expected readiness operation");
        await requireValue(service.hostOperations, "real service owner").dispatch(
          service.engine,
          directive
        );
        const record = requireValue(
          service.checkpointer.hostOperationCallForDirective(
            directive.identity.run_id,
            directive.state_id,
            directive.attempt,
            directive.operation_id
          ),
          "readiness record"
        );
        expect(record).toMatchObject({
          lifecycle: "consumed",
          disposition: { outcome: "completed" },
        });
        if (cache !== undefined) {
          const bytes = requireValue(
            await cache.read(directive.request_sha256),
            "cached readiness"
          ).bytes;
          expect(Buffer.from(bytes)).toEqual(
            service.artifacts.read(requireValue(record.operation_result_ref, "receipt"))
          );
        }
      } finally {
        service?.close();
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );
});
