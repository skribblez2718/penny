import { registerTool } from "../../lib/pi-tool-registration.js";
/**
 * Questionnaire Extension - Ask users questions with options + custom input
 *
 * Provides the `questionnaire` tool that agents can use to ask questions.
 * In interactive mode (hasUI): presents a full TUI with selectable options
 *   and an inline editor for custom responses.
 * In non-interactive mode (print/json): returns questions as structured text
 *   so the agent can relay them and receive answers in subsequent turns.
 *
 * Architecture:
 *   - Agent calls questionnaire tool with questions + options
 *   - Interactive: ctx.ui.custom() shows a TUI, user picks/types, returns answer
 *   - Non-interactive: tool returns structured text describing the questions,
 *     which the agent includes in its response for the caller to handle
 */

import type {
  AgentToolResult,
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  Theme,
  ToolRenderResultOptions,
} from "@earendil-works/pi-coding-agent";
import {
  Editor,
  type EditorTheme,
  type TUI,
  Key,
  matchesKey,
  Text,
  truncateToWidth,
} from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";
import {
  consumeTrustedQuestionnaireTransport,
  resolveTrustedQuestionnaireTransport,
  revokeTrustedQuestionnaireTransport,
  signTrustedHumanEvent,
  type TrustedQuestionnaireBinding,
} from "../skill/execution-receipts.js";

// ============================================================
// Types
// ============================================================

interface Answer {
  id: string;
  value: string;
  label: string;
  wasCustom: boolean;
  index?: number;
}

interface QuestionnaireResult {
  questions: Question[];
  answers: Answer[];
  cancelled: boolean;
  trustedHumanEvents?: Record<string, unknown>[];
  trustedCompletion?: { text: string };
}

type DisplayOption = QuestionOption & { isOther?: boolean; isSelected?: boolean };

export interface QuestionnaireUIHandlers {
  render: (width: number) => string[];
  handleInput: (data: string) => void;
  invalidate: () => void;
}

/** Details payload attached to the tool result. */
type QuestionnaireDetails = QuestionnaireResult & { needsUserInput?: boolean };

// ============================================================
// Local text wrapping (ANSI-aware word-wrap for TUI content)
// ============================================================

// ANSI escape sequence regex for stripping visible-length calculations
// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*[a-zA-Z]/g;

/**
 * Calculate visible width of a string (excluding ANSI escape codes).
 */
function visibleLen(s: string): number {
  return s.replace(ANSI_RE, "").length;
}

/**
 * Word-wrap a string that may contain ANSI escape codes into multiple lines.
 * Preserves ANSI codes so styling carries over. Each returned line has
 * visible width ≤ maxWidth.
 *
 * @param text - Styled text (may contain ANSI codes)
 * @param maxWidth - Maximum visible width per line
 * @param indent - Leading spaces for continuation lines
 * @returns Array of wrapped lines
 */
function wrapStyledText(text: string, maxWidth: number, indent = 0): string[] {
  if (maxWidth <= 0) return [text];
  if (visibleLen(text) <= maxWidth) return [text];

  // Split into words (preserving ANSI codes within each word)
  const words: string[] = [];
  let current = "";
  let inAnsi = false;
  for (const ch of text) {
    if (ch === "\x1b") inAnsi = true;
    if (inAnsi) {
      current += ch;
      if (/[a-zA-Z]/.test(ch)) inAnsi = false;
      continue;
    }
    if (ch === " " || ch === "\n") {
      if (current) words.push(current);
      current = ch === "\n" ? "" : "";
      continue;
    }
    current += ch;
  }
  if (current) words.push(current);

  const lines: string[] = [];
  let line = "";
  let lineLen = 0;

  for (const word of words) {
    const wordLen = visibleLen(word);
    const spaceLen = lineLen > 0 ? 1 : 0;
    const totalLen = lineLen + spaceLen + wordLen;

    if (totalLen <= maxWidth) {
      line += (lineLen > 0 ? " " : "") + word;
      lineLen += spaceLen + wordLen;
    } else {
      if (line) lines.push(line);
      line = " ".repeat(indent) + word;
      lineLen = indent + wordLen;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [text];
}

// ============================================================
// Schema
// ============================================================

const QuestionOptionSchema = Type.Object({
  value: Type.String({ description: "The value returned when selected" }),
  label: Type.String({ description: "Display label for the option" }),
  description: Type.Optional(
    Type.String({ description: "Optional description shown below label" })
  ),
});

const QuestionSchema = Type.Object({
  id: Type.String({ description: "Unique identifier for this question" }),
  label: Type.Optional(
    Type.String({
      description:
        "Short contextual label for tab bar, e.g. 'Scope', 'Priority' (defaults to Q1, Q2)",
    })
  ),
  prompt: Type.String({ description: "The full question text to display" }),
  options: Type.Array(QuestionOptionSchema, { description: "Available options to choose from" }),
  allowOther: Type.Optional(
    Type.Boolean({ description: "Allow 'Type something' option (default: true)" })
  ),
  type: Type.Optional(
    Type.Union([Type.Literal("single"), Type.Literal("multi")], {
      description: "Selection mode: single (radio) or multi (checkboxes). Default: single.",
    })
  ),
});

// NOTE: deliberately a FLAT object, not a top-level Type.Union. The pi
// tool-schema bridge cannot expose a top-level union to the model — it
// degrades to an empty `properties: {}` schema, the harness then stringifies
// structured args, and validation rejects every call ("must match a schema in
// anyOf"). Exactly-one-of semantics are enforced at runtime in execute()
// (`hasQuestions === hasCapability` guard), which was already the effective
// enforcement path.
const QuestionnaireParams = Type.Object(
  {
    questions: Type.Optional(
      Type.Array(QuestionSchema, {
        description:
          "Questions to ask the user. Provide EITHER this OR trustedTransportCapability — exactly one, never both.",
      })
    ),
    trustedTransportCapability: Type.Optional(
      Type.String({
        minLength: 43,
        maxLength: 43,
        description:
          "Opaque one-time capability emitted by the trusted skill driver for an approval gate. Mutually exclusive with questions.",
      })
    ),
  },
  { additionalProperties: false }
);

type QuestionOption = Static<typeof QuestionOptionSchema>;
type Question = Static<typeof QuestionSchema>;
type QuestionnaireParamsInput = Static<typeof QuestionnaireParams>;

// ============================================================
// Interactive mode rendering
// ============================================================

function _renderInteractive(
  params: { questions: Question[] },
  ctx: { hasUI: boolean }
): Promise<QuestionnaireResult> | QuestionnaireResult {
  // Non-interactive: return questions as structured text
  if (!ctx.hasUI) {
    // This shouldn't be reached (handled in execute), but as safety:
    const result: QuestionnaireResult = {
      questions: params.questions,
      answers: params.questions.map((q) => ({
        id: q.id,
        value: "__no_ui__",
        label: q.type === "multi" ? "(multi-select)" : "No UI available — non-interactive mode",
        wasCustom: false,
      })),
      cancelled: true,
    };
    return result;
  }

  // This branch is unreachable from execute() but satisfies type checker
  const result: QuestionnaireResult = {
    questions: params.questions,
    answers: [],
    cancelled: true,
  };
  return result;
}

// ============================================================
// TUI State Machine (extracted for testability)
// ============================================================

export function createQuestionnaireUI(
  questions: Question[],
  tui: TUI,
  theme: Theme,
  done: (result: QuestionnaireResult) => void
): QuestionnaireUIHandlers {
  const isMulti = questions.length > 1;
  const totalTabs = questions.length + 1; // questions + Submit

  let currentTab = 0;
  let optionIndex = 0;
  let inputMode = false;
  let inputQuestionId: string | null = null;
  let cachedLines: string[] | undefined;
  const answers = new Map<string, Answer>();
  const multiSelections = new Map<string, Set<number>>();

  // Editor for "Type something" option
  const editorTheme: EditorTheme = {
    borderColor: (s) => theme.fg("accent", s),
    selectList: {
      selectedPrefix: (t) => theme.fg("accent", t),
      selectedText: (t) => theme.fg("accent", t),
      description: (t) => theme.fg("muted", t),
      scrollInfo: (t) => theme.fg("dim", t),
      noMatch: (t) => theme.fg("warning", t),
    },
  };
  const editor = new Editor(tui, editorTheme);

  // Helpers
  function refresh() {
    cachedLines = undefined;
    tui.requestRender();
  }

  function submit(cancelled: boolean) {
    done({ questions, answers: Array.from(answers.values()), cancelled });
  }

  function currentQuestion(): Question | undefined {
    return questions[currentTab];
  }

  function currentOptions(): DisplayOption[] {
    const q = currentQuestion();
    if (!q) return [];
    const selection = multiSelections.get(q.id);
    const opts: DisplayOption[] = [
      ...q.options.map((opt, i) => ({
        ...opt,
        isSelected: selection?.has(i) ?? false,
      })),
    ];
    if (q.allowOther) {
      opts.push({ value: "__other__", label: "Type something.", isOther: true });
    }
    return opts;
  }

  function allAnswered(): boolean {
    return questions.every((q) => answers.has(q.id));
  }

  function advanceAfterAnswer() {
    if (!isMulti) {
      submit(false);
      return;
    }
    if (currentTab < questions.length - 1) {
      currentTab++;
    } else {
      currentTab = questions.length; // Submit tab
    }
    optionIndex = 0;
    refresh();
  }

  function saveAnswer(
    questionId: string,
    value: string,
    label: string,
    wasCustom: boolean,
    index?: number
  ) {
    answers.set(questionId, { id: questionId, value, label, wasCustom, index });
  }

  function confirmMultiSelect(q: Question, opts: DisplayOption[]) {
    const selection = multiSelections.get(q.id) || new Set<number>();
    const selectedOpts = Array.from(selection)
      .sort((a, b) => a - b)
      .map((idx) => opts[idx]);
    const selectedValues = selectedOpts.map((o) => o.value);
    const selectedLabels = selectedOpts.map((o) => o.label);
    saveAnswer(q.id, selectedValues.join(","), selectedLabels.join("; "), false);
    advanceAfterAnswer();
  }

  // Editor submit callback
  editor.onSubmit = (value: string) => {
    if (!inputQuestionId) return;
    const trimmed = value.trim() || "(no response)";
    const q = questions.find((q) => q.id === inputQuestionId);
    const selection = multiSelections.get(inputQuestionId);
    if (q && q.type === "multi" && selection) {
      const selectedOpts = Array.from(selection)
        .sort((a, b) => a - b)
        .map((idx) => q.options[idx]);
      const values = [...selectedOpts.map((o) => o.value), trimmed];
      const labels = [...selectedOpts.map((o) => o.label), trimmed];
      saveAnswer(inputQuestionId, values.join(","), labels.join("; "), false);
      multiSelections.delete(inputQuestionId);
    } else {
      saveAnswer(inputQuestionId, trimmed, trimmed, true);
    }
    inputMode = false;
    inputQuestionId = null;
    editor.setText("");
    advanceAfterAnswer();
  };

  function handleInput(data: string) {
    // Input mode: route to editor
    if (inputMode) {
      if (matchesKey(data, Key.escape)) {
        inputMode = false;
        inputQuestionId = null;
        editor.setText("");
        refresh();
        return;
      }
      editor.handleInput(data);
      refresh();
      return;
    }

    const q = currentQuestion();
    const opts = currentOptions();

    // Tab navigation (multi-question only)
    if (isMulti) {
      if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) {
        currentTab = (currentTab + 1) % totalTabs;
        optionIndex = 0;
        refresh();
        return;
      }
      if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) {
        currentTab = (currentTab - 1 + totalTabs) % totalTabs;
        optionIndex = 0;
        refresh();
        return;
      }
    }

    // Submit tab
    if (currentTab === questions.length) {
      if (matchesKey(data, Key.enter) && allAnswered()) {
        submit(false);
      } else if (matchesKey(data, Key.escape)) {
        submit(true);
      }
      return;
    }

    // Option navigation
    if (matchesKey(data, Key.up)) {
      optionIndex = Math.max(0, optionIndex - 1);
      refresh();
      return;
    }
    if (matchesKey(data, Key.down)) {
      optionIndex = Math.min(opts.length - 1, optionIndex + 1);
      refresh();
      return;
    }

    // Select / toggle option
    // Multi-select toggle (Space to check/uncheck)
    if (q && q.type === "multi" && data === " ") {
      const selection = multiSelections.get(q.id) || new Set<number>();
      if (selection.has(optionIndex)) {
        selection.delete(optionIndex);
      } else {
        selection.add(optionIndex);
      }
      multiSelections.set(q.id, selection);
      refresh();
      return;
    }

    // Select / confirm option
    if (matchesKey(data, Key.enter) && q) {
      if (q.type === "multi") {
        confirmMultiSelect(q, opts);
        return;
      }
      const opt = opts[optionIndex];
      if (opt.isOther) {
        inputMode = true;
        inputQuestionId = q.id;
        editor.setText("");
        refresh();
        return;
      }
      saveAnswer(q.id, opt.value, opt.label, false, optionIndex + 1);
      advanceAfterAnswer();
      return;
    }

    // Cancel
    if (matchesKey(data, Key.escape)) {
      submit(true);
    }
  }

  function render(width: number): string[] {
    if (cachedLines) return cachedLines;

    const lines: string[] = [];
    const q = currentQuestion();
    const opts = currentOptions();

    // Helper to add truncated line (for UI chrome that should not wrap)
    const add = (s: string) => lines.push(truncateToWidth(s, width));

    // Helper to wrap styled text across multiple lines (for content that must not be cut off)
    const wrap = (s: string, indent = 2) => {
      const wrapped = wrapStyledText(s, width - indent, indent);
      for (const line of wrapped) {
        lines.push(line);
      }
    };

    add(theme.fg("accent", "─".repeat(width)));

    // Tab bar (multi-question only)
    if (isMulti) {
      const tabs: string[] = ["← "];
      for (let i = 0; i < questions.length; i++) {
        const isActive = i === currentTab;
        const isAnswered = answers.has(questions[i].id);
        const lbl = questions[i].label ?? questions[i].id;
        const box = isAnswered ? "■" : "□";
        const color = isAnswered ? "success" : "muted";
        const text = ` ${box} ${lbl} `;
        const styled = isActive
          ? theme.bg("selectedBg", theme.fg("text", text))
          : theme.fg(color, text);
        tabs.push(`${styled} `);
      }
      const canSubmit = allAnswered();
      const isSubmitTab = currentTab === questions.length;
      const submitText = " ✓ Submit ";
      const submitStyled = isSubmitTab
        ? theme.bg("selectedBg", theme.fg("text", submitText))
        : theme.fg(canSubmit ? "success" : "dim", submitText);
      tabs.push(`${submitStyled} →`);
      add(` ${tabs.join("")}`);
      lines.push("");
    }

    // Helper to render options list
    function renderOptions() {
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i];
        const isFocused = i === optionIndex;
        const isOther = opt.isOther === true;
        const isMultiQ = q?.type === "multi";
        let prefix: string;
        if (isMultiQ && !isOther) {
          const isSelected = opt.isSelected ?? false;
          prefix = isSelected ? "[x] " : "[ ] ";
        } else {
          prefix = isFocused ? theme.fg("accent", "> ") : "  ";
        }
        const color = isFocused ? "accent" : "text";
        if (isOther && inputMode) {
          add(prefix + theme.fg("accent", `${i + 1}. ${opt.label} ✎`));
        } else {
          add(prefix + theme.fg(color, `${i + 1}. ${opt.label}`));
        }
        if (opt.description) {
          wrap(theme.fg("muted", opt.description), 5);
        }
      }
    }

    // Content
    if (inputMode && q) {
      wrap(theme.fg("text", q.prompt));
      lines.push("");
      renderOptions();
      lines.push("");
      add(theme.fg("muted", " Your answer:"));
      for (const line of editor.render(width - 2)) {
        add(` ${line}`);
      }
      lines.push("");
      add(theme.fg("dim", " Enter to submit • Esc to cancel"));
    } else if (currentTab === questions.length) {
      // Submit tab
      add(theme.fg("accent", theme.bold(" Ready to submit")));
      lines.push("");
      for (const question of questions) {
        const answer = answers.get(question.id);
        if (answer) {
          const prefix = answer.wasCustom ? "(wrote) " : "";
          add(
            `${theme.fg("muted", ` ${question.label}: `)}${theme.fg("text", prefix + answer.label)}`
          );
        }
      }
      lines.push("");
      if (allAnswered()) {
        add(theme.fg("success", " Press Enter to submit"));
      } else {
        const missing = questions
          .filter((q) => !answers.has(q.id))
          .map((q) => q.label)
          .join(", ");
        add(theme.fg("warning", ` Unanswered: ${missing}`));
      }
    } else if (q) {
      wrap(theme.fg("text", q.prompt));
      lines.push("");
      renderOptions();
    }

    lines.push("");
    if (!inputMode) {
      let help: string;
      if (q?.type === "multi") {
        help = " Space toggle • Enter confirm • ↑↓ choose • Esc cancel";
      } else {
        help = isMulti
          ? " Tab/←→ navigate • ↑↓ select • Enter confirm • Esc cancel"
          : " ↑↓ navigate • Enter select • Esc cancel";
      }
      add(theme.fg("dim", help));
    }
    add(theme.fg("accent", "─".repeat(width)));

    cachedLines = lines;
    return lines;
  }

  return {
    render,
    invalidate: () => {
      cachedLines = undefined;
    },
    handleInput,
  };
}

function showQuestionnaire(
  questions: Question[],
  ctx: ExtensionContext
): Promise<QuestionnaireResult> {
  return ctx.ui.custom<QuestionnaireResult>((tui, theme, _kb, done) =>
    createQuestionnaireUI(questions, tui, theme, done)
  );
}

/** Same owner transport and TUI as the tool, but kept inside the native caller.
 * Preserve the distinction between a selected option and typed text. */
export async function presentTrustedNativeQuestionnaire(
  capability: string,
  ctx: ExtensionContext,
  signal?: AbortSignal
): Promise<QuestionnaireResult | undefined> {
  try {
    signal?.throwIfAborted();
    if (!ctx.hasUI || ctx.mode !== "tui") return undefined;
    const pending = resolveTrustedQuestionnaireTransport(capability);
    if (pending === undefined) return undefined;
    const result = await showQuestionnaire(pending.questions, ctx);
    signal?.throwIfAborted();
    if (result.cancelled) return undefined;
    const consumed = consumeTrustedQuestionnaireTransport(capability);
    if (consumed === undefined) return undefined;
    if (consumed.completion !== undefined) {
      consumed.completion.revoke();
      return undefined;
    }
    return result;
  } finally {
    revokeTrustedQuestionnaireTransport(capability);
  }
}

// ============================================================
// Extension Registration
// ============================================================

export default function questionnaire(pi: ExtensionAPI): void {
  registerTool<typeof QuestionnaireParams, QuestionnaireDetails>(pi, {
    name: "questionnaire",
    label: "Questionnaire",
    description: [
      "Ask the user one or more questions with predefined options and optional custom input.",
      "Use for clarifying requirements, getting preferences, confirming decisions, or resolving ambiguity.",
      "When you lack critical information and asking the user would improve your output, USE THIS TOOL.",
      "Do NOT guess when you can ask. Do NOT assume when clarification is available.",
      "",
      "For single questions, provides a simple option list.",
      "For multiple questions, shows a tab-based interface.",
      "The 'Type something' option always appears, allowing custom answers.",
      "",
      "IMPORTANT: This tool REQUIRES interactive mode. If running in non-interactive mode (subagent/print mode),",
      "the tool returns the questions as structured text for the caller to relay to the user.",
    ].join("\n"),
    parameters: QuestionnaireParams,

    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      signal?.throwIfAborted();
      const hasQuestions = Array.isArray(params.questions);
      const capability =
        typeof params.trustedTransportCapability === "string"
          ? params.trustedTransportCapability
          : undefined;
      const hasCapability = capability !== undefined;
      if (hasQuestions === hasCapability) {
        return {
          content: [
            {
              type: "text",
              text: "Questionnaire requires exactly one of questions or trustedTransportCapability",
            },
          ],
          details: { questions: [], answers: [], cancelled: true },
        };
      }

      let trustedBinding: TrustedQuestionnaireBinding | undefined;
      let sourceQuestions = params.questions ?? [];
      if (capability) {
        const trustedTransport = resolveTrustedQuestionnaireTransport(capability);
        if (!trustedTransport) {
          return {
            content: [
              { type: "text", text: "Trusted questionnaire capability is invalid or stale" },
            ],
            details: { questions: [], answers: [], cancelled: true },
          };
        }
        sourceQuestions = trustedTransport.questions;
        trustedBinding = trustedTransport.binding;
      }
      const questions: Question[] = sourceQuestions.map((q, i) => ({
        ...q,
        label: q.label || `Q${i + 1}`,
        allowOther: q.allowOther !== false,
      }));

      // ── Non-interactive mode (print/json/subagent) ──
      if (!ctx.hasUI || (capability !== undefined && ctx.mode === "rpc")) {
        const lines: string[] = ["## Questionnaire — User Input Needed", ""];
        const answers: Answer[] = [];

        for (const q of questions) {
          lines.push(`### ${q.label}: ${q.prompt}`);
          for (let i = 0; i < q.options.length; i++) {
            const opt = q.options[i];
            const desc = opt.description ? ` — ${opt.description}` : "";
            lines.push(`${i + 1}. ${opt.label}${desc}`);
          }
          if (q.allowOther) {
            lines.push(`${q.options.length + 1}. (Type something)`);
          }
          lines.push("");

          answers.push({
            id: q.id,
            value: "__needs_user_input__",
            label:
              q.type === "multi"
                ? "(multi-select)"
                : "Waiting for user input (non-interactive mode)",
            wasCustom: false,
          });
        }

        lines.push("---");
        lines.push("Please provide your answers to the above questions.");

        return {
          content: [{ type: "text", text: lines.join("\n") }],
          details: {
            questions,
            answers,
            cancelled: false,
            needsUserInput: true,
          } satisfies QuestionnaireDetails,
        };
      }

      // ── Interactive mode (TUI) ──
      let result: QuestionnaireResult;
      try {
        result = await showQuestionnaire(questions, ctx);
        signal?.throwIfAborted();
      } catch (error) {
        if (capability) revokeTrustedQuestionnaireTransport(capability);
        throw error;
      }

      if (result.cancelled) {
        if (capability) revokeTrustedQuestionnaireTransport(capability);
        return {
          content: [{ type: "text", text: "User cancelled the questionnaire" }],
          details: result,
        };
      }

      let trustedHumanEvents: Record<string, unknown>[] = [];
      if (capability && trustedBinding) {
        const consumed = consumeTrustedQuestionnaireTransport(capability);
        if (!consumed) {
          return {
            content: [
              { type: "text", text: "Trusted questionnaire capability was already consumed" },
            ],
            details: { ...result, trustedHumanEvents: [] },
          };
        }
        trustedHumanEvents = result.answers.map((answer) =>
          signTrustedHumanEvent({
            ...consumed.binding,
            response: answer.value,
          })
        );
        if (consumed.completion) {
          try {
            result.trustedCompletion = await consumed.completion.complete(trustedHumanEvents);
          } catch (error) {
            consumed.completion.revoke();
            throw error;
          }
        }
      }
      result.trustedHumanEvents = trustedHumanEvents;

      const answerLines = result.answers.map((a: Answer) => {
        const qLabel = questions.find((q) => q.id === a.id)?.label || a.id;
        if (a.wasCustom) {
          return `${qLabel}: user wrote: ${a.label}`;
        }
        // Multi-select: show comma-separated values (no single index)
        if (a.value && a.value.includes(",")) {
          return `${qLabel}: user selected: ${a.value}`;
        }
        if (a.index !== undefined) {
          return `${qLabel}: user selected: ${a.index}. ${a.label}`;
        }
        return `${qLabel}: user selected: ${a.label}`;
      });

      const trustedMarkers = trustedHumanEvents.map(
        (event) => `TRUSTED_HUMAN_EVENT:${JSON.stringify(event)}`
      );
      return {
        content: [
          {
            type: "text",
            text: [...answerLines, ...trustedMarkers, result.trustedCompletion?.text ?? ""].join(
              "\n"
            ),
          },
        ],
        details: result,
      };
    },

    renderCall(args: QuestionnaireParamsInput, theme: Theme) {
      const trusted = args.trustedTransportCapability
        ? resolveTrustedQuestionnaireTransport(args.trustedTransportCapability)
        : undefined;
      const qs = args.questions ?? trusted?.questions ?? [];
      const count = qs.length;
      const labels = qs.map((q) => q.label || q.id).join(", ");
      let text = theme.fg("toolTitle", theme.bold("questionnaire "));
      text += theme.fg("muted", `${count} question${count !== 1 ? "s" : ""}`);
      if (labels) {
        text += theme.fg("dim", ` (${truncateToWidth(labels, 40)})`);
      }
      return new Text(text, 0, 0);
    },

    renderResult(
      result: AgentToolResult<QuestionnaireDetails | undefined>,
      _options: ToolRenderResultOptions,
      theme: Theme
    ) {
      const details = result.details;
      if (!details) {
        const text = result.content[0];
        return new Text(text?.type === "text" ? text.text : "", 0, 0);
      }

      // Non-interactive mode marker
      if (details.needsUserInput) {
        return new Text(
          theme.fg("warning", "⚠ ") +
            theme.fg("muted", "Questions relayed for user input (non-interactive mode)"),
          0,
          0
        );
      }

      if (details.cancelled) {
        return new Text(theme.fg("warning", "Cancelled"), 0, 0);
      }

      const lines = details.answers.map((a) => {
        if (a.wasCustom) {
          return `${theme.fg("success", "✓ ")}${theme.fg("accent", a.id)}: ${theme.fg("muted", "(wrote) ")}${a.label}`;
        }
        const display = a.index ? `${a.index}. ${a.label}` : a.label;
        return `${theme.fg("success", "✓ ")}${theme.fg("accent", a.id)}: ${display}`;
      });
      if (details.trustedCompletion) lines.push(details.trustedCompletion.text);
      return new Text(lines.join("\n"), 0, 0);
    },
  });

  // Also register a convenience command for manual questionnaire invocation
  pi.registerCommand("ask", {
    description: "Ask a question interactively (for testing questionnaire tool)",
    handler: async (_args: string, ctx: ExtensionCommandContext) => {
      if (!ctx.hasUI) {
        ctx.ui.notify("ask command requires interactive mode", "error");
        return;
      }
      ctx.ui.notify("Use the questionnaire tool from an agent instead", "info");
    },
  });
}
