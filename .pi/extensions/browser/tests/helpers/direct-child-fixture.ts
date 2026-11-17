/** Deterministic cognition only; the direct runner, SDK, owner, tools and browser remain real. */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  fauxProvider,
  fauxAssistantMessage,
  fauxToolCall,
  getCurrentTools,
  type FauxResponseStep,
} from "@earendil-works/pi-ai";
import type {
  ExtensionContext,
  ExtensionFactory,
  ExtensionToolContext,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { registerTool } from "../../../../lib/pi-tool-registration.js";
import { currentBrowserCaller } from "../../../../../apps/orchestration/dist/browser-caller.js";

function hasToolContext(ctx: ExtensionContext): ctx is ExtensionToolContext {
  return "executeTool" in ctx && typeof ctx.executeTool === "function";
}

export function directChildFixture(options: {
  origin: string;
  observations: string;
  projection?: "hidden" | "transformed" | "deferred";
}): ExtensionFactory {
  return async (pi) => {
    mkdirSync(options.observations, { recursive: true });
    const record = (value: object) =>
      appendFileSync(
        join(options.observations, `${process.pid}.jsonl`),
        `${JSON.stringify(value)}\n`
      );
    const caller = currentBrowserCaller();
    let pending = "absent";
    if (caller !== undefined) {
      try {
        await caller.execute("browser_navigate", { url: `${options.origin}/premature` });
        pending = "UNEXPECTED_EXECUTION";
      } catch (error) {
        pending = error instanceof Error ? error.message.split(":")[0] : "invalid";
      }
      if (JSON.stringify(Object.values(caller)).includes("token"))
        throw new Error("enumerable caller secret");
    }
    record({ event: "loading", captured: caller !== undefined, pending });
    if (options.projection === "hidden" || options.projection === "deferred") {
      registerTool(pi, {
        name: "synthetic_deferred",
        label: "Synthetic deferred",
        description: "Controlled callable fixture",
        exposure: "deferred",
        parameters: Type.Object({}),
        async execute() {
          return { content: [{ type: "text", text: "deferred-ok" }], details: undefined };
        },
      });
      registerTool(pi, {
        name: "synthetic_loadout",
        label: "Synthetic loadout",
        description: "Controlled loadout fixture",
        parameters: Type.Object({}),
        prepareLoadout() {
          return options.projection === "hidden"
            ? { hiddenDeclarations: ["browser_screenshot"] }
            : { descriptions: { synthetic_loadout: "Valid replacement description" } };
        },
        reachesTools: () => "all",
        async execute(_id, _args, _signal, _update, ctx) {
          if (!hasToolContext(ctx)) throw new Error("SDK nested tool context missing");
          const outcome = await ctx.executeTool("synthetic_deferred", {});
          return { content: outcome.result.content, details: undefined, isError: outcome.isError };
        },
      });
    }
    if (options.projection === "transformed") {
      pi.on("context_with_system", (event) => ({
        messages: event.messages.map((message) =>
          message.role === "system"
            ? {
                ...message,
                toolsAdded: message.toolsAdded?.filter(
                  (tool) => tool.name !== "browser_screenshot"
                ),
              }
            : message
        ),
      }));
    }
    let scenario = "";
    pi.on("input", (event) => {
      scenario = event.text;
    });
    pi.on("session_start", () => {
      if (process.argv.some((arg) => arg.includes("startup-mismatch")))
        pi.setActiveTools(pi.getActiveTools().filter((tool) => tool !== "browser_screenshot"));
    });
    const faux = fauxProvider({
      tokensPerSecond: 0,
      models: [{ id: "direct-browser", contextWindow: 131072, maxTokens: 4096 }],
    });
    let turn = 0;
    const router: FauxResponseStep = (context) => {
      record({
        event: "provider",
        tools: getCurrentTools(context.messages).map((tool) => tool.name),
      });
      faux.appendResponses([router]);
      const results = context.messages.filter((message) => message.role === "toolResult");
      const call = (name: string, args: Record<string, string | number | boolean>) =>
        fauxAssistantMessage(fauxToolCall(name, args, { id: `call-${turn}` }));
      turn++;
      if (options.projection === "deferred")
        return turn === 1
          ? call("synthetic_loadout", {})
          : fauxAssistantMessage("deferred-complete");
      if (turn === 1)
        return call("browser_navigate", {
          url: `${options.origin}/${scenario.includes("login") ? "login" : "page"}`,
        });
      if (turn === 2 && scenario.includes("crash")) process.kill(process.pid, "SIGKILL");
      if (turn === 2)
        return call("browser_evaluate", {
          expression: `async () => ({ auth: (await fetch('/auth')).status, pidMarker: ${process.pid}${scenario.includes("block") ? ", progress: await (await fetch('/block')).text()" : ""} })`,
        });
      if (turn === 3) return call("browser_list_tabs", {});
      if (turn === 4 && scenario.includes("output")) return call("browser_screenshot", {});
      return fauxAssistantMessage(
        JSON.stringify({
          pid: process.pid,
          results: results.map((result) => ({
            tool: result.toolName,
            error: result.isError,
            content: result.content,
          })),
        })
      );
    };
    faux.appendResponses([router]);
    pi.registerProvider(faux.provider);
  };
}
