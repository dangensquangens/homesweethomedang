const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function binaryHeader(size, signature) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, signature, true);
  return { bytes, u16: (at, value) => view.setUint16(at, value, true), u32: (at, value) => view.setUint32(at, value, true) };
}

async function compress(raw) {
  if (raw.length < 512 || typeof CompressionStream === 'undefined') return { method: 0, bytes: raw };
  try {
    const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const encoded = new Uint8Array(await new Response(stream).arrayBuffer());
    if (encoded.length < raw.length) return { method: 8, bytes: encoded };
  } catch (error) {
    if (!(error instanceof TypeError || error.name === 'NotSupportedError')) throw error;
  }
  return { method: 0, bytes: raw };
}

/** Zip an in-memory collection of UTF-8 OPC parts without third-party code. */
export async function zipParts(parts, progress) {
  if (parts.size > 65535) throw new RangeError('Слишком много компонентов XLSX');
  const localRecords = [];
  const indexRecords = [];
  let localSize = 0;
  let indexSize = 0;
  for (const [path, content] of parts) {
    const fileName = encoder.encode(path);
    const raw = typeof content === 'string' ? encoder.encode(content) : content;
    const crc = crc32(raw);
    const { method, bytes } = await compress(raw);
    const local = binaryHeader(30, 0x04034b50);
    local.u16(4, 20);
    local.u16(6, 0x800);
    local.u16(8, method);
    local.u16(12, 0x21);
    local.u32(14, crc);
    local.u32(18, bytes.length);
    local.u32(22, raw.length);
    local.u16(26, fileName.length);
    const index = binaryHeader(46, 0x02014b50);
    index.u16(4, 20);
    index.u16(6, 20);
    index.u16(8, 0x800);
    index.u16(10, method);
    index.u16(14, 0x21);
    index.u32(16, crc);
    index.u32(20, bytes.length);
    index.u32(24, raw.length);
    index.u16(28, fileName.length);
    index.u32(42, localSize);
    localRecords.push(local.bytes, fileName, bytes);
    indexRecords.push(index.bytes, fileName);
    localSize += local.bytes.length + fileName.length + bytes.length;
    indexSize += index.bytes.length + fileName.length;
    progress?.(indexRecords.length / 2 / parts.size);
  }
  const footer = binaryHeader(22, 0x06054b50);
  footer.u16(8, parts.size);
  footer.u16(10, parts.size);
  footer.u32(12, indexSize);
  footer.u32(16, localSize);
  const archive = new Uint8Array(localSize + indexSize + footer.bytes.length);
  let offset = 0;
  for (const bytes of [...localRecords, ...indexRecords, footer.bytes]) {
    archive.set(bytes, offset);
    offset += bytes.length;
  }
  return archive;
}
