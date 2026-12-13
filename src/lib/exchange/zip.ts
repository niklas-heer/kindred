// A ZIP archive with no compression ("stored" entries), for the Markdown and GEDCOM exports. Archives of notes are a few
// hundred kilobytes, so the lack of compression costs little, and no library is needed on Node or Workers.
import type { ArchiveFile } from './markdown.ts';

const enc = new TextEncoder();

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The DOS date and time of `d` (UTC), as ZIP stores them. */
function dosStamp(d: Date): { time: number; date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** Both exporters use stored entries with UTF-8 filenames. Only the directory needs to stay in memory. */
function zipWriter(now: Date) {
  const { time, date } = dosStamp(now);
  const central: Uint8Array[] = [];
  let offset = 0;
  function entry(f: ArchiveFile) {
    const name = enc.encode(f.path);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    if (central.length / 2 >= 65_534 || name.length > 65_535 || offset + 30 + name.length + data.length >= 0xffffffff) {
      throw new Error('Export exceeds the ZIP32 limit');
    }

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true); // made by
    dir.setUint16(6, 20, true); // needed
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, 0, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, date, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, data.length, true);
    dir.setUint32(24, data.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + data.length;
    return [new Uint8Array(local.buffer), name, data];
  }
  function finish() {
    const count = central.length / 2;
    const centralSize = central.reduce((n, b) => n + b.length, 0);
    if (offset + centralSize + 22 >= 0xffffffff) throw new Error('Export exceeds the ZIP32 limit');
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, count, true);
    end.setUint16(10, count, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    return [...central, new Uint8Array(end.buffer)];
  }
  return { entry, finish };
}

export function storeZip(files: ArchiveFile[], now: Date = new Date()): Uint8Array {
  const writer = zipWriter(now);
  const parts = files.flatMap(writer.entry).concat(writer.finish());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Read the next scan only when the download is ready. A missing file aborts the ZIP instead of silently omitting it. */
export function streamZip(files: AsyncIterable<ArchiveFile>, now: Date): ReadableStream<Uint8Array> {
  const writer = zipWriter(now);
  const iterator = files[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const next = await iterator.next();
      for (const part of next.done ? writer.finish() : writer.entry(next.value)) {
        if (part.length) controller.enqueue(part);
      }
      if (next.done) controller.close();
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}
