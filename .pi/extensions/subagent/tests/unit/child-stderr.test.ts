import { DEFAULT_MAX_BYTES } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import {
  CHILD_STDERR_EXCERPT_CHARS,
  ChildStderrCapture,
  sanitizeChildStderr,
} from "../../child-stderr.js";

const diagnostic = "No API key found for openai";

describe("child stderr disclosure boundary", () => {
  it("ignores empty normalized secrets without corrupting a diagnostic", () => {
    expect(sanitizeChildStderr(diagnostic, { TEST_TOKEN: "\u001b[32m" })).toBe(diagnostic);
  });

  it("preserves the actionable missing-key diagnostic and empty stderr", () => {
    expect(sanitizeChildStderr(diagnostic, {})).toBe(diagnostic);
    expect(sanitizeChildStderr(" \n\t", {})).toBe("");
  });

  it.each([
    "Authorization: Bearer synthetic-bearer",
    "bEaReR synthetic-bearer",
    "Basic synthetic-basic",
    '"apiKey": "synthetic-key with spaces"',
    "OPENAI_API_KEY=synthetic-key",
    "api-key: synthetic-key",
    "API key = synthetic-key",
    "access_token=synthetic-token",
    "--password synthetic-password",
    "sk-synthetic-unlabelled",
    "https://synthetic-user:synthetic-password@example.invalid/path?opaque=synthetic-query#synthetic-fragment",
    "https://example.invalid/?arbitrary=synthetic-query",
    "https://synthetic-user:synthetic-password@",
    "//synthetic-user:synthetic-password@example.invalid/?opaque=synthetic-query",
    String.raw`https:\/\/synthetic-user:synthetic-password@example.invalid/?opaque=synthetic-query`,
    '"apiKey": "\nsynthetic-multiline\n"',
    "Bearer 'synthetic-quoted'",
  ])("withholds credentials in %s", (payload) => {
    const safe = sanitizeChildStderr(`${diagnostic}\n${payload}`, {});
    expect(safe).toContain(diagnostic);
    expect(safe).not.toContain("synthetic-");
    expect(safe).toContain("[REDACTED");
  });

  it("redacts exact configured values, including short and control-obfuscated secrets", () => {
    const safe = sanitizeChildStderr(
      `${diagnostic}\nunlabelled opaque-value, opaque\u001b[31m-value, xy, another-value`,
      { CUSTOM_API_KEY: "opaque-value", SERVICE_TOKEN: "xy", PRIVATE_KEY: "another-value" }
    );
    expect(safe).toContain(diagnostic);
    for (const secret of ["opaque-value", "xy", "another-value"]) {
      expect(safe).not.toContain(secret);
    }
  });

  it("removes terminal, OSC, C1, bidi and other format controls before redaction", () => {
    const safe = sanitizeChildStderr(
      `\u001b[31m${diagnostic}\u001b[0m\nBea\u001b[32mrer synthetic-bearer\n` +
        "\u001b]52;c;synthetic-clipboard\u0007\u009b2J\u202e\u200b\r\u0000",
      {}
    );
    expect(safe).toContain(diagnostic);
    expect(safe).not.toContain("synthetic-");
    expect(
      [...safe]
        .filter((character) => character !== "\n" && character !== "\t")
        .some((character) => /[\p{Cc}\p{Cf}]/u.test(character))
    ).toBe(false);
  });

  it("reassembles split UTF-8, credentials and escape sequences before sanitation", () => {
    const capture = new ChildStderrCapture();
    const bytes = Buffer.from(
      `${diagnostic}\n日本語\nBearer synthetic-token\n\u001b]52;c;hidden\u0007`
    );
    for (const byte of bytes) capture.append(Buffer.from([byte]));
    const safe = capture.finish({});
    expect(safe).toContain("日本語");
    expect(safe).toContain(diagnostic);
    expect(safe).not.toContain("synthetic-token");
    expect(safe).not.toContain("hidden");
    expect(safe).not.toContain("�");
  });

  it("bounds lines and characters after redaction, not halfway through a secret", () => {
    const safe = sanitizeChildStderr(
      `${diagnostic}\nBearer ${"x".repeat(5000)}\n${"line\n".repeat(50)}`,
      {}
    );
    expect(safe).toContain(diagnostic);
    expect(safe).not.toContain("xxxxx");
    expect(safe.length).toBeLessThanOrEqual(CHILD_STDERR_EXCERPT_CHARS);
    expect(safe.split("\n").length).toBeLessThanOrEqual(13);
    expect(safe).toContain("[child stderr truncated]");
    expect(sanitizeChildStderr("a".repeat(5000), {}).length).toBe(CHILD_STDERR_EXCERPT_CHARS);
  });

  it("withholds oversized captures entirely rather than leaking a cut secret", () => {
    const capture = new ChildStderrCapture();
    capture.append(Buffer.from("a".repeat(DEFAULT_MAX_BYTES - 3)));
    capture.append(Buffer.from("sensitive-tail"));
    capture.append(Buffer.from(diagnostic));
    expect(capture.finish({})).toBe("[child stderr omitted: capture limit exceeded]");
    expect(sanitizeChildStderr("x".repeat(DEFAULT_MAX_BYTES + 1), {})).toBe(
      "[child stderr omitted: capture limit exceeded]"
    );
  });
});
