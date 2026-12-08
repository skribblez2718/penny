const textBlocks = (content) =>
  Array.isArray(content) && content.every((b) => b?.type === "text" && typeof b.text === "string");

function setupEntry(entry, model) {
  if (entry.type === "model_change")
    return entry.provider === model.provider && entry.modelId === model.id;
  return (
    entry.type === "thinking_level_change" ||
    (entry.type === "message" && entry.message?.role === "system")
  );
}

function omitsEmptyError(error, edit) {
  return (
    error.type === "message" &&
    error.message?.role === "assistant" &&
    error.message.stopReason === "error" &&
    Array.isArray(error.message.content) &&
    !error.message.content.length &&
    edit.type === "context_edit" &&
    edit.targetId === error.id &&
    edit.replacement === null
  );
}

// Recognize Pi's single-turn retry history, not an arbitrary later answer.
// Raw order represents the active branch only if every link forms one unbroken chain.
export function recoveredTurn(entries, user, requestedModel) {
  const ids = new Set();
  let parentId = null;
  let turns;
  for (const e of entries) {
    if (!e || typeof e.id !== "string" || !e.id || ids.has(e.id) || e.parentId !== parentId) return;
    ids.add(e.id);
    parentId = e.id;
    if (e.type === "custom" && e.customType === "penny.observability.agent-lifecycle") continue;
    if (turns) turns.push(e);
    else if (e === user) {
      if (typeof user.message.content !== "string" && !textBlocks(user.message.content)) return;
      turns = [];
    } else if (!setupEntry(e, requestedModel)) return;
  }
  // After the task: (empty error, omit that exact error)+, one text answer, EOF.
  if (!turns || turns.length < 3 || turns.length % 2 !== 1) return;
  const answer = turns.pop();
  if (
    answer.type !== "message" ||
    answer.message?.role !== "assistant" ||
    answer.message.stopReason !== "stop" ||
    !textBlocks(answer.message.content)
  )
    return;
  for (let i = 0; i < turns.length; i += 2) if (!omitsEmptyError(turns[i], turns[i + 1])) return;
  return { answer, omittedErrors: turns.length / 2 };
}

export function nativeHandoff(job, observed, { prompt, answer }) {
  return {
    sessionId: observed.id,
    alias: job.alias,
    requestedModel: job.requestedModel,
    observedModels: observed.observedModels,
    requestedEffort: job.effort,
    observedEffort: observed.observedEffort,
    prompt,
    answer,
  };
}
