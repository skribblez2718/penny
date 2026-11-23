import type { Theme } from "@earendil-works/pi-coding-agent";
import { rgbColor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

const HEART_COUNT = 20;
const DEFAULT_CONTEXT_WINDOW = 200_000;
const HEART_RED = rgbColor(207, 48, 72);
const EMOJI_HEART = "❤\uFE0F";
const TEXT_HEART = "❤\uFE0E";
const EMPTY_HEART = "·";

type HeartTheme = Pick<Theme, "fg" | "style">;

interface ContextStatus {
  tokens: number | null | undefined;
  contextWindow: number | undefined;
  effort: string;
}

function renderHearts(theme: HeartTheme, remainingHearts: number, heart: string): string {
  const filled = Array.from({ length: remainingHearts }, () => heart).join(" ");
  // Keep each slot the same width after its heart turns into a dot.
  const emptySlot = EMPTY_HEART.padEnd(visibleWidth(heart));
  const empty = Array.from({ length: HEART_COUNT - remainingHearts }, () => emptySlot).join(" ");
  const parts: string[] = [];
  if (filled) parts.push(theme.style(filled, { fg: HEART_RED, bold: heart === TEXT_HEART }));
  if (empty) parts.push(theme.fg("text", empty));
  return parts.join(" ");
}

export function renderContextStatus(
  width: number,
  theme: HeartTheme,
  { tokens, contextWindow, effort }: ContextStatus
): string {
  const used =
    typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens > 0 ? tokens : 0;
  const capacity =
    typeof contextWindow === "number" && Number.isSafeInteger(contextWindow) && contextWindow > 0
      ? contextWindow
      : DEFAULT_CONTEXT_WINDOW;
  const boundedUsage = Math.min(used, capacity);
  const percent = Math.floor((boundedUsage * 100) / capacity);
  const spentHearts = Math.floor((boundedUsage * HEART_COUNT) / capacity);

  const label = "Context: ";
  const stats = `${percent}% (${Math.round(used / 1000)}K/${Math.round(capacity / 1000)}K)`;
  const detailedLabel = label + stats;
  const withHearts = (heart: string) =>
    `${theme.fg("text", label)}${renderHearts(theme, HEART_COUNT - spentHearts, heart)} ${theme.fg("text", stats)}`;

  let left = withHearts(EMOJI_HEART);
  if (visibleWidth(left) > width) left = withHearts(TEXT_HEART);
  if (visibleWidth(left) > width) left = theme.fg("text", detailedLabel);
  if (visibleWidth(left) > width) left = theme.fg("text", `Context: ${percent}%`);
  const effortLabel = theme.fg("text", `✨ Effort: ${effort}`);
  const gap = width - visibleWidth(left) - visibleWidth(effortLabel);
  return truncateToWidth(gap > 0 ? left + " ".repeat(gap) + effortLabel : left, width);
}
