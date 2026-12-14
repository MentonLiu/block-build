import { createRequire } from "node:module";
import { catalog, ids, type Block } from "./catalog.js";
const { PNG } = createRequire(import.meta.url)("pngjs");
const cache = new Map<string, Buffer>();
// 独立绘制的低分辨率预览材质。安装包不包含游戏客户端资源。
const colors: Record<Block, string> = {
  stone: "90969f",
  cobblestone: "868a92",
  mossy_cobblestone: "718461",
  stone_bricks: "93969b",
  chiseled_stone_bricks: "858892",
  mossy_stone_bricks: "788669",
  polished_andesite: "aaaeb3",
  deepslate_tiles: "404553",
  deepslate_bricks: "505463",
  polished_blackstone_bricks: "3d3549",
  brick_block: "ae5b49",
  nether_brick: "502131",
  sandstone: "e1cf97",
  quartz_block: "efece2",
  prismarine_bricks: "79b9ac",
  dark_prismarine: "365e63",
  oxidized_cut_copper: "50ad93",
  cut_copper: "ca785b",
  iron_block: "c6ced4",
  gold_block: "f9bd3d",
  amethyst_block: "a476d9",
  obsidian: "29233b",
  oak_log: "765039",
  spruce_log: "523827",
  dark_oak_log: "3d2920",
  cherry_log: "5f3845",
  oak_planks: "c6935a",
  spruce_planks: "946338",
  dark_oak_planks: "62422f",
  birch_planks: "e1c68e",
  cherry_planks: "efbba8",
  bookshelf: "93583b",
  glass: "c4edff",
  sea_lantern: "adf9e5",
  glowstone: "ffd184",
  grass_block: "87bc58",
  dirt: "88634b",
  moss_block: "67873f",
  cherry_leaves: "f0a7bc",
  azalea_leaves: "578844",
  azalea_leaves_flowered: "7ea65e",
  snow: "f4f9fc",
  packed_ice: "8ab2ed",
  white_concrete: "e3e6e8",
  gray_concrete: "555d63",
  black_concrete: "242632",
  red_concrete: "bb3630",
  blue_concrete: "394ba7",
  cyan_concrete: "218996",
  green_concrete: "597d35",
  yellow_concrete: "f9bd39",
  orange_concrete: "ed7f30",
  pink_concrete: "dc839b",
  white_wool: "ece9df",
  red_wool: "b63738",
  white_terracotta: "dbc1ae",
  red_terracotta: "ab5642",
  orange_terracotta: "bc6b42",
};
export function previewTexture(name: string) {
  const saved = cache.get(name);
  if (saved) return saved;
  const id = ids.find((id) => [catalog[id].top, catalog[id].bottom, catalog[id].side].includes(name))!;
  const data = Buffer.alloc(1024);
  let seed = 137;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      seed = (seed * 48271) % 2147483647;
      const index = (16 * y + x) * 4;
      let color = colors[id],
        light = (seed % 21) - 10;
      const edge = x === 0 || x === 15 || y === 0 || y === 15;
      if (/brick|tiles|cobble/.test(id) && (y % 5 === 0 || (x + Math.floor(y / 5) * 4) % 8 === 0))
        light -= 33;
      if (id.includes("planks") && (y % 4 === 0 || (x + Math.floor(y / 4) * 7) % 16 === 0)) light -= 32;
      if (id.includes("log"))
        light += name.endsWith("_top") ? (Math.floor(Math.hypot(x - 7, y - 7)) % 3) * 14 : (x % 3) * 9;
      if (id.includes("leaves")) light += (seed % 60) - 30;
      if (name === "grass_side_carried" && y > 3 + (seed % 3)) color = colors.dirt;
      if (name === "dirt") color = colors.dirt;
      if (/copper|quartz|iron_block|gold_block/.test(id) && edge) light -= 18;
      if (id === "glass" && (x + y === 6 || x + y === 8)) light += 42;
      for (let i = 0; i < 3; i++)
        data[index + i] = Math.max(0, Math.min(255, parseInt(color.slice(i * 2, i * 2 + 2), 16) + light));
      data[index + 3] = id === "glass" && !edge ? 85 : 255;
    }
  const png: Buffer = PNG.sync.write({ width: 16, height: 16, data });
  cache.set(name, png);
  return png;
}
