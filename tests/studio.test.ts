import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { test, expect } from "vitest";
import { compile, InputError, type Blueprint } from "../src/blueprint.js";
import { ids, textures } from "../src/catalog.js";
import { planWithCodex } from "../src/codex.js";
import { studio } from "../src/server.js";
import { exportVolume } from "../src/export-mct/export.js";
import { readback } from "../src/export-mct/readback.js";
import { examples } from "../web/examples.js";

const plan: Blueprint = {
  name: "测试塔",
  size: [5, 6, 5],
  ops: [
    { op: "walls", block: "stone", from: [0, 0, 0], to: [5, 3, 5] },
    { op: "carve", block: "air", from: [2, 0, 4], to: [3, 2, 5] },
    { op: "hip", block: "spruce_planks", from: [0, 3, 0], to: [5, 6, 5] },
  ],
};

test("bounded operations preserve void, explicit air, order and roof shape", () => {
  const { volume, counts } = compile(plan);
  expect(counts).toEqual({ stone: 46, spruce_planks: 25 });
  const layers = volume.blockLayersBottomToTop;
  expect(layers[0][4][2]).toBe(".");
  expect(layers[2][2]).toMatch(/^.___.$/);
  expect(layers[5][2]).toMatch(/^__[^_]__$/);
  expect(compile(JSON.parse(JSON.stringify(plan))).volume).toEqual(volume);
});

test("reject unknown state, overflow, unsafe input, empty builds and excessive operations", () => {
  const first = plan.ops[0];
  for (const op of [
    { ...first, to: [6, 3, 5] },
    { ...first, to: [0, 2, 2] },
    { ...first, block: "constructor" },
    { ...first, from: [1.5, 0, 0] },
    { ...first, block: "air" },
    { ...first, properties: {} },
    { ...first, op: "run" },
    { ...first, op: "carve", block: "air" },
  ])
    expect(() => compile({ ...plan, ops: [op] })).toThrow(InputError);
  expect(() => compile({ ...plan, size: [5, 257, 5] })).toThrow(InputError);
  expect(() =>
    compile({ ...plan, size: [48, 32, 48], ops: Array(12001).fill({ ...first, to: [48, 32, 48] }) }),
  ).toThrow(InputError);
});

test("gable axes change ridge direction", () => {
  for (const op of ["gableX", "gableZ"]) {
    const { volume, solid } = compile({ ...plan, ops: [{ ...plan.ops[2], op }] });
    expect(solid).toBe(25);
    const ridge = volume.blockLayersBottomToTop[5];
    expect(ridge[2].replaceAll("_", "")).toHaveLength(op === "gableX" ? 5 : 1);
  }
});

test("every material and its state survive MCT, and all local textures resolve when installed", async () => {
  if (existsSync("resource_packs/vanilla/textures/blocks")) {
    for (const t of textures)
      expect(existsSync(join("resource_packs/vanilla/textures/blocks", t + ".png")), t).toBe(true);
  }
  const { volume, solid } = compile({
    name: "材料",
    size: [10, 1, 6],
    ops: ids.map((block, i) => ({
      op: "fill",
      block,
      from: [i % 10, 0, Math.floor(i / 10)],
      to: [(i % 10) + 1, 1, Math.floor(i / 10) + 1],
    })),
  });
  expect(solid).toBe(ids.length);
  const { summary } = await readback(await exportVolume(volume), volume);
  expect(Object.keys(summary.materials)).toHaveLength(ids.length);
}, 65000);

test.each(examples)(
  "sample $plan.name is exportable",
  async ({ plan }) => {
    const { volume, solid } = compile(plan);
    const { summary } = await readback(await exportVolume(volume), volume);
    expect(summary.size).toEqual(plan.size);
    expect(summary.counts.solid).toBe(solid);
  },
  65000,
);

test("local CLI double receives stdin, schema and optional image, then HTTP exports the validated preview", async () => {
  let work = "",
    args: string[] = [],
    stdin = "",
    image: Buffer | undefined,
    schema: any;
  const planner = (data: Parameters<typeof planWithCodex>[0], signal: AbortSignal) =>
    planWithCodex(data, signal, async (dir, argv, prompt) => {
      work = dir;
      args = argv;
      stdin = prompt;
      const arg = (name: string) => args[args.indexOf(name) + 1];
      schema = JSON.parse(await readFile(arg("--output-schema"), "utf8"));
      if (args.includes("--image")) image = await readFile(arg("--image"));
      await writeFile(arg("--output-last-message"), JSON.stringify(plan));
    });
  const server = studio(planner, async () => true).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const post = (op: string, value: unknown, origin = base) =>
      fetch(base + "/api/" + op, {
        method: "POST",
        headers: { "content-type": "application/json", "x-buildmc": "1", origin },
        body: JSON.stringify(value),
      });
    expect((await post("generate", { prompt: "房子" }, "https://example.org")).status).toBe(403);
    expect((await post("generate", { prompt: "房子", image: "file:///tmp/a.png" })).status).toBe(400);
    expect((await post("export", { ...plan, ops: [] })).status).toBe(400);
    expect((await fetch(base + "/textures/unknown.png")).status).toBe(404);
    expect(work).toBe("");
    const prompt = "建塔 --image surprise";
    const response = await post("generate", { prompt, image: "data:image/png;base64,AQID" });
    const preview = await response.json();
    expect(preview).toEqual(plan);
    expect(stdin.endsWith(prompt)).toBe(true);
    expect(args).not.toContain(prompt);
    expect(args).toEqual(
      expect.arrayContaining(["exec", "--ignore-user-config", "--ephemeral", "read-only", "--image"]),
    );
    expect(image).toEqual(Buffer.from([1, 2, 3]));
    expect(schema.properties.ops.items.properties.block.enum).toContain("stone");
    expect(existsSync(work)).toBe(false);
    const exported = await post("export", preview);
    const bytes = Buffer.from(await exported.arrayBuffer());
    expect((await readback(bytes, compile(plan).volume)).summary.counts.solid).toBe(71);
    await post("generate", { prompt: "无图" });
    expect(args).not.toContain("--image");
  } finally {
    server.close();
  }
}, 65000);

test("invalid model outputs and cancelled requests leave no working files", async () => {
  for (const cancelled of [true, false]) {
    const controller = new AbortController();
    let work = "";
    const result = planWithCodex({ prompt: "塔" }, controller.signal, async (dir, args) => {
      work = dir;
      if (cancelled) {
        controller.abort();
        throw new Error("aborted");
      }
      await writeFile(
        args[args.indexOf("--output-last-message") + 1],
        JSON.stringify({ ...plan, size: [1, 1, 1] }),
      );
    });
    await expect(result).rejects.toThrow(cancelled ? /取消/ : /越界/);
    expect(existsSync(work)).toBe(false);
  }
});
