// 独立进程按 16×16 区块编码。重复地形共享序列化结果，内存不会随地图面积增长。
import { readFile, writeFile, readdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { dirname, join } from "node:path";
import { gzipSync, deflateSync } from "node:zlib";
import { ClassicLevel } from "classic-level";
import yazl from "yazl";
import nbt from "prismarine-nbt";

const { comp: C, byte: B, int: I, long: L, string: S, list: A, writeUncompressed: encode } = nbt;
const [source, target, format] = process.argv.slice(2);
const java = format === "java",
  dir = dirname(target),
  base = 48;
const {
  name,
  size: [w, h, d],
  boxes,
} = JSON.parse(await readFile(source, "utf8"));
const nx = Math.ceil(w / 16),
  nz = Math.ceil(d / 16);
const rows = Array.from({ length: nz }, () => []);
const blocks = ["air"];
let nearest = Infinity,
  spawn = [0, base, 0];
for (const {
  from: [a, b, c],
  to: [u, v, t],
  block,
} of boxes) {
  if (block === "air") continue;
  if (!blocks.includes(block)) blocks.push(block);
  const x = Math.min(u - 1, Math.max(a, w >> 1)),
    z = Math.min(t - 1, Math.max(c, d >> 1));
  const dist = (x - (w >> 1)) ** 2 + (z - (d >> 1)) ** 2;
  if (dist < nearest || (dist === nearest && base + v > spawn[1])) {
    nearest = dist;
    spawn = [x, base + v, z];
  }
  const record = [a, b, c, u, v, t, blocks.indexOf(block)];
  for (let cz = c >> 4; cz <= (t - 1) >> 4; cz++) rows[cz].push(record);
}
const data = {
  LevelName: S(name),
  SpawnX: I(spawn[0]),
  SpawnY: I(spawn[1]),
  SpawnZ: I(spawn[2]),
  Time: L(3500n),
  GameType: I(1),
};
const dataVersion = I(3700);
function javaLevel() {
  const dimensions = {};
  for (const [id, preset] of [
    ["overworld", "overworld"],
    ["the_nether", "nether"],
    ["the_end", "end"],
  ]) {
    const generator =
      id === "overworld"
        ? C({
            type: S("minecraft:flat"),
            settings: C({
              biome: S("minecraft:plains"),
              features: B(0),
              lakes: B(0),
              layers: A(C([{ height: I(1), block: S("minecraft:air") }])),
              structure_overrides: A(),
            }),
          })
        : C({
            type: S("minecraft:noise"),
            settings: S("minecraft:" + preset),
            biome_source: C(
              preset === "end"
                ? { type: S("minecraft:the_end") }
                : { type: S("minecraft:multi_noise"), preset: S("minecraft:nether") },
            ),
          });
    dimensions["minecraft:" + id] = C({ type: S("minecraft:" + id), generator });
  }
  return gzipSync(
    encode(
      C({
        Data: C({
          ...data,
          DataVersion: dataVersion,
          version: I(19133),
          Version: C({ Name: S("1.20.4"), Id: dataVersion, Series: S("main"), Snapshot: B(0) }),
          LastPlayed: L(BigInt(Date.now())),
          allowCommands: B(1),
          initialized: B(1),
          Difficulty: B(0),
          DayTime: L(3500n),
          GameRules: C({ spawnRadius: S("0"), doMobSpawning: S("false") }),
          WorldGenSettings: C({
            seed: L(46612n),
            generate_features: B(0),
            bonus_chest: B(0),
            dimensions: C(dimensions),
          }),
        }),
      }),
    ),
  );
}
function bedrockLevel() {
  const version = A(I([1, 21, 80, 0, 0]));
  const body = encode(
    C({
      ...data,
      StorageVersion: I(10),
      lastOpenedWithVersion: version,
      MinimumCompatibleClientVersion: version,
      Generator: I(1),
      LastPlayed: L(BigInt(Math.floor(Date.now() / 1000))),
      worldStartCount: L(-2n),
      Difficulty: I(0),
      NetworkVersion: I(800),
      SpawnRadius: I(0),
      commandsEnabled: B(1),
      hasBeenLoadedInCreative: B(1),
      dodaylightcycle: B(0),
      doweathercycle: B(0),
      showcoordinates: B(1),
      domobspawning: B(0),
      RandomSeed: L(46612n),
    }),
    "little",
  );
  const header = Buffer.alloc(8);
  header.writeInt32LE(9);
  header.writeInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}
const names = {
  brick_block: "bricks",
  nether_brick: "nether_bricks",
  azalea_leaves_flowered: "flowering_azalea_leaves",
  snow: "snow_block",
};
const palette = blocks.map((id) => {
  const leaves = id.includes("leaves"),
    log = id.endsWith("_log");
  if (java) {
    const properties = log
      ? { axis: S("y") }
      : leaves
        ? { persistent: S("true"), distance: S("7"), waterlogged: S("false") }
        : id === "grass_block"
          ? { snowy: S("false") }
          : null;
    return { Name: S("minecraft:" + (names[id] ?? id)), ...(properties && { Properties: C(properties) }) };
  }
  const states =
    log || id === "quartz_block"
      ? { pillar_axis: S("y") }
      : leaves
        ? { persistent_bit: B(1), update_bit: B(0) }
        : {};
  return encode(C({ name: S("minecraft:" + id), states: C(states), version: I(18161159) }), "little");
});
function pack(section, sy) {
  const ids = [...new Set(section)].sort((a, b) => a - b);
  const lookup = new Uint8Array(blocks.length);
  ids.forEach((id, i) => (lookup[id] = i));
  const local = ids.map((id) => palette[id]);
  if (java) {
    const states = { palette: A(C(local)) };
    if (ids.length > 1) {
      const bits = Math.max(4, Math.ceil(Math.log2(ids.length))),
        per = Math.floor(64 / bits);
      const words = [];
      for (let i = 0; i < 4096; i += per) {
        let word = 0n;
        for (let j = Math.min(per, 4096 - i) - 1; j >= 0; j--)
          word = (word << BigInt(bits)) | BigInt(lookup[section[i + j]]);
        words.push(BigInt.asIntN(64, word));
      }
      states.data = nbt.longArray(words);
    }
    return { Y: B(sy), block_states: C(states), biomes: C({ palette: A(S(["minecraft:plains"])) }) };
  }
  const bits = [1, 2, 3, 4, 5, 6, 8].find((n) => 2 ** n >= ids.length);
  const per = Math.floor(32 / bits);
  const raw = Buffer.alloc(8 + Math.ceil(4096 / per) * 4);
  raw.set([9, 1, sy, bits * 2]);
  for (let i = 0; i < 4096; i += per) {
    let word = 0;
    for (let j = 0; j < per && i + j < 4096; j++) word |= lookup[section[i + j]] << (bits * j);
    raw.writeUInt32LE(word >>> 0, 4 + (i / per) * 4);
  }
  raw.writeUInt32LE(ids.length, raw.length - 4);
  return Buffer.concat([raw, ...local]);
}
const cache = new Map();
function encodeColumn(spans) {
  const key = spans.length < 512 ? spans.join(";") : null;
  if (key !== null && cache.has(key)) return cache.get(key);
  const sections = [],
    top = Buffer.alloc(541);
  top.set([1, 1, 0, 0, 0], 512);
  top.fill(255, 517);
  for (const [a, b, c, u, v, t, k] of spans) {
    for (let y = b; y < v; y++) {
      const layer = (sections[y >> 4] ??= new Uint8Array(4096));
      for (let z = c; z < t; z++) {
        if (java) layer.fill(k, ((y & 15) << 8) + z * 16 + a, ((y & 15) << 8) + z * 16 + u);
        else for (let x = a; x < u; x++) layer[x * 256 + z * 16 + (y & 15)] = k;
      }
    }
    if (!java)
      for (let z = c; z < t; z++)
        for (let x = a; x < u; x++) {
          const i = 2 * (z * 16 + x);
          top.writeUInt16LE(Math.max(top.readUInt16LE(i), base + v + 64), i);
        }
  }
  const result = java
    ? []
    : [
        [Buffer.from(","), Buffer.from([40])],
        [Buffer.from("6"), Buffer.from([2, 0, 0, 0])],
        [Buffer.from("+"), top],
      ];
  sections.forEach((section, i) => {
    const sy = i + base / 16,
      packed = pack(section, sy);
    result.push(java ? packed : [Buffer.from([47, sy]), packed]);
  });
  if (key !== null) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    cache.set(key, result);
  }
  return result;
}
function* row(cz, start, end) {
  const cols = Array.from({ length: end - start }, () => []);
  for (const [a, b, c, u, v, t, k] of rows[cz]) {
    for (let x = Math.max(start, a >> 4); x < Math.min(end, Math.ceil(u / 16)); x++)
      cols[x - start].push([
        Math.max(0, a - x * 16),
        b,
        Math.max(0, c - cz * 16),
        Math.min(16, u - x * 16),
        v,
        Math.min(16, t - cz * 16),
        k,
      ]);
  }
  for (let i = 0; i < cols.length; i++) yield [start + i, encodeColumn(cols[i])];
}
const zip = new yazl.ZipFile();
let done = 0;
if (java) {
  zip.addBuffer(javaLevel(), "Block Build/level.dat");
  for (let rz = 0; rz < nz; rz += 32)
    for (let rx = 0; rx < nx; rx += 32) {
      const header = Buffer.alloc(8192),
        parts = [header];
      let offset = 2;
      for (let z = rz; z < Math.min(nz, rz + 32); z++)
        for (const [x, sections] of row(z, rx, Math.min(nx, rx + 32))) {
          const raw = encode(
            C({
              DataVersion: dataVersion,
              xPos: I(x),
              zPos: I(z),
              yPos: I(-4),
              Status: S("minecraft:full"),
              LastUpdate: L(0n),
              InhabitedTime: L(0n),
              isLightOn: B(0),
              sections: A(C(sections)),
              block_entities: A(),
              structures: C({ starts: C({}), References: C({}) }),
            }),
          );
          const compressed = deflateSync(raw, { level: 2 });
          const n = Math.ceil((compressed.length + 5) / 4096);
          if (n > 255) throw Error("区块超出区域文件上限");
          const bytes = Buffer.alloc(n * 4096);
          bytes.writeUInt32BE(compressed.length + 1);
          bytes[4] = 2;
          compressed.copy(bytes, 5);
          const slot = ((x % 32) + 32 * (z % 32)) * 4;
          header.writeUInt32BE(offset * 256 + n, slot);
          header.writeUInt32BE(Math.floor(Date.now() / 1000), slot + 4096);
          offset += n;
          parts.push(bytes);
          done++;
        }
      const file = "r." + rx / 32 + "." + rz / 32 + ".mca";
      await writeFile(join(dir, file), Buffer.concat(parts));
      zip.addFile(join(dir, file), "Block Build/region/" + file);
      console.log(done);
    }
} else {
  zip.addBuffer(bedrockLevel(), "level.dat");
  zip.addBuffer(Buffer.from(name), "levelname.txt");
  const dbDir = join(dir, "db");
  // 使用未压缩的标准 LevelDB 数据块，避免写入不兼容的 Snappy 数据。
  const db = new ClassicLevel(dbDir, { compression: false, keyEncoding: "buffer", valueEncoding: "buffer" });
  await db.open();
  try {
    for (let z = 0; z < nz; z++) {
      let batch = [];
      for (const [x, records] of row(z, 0, nx)) {
        const prefix = Buffer.alloc(8);
        prefix.writeInt32LE(x);
        prefix.writeInt32LE(z, 4);
        for (const [suffix, value] of records)
          batch.push({ type: "put", key: Buffer.concat([prefix, suffix]), value });
        if (batch.length > 1024) {
          await db.batch(batch);
          batch = [];
        }
        done++;
      }
      if (batch.length) await db.batch(batch);
      console.log(done);
    }
    await db.compactRange(Buffer.alloc(0), Buffer.alloc(32, 255));
  } finally {
    await db.close();
  }
  for (const file of await readdir(dbDir))
    if (!["LOCK", "LOG", "LOG.old"].includes(file)) zip.addFile(join(dbDir, file), "db/" + file);
}
const complete = pipeline(zip.outputStream, createWriteStream(target, { flags: "wx" }));
zip.on("error", (err) => zip.outputStream.destroy(err));
zip.end();
await complete;
