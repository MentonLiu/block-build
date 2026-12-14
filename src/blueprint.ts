import { z } from "zod";
import { ids, type Block } from "./catalog.js";
import type { Volume } from "./export-mct/fixtures.js";

export const MAX_SIDE = 9102,
  MAX_HEIGHT = 256,
  MAX_OPS = 12000;
const vector = z.array(z.int().min(0).max(MAX_SIDE)).length(3);
export const bounds = z.strictObject({ from: vector, to: vector });
export type Bounds = z.infer<typeof bounds>;
export const operation = bounds.extend({
  op: z.enum(["fill", "shell", "walls", "carve", "gableX", "gableZ", "hip", "cylinder", "ring"]),
  block: z.enum([...ids, "air"]),
});
export const blueprint = z.strictObject({
  name: z.string().trim().min(1).max(40),
  size: vector,
  ops: z.array(operation).min(1).max(MAX_OPS),
});
export type Blueprint = z.infer<typeof blueprint>;
export type Op = z.infer<typeof operation>;
export type Box = Bounds & { block: Op["block"] };
export class InputError extends Error {}

export function validateBounds(box: Bounds, size: number[], label = "选区") {
  if (box.to.some((v, j) => v > size[j] || box.from[j] >= v))
    throw new InputError(`${label} 坐标越界或范围为空，起点 ${box.from}，终点 ${box.to}，尺寸 ${size}`);
}
export function overlaps(a: Bounds, b: Bounds) {
  return a.from.every((n, i) => n < b.to[i] && b.from[i] < a.to[i]);
}
export function inside(box: Bounds, region: Bounds) {
  return box.from.every((n, i) => n >= region.from[i] && box.to[i] <= region.to[i]);
}
export function canStructure([w, h, d]: number[]) {
  return w <= 48 && h <= 32 && d <= 48;
}

// Decompose into disjoint constant-material spans. No iteration over the volume of a box.
function shapes({ from: [a, b, c], to: [u, v, t], op, block }: Op, paint: (box: Box) => void) {
  const put = (x: number, y: number, z: number, X: number, Y: number, Z: number) => {
    if (x < X && y < Y && z < Z) paint({ from: [x, y, z], to: [X, Y, Z], block });
  };
  const rim = (x: number, y: number, z: number, X: number, Y: number, Z: number, dx: number, dz: number) => {
    if (2 * dx >= X - x || 2 * dz >= Z - z) return put(x, y, z, X, Y, Z);
    put(x, y, z, X, Y, z + dz);
    put(x, y, Z - dz, X, Y, Z);
    put(x, y, z + dz, x + dx, Y, Z - dz);
    put(X - dx, y, z + dz, X, Y, Z - dz);
  };
  if (op === "fill" || op === "carve") return put(a, b, c, u, v, t);
  if (op === "shell" || op === "walls") {
    if (op === "shell") {
      if (v - b <= 2) return put(a, b, c, u, v, t);
      put(a, b, c, u, b + 1, t);
      put(a, v - 1, c, u, v, t);
      b++;
      v--;
    }
    return rim(a, b, c, u, v, t, 1, 1);
  }
  if (op === "ring" || op === "cylinder") {
    for (let z = c; z < t; z++) {
      // Find the first included cell in the left half, retaining the original centre test.
      function start(r: number) {
        let lo = a,
          hi = a + Math.ceil((u - a) / 2);
        while (lo < hi) {
          const x = (lo + hi) >> 1;
          if (Math.hypot((2 * x + 1 - a - u) / (u - a - 2 * r), (2 * z + 1 - c - t) / (t - c - 2 * r)) <= 1)
            hi = x;
          else lo = x + 1;
        }
        return lo;
      }
      const x = start(0),
        X = a + u - x;
      if (x >= X) continue;
      const inner = op === "ring" && u - a > 2 && t - c > 2 ? start(1) : X;
      if (inner >= a + u - inner) put(x, b, z, X, v, z + 1);
      else {
        put(x, b, z, inner, v, z + 1);
        put(a + u - inner, b, z, X, v, z + 1);
      }
    }
    return;
  }
  // Each roof level is the difference between two inset rectangles.
  function inset(n: number, level: number) {
    const half = Math.max(1, Math.floor((n - 1) / 2));
    let lo = 0,
      hi = Math.floor(n / 2) + 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (Math.floor((mid / half) * (v - b - 1)) < level) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  let x = 0,
    z = 0;
  for (let y = b; y < v; y++) {
    const nx = op === "gableX" ? 0 : inset(u - a, y - b + 1);
    const nz = op === "gableZ" ? 0 : inset(t - c, y - b + 1);
    rim(a + x, y, c + z, u - x, y + 1, t - z, nx - x, nz - z);
    x = nx;
    z = nz;
    if (2 * x >= u - a || 2 * z >= t - c) break;
  }
}

// Spatial buckets bound the candidate set for local edits. Each overwritten cuboid
// leaves at most two slabs per axis. Explicit air remains distinct from untouched space.
function resolveBoxes(ops: Op[]) {
  const all = new Set<Box>(),
    bins = new Map<number, Set<Box>>();
  let work = 0,
    references = 0;
  function visit(box: Box, fn: (set: Set<Box>) => void) {
    for (let z = box.from[2] >> 7; z <= (box.to[2] - 1) >> 7; z++)
      for (let x = box.from[0] >> 7; x <= (box.to[0] - 1) >> 7; x++) {
        const key = z * 128 + x;
        if (!bins.has(key)) bins.set(key, new Set());
        fn(bins.get(key)!);
      }
  }
  function add(box: Box) {
    all.add(box);
    visit(box, (set) => {
      set.add(box);
      references++;
    });
    if (all.size > 250000 || references > 2000000) throw new InputError("蓝图区域过于零碎，请简化细节");
  }
  function paint(box: Box) {
    const hits = new Set<Box>();
    visit(box, (set) => {
      work += set.size + 1;
      if (work > 50000000) throw new InputError("蓝图区域重叠过多，请简化操作");
      for (const old of set) if (overlaps(old, box)) hits.add(old);
    });
    for (const old of hits) {
      all.delete(old);
      visit(old, (set) => {
        set.delete(old);
        references--;
      });
      const from = old.from.slice(),
        to = old.to.slice(),
        block = old.block;
      for (let i = 0; i < 3; i++) {
        if (from[i] < box.from[i]) {
          const end = to.slice();
          end[i] = box.from[i];
          add({ from: from.slice(), to: end, block });
          from[i] = end[i];
        }
        if (to[i] > box.to[i]) {
          const start = from.slice();
          start[i] = box.to[i];
          add({ from: start, to: to.slice(), block });
          to[i] = start[i];
        }
      }
    }
    add(box);
  }
  for (const op of ops) shapes(op, paint);
  return [...all];
}

function structure([w, h, d]: number[], boxes: Box[]): Volume {
  if (!canStructure([w, h, d])) throw new InputError("单体结构上限为 48×32×48，请导出 Java 或基岩版世界");
  const symbols = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const cells = Array.from({ length: h }, () => Array.from({ length: d }, () => Array<string>(w).fill("_")));
  const key: Volume["key"] = { ".": { typeId: "minecraft:air" } };
  for (const {
    block,
    from: [a, b, c],
    to: [u, v, t],
  } of boxes) {
    const symbol = block === "air" ? "." : symbols[ids.indexOf(block)];
    const properties: Record<string, string | boolean> | undefined =
      block.endsWith("_log") || block === "quartz_block"
        ? { pillar_axis: "y" }
        : block.includes("leaves")
          ? { persistent_bit: true, update_bit: false }
          : undefined;
    key[symbol] = { typeId: "minecraft:" + block, ...(properties && { properties }) };
    for (let y = b; y < v; y++) for (let z = c; z < t; z++) cells[y][z].fill(symbol, a, u);
  }
  return {
    size: { x: w, y: h, z: d },
    southWestBottom: { x: 0, y: 0, z: 0 },
    key,
    blockLayersBottomToTop: cells.map((layer) => layer.map((row) => row.join(""))),
  };
}
export function compile(data: unknown) {
  const parsed = blueprint.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new InputError("蓝图格式错误 " + issue.path.join(".") + " · " + issue.message.slice(0, 150));
  }
  const plan = parsed.data;
  const { size, ops } = plan;
  const [w, h, d] = size;
  if (!w || !h || !d || h > MAX_HEIGHT) throw new InputError("地图尺寸需在 1×1×1 到 9102×256×9102 之间");
  for (const [i, op] of ops.entries()) {
    validateBounds(op, size, `ops[${i}]`);
    if ((op.op === "carve") !== (op.block === "air")) throw new InputError(`ops[${i}] 仅 carve 使用 air`);
  }
  const boxes = resolveBoxes(ops);
  const counts: Partial<Record<Block, number>> = {};
  for (const {
    from: [a, b, c],
    to: [u, v, t],
    block,
  } of boxes)
    if (block !== "air") counts[block] = (counts[block] ?? 0) + (u - a) * (v - b) * (t - c);
  const solid = Object.values(counts).reduce((a, b) => a + b, 0);
  if (!solid) throw new InputError("蓝图没有可见方块");
  let volume: Volume | undefined;
  return {
    plan,
    boxes,
    counts,
    solid,
    get volume() {
      return (volume ??= structure(size, boxes));
    },
  };
}
export type Scene = ReturnType<typeof compile>;
