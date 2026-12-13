// PNG physical-resolution metadata; browser canvas defaults to 96dpi regardless of pixel dimensions.
export function pngDPI(bytes, dpi = 300) {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.length < 33 ||
    bytes[0] !== 137 ||
    String.fromCharCode(...bytes.slice(1, 4)) !== 'PNG'
  )
    throw Error('Invalid PNG payload.');
  const chunk = new Uint8Array(21),
    view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4);
  const ppm = Math.round(dpi / 0.0254);
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1;
  let crc = 0xffffffff;
  for (const b of chunk.slice(4, 17)) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  const parts = [bytes.slice(0, 8)];
  let offset = 8,
    inserted = false;
  while (offset < bytes.length) {
    const n = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0),
      end = offset + 12 + n;
    if (end > bytes.length) throw Error('Truncated PNG chunk.');
    const type = String.fromCharCode(...bytes.slice(offset + 4, offset + 8));
    if (type !== 'pHYs') parts.push(bytes.slice(offset, end));
    if (type === 'IHDR' && !inserted) {
      parts.push(chunk);
      inserted = true;
    }
    offset = end;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}
export async function pngBlobDPI(blob, dpi = 300) {
  return new Blob([pngDPI(new Uint8Array(await blob.arrayBuffer()), dpi)], { type: 'image/png' });
}
