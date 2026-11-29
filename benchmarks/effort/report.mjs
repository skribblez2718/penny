import { levels } from "./suite.mjs";
const group = (items, key) => Object.groupBy(items, key);
const med = (xs) => {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
// Descriptive interval only. The caller counts task mechanisms, not individual responses.
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96,
    p = k / n,
    d = 1 + (z * z) / n,
    c = p + (z * z) / (2 * n),
    r = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)];
}
function summarize(rows) {
  const completed = rows.filter((r) => r.status === "completed"),
    fs = Object.values(group(rows, (x) => x.family));
  const solid = fs.filter((f) => f.every((r) => r.grade?.grounded)).length;
  const clusters = Object.values(group(rows, (r) => r.mechanism ?? r.family));
  const clusterPasses = clusters.filter((rs) => rs.every((r) => r.grade?.grounded)).length;
  const finished = rows.filter((r) => r.status !== "not-run");
  const accepted = rows.filter((r) => r.grade?.grounded).length;
  return {
    scheduled: rows.length,
    completed: completed.length,
    observedIdentity: completed.filter((r) => r.observedModel).length,
    statuses: Object.fromEntries(
      Object.entries(group(rows, (r) => r.status)).map(([k, v]) => [k, v.length])
    ),
    wrong: completed.filter((r) => r.grade.correct === false).length,
    unreadableDecision: completed.filter((r) => r.grade.correct === null).length,
    format: completed.filter((r) => r.grade.format).length,
    mechanisms: clusters.length,
    robustMechanisms: clusterPasses,
    mechanism95: wilson(clusterPasses, clusters.length),
    correct: completed.filter((r) => r.grade.correct).length,
    check: completed.filter((r) => r.grade.check).length,
    evidence: completed.filter((r) => r.grade.evidence).length,
    grounded: accepted,
    correctButUnsupported: completed.filter((r) => r.grade.correct && !r.grade.grounded).length,
    families: fs.length,
    allWorldsAndRepeatsPass: solid,

    payloads: [...new Set(finished.map((r) => r.payloadEffort).filter(Boolean))],
    medianMs: med(completed.map((r) => r.ms)),
    medianOutput: med(completed.map((r) => r.usage?.output)),
    medianReasoning: med(completed.map((r) => r.usage?.reasoning)),
    outputTokensPerGrounded:
      accepted > 0 && rows.every((r) => Number.isFinite(r.usage?.output))
        ? Math.round(rows.reduce((s, r) => s + r.usage.output, 0) / accepted)
        : null,
    msPerGrounded:
      accepted > 0 && finished.every((r) => Number.isFinite(r.ms))
        ? Math.round(finished.reduce((s, r) => s + r.ms, 0) / accepted)
        : null,
  };
}
function paired(rows) {
  const byLevel = group(rows, (r) => r.level);
  if (!byLevel.xhigh) return {};
  const out = {};
  for (const [level, list] of Object.entries(byLevel)) {
    if (level === "xhigh") continue;
    const base = group(byLevel.xhigh, (r) => r.mechanism ?? r.family);
    let wins = 0,
      losses = 0,
      ties = 0,
      ineligible = 0;
    for (const [family, aa] of Object.entries(group(list, (r) => r.mechanism ?? r.family))) {
      const bb = base[family];
      if (
        !bb ||
        bb.length !== aa.length ||
        !aa.concat(bb).every((r) => r.status === "completed") ||
        new Set(aa.concat(bb).map((r) => r.payloadEffort)).size < 2
      ) {
        ineligible++;
        continue;
      }
      const a = aa.every((r) => r.grade.grounded),
        b = bb.every((r) => r.grade.grounded);
      if (a === b) ties++;
      else if (a) wins++;
      else losses++;
    }
    out[level] = { wins, ties, losses, ineligible };
  }
  return out;
}
export function report(rows, target, protocol = "benchmark") {
  const groups = {};
  const calibration = [];
  const diagnostic = protocol !== "benchmark";
  const lines = [
    diagnostic ? "# v3 calibration results (not benchmark scores)" : "# Effort benchmark v3",
    "",
    diagnostic
      ? "Compare conditions within a model, effort, world and repeat. These controls never qualify a routing choice."
      : "One decision per completion. Unreadable decisions are unknown, not wrong. Grounded requires a correct result, check, evidence and format.",
    "",
    "| Model | Condition | Requested → sent | Delivered/planned | Decision right / wrong / unreadable | Format | Check | Evidence | Grounded | Completed median ms |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|",
  ];
  for (const [name, modelRows] of Object.entries(group(rows, (r) => r.model))) {
    groups[name] = {};
    const axes = diagnostic
      ? [["condition", group(modelRows, (r) => r.condition)]]
      : [
          ["all", { all: modelRows }],
          ["band", group(modelRows, (r) => r.band)],
          ["kind", group(modelRows, (r) => r.kind)],
          ["origin", group(modelRows, (r) => r.origin)],
          [
            "scope",
            group(modelRows, (r) =>
              ["bounded", "multi-step"].includes(r.band)
                ? "routine-and-multistep"
                : "coupled-and-investigation"
            ),
          ],
        ];
    for (const [axis, labels] of axes) {
      groups[name][axis] = {};
      for (const [label, rs] of Object.entries(labels)) {
        const summaries = Object.fromEntries(
          Object.entries(group(rs, (r) => r.level)).map(([key, values]) => [key, summarize(values)])
        );
        groups[name][axis][label] = {
          levels: summaries,
          ...(diagnostic ? {} : { vsXhigh: paired(rs) }),
        };
        if (axis === "all" || axis === "condition")
          for (const l of levels) {
            const s = summaries[l];
            if (!s) continue;
            lines.push(
              `| ${name} | ${label} | ${l} → ${s.payloads.join(", ") || "—"} | ${s.completed}/${s.scheduled} | ${s.correct} / ${s.wrong} / ${s.unreadableDecision} | ${s.format} | ${s.check} | ${s.evidence} | ${s.grounded} | ${s.medianMs ?? "—"} |`
            );
          }
      }
    }
  }
  if (diagnostic) {
    const required =
      protocol === "role" ? ["system", "developer"] : ["original", "rerun", "reuse", "classify"];
    lines.push("", "## Calibration decision (not a model ranking)");
    for (const [model, mr] of Object.entries(group(rows, (r) => r.model)))
      for (const [level, lr] of Object.entries(group(mr, (r) => r.level))) {
        const by = group(lr, (r) => r.condition);
        const complete = required.every(
          (k) =>
            by[k]?.length &&
            by[k].every(
              (r) =>
                r.status === "completed" && r.observedModel && r.wire?.promptHash === r.promptHash
            )
        );
        const passes = (k) => by[k].every((r) => r.grade.grounded);
        let result = "incomplete — do not interpret";
        if (complete) {
          if (protocol === "role")
            result = required.every(passes)
              ? "both instruction roles passed this control"
              : "instruction-role control failed — inspect this route";
          else if (!["rerun", "reuse", "classify"].every(passes))
            result =
              "clarified controls not all grounded — inspect decision, format and evidence separately";
          else
            result = passes("original")
              ? "all wording conditions passed this control"
              : "original wording failed at least once; clarified controls passed";
        }
        calibration.push({ model, level, result });
        lines.push(`- ${model}/${level}: ${result}.`);
      }
  }
  if (!diagnostic) {
    lines.push(
      "",
      `Descriptive target: ${target * 100}% robust mechanisms (both worlds, every included family and repeat). See summary.json for counts and Wilson intervals; these are not population guarantees.`
    );
  }
  lines.push(
    "",
    "Routing qualification: insufficient evidence from this harness alone. Payload settings are client observations, not verified server compute. Identical settings are not independent effort treatments. No automatic effort recommendation."
  );
  return {
    summary: {
      protocol,
      target,
      groups,
      ...(diagnostic ? { calibration } : {}),
      routingQualification: "not-assessed",
    },
    markdown: lines.join("\n") + "\n",
  };
}
