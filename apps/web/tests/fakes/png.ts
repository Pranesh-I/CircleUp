import { crc32, deflateSync } from "node:zlib";

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

/** An invented landscape, different for each seed. Contains no real place or person. */
export function landscape(seed = 0, width = 320, height = 240): Buffer {
  const skies = [[250, 190, 130], [150, 200, 235], [120, 130, 190], [240, 160, 160]];
  const [r, g, b] = skies[seed % skies.length]! as [number, number, number];
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const v = y / height;
      let color = [r + v * 60, g + v * 50, b + v * 30];
      if ((u - 0.7) ** 2 * (width / height) ** 2 + (v - 0.25) ** 2 < 0.006) color = [255, 245, 200];
      for (let hill = 0; hill < 3; hill += 1) {
        const line = 0.5 + hill * 0.15 + 0.09 * Math.sin(u * (5 + hill * 2) + seed * 1.7 + hill * 2);
        if (v > line) color = [90 - hill * 25, 130 - hill * 25, 110 - hill * 28];
      }
      const at = y * (1 + width * 3) + 1 + x * 3;
      for (let i = 0; i < 3; i += 1) rows[at + i] = Math.min(255, Math.round(color[i]!));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
