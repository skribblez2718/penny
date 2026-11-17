import { describe, expect, it } from "vitest";

import { canonicalJson, sha256 } from "../dist/canonical-json.js";
import type { ComfyInventoryV1 } from "../dist/comfy/client.js";
import { imagegenInventoryDisposition } from "../dist/imagegen/inventory.js";
import {
  imagegenProfileSha256,
  validateImagegenProfile,
  type ImagegenProfileBodyV1,
} from "../dist/skill-contracts/imagegen.js";
import { syntheticInventory, syntheticProfile } from "./helpers/imagegen-fixtures.js";

function inventory(object_info: Record<string, unknown>): ComfyInventoryV1 {
  return {
    object_info,
    sha256: sha256(canonicalJson(object_info)),
    class_types: new Set(Object.keys(object_info)),
    scalar_strings: new Set(),
  };
}

function check(objectInfo: Record<string, unknown>) {
  const profile = syntheticProfile({ port: 1234, inventory: objectInfo });
  return imagegenInventoryDisposition(profile, inventory(objectInfo));
}

describe("approved inventory registered-asset bindings", () => {
  it("accepts exact primary required and optional combo choices, not arbitrary strings", () => {
    expect(check(syntheticInventory())).toEqual({ status: "not_applied" });
    expect(
      check({
        ...syntheticInventory(),
        OutputNode: {
          input: { optional: { asset: [["asset-primary"], { default: "asset-primary" }] } },
        },
      })
    ).toEqual({ status: "not_applied" });
  });

  it.each([
    { input: { required: { asset: [["different"]] } }, description: "asset-primary" },
    { input: { required: { other: [["asset-primary"]], asset: [["different"]] } } },
    { inputs: { asset: [["asset-primary"]] } },
    { input: { hidden: { asset: [["asset-primary"]] } } },
    { input: { required: { asset: ["asset-primary"] } } },
    { input: { required: { asset: [["asset-primary", 1]] } } },
    { input: { required: { asset: [["asset-primary"], "not-options"] } } },
    {
      input: { required: { asset: [["asset-primary"]] }, optional: { asset: [["asset-primary"]] } },
    },
  ])(
    "rejects misleading/malformed loader metadata even under its exact approved digest: %j",
    (node) => {
      expect(
        check({
          ...syntheticInventory(),
          OutputNode: node,
          UnrelatedLoader: {
            input: { required: { asset: [["asset-primary"]] } },
          },
        })
      ).toBeNull();
    }
  );

  it("checks every class/input using an ID, not the first matching port", () => {
    const { profile_sha256: _oldDigest, ...base } = syntheticProfile({ port: 1234 });
    const source_graph = {
      ...base.source_graph,
      "5": { class_type: "SecondLoader", inputs: { asset: "asset-primary" } },
    };
    const objectInfo = {
      ...syntheticInventory(),
      SecondLoader: { input: { required: { asset: [["different"]] } } },
    };
    const body: ImagegenProfileBodyV1 = {
      ...base,
      source_graph,
      source_graph_sha256: sha256(canonicalJson(source_graph)),
      node_classes: [
        ...base.node_classes,
        {
          class_type: "SecondLoader",
          execution_class: "pure_compute",
          inputs: [{ input_name: "asset", value_type: "string", semantic: "registered_asset" }],
        },
      ],
      required_inventory: {
        ...base.required_inventory,
        class_types: [...base.required_inventory.class_types, "SecondLoader"],
        object_info_sha256: sha256(canonicalJson(objectInfo)),
      },
    };
    const profile = validateImagegenProfile({
      ...body,
      profile_sha256: imagegenProfileSha256(body),
    });
    expect(imagegenInventoryDisposition(profile, inventory(objectInfo))).toBeNull();
  });

  it("refuses an unbound required ID and an otherwise compatible unapproved inventory", () => {
    const original = syntheticProfile({ port: 1234 });
    const { profile_sha256: _oldDigest, ...base } = original;
    const body = {
      ...base,
      required_inventory: { ...base.required_inventory, model_ids: ["asset-primary", "unbound"] },
    };
    const profile = validateImagegenProfile({
      ...body,
      profile_sha256: imagegenProfileSha256(body),
    });
    expect(imagegenInventoryDisposition(profile, inventory(syntheticInventory()))).toBeNull();
    expect(
      imagegenInventoryDisposition(original, inventory({ ...syntheticInventory(), Unrelated: {} }))
    ).toBeNull();
  });

  it("keeps fallback pins, triggers, and exact rewritten loader-choice bindings", () => {
    const fallbackInventory = syntheticInventory("asset-fallback");
    const profile = syntheticProfile({
      port: 1234,
      fallback: {
        absent_model_id: "asset-primary",
        replacement_asset_id: "asset-fallback",
        fallback_inventory: fallbackInventory,
      },
    });
    expect(imagegenInventoryDisposition(profile, inventory(fallbackInventory))).toEqual({
      status: "applied",
      fallback_id: "synthetic-fallback",
    });
    expect(imagegenInventoryDisposition(profile, inventory(syntheticInventory()))).toEqual({
      status: "not_applied",
    });
    expect(
      imagegenInventoryDisposition(profile, inventory({ ...fallbackInventory, Unrelated: {} }))
    ).toBeNull();
    const misleading = {
      ...fallbackInventory,
      OutputNode: {
        description: "asset-fallback",
        input: { required: { asset: [["different"]] } },
      },
    };
    const misleadingProfile = syntheticProfile({
      port: 1234,
      fallback: {
        absent_model_id: "asset-primary",
        replacement_asset_id: "asset-fallback",
        fallback_inventory: misleading,
      },
    });
    expect(imagegenInventoryDisposition(misleadingProfile, inventory(misleading))).toBeNull();
  });
});
