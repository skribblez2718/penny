import { describe, expect, it } from "vitest";
import { Value } from "typebox/value";
import type { TSchema } from "typebox";

import { registerEvaluateTools } from "../../tools/evaluate.js";
import { registerProxyTools } from "../../tools/proxy.js";
import type { BrowserToolSink } from "../../tools/definition.js";
import type { BrowserConfig } from "../../types.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";

const config: BrowserConfig = {
  headless: true,
  timeout: 5_000,
  networkAllowlist: [],
  downloadDir: "/tmp",
  outputDir: "/tmp",
  enableVision: false,
  enableDevtools: false,
  enableNetwork: true,
  enableStorage: false,
  allowUnsafe: false,
  ignoreHTTPSErrors: false,
};

function schemas(): Map<string, TSchema> {
  const result = new Map<string, TSchema>();
  const sink: BrowserToolSink = {
    registerBrowserTool(tool) {
      result.set(tool.name, tool.parameters);
    },
  };
  registerEvaluateTools(sink, config);
  registerProxyTools(sink, config);
  return result;
}

function schema(name: string): TSchema {
  const result = schemas().get(name);
  if (result === undefined) throw new Error(`Missing tool ${name}`);
  return result;
}

describe("Browser tool schema roots", () => {
  it.each(["browser_wait_for", "browser_set_proxy"])(
    "%s exposes an explicit object with alternatives inside request",
    (name) => {
      // JSON round-trip checks the wire shape, not TypeBox-only metadata.
      const wire: unknown = JSON.parse(JSON.stringify(schema(name)));
      expect(wire).toMatchObject({
        type: "object",
        required: ["request"],
      });
      if (!isRecord(wire) || !isRecord(wire.properties) || !isRecord(wire.properties.request))
        throw new Error("Tool must expose an object-valued request property");
      expect(Array.isArray(wire.properties.request.anyOf)).toBe(true);
      expect(wire).not.toHaveProperty("anyOf");
    }
  );

  it.each([
    { mode: "selector", selector: "#ready", state: "visible", timeout: 500 },
    { mode: "text", text: "ready", textGone: true, timeout: 500 },
    { mode: "time" },
    { mode: "time", ms: 0 },
    { mode: "time", ms: 60_000 },
  ])("accepts the wrapped wait variant %j", (request) => {
    expect(Value.Check(schema("browser_wait_for"), { request })).toBe(true);
  });

  it.each([
    {},
    { mode: "time", ms: 1 },
    { request: { mode: "selector" } },
    { request: { mode: "text" } },
    { request: { mode: "time", ms: -1 } },
    { request: { mode: "time", ms: 60_001 } },
    { request: { mode: "unknown" } },
  ])("rejects malformed wait input %j", (input) => {
    expect(Value.Check(schema("browser_wait_for"), input)).toBe(false);
  });

  it.each([
    { action: "off" },
    { action: "custom", server: "http://127.0.0.1:8080" },
    {
      action: "custom",
      server: "http://127.0.0.1:8080",
      username: "test",
      password: "synthetic",
      bypass: "localhost",
    },
  ])("accepts the wrapped proxy variant %j", (request) => {
    expect(Value.Check(schema("browser_set_proxy"), { request })).toBe(true);
  });

  it.each([
    {},
    { action: "off" },
    { request: { action: "custom" } },
    { request: { action: "custom", server: "" } },
    { request: { action: "unknown" } },
  ])("rejects malformed proxy input %j", (input) => {
    expect(Value.Check(schema("browser_set_proxy"), input)).toBe(false);
  });
});
