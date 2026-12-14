import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { fixtures, validate, type Volume } from "./fixtures.js";
import { readback } from "./readback.js";

const require = createRequire(import.meta.url);
const cli = require.resolve("@minecraft/creator-tools/cli/index.mjs");
const version: string = require("@minecraft/creator-tools/package.json").version;
const run = promisify(execFile);
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

function fixedProgram(volume: Volume) {
  return `function build(api) {
  const volume = ${JSON.stringify(volume)};
  const { x: width, y: height, z: depth } = volume.size;
  api.declareSize(width, height, depth);
  for (let y = 0; y < height; y++) {
    for (let z = 0; z < depth; z++) {
      for (let x = 0; x < width; x++) {
        const symbol = volume.blockLayersBottomToTop[y][z][x];
        if (symbol === "_") continue;
        const block = volume.key[symbol];
        api.set(x, y, z, block.typeId, block.properties);
      }
    }
  }
}
`;
}

async function build(tmp: string, file: string, content: string, volume: Volume) {
  const source = join(tmp, file);
  const output = source + ".mcstructure";
  await writeFile(source, content);
  const { stdout, stderr } = await run(process.execPath, [cli, "buildstructure", source, output],
    { timeout: 60_000, windowsHide: true });
  const bytes = await readFile(output).catch(error => {
    throw new Error([file, stdout, stderr].join("\n"), { cause: error });
  });
  const result = await readback(bytes, volume);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, result, sha256 };
}

export async function exportVolume(volume: Volume) {
  assert.equal(version, "0.23.0");
  validate(volume);
  const tmp = await mkdtemp(join(tmpdir(), "buildmc-"));
  try {
    const built = await build(tmp, "volume.json", json(volume), volume);
    assert.deepEqual(built.result.origin, [0, 0, 0]);
    return built.bytes;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function exportFixture(name: keyof typeof fixtures, directory: string) {
  assert.equal(version, "0.23.0");
  const { volume, counts } = fixtures[name];
  validate(volume);
  const dest = resolve(directory, name);
  await mkdir(dest, { recursive: true });
  // Each run has fresh output paths. A stale file cannot turn a failed CLI call into a pass.
  const tmp = await mkdtemp(join(dest, ".mct-"));
  try {
    const input = json(volume);
    const program = fixedProgram(volume);
    const fromJson = await build(tmp, "volume.json", input, volume);
    const fromJs = await build(tmp, "fixed.js", program, volume);
    assert.deepEqual(fromJson.result.summary.counts, counts);
    assert.deepEqual(fromJs.result.summary.counts, counts);
    assert.deepEqual(fromJson.result.origin, [0, 0, 0]);
    assert.deepEqual(fromJs.result.origin, [10, 10, 10]);
    assert.deepEqual(fromJson.result.withoutOrigin, fromJs.result.withoutOrigin,
      "JSON and JS NBT differ beyond structure_world_origin");
    const report = {
      fixture: name, mct: version, ...fromJson.result.summary,
      structureWorldOrigin: { json: fromJson.result.origin, js: fromJs.result.origin },
      identicalExceptOrigin: true,
      verifiedAgainstFixture: ["json", "js"],
      byteIdentical: fromJson.bytes.equals(fromJs.bytes),
      sha256: { json: fromJson.sha256, js: fromJs.sha256 }
    };
    await Promise.all([
      writeFile(join(dest, "volume.json"), input),
      writeFile(join(dest, "fixed.js"), program),
      writeFile(join(dest, "output.mcstructure"), fromJson.bytes),
      writeFile(join(dest, "fixed.mcstructure"), fromJs.bytes),
      writeFile(join(dest, "report.json"), json(report))
    ]);
    return report;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
