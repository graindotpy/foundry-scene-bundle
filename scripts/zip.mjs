/**
 * Just enough of the zip format to put files in one and get them out again. Pictures and videos are compressed already, so
 * everything is stored as it is. That way a bundle can be put together from pieces without holding it all in memory.
 */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for ( let k = 0; k < 8; k++ ) n = (n & 1) ? (0xedb88320 ^ (n >>> 1)) : (n >>> 1);
  return n;
});

/** The checksum that zip files use. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for ( let i = 0; i < bytes.length; i++ ) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50;
const LIMIT = 0xffffffff, UTF8 = 0x0800;
const DATE = (1 << 5) | 1; // 1 January 1980, the first day a zip file knows

/** Write a record: pairs of a size in bytes and a value. */
function record(...fields) {
  const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for ( const [size, value] of fields ) {
    if ( size === 2 ) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

/**
 * Put files in a zip.
 * @param {{name: string, blob: Blob, crc: number}[]} files
 * @returns {Blob}
 */
export function writeZip(files) {
  const parts = [], index = [];
  let offset = 0;
  if ( files.length > 0xfffe ) throw new Error("There are too many files for one bundle.");
  for ( const { name, blob, crc } of files ) {
    const path = new TextEncoder().encode(name);
    const about = [[2, 20], [2, UTF8], [2, 0], [2, 0], [2, DATE], [4, crc], [4, blob.size], [4, blob.size], [2, path.length], [2, 0]];
    parts.push(record([4, LOCAL], ...about), path, blob);
    index.push(record([4, CENTRAL], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]), path);
    offset += 30 + path.length + blob.size;
    if ( offset > LIMIT ) throw new Error("The bundle would be larger than 4 GB, which is the most that fits in one file.");
  }
  const size = index.reduce((sum, part) => sum + part.length, 0);
  if ( offset + size > LIMIT ) throw new Error("The bundle would be larger than 4 GB, which is the most that fits in one file.");
  const end = record([4, END], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]);
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}

const NOT_A_ZIP = "This file isn't a scene bundle, or it is damaged.";

/**
 * List what is in a zip. Nothing is unpacked until it is asked for.
 * @param {Blob} zip
 * @returns {Promise<Map<string, {size: number, read: () => Promise<Uint8Array>}>>}   By name. Reading checks the checksum.
 */
export async function readZip(zip) {
  const bytesOf = async (from, to) => new Uint8Array(await zip.slice(from, to).arrayBuffer());
  const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is the last thing in the file, but for a comment of at most 64 KB.
  const tailAt = Math.max(0, zip.size - 65557), tail = viewOf(await bytesOf(tailAt, zip.size));
  let end = tail.byteLength - 22;
  while ( (end >= 0) && (tail.getUint32(end, true) !== END) ) end--;
  if ( end < 0 ) throw new Error(NOT_A_ZIP);
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if ( start + size > tailAt + end ) throw new Error(NOT_A_ZIP);

  const bytes = await bytesOf(start, start + size), index = viewOf(bytes), entries = new Map();
  for ( let i = 0, at = 0; i < count; i++ ) {
    if ( (at + 46 > size) || (index.getUint32(at, true) !== CENTRAL) ) throw new Error(NOT_A_ZIP);
    const method = index.getUint16(at + 10, true), crc = index.getUint32(at + 16, true);
    const packed = index.getUint32(at + 20, true), full = index.getUint32(at + 24, true), offset = index.getUint32(at + 42, true);
    const [nameLength, extra, comment] = [28, 30, 32].map(field => index.getUint16(at + field, true));
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    entries.set(name, {
      size: full,
      read: async () => {
        const head = viewOf(await bytesOf(offset, offset + 30));
        if ( (head.byteLength < 30) || (head.getUint32(0, true) !== LOCAL) ) throw new Error(NOT_A_ZIP);
        const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        let data = zip.slice(from, from + packed);
        // Somebody may have unpacked the bundle and zipped it again with another program, which compresses.
        if ( method === 8 ) data = await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
        else if ( method !== 0 ) throw new Error(NOT_A_ZIP);
        const content = new Uint8Array(await data.arrayBuffer());
        if ( (content.length !== full) || (crc32(content) !== crc) ) throw new Error(`"${name}" in this bundle is damaged. Copy or export the bundle again.`);
        return content;
      }
    });
  }
  return entries;
}
