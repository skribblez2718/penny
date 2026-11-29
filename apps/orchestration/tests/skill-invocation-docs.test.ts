import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { validateContract, type StartRequest } from "../dist/contracts.js";
import {
  DOCUMENTED_SKILL_INGRESS_NAMES,
  generateSkillInvocationManifests,
  generateSkillWorkerReferences,
} from "../dist/skill-invocation-docs.js";
import { resolvePlaybook } from "../dist/playbooks/registry.js";
import { parsePersistedRoutingSummary } from "../dist/phase-result-projection.js";

const directories: string[] = [];
const projectRoot = path.resolve(import.meta.dirname, "..", "..", "..");

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function requestFor(skill: string): StartRequest {
  const registration = resolvePlaybook(skill);
  if (registration?.caller_documentation === undefined) throw new Error("missing caller docs");
  return {
    schema_version: 2,
    action: "start",
    identity: {
      schema_version: 2,
      run_id: `docs-${skill}`,
      session_id: "docs-session",
      playbook: skill,
      engine_owner: "typescript",
    },
    goal: registration.caller_documentation.example.goal,
    constraints: registration.caller_documentation.example.constraints,
    project_root: "/docs-fixture",
    trust_profile: "trusted-interactive",
  };
}

describe("generated skill Invocation contracts", () => {
  it("is byte-current and contains one callable generated contract for every documented ingress", () => {
    expect(() => generateSkillInvocationManifests({ projectRoot, check: true })).not.toThrow();
    for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
      const registration = resolvePlaybook(skill);
      expect(registration?.ingress).toBe("skill");
      expect(registration?.caller_documentation).toBeDefined();
      const manifest = readFileSync(
        path.join(projectRoot, ".pi", "skills", skill, "SKILL.md"),
        "utf8"
      );
      expect(manifest.match(/<!-- PENNY:GENERATED-INVOCATION:START -->/g)).toHaveLength(1);
      expect(manifest.match(/<!-- PENNY:GENERATED-INVOCATION:END -->/g)).toHaveLength(1);
      expect(manifest).toContain("## Invocation\n");
    }
  });

  it("keeps the worker vocabulary and literal prompt examples aligned with every registered phase", () => {
    generateSkillWorkerReferences({ projectRoot, check: true });
    for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
      const registration = resolvePlaybook(skill);
      if (registration?.worker.kind !== "catalog-agent")
        throw new Error(`missing phases: ${skill}`);
      for (const [phase, entry] of registration.worker.phases) {
        const prompt = `${entry.agent}-${entry.guidance_state_id ?? phase}.md`;
        const body = readFileSync(
          path.join(projectRoot, registration.contract.guidance.skill_root, prompt),
          "utf8"
        );
        for (const line of body.split("\n").filter((line) => line.startsWith("SUMMARY:"))) {
          const parsed = parsePersistedRoutingSummary(line);
          expect(parsed, `${skill}/${phase}: malformed example`).toBeDefined();
          validateContract(entry.schema, parsed?.details, `${skill}/${phase} SUMMARY example`);
        }
      }
    }
  });

  it.each(["define", "plan"] as const)(
    "publishes and requires the closed V2 %s invocation",
    (skill) => {
      const registration = resolvePlaybook(skill);
      const schema = registration?.caller_documentation?.constraints_schema;
      const admission = registration?.start_admission;
      if (schema === undefined || admission === undefined)
        throw new Error("missing caller binding");

      const start = requestFor(skill);
      const { request, ...wrapper } = start.constraints;
      if (request === null || typeof request !== "object" || Array.isArray(request))
        throw new Error("expected native constraints object");
      expect(request.schema_version).toBe(1);
      expect(wrapper).toEqual({
        schema_version: 2,
        specification_assurance: "reviewed_definition",
      });
      expect(admission.invocation_versions).toEqual([2]);
      const manifest = readFileSync(
        path.join(projectRoot, ".pi", "skills", skill, "SKILL.md"),
        "utf8"
      );
      expect(manifest).toContain('"specification_assurance":"reviewed_definition"');
      expect(manifest).toContain("Unwrapped constraints are rejected");

      const semanticOnly = { ...start.constraints, specification_assurance: "semantic_only" };
      expect(() => validateContract(schema, semanticOnly, skill)).not.toThrow();
      expect(() => admission.prepare({ ...start, constraints: semanticOnly }, {})).toThrow(
        "SPECIFICATION_ASSURANCE_UNAVAILABLE"
      );

      const label = skill === "define" ? "DefineInvocation" : "PlanInvocation";
      for (const constraints of [
        request,
        { schema_version: 2, request },
        { ...wrapper, request, schema_version: 1 },
        { ...wrapper, request, specification_assurance: "not_applicable" },
        { ...wrapper, request, unexpected: true },
        { ...wrapper, request: { ...request, unexpected: true } },
      ]) {
        expect(() => validateContract(schema, constraints, label)).toThrow(label);
        expect(() => admission.prepare({ ...start, constraints }, {})).toThrow(
          `${label} failed validation`
        );
      }
    }
  );

  it("validates every generated example through its runtime schema and real admission path", () => {
    for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
      const registration = resolvePlaybook(skill);
      if (
        registration?.caller_documentation === undefined ||
        registration.start_admission === undefined
      ) {
        throw new Error(`missing generic caller binding for '${skill}'`);
      }
      validateContract(
        registration.caller_documentation.constraints_schema,
        registration.caller_documentation.example.constraints,
        `${skill} generated example`
      );
      if (skill === "define" || skill === "plan") {
        // These invocations require a project-bound exact verifier, not a synthetic docs host.
        expect(() => registration.start_admission?.prepare(requestFor(skill), {})).toThrow(
          "SPECIFICATION_ASSURANCE_UNAVAILABLE"
        );
      } else {
        expect(() => registration.start_admission?.prepare(requestFor(skill), {})).not.toThrow();
      }
    }
  });

  it("detects stale generated content without writing in check mode", () => {
    const root = mkdtempSync(path.join(tmpdir(), "penny-invocation-docs-"));
    directories.push(root);
    for (const skill of DOCUMENTED_SKILL_INGRESS_NAMES) {
      const target = path.join(root, ".pi", "skills", skill);
      cpSync(path.join(projectRoot, ".pi", "skills", skill), target, { recursive: true });
    }
    const stale = path.join(root, ".pi", "skills", "assess", "SKILL.md");
    const original = readFileSync(stale, "utf8");
    writeFileSync(stale, original.replace("Assess whether", "STALE: Assess whether"), "utf8");
    const before = readFileSync(stale, "utf8");
    expect(() => generateSkillInvocationManifests({ projectRoot: root, check: true })).toThrow(
      "generated Invocation block drifted"
    );
    expect(readFileSync(stale, "utf8")).toBe(before);

    const reference = path.join(root, ".pi/skills/assess/resources/reference.md");
    const staleWorker = readFileSync(reference, "utf8").replace(
      "`penny.assess.analysis-summary.v1`",
      "`wrong.summary`"
    );
    writeFileSync(reference, staleWorker);
    expect(() => generateSkillWorkerReferences({ projectRoot: root, check: true })).toThrow(
      "worker vocabulary drifted"
    );
    expect(readFileSync(reference, "utf8")).toBe(staleWorker);
  });
});
