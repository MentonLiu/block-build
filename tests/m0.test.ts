import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { exportFixture } from "../src/export-mct/export.js";
import { fixtures, validate, type Volume } from "../src/export-mct/fixtures.js";
import { readback } from "../src/export-mct/readback.js";

let dir: string;
let direction: Buffer;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "bulidmc M0 "));
  await exportFixture("direction", dir);
  direction = await readFile(join(dir, "direction", "output.mcstructure"));
}, 130_000);
afterAll(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

test("pavilion matches the 567-cell baseline through both MCT paths", async () => {
  const report = await exportFixture("pavilion", dir);
  expect(report.size).toEqual([9, 7, 9]);
  expect(report.counts).toEqual({ solid: 281, air: 104, void: 182 });
  expect(report.structureWorldOrigin).toEqual({ json: [0, 0, 0], js: [10, 10, 10] });
  expect(report.identicalExceptOrigin).toBe(true);
}, 130_000);

test("direction distinguishes explicit air, untouched cells and three axes", async () => {
  const { summary } = await readback(direction, fixtures.direction.volume);
  expect(summary.size).toEqual([5, 3, 4]);
  expect(summary.counts).toEqual({ solid: 12, air: 1, void: 47 });
  expect(summary.palette.filter(p => p.name === "minecraft:oak_log").map(p => p.states.pillar_axis).sort())
    .toEqual(["x", "y", "z"]);
});

test("clockwise quarter turn rotates coordinates and states together", async () => {
  const report = await exportFixture("direction-90", dir);
  expect(report.size).toEqual([4, 3, 5]);
  const { blockLayersBottomToTop: layers, key } = fixtures["direction-90"].volume;
  expect(layers[0]).toEqual(["BzzG", "__.x", "___x", "___x", "___R"]);
  expect(layers[1]).toEqual(["___y", "____", "___P", "____", "___T"]);
  expect(layers[2][0]).toBe("___Y");
  expect(key.P.properties).toEqual({ "minecraft:cardinal_direction": "south" });
  expect(key.T.properties).toEqual({ facing_direction: 5 });
  expect(key.x.properties).toEqual({ pillar_axis: "z" });
  expect(key.z.properties).toEqual({ pillar_axis: "x" });
}, 130_000);

test("same counts with swapped air and void fail at the affected coordinate", async () => {
  const wrong = structuredClone(fixtures.direction.volume);
  wrong.blockLayersBottomToTop[0][1] = "z_.__";
  await expect(readback(direction, wrong)).rejects.toThrow(/block \[1,0,1\]/);
});

test("a changed state or NBT type fails even when the block ID matches", async () => {
  const wrong: Volume = structuredClone(fixtures.direction.volume);
  wrong.key.T.properties = { facing_direction: "2" };
  await expect(readback(direction, wrong)).rejects.toThrow(/block \[4,1,0\] states/);
});

test("invalid symbols and ragged rows cannot silently turn into void", () => {
  const bad = structuredClone(fixtures.direction.volume);
  bad.blockLayersBottomToTop[0][0] = "?xxxR";
  expect(() => validate(bad)).toThrow(/Unknown symbol/);
  bad.blockLayersBottomToTop[0][0] = "Gxxx";
  expect(() => validate(bad)).toThrow();
});

test("truncated or appended NBT fails verification", async () => {
  await expect(readback(direction.subarray(0, -8), fixtures.direction.volume)).rejects.toThrow();
  await expect(readback(Buffer.concat([direction, Buffer.of(0)]), fixtures.direction.volume))
    .rejects.toThrow(/Trailing NBT/);
});
