import { describe, expect, it } from "vitest";

import {
  DEFAULT_TOOL_RESULT_BUDGET,
  HARD_MAX_ESTIMATED_TOKENS,
  HARD_MAX_RESULT_BYTES,
  HARD_MAX_RESULT_CHARACTERS,
  RELEASE_MINIMUM_CONTEXT_HEADROOM_TOKENS,
  RELEASE_RESERVED_AFTER_RESULT_TOKENS,
  ToolResultBudgetConfigError,
  assessReleaseHeadroom,
  createTextToolResult,
  enforceToolResultBudget,
  TOKEN_ESTIMATE_ENCODING,
  estimateSerializedTokens,
  fitUtf8ToolResult,
  fitsToolResultBudget,
  measureToolResult,
  resolveToolResultBudget,
} from "../../tool-result-budget.js";

describe("tool-result budget", () => {
  it("measures and enforces the final serialized Pi result envelope", () => {
    const payload = { text: 'quoted "payload"'.repeat(2_000) };
    const result = createTextToolResult(payload, {
      details: { continuation: true },
    });
    const measurement = measureToolResult(result);
    const [content] = result.content;

    expect(content).toBeDefined();
    if (content === undefined) {
      throw new Error("createTextToolResult must return text content");
    }
    expect(measurement.bytes).toBe(Buffer.byteLength(JSON.stringify(result), "utf8"));
    expect(measurement.bytes).toBeGreaterThan(Buffer.byteLength(content.text, "utf8"));
    expect(() => enforceToolResultBudget(result, DEFAULT_TOOL_RESULT_BUDGET)).toThrow();
  });

  it("counts tokens of the serialized envelope with the o200k_base tokenizer", () => {
    expect(TOKEN_ESTIMATE_ENCODING).toBe("o200k_base");
    // Known o200k_base counts: a tokenizer change or a return to a byte estimate fails here.
    expect(estimateSerializedTokens("hello world")).toBe(2);
    expect(estimateSerializedTokens("")).toBe(0);
    for (const result of [
      createTextToolResult({ text: 'token-dense ASCII and escapes \\"'.repeat(200) }),
      createTextToolResult({ text: "🙂漢字é/".repeat(200) }),
      createTextToolResult({ nested: { envelope: [true, false, null, 123] } }),
    ]) {
      const measurement = measureToolResult(result);
      expect(measurement.estimatedTokens).toBe(estimateSerializedTokens(measurement.serialized));
      // A BPE token always covers at least one byte, so tokens never exceed bytes.
      expect(measurement.estimatedTokens).toBeGreaterThan(0);
      expect(measurement.estimatedTokens).toBeLessThanOrEqual(measurement.bytes);
    }
    // Ordinary English and JSON are several bytes per token, not one.
    const prose = measureToolResult(
      createTextToolResult({ text: "The quick brown fox jumps over the lazy dog. ".repeat(100) })
    );
    expect(prose.bytes / prose.estimatedTokens).toBeGreaterThan(3);
  });

  it("keeps byte, character, and estimated-token caps independent", () => {
    const base = {
      serialized: "fixture",
      bytes: 100,
      characters: 100,
      estimatedTokens: 100,
    };
    const budget = {
      maxBytes: 512,
      maxCharacters: 512,
      maxEstimatedTokens: 256,
    };

    expect(fitsToolResultBudget({ ...base, bytes: 513 }, budget)).toBe(false);
    expect(fitsToolResultBudget({ ...base, characters: 513 }, budget)).toBe(false);
    expect(fitsToolResultBudget({ ...base, estimatedTokens: 257 }, budget)).toBe(false);
    expect(fitsToolResultBudget(base, budget)).toBe(true);
  });

  it("reserves one hard result cap after a maximum result at release minimum headroom", () => {
    const assessment = assessReleaseHeadroom(HARD_MAX_ESTIMATED_TOKENS);

    expect(RELEASE_MINIMUM_CONTEXT_HEADROOM_TOKENS).toBeGreaterThanOrEqual(
      HARD_MAX_ESTIMATED_TOKENS * 2
    );
    expect(assessment.estimatedReservedAfterResultTokens).toBeGreaterThanOrEqual(
      RELEASE_RESERVED_AFTER_RESULT_TOKENS
    );
    expect(assessment.invariantPreserved).toBe(true);
    expect(assessReleaseHeadroom(HARD_MAX_ESTIMATED_TOKENS + 1).invariantPreserved).toBe(false);
  });

  it("uses the tighter of byte, character, and estimated-token caps", () => {
    const budget = resolveToolResultBudget({
      PENNY_TOOL_RESULT_MAX_BYTES: "32768",
      PENNY_TOOL_RESULT_MAX_CHARACTERS: "32768",
      PENNY_TOOL_RESULT_MAX_TOKENS: "256",
    });
    const result = createTextToolResult({ text: "lorem ipsum dolor sit amet ".repeat(200) });
    const measurement = measureToolResult(result);

    expect(measurement.bytes).toBeLessThan(HARD_MAX_RESULT_BYTES);
    expect(measurement.estimatedTokens).toBeGreaterThan(256);
    expect(fitsToolResultBudget(measurement, budget)).toBe(false);
  });

  it("accepts lower owner caps and rejects attempts to raise hard caps", () => {
    expect(
      resolveToolResultBudget({
        PENNY_TOOL_RESULT_MAX_BYTES: "4096",
        PENNY_TOOL_RESULT_MAX_CHARACTERS: "4096",
        PENNY_TOOL_RESULT_MAX_TOKENS: "1024",
      })
    ).toEqual({ maxBytes: 4096, maxCharacters: 4096, maxEstimatedTokens: 1024 });

    expect(() =>
      resolveToolResultBudget({
        PENNY_TOOL_RESULT_MAX_BYTES: String(HARD_MAX_RESULT_BYTES + 1),
      })
    ).toThrow(ToolResultBudgetConfigError);
    expect(() =>
      resolveToolResultBudget({
        PENNY_TOOL_RESULT_MAX_CHARACTERS: String(HARD_MAX_RESULT_CHARACTERS + 1),
      })
    ).toThrow(ToolResultBudgetConfigError);
    expect(() =>
      resolveToolResultBudget({
        PENNY_TOOL_RESULT_MAX_TOKENS: String(HARD_MAX_ESTIMATED_TOKENS + 1),
      })
    ).toThrow(ToolResultBudgetConfigError);
  });

  it("pages JSON-like text by real token counts under the default budget", () => {
    const record = JSON.stringify({
      item_id: "spec-requirement-5e4d755cbc67ec8d031b0fad39cc11513bec3b0a92a626d281bd1e6692016cb5",
      statement: "Report the schema version and every planned change before writing.",
      source_item_ids: ["source-0003", "source-0011"],
    });
    const source = Buffer.from(Array.from({ length: 400 }, () => record).join("\n"), "utf8");
    const pages: Buffer[] = [];
    let start = 0;
    while (start < source.length) {
      const fitted = fitUtf8ToolResult({
        source,
        start,
        end: source.length,
        budget: DEFAULT_TOOL_RESULT_BUDGET,
        build: (candidateEnd, text, truncated) =>
          createTextToolResult({
            content: text,
            returned_range: { start, end: candidateEnd },
            truncated,
          }),
      });
      expect(fitsToolResultBudget(fitted.measurement, DEFAULT_TOOL_RESULT_BUDGET)).toBe(true);
      pages.push(source.subarray(start, fitted.end));
      start = fitted.end;
    }
    expect(Buffer.concat(pages).equals(source)).toBe(true);
    // A one-byte-per-token estimate capped a page near 8 KB; real counts allow far more.
    expect(pages[0]?.length ?? 0).toBeGreaterThan(16_000);
  });

  it("fits multibyte text on code-point boundaries for exact reassembly", () => {
    const source = Buffer.from("🙂漢字é/".repeat(3_000), "utf8");
    const budget = resolveToolResultBudget({
      PENNY_TOOL_RESULT_MAX_BYTES: "2048",
      PENNY_TOOL_RESULT_MAX_CHARACTERS: "2048",
      PENNY_TOOL_RESULT_MAX_TOKENS: "512",
    });
    const pages: Buffer[] = [];
    let start = 0;

    while (start < source.length) {
      const fitted = fitUtf8ToolResult({
        source,
        start,
        end: source.length,
        budget,
        build: (candidateEnd, text, truncated) =>
          createTextToolResult({
            text,
            returned_range: { start, end: candidateEnd },
            truncated,
            continuation: truncated ? { next: candidateEnd } : null,
          }),
      });
      expect(fitsToolResultBudget(fitted.measurement, budget)).toBe(true);
      expect(() =>
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(fitted.text))
      ).not.toThrow();
      pages.push(source.subarray(start, fitted.end));
      start = fitted.end;
    }

    expect(Buffer.concat(pages).equals(source)).toBe(true);
  });
});
