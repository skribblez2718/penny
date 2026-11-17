import { canonicalJson } from "../canonical-json.js";
import { validateContract } from "../contracts.js";
import type { ScriptV1 } from "./foundation-contracts.js";
import {
  WorkbenchRequestSchema,
  WorkbenchResultSchema,
  type WorkbenchRequest,
  type WorkbenchCapability,
  type WorkbenchTake,
  type WorkbenchPlan,
  type WorkbenchProfile,
  type WorkbenchVersionRef,
} from "./voice-workbench-contracts.js";

const equal = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const key = (s: { feature: string; name: string }) => `${s.feature}:${s.name}`;
type Setting = WorkbenchRequest["defaults"][number];
type Parameter = WorkbenchCapability["parameters"][number];
function validateVersions(versions: WorkbenchVersionRef[]) {
  const pins = new Map<string, string>();
  for (const v of versions) {
    const k = `${v.kind}:${v.id}:${v.version}`;
    if (pins.has(k) && pins.get(k) !== v.sha256)
      throw new Error("Workbench conflicting immutable pins");
    pins.set(k, v.sha256);
  }
}
function takeVersions(t: WorkbenchTake) {
  return [
    t.take,
    ...(t.derived_reference ? [t.derived_reference] : []),
    ...t.identity.references,
    ...(t.identity.identity ? [t.identity.identity] : []),
    ...(t.identity.voice ? [t.identity.voice] : []),
    ...(t.supersedes ? [t.supersedes] : []),
    ...t.dependencies.map((d) => d.asset),
    ...t.transforms.flatMap((x) => [x.version, ...x.inputs.map((i) => i.source)]),
  ];
}
function values(settings: Setting[]) {
  const result = new Map(settings.map((s) => [key(s), s.value]));
  if (result.size !== settings.length) throw new Error("Workbench duplicate control");
  return result;
}
function checkValue(p: Parameter, value: Setting["value"]) {
  const valid =
    p.kind === "number" || p.kind === "integer"
      ? typeof value === "number" &&
        Number.isFinite(value) &&
        (p.kind !== "integer" || Number.isSafeInteger(value)) &&
        value >= p.minimum &&
        value <= p.maximum &&
        p.semantics === "mechanism"
      : p.kind === "text"
        ? typeof value === "string" && Array.from(value).length <= p.max_characters
        : p.kind === "choice"
          ? typeof value === "string" && p.choices.includes(value)
          : typeof value === "boolean";
  if (!valid) throw new Error("Workbench unsupported control value");
}
export function prepareWorkbenchRequest(
  input: unknown,
  capability: WorkbenchCapability,
  limits: { max_units: number; max_text_bytes: number; max_control_bytes: number }
) {
  const request = validateContract(WorkbenchRequestSchema, input, "Workbench request");
  // Processing is intentionally not an executable consumer route yet. Current record schemas are
  // understood, but a synthesis consumer must not silently reinterpret a processing request.
  if (
    request.processing ||
    request.backend.family === "local_pcm" ||
    !["generate", "design", "clone"].includes(request.operation) ||
    !equal(request.backend, capability.backend) ||
    capability.operation !== request.operation ||
    capability.readiness.state !== "ready" ||
    capability.readiness.causes.length ||
    request.units.length > limits.max_units ||
    request.units.reduce((n, u) => n + Buffer.byteLength(u.original_text), 0) >
      limits.max_text_bytes ||
    new Set(request.units.map((u) => u.unit_id)).size !== request.units.length
  )
    throw new Error("Workbench unavailable/incompatible synthesis request");
  validateVersions([
    ...[
      request.default_identity,
      ...request.units.flatMap((u) => (u.identity ? [u.identity] : [])),
    ].flatMap((i) => [
      ...i.references,
      ...(i.identity ? [i.identity] : []),
      ...(i.voice ? [i.voice] : []),
    ]),
    ...request.units.flatMap((u) => (u.supersedes ? [u.supersedes] : [])),
  ]);
  if (
    request.seed !== null &&
    (capability.seed.status !== "supported" ||
      request.seed < capability.seed.minimum ||
      request.seed > capability.seed.maximum)
  )
    throw new Error("Workbench seed unsupported");
  const parameters = new Map(capability.parameters.map((p) => [key(p), p]));
  if (parameters.size !== capability.parameters.length)
    throw new Error("Workbench duplicate parameter");
  const defaults = values(request.defaults);
  for (const p of parameters.values()) {
    if (
      (p.feature === "sampling" && p.name === "seed") ||
      ((p.kind === "number" || p.kind === "integer") &&
        (!Number.isFinite(p.minimum) ||
          !Number.isFinite(p.maximum) ||
          p.minimum > p.maximum ||
          p.semantics !== "mechanism"))
    )
      throw new Error("Workbench invalid capability parameter");
    if (p.default !== null) checkValue(p, p.default);
  }
  if (
    capability.seed.status === "supported" &&
    (!Number.isSafeInteger(capability.seed.minimum) ||
      !Number.isSafeInteger(capability.seed.maximum) ||
      capability.seed.minimum > capability.seed.maximum)
  )
    throw new Error("Workbench invalid seed capability");
  for (const rule of capability.combinations) {
    if (!rule.requires.length && !rule.forbids.length)
      throw new Error("Workbench empty combination constraint");
    for (const k of [...rule.when, ...rule.requires, ...rule.forbids])
      if (!parameters.has(key(k))) throw new Error("Workbench unknown combination parameter");
    for (const c of rule.when) {
      const parameter = parameters.get(key(c));
      if (!parameter) throw new Error("Workbench combination parameter absent");
      if (c.equals !== null) checkValue(parameter, c.equals);
    }
  }
  const units = request.units.map((unit) => {
    if (!unit.original_text.trim()) throw new Error("Workbench empty synthesis unit");
    const identity = unit.identity ?? request.default_identity;
    for (const selected of [identity, request.default_identity]) {
      if (
        !capability.identity_modes.includes(selected.mode) ||
        (selected.mode === "saved_voice") !== (selected.voice !== null) ||
        (selected.identity !== null && selected.identity.kind !== "identity") ||
        (selected.voice !== null && selected.voice.kind !== "voice") ||
        selected.references.some((r) => r.kind !== "reference") ||
        (selected.mode === "reference" && !selected.references.length) ||
        (["none", "preset", "description"].includes(selected.mode) && selected.references.length)
      )
        throw new Error("Workbench identity selection invalid");
    }
    if (unit.supersedes !== null && unit.supersedes.kind !== "take")
      throw new Error("Workbench retake pin invalid");
    const overrides = values(unit.overrides);
    for (const [k, v] of [...defaults, ...overrides]) {
      const p = parameters.get(k);
      if (!p) throw new Error("Workbench unsupported control");
      checkValue(p, v);
    }
    const settings = new Map(
      [...parameters.values()].filter((p) => p.default !== null).map((p) => [key(p), p.default])
    );
    for (const [k, v] of [...defaults, ...overrides]) settings.set(k, v);
    if (
      Array.from(settings.values()).reduce<number>(
        (n, v) => n + (typeof v === "string" ? Buffer.byteLength(v) : 0),
        0
      ) > limits.max_control_bytes
    )
      throw new Error("Workbench control text allowance");
    for (const p of parameters.values())
      if (p.required && !settings.has(key(p))) throw new Error("Workbench required control absent");
    for (const rule of capability.combinations) {
      for (const k of [...rule.when, ...rule.requires, ...rule.forbids])
        if (!parameters.has(key(k))) throw new Error("Workbench unknown combination parameter");
      if (
        rule.when.every(
          (c) =>
            settings.has(key(c)) && (c.equals === null || equal(settings.get(key(c)), c.equals))
        ) &&
        (rule.requires.some((c) => !settings.has(key(c))) ||
          rule.forbids.some((c) => settings.has(key(c))))
      )
        throw new Error("Workbench conflicting controls");
    }
    return { unit, identity, settings, intent: new Map([...defaults, ...overrides]) };
  });
  return { request, units, parameters, seed: capability.seed };
}
export function validateWorkbenchTake(t: WorkbenchTake) {
  if (
    t.take.kind !== "take" ||
    t.take.sha256 !== t.audio.sha256 ||
    (t.text_status === "observed") !== (t.effective_text !== null) ||
    (t.assurance === "managed_custody") !== t.custody_evidence.length > 0 ||
    new Set(t.controls.map(key)).size !== t.controls.length ||
    t.controls.some((c) => (c.status === "applied") !== (c.effective !== null))
  )
    throw new Error("Workbench inconsistent provenance");
  validateVersions(takeVersions(t));
  if (
    t.derived_reference &&
    (t.derived_reference.kind !== "reference" ||
      t.derived_reference.sha256 !== t.audio.sha256 ||
      t.transforms.at(-1)?.operation !== "reference_trim")
  )
    throw new Error("Workbench derived reference drift");
  for (const audio of [t.clean_audio, t.audio])
    if (
      Math.abs(audio.duration_seconds - audio.frame_count / audio.sample_rate_hz) >
      1e-12 * audio.duration_seconds
    )
      throw new Error("Workbench duration metadata mismatch");
  const dependencies = t.dependencies.map((d) => canonicalJson(d.asset));
  if (
    new Set(dependencies).size !== dependencies.length ||
    dependencies.includes(canonicalJson(t.take))
  )
    throw new Error("Workbench duplicate/self dependency");
  for (const pin of [
    ...t.identity.references,
    ...(t.identity.identity ? [t.identity.identity] : []),
    ...(t.identity.voice ? [t.identity.voice] : []),
    ...t.transforms.flatMap((x) => x.inputs.map((i) => i.source)),
  ])
    if (!t.dependencies.some((d) => d.required && equal(d.asset, pin) && d.state !== "unavailable"))
      throw new Error("Workbench missing required dependency");
  if (
    t.retention.mode === "explicit_save" &&
    (t.audio.completeness !== "complete" ||
      t.dependencies.some((d) => d.required && d.state !== "saved"))
  )
    throw new Error("Workbench incomplete saved graph");
  if (
    t.supersedes &&
    (t.supersedes.kind !== "take" ||
      (t.supersedes.id === t.take.id && t.supersedes.version >= t.take.version))
  )
    throw new Error("Workbench invalid supersession");
  let previous = t.clean_audio.sha256;
  for (const x of t.transforms) {
    if (
      x.version.kind !== "edit" ||
      !x.inputs.some((i) => i.source.sha256 === previous) ||
      x.inputs.some((i) => i.start_frame >= i.end_frame_exclusive) ||
      (x.bypassed && (x.inputs.length !== 1 || x.output_sha256 !== previous))
    )
      throw new Error("Workbench invalid transformation chain");
    previous = x.output_sha256;
  }
  if (previous !== t.audio.sha256 || (!t.transforms.length && !equal(t.audio, t.clean_audio)))
    throw new Error("Workbench changed audio lacks provenance");
}
export function validateWorkbenchResult(
  prepared: ReturnType<typeof prepareWorkbenchRequest>,
  input: unknown,
  job: string,
  assurance: WorkbenchTake["assurance"]
) {
  const r = validateContract(WorkbenchResultSchema, input, "Workbench result");
  if (
    r.request_id !== prepared.request.request_id ||
    r.job_id !== job ||
    !equal(
      r.expected_unit_ids,
      prepared.request.units.map((u) => u.unit_id)
    ) ||
    r.status !== "complete" ||
    !r.completion_evidence.length ||
    r.takes.length !== prepared.units.length ||
    new Set(r.takes.map((t) => t.unit_id)).size !== r.takes.length ||
    new Set(r.chunks.map((c) => c.chunk_id)).size !== r.chunks.length ||
    r.chunks.some((c) => c.unit_ids.some((id) => !r.expected_unit_ids.includes(id)))
  )
    throw new Error("Workbench incomplete/wrong request/job/unit correspondence");
  validateVersions(r.takes.flatMap(takeVersions));
  // A take version binds one caller's provenance. Distinct pins may legitimately
  // contain identical audio, but one pin cannot stand for two returned units.
  if (
    new Set(r.takes.map((t) => canonicalJson([t.take.id, t.take.version]))).size !== r.takes.length
  )
    throw new Error("Workbench take pin reused across caller units");
  for (const t of r.takes) {
    validateWorkbenchTake(t);
    const u = prepared.units.find((x) => x.unit.unit_id === t.unit_id);
    if (
      !u ||
      t.request_id !== r.request_id ||
      t.job_id !== job ||
      t.assurance !== assurance ||
      !equal(t.backend, prepared.request.backend) ||
      t.speaker_id !== u.unit.speaker_id ||
      t.original_text !== u.unit.original_text ||
      !equal(t.identity, u.identity) ||
      !equal(t.supersedes, u.unit.supersedes) ||
      t.audio.completeness !== "complete" ||
      t.controls.length !== u.settings.size
    )
      throw new Error("Workbench take/identity/retake drift");
    for (const c of t.controls) {
      const p = prepared.parameters.get(key(c));
      if (!p || !u.settings.has(key(c)) || !equal(c.requested, u.intent.get(key(c)) ?? null))
        throw new Error("Workbench effective control drift");
      if (c.effective !== null) checkValue(p, c.effective);
    }
    if (t.seed.requested !== prepared.request.seed)
      throw new Error("Workbench seed provenance drift");
    if (
      t.seed.status === "applied" &&
      (prepared.request.seed === null ||
        prepared.request.seed !== t.seed.effective ||
        prepared.seed.status !== "supported" ||
        t.seed.mechanism !== prepared.seed.mechanism)
    )
      throw new Error("Workbench substituted seed");
  }
  return r;
}
/** The explicit plan is an exact approved script projection, never a guessed delivery router. */
export function validateWorkbenchPlan(
  plan: WorkbenchPlan,
  script: ScriptV1,
  profile: WorkbenchProfile
) {
  const prepared = prepareWorkbenchRequest(plan.request, profile.capability, {
    max_units: profile.limits.max_chunks,
    max_text_bytes: profile.limits.max_text_bytes,
    max_control_bytes: profile.limits.max_text_bytes,
  });
  const lines = [
    ...script.scenes.flatMap((s) => s.ordered_lines),
    ...script.narration_lines.map((l) => ({ ...l, speaker_id: plan.narration_speaker_id })),
  ];
  const selected = new Map(plan.selected_takes.map((x) => [x.unit_id, x.take]));
  if (
    lines.length > profile.limits.max_chunks ||
    selected.size !== plan.selected_takes.length ||
    prepared.units.some((u) => selected.has(u.unit.unit_id)) ||
    lines.length !== prepared.units.length + selected.size ||
    new Set(lines.map((l) => l.line_id)).size !== lines.length
  )
    throw new Error("Workbench script selection coverage mismatch");
  for (const line of lines) {
    const u = prepared.units.find((u) => u.unit.unit_id === line.line_id);
    const pin = selected.get(line.line_id);
    const saved =
      pin && profile.pins.find((p) => equal(p.version, pin) && p.state === "saved")?.saved_take;
    if (u) {
      if (
        u.unit.original_text !== line.text ||
        u.unit.speaker_id !== line.speaker_id ||
        u.settings.get(key(plan.delivery_parameter)) !== line.delivery_intent
      )
        throw new Error("Workbench script speaker/text/delivery mismatch");
    } else if (
      !saved ||
      saved.original_text !== line.text ||
      saved.speaker_id !== line.speaker_id ||
      !saved.controls.some(
        (c) => key(c) === key(plan.delivery_parameter) && c.requested === line.delivery_intent
      )
    )
      throw new Error("Workbench saved selection/script mismatch");
  }
  return prepared;
}
