import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { compile, type Blueprint, type Op } from "../src/blueprint.js";
import { ids } from "../src/catalog.js";
import { Project } from "../src/project.js";
import { studio } from "../src/server.js";
import { planWithCodex } from "../src/codex.js";
import { exportWorld, python, worldFormat } from "../src/world.js";

const floor: Op = { op: "fill", block: "stone", from: [0, 0, 0], to: [9102, 1, 9102] };
const plan: Blueprint = { name: "存档测试", size: [9102, 256, 9102], ops: [floor] };

test("9102² map counts remain exact without materializing its 21 billion cells", () => {
  const scene = compile({
    ...plan,
    ops: [
      { ...floor, to: plan.size },
      { op: "carve", block: "air", from: [1, 1, 1], to: [9101, 255, 9101] },
      { op: "fill", block: "gold_block", from: [9101, 255, 9101], to: plan.size },
    ],
  });
  expect(scene.solid).toBe(9102 ** 2 * 256 - 9100 ** 2 * 254);
  expect(scene.counts.gold_block).toBe(1);
  expect(scene.boxes.length).toBeLessThan(12);
  expect(() => scene.volume).toThrow(/世界/);
  for (const size of [
    [9103, 1, 9102],
    [9102, 1, 9103],
    [9102, 257, 9102],
  ])
    expect(() => compile({ ...plan, size })).toThrow();
});

test("compressed shapes match cell-wise roof, rim and ellipse rules on odd and even footprints", () => {
  for (const [w, h, d] of [
    [1, 5, 2],
    [2, 2, 3],
    [3, 8, 7],
    [10, 4, 6],
    [17, 6, 16],
    [30, 3, 27],
  ]) {
    for (const op of ["walls", "shell", "gableX", "gableZ", "hip", "ring", "cylinder"]) {
      const size = [w, h, d];
      const scene = compile({
        ...plan,
        size,
        ops: [
          { ...floor, to: size },
          { ...floor, op, block: "glass", to: size },
        ],
      });
      const { key, blockLayersBottomToTop: layers } = scene.volume;
      for (let y = 0; y < h; y++)
        for (let z = 0; z < d; z++) {
          let expected = "";
          for (let x = 0; x < w; x++) {
            const dx = Math.min(x, w - x - 1),
              dz = Math.min(z, d - z - 1);
            const sx = dx / Math.max(1, Math.floor((w - 1) / 2)),
              sz = dz / Math.max(1, Math.floor((d - 1) / 2));
            const ellipse = (r: number) =>
              Math.hypot((2 * x + 1 - w) / (w - 2 * r), (2 * z + 1 - d) / (d - 2 * r)) <= 1;
            const included =
              op === "walls" || op === "shell"
                ? !dx || !dz || (op === "shell" && (!y || y === h - 1))
                : op === "ring" || op === "cylinder"
                  ? ellipse(0) && !(op === "ring" && w > 2 && d > 2 && ellipse(1))
                  : Math.floor((op === "gableX" ? sz : op === "gableZ" ? sx : Math.min(sx, sz)) * (h - 1)) ===
                    y;
            expected += included ? "g" : "s";
          }
          expect([...layers[y][z]].map((c) => key[c].typeId[10]).join("")).toBe(expected);
        }
    }
  }
});

test("edit planning uses current absolute coordinates and rejects escaping or stale patches atomically", async () => {
  const project = new Project();
  project.publish({ source: "导入", plan, baseRevision: 0 });
  const selection = { from: [400, 0, 500], to: [450, 2, 550] };
  let text = "";
  const server = studio(
    (input, signal) =>
      planWithCodex(input, signal, async (_, args, prompt) => {
        text = prompt;
        if (input.prompt === "竞争")
          project.publish({ baseRevision: project.current.revision, plan, source: "MCP" });
        const op = input.prompt === "越界" ? floor : { ...floor, ...selection, block: "glass" };
        await writeFile(args[args.indexOf("--output-last-message") + 1], JSON.stringify({ ops: [op] }));
      }),
    async () => true,
    project,
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error();
    const post = (prompt: string, baseRevision = 1) =>
      fetch("http://127.0.0.1:" + address.port + "/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-BuildMC": "1" },
        body: JSON.stringify({ prompt, baseRevision, selection, turns: ["地面用石头"] }),
      });
    expect((await post("越界")).status).toBe(400);
    expect(project.current.revision).toBe(1);
    expect(text).toContain(JSON.stringify(selection));
    expect(text).toContain("地面用石头");
    expect((await post("玻璃")).status).toBe(200);
    expect(compile(project.current.plan).counts).toEqual({ stone: 9102 ** 2 - 2500, glass: 5000 });
    expect((await post("过期")).status).toBe(409);
    expect((await post("竞争", 2)).status).toBe(409);
    expect(project.current.plan).toEqual(plan);
  } finally {
    server.close();
  }
});

test.skipIf(!existsSync(python))(
  "all save formats reopen in Amulet across region, section and partial chunk boundaries",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "BuildMC world "));
    try {
      const size = [513, 256, 19];
      const scene = compile({
        ...plan,
        size,
        ops: [
          { ...floor, to: [513, 1, 19] },
          { op: "carve", block: "air", from: [16, 0, 15], to: [17, 1, 16] },
          { op: "fill", block: "gold_block", from: [511, 16, 5], to: size },
          ...ids.map((block, i) => ({
            ...floor,
            block,
            from: [i % 10, 1, Math.floor(i / 10)],
            to: [(i % 10) + 1, 2, Math.floor(i / 10) + 1],
          })),
        ],
      });
      const files = [];
      for (const fmt of worldFormat.options) files.push(await exportWorld(scene, fmt, dir, "BuildMC"));
      await promisify(execFile)(python, ["-B", "tests/verify_world.py", ...files], { windowsHide: true });
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  },
  60000,
);
