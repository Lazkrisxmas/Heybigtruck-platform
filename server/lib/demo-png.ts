import zlib from "node:zlib";

/** Demo only: draws a simple truck picture as a real PNG (no image library needed), so demo profiles have photos to show. */
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

type RGB = [number, number, number];
export function truckPng(body: RGB, view: "front" | "side" | "plate", seed = 0, w = 320, h = 200): Buffer {
  const px = Buffer.alloc(w * h * 3);
  const set = (x: number, y: number, c: RGB) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; };
  const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, c); };
  const circle = (cx: number, cy: number, r: number, c: RGB) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) set(cx + x, cy + y, c); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, y < 130 ? [186 - (y >> 2), 214 - (y >> 3), 240] : [110 + ((x * 7 + y * 3 + seed) % 9), 112, 116]);
  const dark: RGB = [30, 34, 40], glass: RGB = [150, 190, 220], chrome: RGB = [200, 204, 210];
  if (view === "side") {
    rect(40, 70, 210, 140, [235, 235, 235]); rect(210, 90, 280, 140, body); rect(222, 98, 260, 118, glass); rect(276, 120, 286, 134, chrome);
    for (const x of [80, 120, 240]) { circle(x, 145, 17, dark); circle(x, 145, 7, chrome); }
  } else if (view === "front") {
    rect(90, 50, 230, 150, body); rect(105, 60, 215, 95, glass); rect(115, 105, 205, 135, chrome);
    for (let y = 108; y < 133; y += 5) rect(118, y, 202, y + 2, dark);
    circle(100, 140, 8, [255, 230, 120]); circle(220, 140, 8, [255, 230, 120]); rect(85, 150, 115, 175, dark); rect(205, 150, 235, 175, dark);
  } else {
    rect(60, 40, 260, 160, body); rect(100, 75, 220, 125, [245, 245, 240]); rect(100, 75, 220, 85, [30, 60, 140]);
    for (let i = 0; i < 6; i++) rect(110 + i * 18, 92, 122 + i * 18, 118, dark);
    rect(230, 130, 290, 170, [250, 250, 250]); for (let i = 0; i < 3; i++) rect(238 + i * 16, 140, 248 + i * 16, 160, [20, 20, 160]); // paper with the capture code
  }
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
