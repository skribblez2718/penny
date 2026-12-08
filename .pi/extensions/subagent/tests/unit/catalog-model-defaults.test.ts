import path from "node:path";
import { describe, expect, it } from "vitest";
import { discoverAgents } from "../../agents.js";

const projectRoot = path.resolve(import.meta.dirname, "../../../../..");

describe("approved catalog model defaults", () => {
  it("loads all twelve defaults as explicit OpenAI provider/model pairs", () => {
    const agents = discoverAgents(projectRoot, "project").agents;
    const terraAgents = ["ida", "synthia", "tabitha", "vera"];
    expect(agents.map((agent) => agent.name).sort()).toEqual([
      "annie",
      "carren",
      "demetri",
      "echo",
      "emma",
      "ida",
      "piper",
      "rhea",
      "skribble",
      "synthia",
      "tabitha",
      "vera",
    ]);
    for (const agent of agents) {
      expect(agent.provider, agent.name).toBe("openai");
      expect(agent.model, agent.name).toBe(
        terraAgents.includes(agent.name) ? "gpt-6.1-terra" : "gpt-6.1-sol"
      );
    }
  });
});
