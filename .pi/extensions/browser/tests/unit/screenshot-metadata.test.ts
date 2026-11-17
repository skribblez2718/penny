import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { screenshotMetadata } from "../../screenshot-metadata.js";

function chunk(type: string, body: Buffer) {
  const data = Buffer.alloc(body.length + 12);
  data.writeUInt32BE(body.length);
  data.write(type, 4, "latin1");
  body.copy(data, 8);
  data.writeUInt32BE(crc32(data.subarray(4, -4)), data.length - 4);
  return data;
}
function png(
  options: { width?: number; height?: number; bits?: number; color?: number } = {},
  filteredPixels = Buffer.from([0, 255, 0, 0])
) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(options.width ?? 1);
  header.writeUInt32BE(options.height ?? 1, 4);
  header[8] = options.bits ?? 8;
  header[9] = options.color ?? 2;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(filteredPixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function segment(marker: number, body: Buffer) {
  const header = Buffer.from([255, marker, 0, 0]);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([header, body]);
}
const soi = Buffer.from([255, 216]),
  eoi = Buffer.from([255, 217]);
const sof = segment(0xc0, Buffer.from([8, 0, 17, 0, 31, 1, 1, 0x11, 0]));
const sos = segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0]));
// Metadata framing fixture only, not a compressed-pixel conformance fixture.
const scan = Buffer.from([1, 255, 0, 2, 255, 0xd0, 3]);
const jpeg = Buffer.concat([soi, segment(0xe0, Buffer.from("fixture")), sof, sos, scan, eoi]);
const reject = (data: Buffer, type: "png" | "jpeg") =>
  expect(() => screenshotMetadata(data, type)).toThrow("SCREENSHOT_IMAGE_INVALID");

describe("encoded screenshot metadata framing", () => {
  it("reads encoded PNG RGB/RGBA dimensions, not a viewport or EXIF", () => {
    expect(screenshotMetadata(png(), "png")).toEqual({
      width: 1,
      height: 1,
      mimeType: "image/png",
    });
    const rgba = png({ width: 985, height: 767, color: 6 }, Buffer.alloc((985 * 4 + 1) * 767));
    expect(screenshotMetadata(rgba, "png")).toEqual({
      width: 985,
      height: 767,
      mimeType: "image/png",
    });
  });
  it("handles JPEG APP payloads, byte stuffing, restart markers and progressive scans", () => {
    expect(screenshotMetadata(jpeg, "jpeg")).toEqual({
      width: 31,
      height: 17,
      mimeType: "image/jpeg",
    });
    const progressive = Buffer.from(sof);
    progressive[1] = 0xc2;
    expect(
      screenshotMetadata(
        Buffer.concat([
          soi,
          segment(0xe1, Buffer.from([255, 0xc0, 0, 0, 255, 0xd9])),
          progressive,
          sos,
          scan,
          segment(0xc4, Buffer.from([1])),
          sos,
          scan,
          eoi,
        ]),
        "jpeg"
      )
    ).toEqual({ width: 31, height: 17, mimeType: "image/jpeg" });
  });
  it("rejects every truncated prefix, even after dimensions are present", () => {
    for (let length = 0; length < png().length; length++) reject(png().subarray(0, length), "png");
    for (let length = 0; length < jpeg.length; length++) reject(jpeg.subarray(0, length), "jpeg");
  });
  it("rejects unsupported signatures and declared/detected format mismatch", () => {
    for (const data of [
      Buffer.alloc(0),
      Buffer.from("GIF89a"),
      Buffer.from("RIFFxxxxWEBP"),
      jpeg,
      png(),
    ]) {
      if (data !== jpeg) reject(data, "jpeg");
      if (data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") reject(data, "png");
    }
    reject(png(), "jpeg");
    reject(jpeg, "png");
  });
  it("rejects PNG zero/oversized dimensions and unsupported header encoding", () => {
    for (const options of [
      { width: 0 },
      { height: 0 },
      { width: 0x80000000 },
      { height: 0xffffffff },
      { bits: 16 },
      { color: 3 },
    ])
      reject(png(options), "png");
  });
  it("rejects corrupt PNG CRC, adversarial unsigned lengths and non-ASCII chunk names", () => {
    const corrupt = png();
    corrupt[20] = 99;
    reject(corrupt, "png");
    for (const length of [0x7fffffff, 0x80000000, 0xffffffff]) {
      const data = png();
      data.writeUInt32BE(length, 8);
      reject(data, "png");
    }
    reject(
      Buffer.concat([
        png().subarray(0, -12),
        chunk("\u00e1BCD", Buffer.alloc(0)),
        png().subarray(-12),
      ]),
      "png"
    );
  });
  it("rejects missing, duplicate, reordered or nonterminal PNG critical chunks", () => {
    const good = png(),
      header = good.subarray(8, 33),
      end = good.subarray(-12);
    for (const body of [
      Buffer.concat([header, end]),
      Buffer.concat([header, header, good.subarray(33)]),
      Buffer.concat([good.subarray(33, -12), header, end]),
      Buffer.concat([header, chunk("IDAT", Buffer.alloc(0)), end]),
      Buffer.concat([header, chunk("ABCD", Buffer.alloc(0)), good.subarray(33)]),
      Buffer.concat([good.subarray(8), Buffer.from([0])]),
      Buffer.concat([
        header,
        chunk("IDAT", Buffer.from([1])),
        chunk("tEXt", Buffer.alloc(0)),
        chunk("IDAT", Buffer.from([2])),
        end,
      ]),
    ])
      reject(Buffer.concat([good.subarray(0, 8), body]), "png");
  });
  it("rejects JPEG short/oversized segment lengths without scanning embedded markers", () => {
    for (const length of [0, 1, 65535]) {
      const data = Buffer.from(jpeg);
      data.writeUInt16BE(length, 4);
      reject(data, "jpeg");
    }
    reject(Buffer.concat([soi, segment(0xe0, Buffer.concat([sof, eoi])), eoi]), "jpeg");
  });
  it("rejects unsupported/repeated JPEG frames, malformed dimensions and components", () => {
    for (const marker of [0xc1, 0xc3, 0xc9, 0xd8, 0, 0xd0]) {
      const frame = Buffer.from(sof);
      frame[1] = marker;
      reject(Buffer.concat([soi, frame, sos, scan, eoi]), "jpeg");
    }
    for (const [offset, value] of [
      [4, 12],
      [5, 0],
      [7, 0],
      [9, 0],
      [9, 4],
    ]) {
      const frame = Buffer.from(sof);
      frame[offset] = value;
      if (offset === 5) frame[6] = 0;
      if (offset === 7) frame[8] = 0;
      reject(Buffer.concat([soi, frame, sos, scan, eoi]), "jpeg");
    }
    reject(Buffer.concat([soi, sof, sof, sos, scan, eoi]), "jpeg");
  });
  it("rejects missing scans, unknown scan selectors, empty entropy and trailing JPEG data", () => {
    for (const data of [
      Buffer.concat([soi, sof, eoi]),
      Buffer.concat([soi, sos, scan, eoi]),
      Buffer.concat([soi, sof, sos, eoi]),
      Buffer.concat([jpeg, Buffer.from([0])]),
      Buffer.concat([soi, sof, segment(0xda, Buffer.from([1, 2, 0, 0, 63, 0])), scan, eoi]),
      Buffer.concat([soi, sof, sos, scan, Buffer.from([255])]),
    ])
      reject(data, "jpeg");
  });
});
