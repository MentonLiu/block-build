import assert from "node:assert/strict";
import nbt, { type Compound, type Tags } from "prismarine-nbt";
import type { Volume } from "./fixtures.js";

type Values = { [K in keyof Tags as `${K}`]: Tags[K]["value"] };

function field<K extends keyof Values>(parent: Compound["value"], name: string, type: K): Values[K] {
  const tag = parent[name];
  assert(tag && tag.type === type, name + ": expected " + type);
  return tag.value as Values[K];
}

// Decode native little-endian NBT without MCT. Keep state types distinct from each other.
export async function readback(bytes: Buffer, expected: Volume) {
  const { parsed, metadata } = await nbt.parse(bytes, "little");
  assert.equal(metadata.size, bytes.length, "Trailing NBT data");
  const root = parsed.value;
  assert.equal(field(root, "format_version", "int"), 1);
  const { x: w, y: h, z: d } = expected.size;
  const size = field(root, "size", "list");
  assert.deepEqual(size, { type: "int", value: [w, h, d] }, "Unexpected size");
  const origin = field(root, "structure_world_origin", "list");
  assert(origin.type === "int" && origin.value.length === 3);

  const structure = field(root, "structure", "compound");
  assert.equal(field(structure, "entities", "list").value.length, 0);
  const data = field(field(structure, "palette", "compound"), "default", "compound");
  assert.deepEqual(field(data, "block_position_data", "compound"), {});
  const entries = field(data, "block_palette", "list");
  assert(entries.type === "compound");
  const palette = (entries.value as Compound["value"][]).map(entry => {
    const name = field(entry, "name", "string");
    const version = field(entry, "version", "int");
    const states = Object.fromEntries(Object.entries(field(entry, "states", "compound")).map(([key, tag]) => {
      assert(tag);
      if (tag.type === "byte") {
        assert(tag.value === 0 || tag.value === 1);
        return [key, Boolean(tag.value)];
      }
      assert(tag.type === "string" || tag.type === "int", "Unsupported state type: " + tag.type);
      return [key, tag.value];
    }));
    return { name, states, version };
  });

  const layers = field(structure, "block_indices", "list");
  assert(layers.type === "list" && layers.value.length === 2);
  const [primary, secondary] = layers.value as { type: string; value: number[] }[];
  for (const layer of [primary, secondary]) {
    assert.equal(layer.type, "int");
    assert.equal(layer.value.length, w * h * d);
  }
  assert(secondary.value.every(i => i === -1), "Unexpected secondary blocks");

  const counts = { solid: 0, air: 0, void: 0 };
  const materials: Record<string, number> = {};
  // Native indices advance Z first, then Y, then X. Fixture rows advance X first.
  for (const [i, index] of primary.value.entries()) {
    const x = Math.floor(i / (h * d));
    const y = Math.floor(i / d) % h;
    const z = i % d;
    const location = "block [" + [x, y, z] + "]";
    const symbol = expected.blockLayersBottomToTop[y][z][x];
    if (symbol === "_") {
      assert.equal(index, -1, location + " should be void");
      counts.void++;
      continue;
    }
    assert(index >= 0 && index < palette.length, location + " invalid palette index " + index);
    const actual = palette[index];
    const block = expected.key[symbol];
    assert.equal(actual.name, block.typeId, location);
    assert.deepEqual(actual.states, block.properties ?? {}, location + " states");
    if (actual.name === "minecraft:air") counts.air++;
    else {
      counts.solid++;
      materials[actual.name] = (materials[actual.name] ?? 0) + 1;
    }
  }
  const { structure_world_origin, ...withoutOrigin } = root;
  return { origin: origin.value, withoutOrigin, summary: { size: size.value, counts, materials, palette } };
}
