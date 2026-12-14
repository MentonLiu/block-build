// Derive compact face rectangles and an overhead navigation map from the saved blocks.
import { readFileSync, writeFileSync } from "node:fs";
import { PNG } from "pngjs";
const root = new URL("../out/tidebay/", import.meta.url);
const file = (name) => new URL(name, root);
const meta = JSON.parse(readFileSync(file("city.json")));
const colors = {
  air: 0x9dd9ee,
  stone: 0x8d969b,
  bedrock: 0x394456,
  water: 0x368aaa,
  dirt: 0x886447,
  grass_block: 0x85b96a,
  sand: 0xf5dca3,
  gray_concrete: 0x495362,
  white_concrete: 0xf6f7f7,
  polished_andesite: 0xb1b9ba,
  stone_bricks: 0x929ba1,
  sea_lantern: 0xfff7c2,
  yellow_concrete: 0xffbf30,
  azalea_leaves: 0x3d8553,
  oak_log: 0x6c543c,
  brick_block: 0xb46651,
  glass: 0x93c3d8,
  quartz_block: 0xf2ede2,
  oxidized_cut_copper: 0x4caa96,
  deepslate_tiles: 0x363e50,
  black_concrete: 0x202936,
  red_concrete: 0xd34535,
  cyan_concrete: 0x328295,
  gold_block: 0xfbc234,
  sandstone: 0xedd8a7,
  cyan_stained_glass: 0x286781,
  light_blue_stained_glass: 0x619dc4,
  green_concrete: 0x4c9059,
  cherry_leaves: 0xffacc8,
  spruce_planks: 0x8c6343,
  iron_block: 0xd2d9dd,
  orange_concrete: 0xfc7a16,
  blue_concrete: 0x3f68b1,
  moss_block: 0x5f954a,
  white_terracotta: 0xe9c5aa,
  glowstone: 0xffcd79,
  deepslate_bricks: 0x505460,
  oak_planks: 0xc59b63,
  dark_prismarine: 0x286556,
};
const [N, H] = meta.size;
const vox = readFileSync(file("blocks.raw"));
const rgb = meta.palette.map((id) => colors[id]);
if (rgb.includes(undefined) || vox.length !== N * N * H) throw Error("invalid voxel cache");
const heights = Buffer.alloc(N * N);
const img = new PNG({ width: N, height: N });
for (let i = 0; i < N * N; i++) {
  let h = H - 1;
  while (h > 0 && !vox[i * H + h]) h--;
  heights[i] = h + 1;
  const c = rgb[vox[i * H + h]];
  const shade = Math.max(
    0.53,
    Math.min(1.15, 1 + (h + 1 - (heights[i - 1] ?? h) - ((heights[i - N] ?? h) - h - 1)) * 0.09),
  );
  const factor = shade * (0.94 + Math.min(0.14, h / 440));
  for (let j = 0; j < 3; j++) img.data[i * 4 + j] = Math.min(255, ((c >>> (16 - 8 * j)) & 255) * factor);
  img.data[i * 4 + 3] = 255;
}
// Project silhouettes towards the south-east for legible street canyons.
for (let z = N - 1; z >= 0; z--)
  for (let x = N - 1; x >= 0; x--) {
    const i = z * N + x;
    for (let d = 2; d < 78 && d <= x && d <= z; d += 2) {
      if (heights[i - (N + 1) * d] > heights[i] + 1.65 * d) {
        for (let j = 0; j < 3; j++) img.data[i * 4 + j] *= 0.72;
        break;
      }
    }
  }
writeFileSync(file("map.png"), PNG.sync.write(img));
writeFileSync(file("height.bin"), heights);
// Face layout: x,y,z,axis,run,rise,material,reserved, 16-bit unsigned.
const out = Buffer.allocUnsafe(80 * 1024 * 1024),
  quads = new Uint16Array(out.buffer, out.byteOffset, out.byteLength / 2);
let count = 0;
const T = 64,
  mask = new Uint8Array(T * H);
function greedy(w, h, bx, by, bz, face) {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let k = j * w + i;
      const m = mask[k];
      if (!m) continue;
      let u = 1,
        v = 1;
      while (i + u < w && mask[k + u] === m) u++;
      rows: while (j + v < h) {
        for (let a = 0; a < u; a++) if (mask[k + v * w + a] !== m) break rows;
        v++;
      }
      for (let r = 0; r < v; r++) mask.fill(0, k + r * w, k + r * w + u);
      const n = count++ * 8;
      quads[n] = bx + (face < 2 ? 0 : i);
      quads[n + 1] = by + (face === 4 ? 0 : j);
      quads[n + 2] = bz + (face < 2 ? i : face === 4 ? j : 0);
      quads[n + 3] = face;
      quads[n + 4] = u;
      quads[n + 5] = v;
      quads[n + 6] = m;
      quads[n + 7] = 0;
      i += u - 1;
    }
}
for (let z = 0; z < N; z += T)
  for (let x = 0; x < N; x += T) {
    let end = 14;
    for (let b = 0; b < T; b++) for (let a = 0; a < T; a++) end = Math.max(end, heights[(z + b) * N + x + a]);
    for (let y = 13; y < end; y++) {
      for (let b = 0; b < T; b++)
        for (let a = 0; a < T; a++) {
          const k = ((z + b) * N + x + a) * H + y;
          if (vox[k] && !vox[k + 1]) mask[b * T + a] = vox[k];
        }
      greedy(T, T, x, y + 1, z, 4);
    }
    for (let f = 0; f < 4; f++)
      for (let s = 0; s < T; s++) {
        const dx = f < 2 ? 1 : 0;
        const step = (f % 2 ? 1 : -1) * (dx ? 1 : N) * H;
        for (let i = 0; i < T; i++) {
          const X = x + (dx ? s : i),
            Z = z + (dx ? i : s);
          const column = Z * N + X;
          for (let y = 14; y < heights[column]; y++) {
            const k = column * H + y;
            if (vox[k] && !vox[k + step]) mask[(y - 14) * T + i] = vox[k];
          }
        }
        greedy(T, end - 14, x + (dx ? s + (f % 2) : 0), 14, z + (dx ? 0 : s + (f % 2)), f);
      }
  }
if (count * 16 > out.length) throw Error("buffer size exceeded");
writeFileSync(file("faces.bin"), out.subarray(0, count * 16));
writeFileSync(file("view.json"), JSON.stringify({ ...meta, colors: rgb, count }));
console.log(count, "quads");
