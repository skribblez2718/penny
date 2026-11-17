import type { AgentToolUpdateCallback } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { describe, expect, expectTypeOf, it } from "vitest";
import { createTestExtensionApi } from "../../../../lib/tests/pi-test-host.js";
import { isRecord } from "../../../../lib/tests/test-narrowers.js";
import type { ProjectToolResult } from "../../../../lib/pi-tool-registration.js";
import {
  registerBrowserTool,
  type BrowserToolDefinition,
  type BrowserToolSink,
} from "../../tools/definition.js";

const Params = Type.Object({ name: Type.String(), count: Type.Integer() });
interface Details {
  count: number;
}
type Definition = BrowserToolDefinition<typeof Params, Details>;

function isRegistered(value: unknown): value is {
  parameters: typeof Params;
  execute(...args: Parameters<Definition["execute"]>): Promise<ProjectToolResult<Details>>;
} {
  return isRecord(value) && value.parameters === Params && typeof value.execute === "function";
}

function isResultMiddleware(value: unknown): value is (event: { toolCallId: string }) => unknown {
  return typeof value === "function";
}

describe("browser-local typed definition adapter", () => {
  it("keeps exact schema, details and update types, with no SDK context parameter", async () => {
    type Args = Parameters<Definition["execute"]>;
    expectTypeOf<Args[1]>().toEqualTypeOf<Static<typeof Params>>();
    expectTypeOf<Args[3]>().toEqualTypeOf<
      AgentToolUpdateCallback<Details | undefined> | undefined
    >();
    expectTypeOf<Args["length"]>().toEqualTypeOf<4>();
    let captured: unknown;
    const sink: BrowserToolSink = {
      registerBrowserTool(tool) {
        captured = tool;
      },
    };
    const definition: Definition = {
      name: "browser_contract",
      label: "Browser contract",
      description: "Synthetic typed callback",
      parameters: Params,
      async execute(_id, params, signal, update) {
        expect(signal?.aborted).toBe(false);
        update?.({ content: [], details: { count: params.count } });
        return { content: [{ type: "text", text: params.name }], details: { count: params.count } };
      },
    };
    registerBrowserTool<typeof Params, Details>(sink, definition);
    expect(captured).toBe(definition);
    if (!isRegistered(captured)) throw new Error("Missing typed browser definition");
    const updates: unknown[] = [];
    const result = await captured.execute(
      "call",
      { name: "synthetic", count: 3 },
      new AbortController().signal,
      (update) => updates.push(update)
    );
    expect(result.details).toEqual({ count: 3 });
    expect(updates).toEqual([{ content: [], details: { count: 3 } }]);
  });

  it("uses the sole Pi registration seam for optional details and error middleware", async () => {
    let registered: unknown, patch: unknown;
    const pi = createTestExtensionApi({
      onRegisterTool(tool) {
        registered = tool;
      },
      onEvent(event, handler) {
        if (event === "tool_result") patch = handler;
      },
    });
    registerBrowserTool(pi, {
      name: "browser_text_error",
      label: "Browser error",
      description: "Synthetic error callback",
      parameters: Params,
      async execute(_id, params) {
        return { content: [{ type: "text", text: params.name }], isError: true };
      },
    });
    if (!isRegistered(registered)) throw new Error("Missing registered browser callback");
    const result = await registered.execute(
      "failed",
      { name: "synthetic", count: 1 },
      undefined,
      undefined
    );
    expect(registered.parameters).toBe(Params);
    expect(Object.hasOwn(result, "details")).toBe(true);
    expect(result.details).toBeUndefined();
    if (!isResultMiddleware(patch)) throw new Error("Missing Pi error middleware");
    expect(patch({ toolCallId: "failed" })).toEqual({ isError: true });
    expect(patch({ toolCallId: "failed" })).toBeUndefined();
  });
});
