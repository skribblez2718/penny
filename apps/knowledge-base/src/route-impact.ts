import { reviewKnowledgeBaseImpact, type ImpactReadPorts, type ImpactResult } from "./impact.js";
import { ROUTE_DISCOVERY_BYTES, type RouteRequest } from "./route-contract.js";
import { sourceActivation } from "./route-evidence.js";
import type { RouteFailure } from "./route.js";

export type RouteImpact = Extract<ImpactResult, { freshness: "current" }> & {
  status: "impact";
  instruction: string;
};

export async function readRouteImpact(
  root: string,
  ports: ImpactReadPorts,
  request: Extract<RouteRequest, { action: "impact" }>,
  signal: AbortSignal
): Promise<RouteImpact | RouteFailure> {
  const fail = (status: RouteFailure["status"], reason: string): RouteFailure => ({
    status,
    reason,
    stage: "impact",
    instruction:
      "No impact evidence delivered. Do not infer absence of drift or retry an unverified publication.",
  });
  const permitted = (path: string) => sourceActivation(path) === "discovery-only";
  if (!request.paths.every(permitted)) return fail("refused", "protocol-evidence-not-admitted");
  const result = await reviewKnowledgeBaseImpact(root, ports, request, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    maxPaths: 8,
    maxResultBytes: ROUTE_DISCOVERY_BYTES - 1024,
  });
  if (!("freshness" in result)) {
    if (result.kind === "interrupted" && !signal.aborted)
      return fail("unavailable", "impact-deadline");
    return fail(
      result.kind === "blocked"
        ? result.reason === "current-missing"
          ? "missing"
          : "incomplete"
        : result.kind,
      result.reason
    );
  }
  const passage = ({ activation, locator }: { activation: string; locator: { path: string } }) =>
    activation === "discovery-only" && permitted(locator.path);
  // Never return related protocol prose (including historical text and inferred labels).
  const leads = result.leads.filter(
    (lead) =>
      [...lead.current, ...lead.former].every(
        (edge) =>
          passage(edge.from) && passage(edge.to) && (!edge.definition || passage(edge.definition))
      ) &&
      lead.former.every(({ present }) =>
        [present.from, present.to].every((end) =>
          "passage" in end ? passage(end.passage) : permitted(end.path)
        )
      )
  );
  const brokenLinks = result.brokenLinks.filter(
    ({ from, definition, targetPath }) =>
      passage(from) &&
      (!definition || passage(definition)) &&
      (!targetPath || permitted(targetPath))
  );
  const withheld =
    leads.length !== result.leads.length || brokenLinks.length !== result.brokenLinks.length;
  return {
    ...result,
    status: "impact",
    leads,
    brokenLinks,
    kind: withheld ? "incomplete" : result.kind,
    issues: withheld ? [...result.issues, { reason: "protocol-evidence-withheld" }] : result.issues,
    instruction:
      "Review only. Current windows were checked against working files; former windows are historical, not current reads. Check surviving originals before deciding drift. No correction or publication was performed.",
  };
}
