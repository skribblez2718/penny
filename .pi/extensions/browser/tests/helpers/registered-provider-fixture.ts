/** Deterministic cognition; native session, tool execution and browser owner remain real. */
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import {
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall,
  getCurrentTools,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import type {
  ExtensionFactory,
  ExtensionContext,
  ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
function hasToolContext(ctx: ExtensionContext): ctx is ExtensionToolContext {
  return "executeTool" in ctx && typeof ctx.executeTool === "function";
}
import { Type } from "typebox";
import { registerTool } from "../../../../lib/pi-tool-registration.js";
import { currentBrowserCaller } from "../../../../../apps/orchestration/dist/browser-caller.js";

export function registeredProviderFixture(options: {
  origin: string;
  observations: string;
  projection?: "hidden" | "transformed" | "startup" | "loader" | "model" | "prompt" | "deferred";
}): ExtensionFactory {
  return async (pi) => {
    const caller = currentBrowserCaller();
    const record = (value: object) =>
      appendFileSync(
        join(options.observations, `${caller?.scopeId ?? "absent"}.jsonl`),
        `${JSON.stringify({ at: performance.now(), ...value })}\n`
      );
    let pending = "absent";
    if (caller !== undefined) {
      try {
        await caller.execute("browser_navigate", { url: `${options.origin}/premature` });
        pending = "UNEXPECTED_EXECUTION";
      } catch (error) {
        pending = error instanceof Error ? error.message : "invalid";
      }
    }
    record({
      event: "loading",
      captured: caller !== undefined,
      disposable: caller?.isDisposable,
      pending,
    });
    if (options.projection === "loader") throw new Error("Synthetic loader failure");
    if (options.projection === "deferred" || options.projection === "hidden") {
      registerTool(pi, {
        name: "fixture_deferred",
        label: "Deferred fixture",
        description: "Controlled callable fixture",
        exposure: "deferred",
        parameters: Type.Object({}),
        async execute() {
          return { content: [{ type: "text", text: "deferred-ok" }], details: undefined };
        },
      });
      registerTool(pi, {
        name: "fixture_loadout",
        label: "Loadout fixture",
        description: "Controlled loadout fixture",
        parameters: Type.Object({}),
        prepareLoadout: () =>
          options.projection === "hidden"
            ? { hiddenDeclarations: ["browser_list_tabs"] }
            : { descriptions: { fixture_loadout: "Valid replacement description" } },
        reachesTools: () => "all",
        async execute(_id, _params, _signal, _update, ctx) {
          if (!hasToolContext(ctx)) throw new Error("Native nested tool context missing");
          const result = await ctx.executeTool("fixture_deferred", {});
          return { content: result.result.content, details: undefined, isError: result.isError };
        },
      });
    }
    let scenario = "";
    pi.on("input", (event) => {
      scenario = event.text;
    });
    if (options.projection === "startup")
      pi.on("before_agent_start", () => {
        pi.setActiveTools(["browser_navigate"]);
      });
    if (options.projection === "transformed") {
      pi.on("context_with_system", (event) => ({
        messages: event.messages.map((message) =>
          message.role === "system"
            ? {
                ...message,
                toolsAdded: message.toolsAdded?.filter((tool) => tool.name !== "browser_list_tabs"),
              }
            : message
        ),
      }));
    }
    const faux = fauxProvider({
      tokensPerSecond: 0,
      models: [
        {
          id: options.projection === "model" ? "wrong-model" : "registered-browser",
          contextWindow: 131072,
          maxTokens: 4096,
        },
      ],
    });
    let turn = 0;
    const router: FauxResponseStep = (context) => {
      if (options.projection === "prompt") throw new Error("Synthetic provider failure");
      const tools = getCurrentTools(context.messages).map((tool) => tool.name);
      record({ event: "provider", tools });
      faux.appendResponses([router]);
      if (tools.length === 0) return fauxAssistantMessage("Controlled native summary.");
      const call = (name: string, args: Record<string, string | number | boolean>) =>
        fauxAssistantMessage(fauxToolCall(name, args, { id: `call-${++turn}` }));
      if (options.projection === "deferred") {
        if (turn === 0) return call("fixture_loadout", {});
        record({
          event: "results",
          results: context.messages.filter((message) => message.role === "toolResult"),
        });
        return fauxAssistantMessage(
          'Controlled deferred result.\nSUMMARY:{"confidence":"CERTAIN","complete":true}'
        );
      }
      if (turn === 0)
        return call("browser_navigate", {
          url: `${options.origin}/${scenario.includes("login") ? "login" : "page"}`,
        });
      const target = scenario.match(/target=([a-f0-9-]{36})/u)?.[1];
      if (turn === 1 && target !== undefined) return call("browser_switch_tab", { pageId: target });
      if (turn === 1 && pi.getActiveTools().includes("browser_evaluate"))
        return call("browser_evaluate", {
          expression: `async () => { ${scenario.includes("popup") ? "window.open('/page');" : ""} return { auth: (await fetch('/auth')).status${scenario.includes("block") ? ", progress: await (await fetch('/block')).text()" : ""} }; }`,
        });
      if (turn < 3 && pi.getActiveTools().includes("browser_list_tabs")) {
        turn = 2;
        return call("browser_list_tabs", {});
      }
      record({
        event: "results",
        results: context.messages.filter((message) => message.role === "toolResult"),
      });
      return fauxAssistantMessage(
        'Controlled browser worker complete.\nSUMMARY:{"confidence":"CERTAIN","complete":true}'
      );
    };
    faux.appendResponses([router]);
    pi.registerProvider(faux.provider);
  };
}
