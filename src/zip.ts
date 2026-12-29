// Writes a ZIP without compression: the images are compressed already. The parts stay blobs, so a phone
// does not hold everything twice.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes: Uint8Array) {
  let c = ~0;
  for (const b of bytes) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

export async function zip(files: { name: string; data: Blob }[], now = new Date()): Promise<Blob> {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [];
  const list: BlobPart[] = [];
  let at = 0;
  let listSize = 0;
  for (const { name, data } of files) {
    const path = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await data.arrayBuffer()));
    // Shared by the local and the central headers: version, UTF-8 names, stored, date, sum, sizes.
    const common = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 0, time, date].forEach((x, i) => common.setUint16(2 * i, x, true));
    [crc, data.size, data.size].forEach((x, i) => common.setUint32(10 + 4 * i, x, true));
    common.setUint16(22, path.length, true);
    const local = new Uint8Array([0x50, 0x4b, 3, 4, ...new Uint8Array(common.buffer), ...path]);
    const central = new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, ...new Uint8Array(common.buffer), ...new Uint8Array(14), ...path]);
    new DataView(central.buffer).setUint32(42, at, true);
    parts.push(local, data);
    list.push(central);
    at += local.length + data.size;
    listSize += central.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, listSize, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end], { type: "application/zip" });
}
