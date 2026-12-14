import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { inflateSync, gunzipSync } from "node:zlib";
import { ClassicLevel } from "classic-level";
import JSZip from "jszip";
import nbt from "prismarine-nbt";
import { expect } from "vitest";
import { ids } from "../src/catalog.js";

export async function checkWorld(file: string, folder: string) {
  const zip = await JSZip.loadAsync(await readFile(file), { checkCRC32: true });
  const java = !!zip.file("Block Build/level.dat");
  const dat = await zip.file(java ? "Block Build/level.dat" : "level.dat")!.async("nodebuffer");
  const level = java
    ? nbt.simplify(nbt.parseUncompressed(gunzipSync(dat))).Data
    : nbt.simplify(nbt.parseUncompressed(dat.subarray(8), "little"));
  expect(level.LevelName).toBe("存档测试");
  const dbDir = await mkdtemp(join(folder, "check-"));
  const db = new ClassicLevel<Buffer, Buffer>(dbDir, {
    keyEncoding: "buffer",
    valueEncoding: "buffer",
    createIfMissing: false,
  });
  if (!java) {
    for (const key of Object.keys(zip.files))
      if (/^db\/[\w.-]+$/.test(key))
        await writeFile(join(dbDir, key.slice(3)), await zip.file(key)!.async("nodebuffer"));
    await db.open();
  }
  async function get(x: number, y: number, z: number) {
    const cx = x >> 4,
      cz = z >> 4,
      sy = y >> 4;
    if (java) {
      const region = await zip
        .file("Block Build/region/r." + (cx >> 5) + "." + (cz >> 5) + ".mca")!
        .async("nodebuffer");
      const offset = region.readUIntBE(4 * ((cx & 31) + 32 * (cz & 31)), 3) * 4096;
      const length = region.readUInt32BE(offset);
      const chunk = nbt.simplify(
        nbt.parseUncompressed(inflateSync(region.subarray(offset + 5, offset + 4 + length))),
      );
      expect([chunk.xPos, chunk.zPos]).toEqual([cx, cz]);
      const states = chunk.sections.find((s: { Y: number }) => s.Y === sy)?.block_states;
      if (!states) return "air";
      const bits = Math.max(4, Math.ceil(Math.log2(states.palette.length))),
        per = Math.floor(64 / bits);
      const cell = (y & 15) * 256 + (z & 15) * 16 + (x & 15);
      const [high, low] = states.data?.[Math.floor(cell / per)] ?? [0, 0];
      const packed = (BigInt(high >>> 0) << 32n) + BigInt(low >>> 0);
      const index = Number((packed >> BigInt((cell % per) * bits)) & BigInt((1 << bits) - 1));
      return states.palette[index].Name.slice(10);
    }
    const key = Buffer.alloc(10);
    key.writeInt32LE(cx);
    key.writeInt32LE(cz, 4);
    key[8] = 47;
    key[9] = sy;
    const raw = await db.get(key);
    if (!raw) return "air";
    expect([...raw.subarray(0, 3)]).toEqual([9, 1, sy]);
    const bits = raw[3] >> 1,
      per = Math.floor(32 / bits);
    const cell = (x & 15) * 256 + (z & 15) * 16 + (y & 15);
    const idx =
      (raw.readUInt32LE(4 + Math.floor(cell / per) * 4) >>> ((cell % per) * bits)) & ((1 << bits) - 1);
    let at = 8 + Math.ceil(4096 / per) * 4;
    expect(idx).toBeLessThan(raw.readUInt32LE(at - 4));
    for (let i = 0; i <= idx; i++) {
      const { parsed, metadata } = await nbt.parse(raw.subarray(at), "little");
      if (i === idx) return nbt.simplify(parsed).name.slice(10);
      at += metadata.size;
    }
  }
  try {
    expect(await get(0, 48, 0)).toBe("stone");
    expect(await get(16, 48, 15)).toBe("air");
    expect(await get(511, 64, 5)).toBe("gold_block");
    expect(await get(512, 303, 18)).toBe("gold_block");
    expect(await get(513, 48, 18)).toBe("air");
    const names: Record<string, string> = {
      brick_block: "bricks",
      nether_brick: "nether_bricks",
      snow: "snow_block",
      azalea_leaves_flowered: "flowering_azalea_leaves",
    };
    for (const [i, id] of ids.entries())
      expect(await get(i % 10, 49, Math.floor(i / 10))).toBe(java ? (names[id] ?? id) : id);
  } finally {
    if (!java) await db.close();
  }
}
