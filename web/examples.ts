import type { Blueprint, Op } from "../src/blueprint.js";
import type { Block } from "../src/catalog.js";

// Examples use the same bounded operations as the model. Helpers here take inclusive endpoints.
function builder(name: string, size: number[], prompt: string) {
  const plan: Blueprint = { name, size, ops: [] };
  function put(
    block: Block | "air",
    x: number,
    y: number,
    z: number,
    X = x,
    Y = y,
    Z = z,
    op: Op["op"] = "fill",
  ) {
    plan.ops.push({ block, from: [x, y, z], to: [X + 1, Y + 1, Z + 1], op: block === "air" ? "carve" : op });
  }
  return { put, example: { plan, prompt } };
}

function chalet() {
  const { put: p, example } = builder(
    "林间木屋",
    [25, 19, 22],
    "建造一座温馨的双层林间木屋，用云杉原木搭配白色墙面，青绿色双坡屋顶，带烟囱、门廊和铺石小径，院子里种一棵樱花树。",
  );
  const log = "spruce_log",
    beam = "spruce_planks",
    trim = "dark_oak_planks",
    wall = "white_terracotta",
    tile = "oxidized_cut_copper";
  for (let z = 0; z < 22; z++) {
    const cut = Math.max(0, 3 - z, z - 18);
    p("dirt", cut, 0, z, 24 - cut, 0, z);
    p("grass_block", cut, 1, z, 24 - cut, 1, z);
  }
  p("stone_bricks", 5, 1, 4, 20, 2, 13);
  p("oak_planks", 6, 2, 5, 19, 2, 12);
  p("air", 5, 3, 4, 20, 7, 13);
  p(wall, 5, 3, 4, 15, 11, 13, "walls");
  p(wall, 15, 3, 4, 20, 7, 12, "walls");
  for (const y of [3, 7, 11]) p(beam, 5, y, 4, 15, y, 13, "walls");
  p(beam, 15, 7, 4, 20, 7, 12, "walls");
  p("oak_planks", 6, 7, 5, 14, 7, 12);
  for (const x of [5, 8, 12, 15]) for (const z of [4, 13]) p(log, x, 3, z, x, 11, z);
  for (const x of [5, 15, 20]) for (const z of [4, 8, 12]) p(log, x, 3, z, x, x === 20 ? 7 : 11, z);
  for (const x of [6, 9, 13])
    for (const z of [4, 13])
      for (const y of [4, 8]) {
        p("glass", x, y, z, x + (x === 9 ? 2 : 1), y + 1, z);
        if (x === 9) p(beam, 10, y, z, 10, y + 1, z);
      }
  for (const x of [5, 20])
    for (const z of [5, 9]) {
      p("glass", x, 4, z, x, 5, z + 2);
      if (x === 5) p("glass", x, 8, z, x, 9, z + 2);
      else p(beam, 21, 3, z, 21, 3, z + 2);
    }
  p("glass", 17, 4, 12, 18, 5, 12);
  p("air", 15, 3, 7, 15, 5, 8);
  p("air", 9, 3, 13, 11, 5, 14);
  p("bookshelf", 6, 3, 5, 8, 5, 5);
  for (let i = 0; i < 5; i++) {
    p("air", 6, 7, 7 + i, 7, 7, 7 + i);
    p(beam, 6, 3, 7 + i, 7, 3 + i, 7 + i);
  }
  for (const y of [6, 10]) p("glowstone", 10, y, 8);
  for (let i = 0; i <= 4; i++) {
    for (const z of [4, 13]) p(wall, 6 + i, 12 + i, z, 14 - i, 12 + i, z);
    p(wall, 20, 8 + i, 4 + i, 20, 8 + i, 12 - i);
  }
  p(log, 10, 11, 13, 10, 16, 13);
  p("glowstone", 10, 13, 14);
  p(log, 20, 8, 8, 20, 11, 8);
  p("glass", 20, 8, 7, 20, 9, 7);
  p("glass", 20, 8, 9, 20, 9, 9);
  for (let i = 0; i <= 6; i++) {
    for (const x of new Set([4 + i, 16 - i])) {
      p(tile, x, 11 + i, 2, x, 11 + i, 15);
      for (const z of [2, 15]) p(trim, x, 11 + i, z, x, 11 + i, z);
      if (i > 0) p(beam, x, 10 + i, 14);
    }
    for (const z of new Set([2 + i, 14 - i])) {
      p(tile, 16, 7 + i, z, 22, 7 + i, z);
      p(trim, 22, 7 + i, z);
      if (i > 0) p(beam, 21, 6 + i, z);
    }
  }
  p(trim, 10, 17, 1, 10, 17, 16);
  p(trim, 15, 13, 8, 23, 13, 8);
  for (const x of [4, 16]) p(trim, x, 11, 2, x, 11, 15);
  for (const z of [2, 14]) p(trim, 16, 7, z, 22, 7, z);
  p("brick_block", 12, 12, 5, 13, 17, 6);
  p("stone_bricks", 12, 18, 5, 13, 18, 6);
  p("polished_andesite", 7, 2, 14, 13, 2, 16);
  for (const x of [7, 13]) {
    p(log, x, 3, 16, x, 6, 16);
    p("stone_bricks", x, 3, 16);
    p("glowstone", x, 5, 17);
    p(trim, x, 6, 17);
  }
  p(beam, 7, 6, 16, 13, 6, 16);
  for (let i = 0; i < 4; i++) {
    for (const x of [7 + i, 13 - i]) {
      p(tile, x, 6 + i, 14, x, 6 + i, 17);
      p(trim, x, 6 + i, 17);
      if (i > 0) p(beam, x, 5 + i, 16);
    }
  }
  for (let z = 17; z < 22; z++) {
    p("stone_bricks", 9, 1, z, 11, 1, z);
    p("polished_andesite", 9 + (z % 3), 1, z);
    p("cobblestone", z % 2 ? 8 : 12, 1, z);
  }
  for (const [x, z, len] of [
    [3, 14, 4],
    [14, 15, 6],
    [17, 16, 2],
    [2, 17, 3],
    [16, 18, 2],
    [6, 19, 2],
    [13, 20, 2],
  ]) {
    p("azalea_leaves", x, 2, z, x + len - 1, 2, z);
    p("azalea_leaves_flowered", x, 3, z);
  }
  for (const z of [4, 7, 11, 14]) p("azalea_leaves_flowered", 21, 2, z, 22, 2, z + 1);
  for (const x of [7, 13]) {
    p("stone_bricks", x, 2, 18);
    p("glowstone", x, 3, 18);
    p(trim, x, 4, 18);
  }
  p("cherry_log", 3, 2, 10, 3, 8, 10);
  p("cherry_log", 2, 6, 10, 4, 6, 10);
  for (const [x, y, z, r] of [
    [3, 9, 10, 3],
    [2, 7, 12, 2],
    [3, 7, 8, 2],
    [3, 11, 10, 2],
  ]) {
    p("cherry_leaves", x - r, y, z - r, x + r, y + 1, z + r, "cylinder");
    p("cherry_leaves", x - r + 1, y + 2, z - r + 1, x + r - 1, y + 2, z + r - 1);
  }
  for (const [x, z] of [
    [2, 4],
    [22, 3],
  ]) {
    p(log, x, 2, z, x, 8, z);
    for (const [r, y] of [
      [2, 5],
      [2, 7],
      [1, 9],
      [0, 11],
    ])
      p("azalea_leaves", x - r, y, z - r, x + r, y + 1, z + r, "cylinder");
  }
  return example;
}

function tower() {
  const { put: p, example } = builder(
    "海岸灯塔",
    [19, 28, 19],
    "在圆形岩石海岸上建一座红白相间的灯塔，顶部带玻璃灯室、发光灯芯和深色塔帽。",
  );
  const circle = (b: Block, r: number, y: number, h = 1, hollow = false) =>
    p(b, 9 - r, y, 9 - r, 9 + r, y + h - 1, 9 + r, hollow ? "ring" : "cylinder");
  circle("cobblestone", 9, 0, 2);
  circle("grass_block", 8, 2);
  circle("stone_bricks", 6, 3);
  for (let i = 0; i < 5; i++)
    circle(i % 2 ? "red_concrete" : "white_concrete", i < 2 ? 5 : 4, 4 + i * 3, 3, true);
  p("air", 8, 4, 13, 10, 6, 15);
  for (const y of [8, 12, 16]) {
    p("glass", 9, y, y === 8 ? 14 : 13, 9, y + 1, y === 8 ? 14 : 13);
    p("glass", y === 8 ? 14 : 13, y, 9, y === 8 ? 14 : 13, y + 1, 9);
  }
  circle("deepslate_bricks", 6, 19);
  circle("stone_bricks", 6, 20, 1, true);
  circle("glass", 3, 20, 4, true);
  circle("glowstone", 1, 20, 4);
  for (const x of [7, 11]) for (const z of [7, 11]) p("polished_blackstone_bricks", x, 20, z, x, 23, z);
  for (let i = 0; i < 4; i++) circle(i === 3 ? "gold_block" : "deepslate_tiles", [4, 3, 2, 0][i], 24 + i);
  return example;
}

function pavilion() {
  const { put: p, example } = builder(
    "朱红重檐亭",
    [21, 18, 21],
    "建造一座中式双层飞檐凉亭，朱红立柱，深色瓦顶，四角翘起，配金色宝顶和石台。",
  );
  p("stone_bricks", 2, 0, 2, 18, 0, 18);
  p("polished_andesite", 3, 1, 3, 17, 1, 17);
  for (const x of [4, 8, 12, 16])
    for (const z of [4, 8, 12, 16]) {
      p("chiseled_stone_bricks", x, 2, z);
      p("red_concrete", x, 3, z, x, 7, z);
      p("gold_block", x, 7, z);
    }
  for (const [r, y] of [
    [9, 8],
    [6, 13],
  ]) {
    p("dark_oak_planks", 11 - r, y - 1, 11 - r, 9 + r, y - 1, 9 + r);
    p("red_terracotta", 10 - r, y, 10 - r, 10 + r, y, 10 + r);
    for (let i = 0; i < 3; i++) {
      const s = r - i * 2;
      p("deepslate_tiles", 10 - s, y + i, 10 - s, 10 + s, y + i, 10 + s);
      for (const x of [10 - s, 10 + s])
        for (const z of [10 - s, 10 + s]) {
          p("deepslate_bricks", x, y + i + 1, z);
          if (i === 0) p("glowstone", x, y - 1, z);
        }
    }
  }
  p("red_concrete", 6, 11, 6, 14, 12, 14, "walls");
  p("gold_block", 10, 16, 10, 10, 17, 10);
  return example;
}
export const examples = [chalet(), tower(), pavilion()];
