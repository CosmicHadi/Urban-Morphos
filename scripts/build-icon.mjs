import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
const size = 256,
  pixels = Buffer.alloc(size * (1 + size * 4)),
  crc32 = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) {
      c ^= b;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
const rects = [
  [44, 107, 44, 105, [235, 240, 245]],
  [108, 54, 44, 158, [255, 90, 90]],
  [172, 83, 42, 129, [235, 240, 245]],
];
for (let y = 0; y < size; y++) {
  pixels[y * (1 + size * 4)] = 0;
  for (let x = 0; x < size; x++) {
    let color = [32, 38, 44];
    for (const [a, b, w, h, c] of rects) if (x >= a && x < a + w && y >= b && y < b + h) color = c;
    const i = y * (1 + size * 4) + 1 + x * 4;
    pixels.set([...color, 255], i);
  }
}
const chunk = (type, data) => {
  const t = Buffer.from(type),
    len = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(pixels)),
  chunk('IEND', Buffer.alloc(0)),
]);
const ico = Buffer.alloc(22);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(1, 4);
ico.writeUInt16LE(1, 10);
ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14);
ico.writeUInt32LE(22, 18);
await mkdir('desktop', { recursive: true });
await writeFile('desktop/icon.ico', Buffer.concat([ico, png]));
await writeFile('desktop/icon.png', png);
