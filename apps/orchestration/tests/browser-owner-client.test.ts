import { describe, it, expect, vi, afterEach } from "vitest";
import { Duplex } from "node:stream";
import {
  BrowserOwnerFrames,
  validateBrowserOwnerChannelPolicy,
} from "../dist/browser-owner-wire.js";
import { receiveBrowserOwnerBootstrap } from "../dist/browser-owner-client.js";

const policy = { maxFrameBytes: 512, maxNesting: 4, idleMs: 1000, requestMs: 100 };
function encoded(text: string | Uint8Array): Buffer {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(payload.length);
  return Buffer.concat([header, payload]);
}
function transport() {
  return new Duplex({
    read() {},
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
}
async function turn(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}
afterEach(() => {
  vi.useRealTimers();
});
describe("private owner whole-frame boundary", () => {
  it("accepts split and consecutive canonical frames without EOF", async () => {
    const stream = transport(),
      values: unknown[] = [],
      lost = vi.fn();
    const frames = new BrowserOwnerFrames(stream, policy, (value) => values.push(value), lost);
    const first = encoded('{"first":1}');
    stream.push(first.subarray(0, 3));
    stream.push(Buffer.concat([first.subarray(3), encoded('{"second":2}')]));
    await turn();
    expect(values).toEqual([{ first: 1 }, { second: 2 }]);
    expect(lost).not.toHaveBeenCalled();
    frames.close();
    await turn();
    expect(lost).toHaveBeenCalledTimes(1);
    expect(lost).toHaveBeenCalledWith("local-close");
  });
  it.each([
    ["duplicate key", encoded('{"operation":"safe","operation":"unsafe"}')],
    ["concatenated prefix", encoded('{"accepted":true}{"extra":true}')],
    ["trailing bytes", encoded('{"accepted":true}x')],
    ["nesting", encoded("[[[[[1]]]]]")],
    ["bad UTF-8", encoded(Buffer.from([0x22, 0xff, 0x22]))],
    [
      "byte-order mark",
      encoded(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('"x"')])),
    ],
    ["oversized declared frame", Buffer.from([0, 0, 2, 0])],
    ["empty frame", Buffer.alloc(4)],
  ])("refuses %s before handing a value to a handler", async (_label, input) => {
    const stream = transport(),
      accepted = vi.fn(),
      lost = vi.fn();
    new BrowserOwnerFrames(stream, policy, accepted, lost);
    stream.push(input);
    await turn();
    expect(accepted).not.toHaveBeenCalled();
    expect(lost).toHaveBeenCalledTimes(1);
    expect(lost).toHaveBeenCalledWith("invalid-frame");
    expect(stream.destroyed).toBe(true);
  });
  it("bounds incomplete assembly and idle channels from actual policy", async () => {
    vi.useFakeTimers();
    const stream = transport(),
      accepted = vi.fn(),
      lost = vi.fn();
    new BrowserOwnerFrames(stream, policy, accepted, lost);
    stream.emit("data", Buffer.from([0]));
    await vi.advanceTimersByTimeAsync(policy.requestMs);
    expect(stream.destroyed).toBe(true);
    expect(accepted).not.toHaveBeenCalled();
    expect(lost).toHaveBeenCalledWith("assembly-timeout");
    const idle = transport();
    new BrowserOwnerFrames(idle, policy, accepted, lost);
    await vi.advanceTimersByTimeAsync(policy.idleMs);
    expect(idle.destroyed).toBe(true);
    expect(lost).toHaveBeenCalledWith("idle-timeout");
  });
  it("counts the length prefix in send limits and refuses an incomplete bootstrap", async () => {
    const stream = transport();
    const frames = new BrowserOwnerFrames(
      stream,
      { ...policy, maxFrameBytes: 5 },
      () => {},
      () => {}
    );
    expect(() => frames.send(1)).not.toThrow();
    expect(() => frames.send("x")).toThrow("BROWSER_HOST_BACKPRESSURE");
    frames.close();
    const channel = transport();
    const refused = expect(receiveBrowserOwnerBootstrap(channel, policy)).rejects.toThrow(
      "BROWSER_HOST_BOOTSTRAP_INVALID"
    );
    channel.push(Buffer.from([0, 0, 0, 1]));
    channel.push(null);
    await refused;
  });
  it("validates the entire one-shot bootstrap before making its capability available", async () => {
    const bootstrap = { version: 1, endpoint: "/synthetic.sock", token: "a".repeat(64), policy };
    const channel = transport();
    const received = receiveBrowserOwnerBootstrap(channel, policy);
    let resolved = false;
    void received.then(() => {
      resolved = true;
    });
    channel.push(encoded(JSON.stringify(bootstrap)));
    await turn();
    expect(resolved).toBe(false);
    channel.push(null);
    expect(await received).toEqual(bootstrap);
    const duplicate = transport();
    const refused = expect(receiveBrowserOwnerBootstrap(duplicate, policy)).rejects.toThrow(
      "BROWSER_HOST_BOOTSTRAP_INVALID"
    );
    duplicate.push(
      Buffer.concat([encoded(JSON.stringify(bootstrap)), encoded(JSON.stringify(bootstrap))])
    );
    await refused;
  });
  it.each([
    ["partial trailing header", Buffer.from([0, 0])],
    ["partial trailing payload", Buffer.from([0, 0, 0, 2, 0x22])],
    ["malformed trailing UTF-8", encoded(Buffer.from([0x22, 0xff, 0x22]))],
    ["malformed trailing JSON", encoded("{")],
  ])("rejects a valid bootstrap followed by %s", async (_label, trailing) => {
    const bootstrap = { version: 1, endpoint: "/synthetic.sock", token: "a".repeat(64), policy };
    const channel = transport();
    const received = receiveBrowserOwnerBootstrap(channel, policy).then(
      (value) => ({ value }),
      (error: unknown) => ({ error })
    );
    channel.push(encoded(JSON.stringify(bootstrap)));
    await turn();
    channel.push(trailing);
    channel.push(null);
    expect(await received).toMatchObject({ error: { code: "BROWSER_HOST_BOOTSTRAP_INVALID" } });
  });
  it.each(["idle", "assembly", "error", "close"])(
    "rejects a valid bootstrap without clean EOF (%s)",
    async (termination) => {
      const bootstrap = { version: 1, endpoint: "/synthetic.sock", token: "a".repeat(64), policy };
      const channel = transport();
      const received = receiveBrowserOwnerBootstrap(channel, policy).then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
      channel.push(encoded(JSON.stringify(bootstrap)));
      await turn();
      if (termination === "idle" || termination === "assembly") {
        vi.useFakeTimers();
        // Renew the policy timer under the controlled clock without delivering EOF.
        channel.emit("data", termination === "assembly" ? Buffer.from([0]) : Buffer.alloc(0));
        await vi.advanceTimersByTimeAsync(
          termination === "assembly" ? policy.requestMs : policy.idleMs
        );
      } else if (termination === "error") channel.destroy(new Error("Synthetic stream error"));
      else channel.destroy();
      expect(await received).toMatchObject({ error: { code: "BROWSER_HOST_BOOTSTRAP_INVALID" } });
    }
  );
  it("requires every channel budget rather than supplying production constants", () => {
    expect(() => validateBrowserOwnerChannelPolicy({})).toThrow("BROWSER_HOST_POLICY_INVALID");
    expect(() => validateBrowserOwnerChannelPolicy({ ...policy, requestMs: 0 })).toThrow(
      "BROWSER_HOST_POLICY_INVALID"
    );
  });
});
