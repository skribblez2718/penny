import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SqliteImagegenActivationController,
  imagegenActivationRequestSha256,
} from "../dist/imagegen/activation.js";
import {
  IMAGEGEN_EXPORT_INPUT_LIMITS,
  IMAGEGEN_START_ADMISSION,
} from "../dist/imagegen/start-admission.js";
import { closeLifecycleFixture, lifecycleFixture } from "./helpers/imagegen-lifecycle-fixture.js";

afterEach(() => {
  vi.restoreAllMocks();
  closeLifecycleFixture();
});

function request(active: ReturnType<typeof lifecycleFixture>) {
  return {
    schema_version: 2 as const,
    action: "start" as const,
    identity: active.identity,
    goal: "Create a calm wordless blue geometric image",
    constraints: active.constraints,
    project_root: active.root,
    trust_profile: "hardened-untrusted" as const,
  };
}
function canary(active: ReturnType<typeof lifecycleFixture>) {
  return new SqliteImagegenActivationController({
    directory: path.join(active.root, "canary"),
    mode: "canary",
    canary: {
      canary_id: "single-canary",
      request_sha256: imagegenActivationRequestSha256(request(active)),
      profile_sha256: active.profile.profile_sha256,
    },
  });
}
function exportBound(active: ReturnType<typeof lifecycleFixture>, count: number): number {
  const limit = active.profile.limits;
  return (
    count * 2 * (limit.max_image_bytes + limit.max_graph_bytes + limit.max_request_json_bytes) +
    limit.max_graph_bytes +
    1_048_576 +
    count * limit.max_image_bytes
  );
}

describe("imagegen pure admission before one-shot consumption", () => {
  it.each(["dimensions", "destination", "count", "bytes", "storage"] as const)(
    "does not consume a canary on pure %s refusal",
    (failure) => {
      const active = lifecycleFixture({
        count: failure === "storage" ? 10 : 1,
        maxRunStorageBytes: 16 * 1024 * 1024,
        export: failure === "destination" || failure === "count" || failure === "bytes",
      });
      if (failure === "dimensions") active.constraints.dimensions = { width: 3, height: 3 };
      if (failure === "storage") {
        active.constraints.max_revision_rounds = 2;
      }
      using activation = canary(active);
      active.providers.activation = activation;
      if (failure === "destination")
        vi.spyOn(active.providers.exports, "resolve").mockImplementation(() => {
          throw new Error("unregistered destination");
        });
      if (failure === "count" || failure === "bytes")
        vi.spyOn(active.providers.exports, "resolve").mockReturnValue({
          destination_id: "provider-free-destination",
          max_files: failure === "count" ? 2 : 3,
          max_bytes: failure === "bytes" ? 1 : 128 * 1024 * 1024,
        });
      expect(() => active.start()).toThrow();
      expect(activation.status().canary?.state).toBe("installed");
      expect(active.checkpointer.loadRunById(active.identity.run_id)).toBeUndefined();
    }
  );

  it("adopts the exact canary run after reservation failure but refuses a different run", () => {
    const active = lifecycleFixture({ count: 1 });
    using activation = canary(active);
    active.providers.activation = activation;
    const reserve = vi.spyOn(active.providers.storage, "reserve").mockImplementationOnce(() => {
      throw new Error("injected reservation outage");
    });
    expect(() => active.start()).toThrow("injected reservation outage");
    expect(activation.status().canary).toMatchObject({
      state: "consumed",
      run_id: active.identity.run_id,
    });
    expect(() =>
      active.engine.handle({
        ...request(active),
        identity: { ...active.identity, run_id: "different-run" },
      })
    ).toThrow(/canary/);
    const next = active.start();
    expect(next.action).toBe("invoke_host_operation");
    expect(reserve).toHaveBeenCalledTimes(2);
    expect(activation.status().canary?.run_id).toBe(active.identity.run_id);
  });

  it("adopts exact guarded artifacts after an interrupted admission write", () => {
    const active = lifecycleFixture({ count: 1 });
    using activation = canary(active);
    active.providers.activation = activation;
    const persist = active.artifacts.persist.bind(active.artifacts);
    const write = vi.spyOn(active.artifacts, "persist").mockImplementation((input) => {
      const result = persist(input);
      if (input.metadata.kind === "imagegen-profile-snapshot") {
        write.mockRestore();
        throw new Error("interrupted after exact object write");
      }
      return result;
    });
    expect(() => active.start()).toThrow("interrupted after exact object write");
    expect(active.start().action).toBe("invoke_host_operation");
    expect(activation.status().canary?.run_id).toBe(active.identity.run_id);
  });

  it.each([1, 8, 9, 10])(
    "checks exact complete-set file and conservative byte limits for count=%s",
    (count) => {
      const active = lifecycleFixture({ count, export: true });
      const spy = vi.spyOn(active.providers.exports, "resolve");
      const bound = exportBound(active, count);
      const destination = {
        destination_id: "provider-free-destination",
        max_files: count + 2,
        max_bytes: bound,
      };
      spy.mockReturnValue(destination);
      expect(() =>
        IMAGEGEN_START_ADMISSION.prepare(request(active), { imagegen: active.providers })
      ).not.toThrow();
      spy.mockReturnValue({ ...destination, max_files: count + 1 });
      expect(() =>
        IMAGEGEN_START_ADMISSION.prepare(request(active), { imagegen: active.providers })
      ).toThrow(/complete-set export/);
      spy.mockReturnValue({ ...destination, max_bytes: bound - 1 });
      expect(() =>
        IMAGEGEN_START_ADMISSION.prepare(request(active), { imagegen: active.providers })
      ).toThrow(/complete-set export/);
      expect(count + 2).toBeLessThanOrEqual(IMAGEGEN_EXPORT_INPUT_LIMITS.max_input_artifacts);
    }
  );
});
