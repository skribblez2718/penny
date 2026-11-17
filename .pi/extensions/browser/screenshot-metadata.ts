import { crc32 } from "node:zlib";

export interface ScreenshotMetadata {
  readonly width: number;
  readonly height: number;
  readonly mimeType: "image/png" | "image/jpeg";
}
function invalid(): never {
  throw new Error("SCREENSHOT_IMAGE_INVALID: Invalid, truncated or unsupported PNG/JPEG framing.");
}

/** Metadata for bytes from Playwright's encoder, not an arbitrary-image decoder.
 * Validate the complete container before trusting dimensions. Linear work, no
 * decompression/pixel allocation, path access, EXIF rotation or browser actions.
 * Only Chromium's 8-bit RGB/RGBA PNG and baseline/progressive Huffman JPEG forms
 * are supported. This establishes framing, not compressed-pixel correctness.
 */
export function screenshotMetadata(data: Buffer, expected: "png" | "jpeg"): ScreenshotMetadata {
  return expected === "png" ? pngMetadata(data) : jpegMetadata(data);
}

function pngMetadata(data: Buffer): ScreenshotMetadata {
  if (data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") invalid();
  let offset = 8;
  let width = 0,
    height = 0,
    imageBytes = 0;
  let seenImage = false,
    endedImage = false;
  while (offset < data.length) {
    if (data.length - offset < 12) invalid();
    const length = data.readUInt32BE(offset);
    // Subtraction avoids trusting length-derived offsets before the boundary check.
    if (length > 0x7fffffff || length > data.length - offset - 12) invalid();
    const type = data.toString("latin1", offset + 4, offset + 8);
    const end = offset + 8 + length;
    if (!/^[A-Za-z]{4}$/.test(type) || !/^[A-Z]$/.test(type[2] ?? "")) invalid();
    if (crc32(data.subarray(offset + 4, end)) !== data.readUInt32BE(end)) invalid();
    if (offset === 8 && type !== "IHDR") invalid();
    if (type === "IHDR") {
      if (offset !== 8 || length !== 13) invalid();
      width = data.readUInt32BE(offset + 8);
      height = data.readUInt32BE(offset + 12);
      if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) invalid();
      if (
        data[offset + 16] !== 8 ||
        ![2, 6].includes(data[offset + 17] ?? -1) ||
        data[offset + 18] !== 0 ||
        data[offset + 19] !== 0 ||
        data[offset + 20] !== 0
      )
        invalid();
    } else if (type === "IDAT") {
      if (endedImage) invalid();
      seenImage = true;
      imageBytes += length;
    } else if (type === "IEND") {
      if (length !== 0 || !seenImage || imageBytes === 0 || end + 4 !== data.length) invalid();
      return { width, height, mimeType: "image/png" };
    } else {
      // Unknown critical chunks and palette images are outside this encoder contract.
      if (type[0] === type[0]?.toUpperCase()) invalid();
      if (seenImage) endedImage = true;
    }
    offset = end + 4;
  }
  return invalid();
}

function jpegMetadata(data: Buffer): ScreenshotMetadata {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) invalid();
  let offset = 2,
    width = 0,
    height = 0,
    scans = 0;
  let components: number[] | undefined;
  let entropy = false,
    scanBytes = 0;
  while (offset < data.length) {
    if (entropy && data[offset] !== 0xff) {
      offset++;
      scanBytes++;
      continue;
    }
    if (data[offset++] !== 0xff) invalid();
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === undefined) invalid();
    if (entropy && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) {
      // A stuffed 0xff is entropy data; restart markers alone are not a scan.
      if (marker === 0) scanBytes++;
      continue;
    }
    if (entropy) {
      if (scanBytes === 0) invalid();
      entropy = false;
    }
    if (marker === 0xd9) {
      if (components === undefined || scans === 0 || offset !== data.length) invalid();
      return { width, height, mimeType: "image/jpeg" };
    }
    // Only supported length-bearing marker classes; never search blindly for SOF.
    if (
      !(
        marker === 0xc0 ||
        marker === 0xc2 ||
        marker === 0xc4 ||
        marker === 0xdb ||
        marker === 0xdd ||
        marker === 0xda ||
        marker === 0xfe ||
        (marker >= 0xe0 && marker <= 0xef)
      )
    )
      invalid();
    if (data.length - offset < 2) invalid();
    const length = data.readUInt16BE(offset);
    if (length < 2 || length > data.length - offset) invalid();
    const end = offset + length;
    if (marker === 0xc0 || marker === 0xc2) {
      if (components !== undefined || length < 8 || data[offset + 2] !== 8) invalid();
      height = data.readUInt16BE(offset + 3);
      width = data.readUInt16BE(offset + 5);
      const count = data[offset + 7];
      if (!width || !height || (count !== 1 && count !== 3) || length !== 8 + count * 3) invalid();
      components = [];
      for (let index = 0; index < count; index++) {
        const id = data[offset + 8 + index * 3];
        if (id === undefined || components.includes(id)) invalid();
        components.push(id);
      }
    } else if (marker === 0xda) {
      const count = data[offset + 2];
      if (
        components === undefined ||
        count === undefined ||
        count < 1 ||
        count > components.length ||
        length !== 6 + 2 * count
      )
        invalid();
      const selected = new Set<number>();
      for (let index = 0; index < count; index++) {
        const id = data[offset + 3 + index * 2];
        if (id === undefined || !components.includes(id) || selected.has(id)) invalid();
        selected.add(id);
      }
      scans++;
      entropy = true;
      scanBytes = 0;
    } else if (marker === 0xdd && length !== 4) invalid();
    else if (length === 2 && (marker === 0xc4 || marker === 0xdb)) invalid();
    offset = end;
  }
  return invalid();
}
