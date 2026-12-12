import assert from "node:assert/strict";
import pavilion from "../../fixtures/pavilion.json" with { type: "json" };
import direction from "../../fixtures/direction.json" with { type: "json" };
import type { IBlockVolume } from "@minecraft/creator-tools/lib/minecraft/IBlockVolume.js";

export type Volume = IBlockVolume & { size: { x: number; y: number; z: number } };

// Only the two bundled M0 inputs are accepted. "_" is intentionally absent from key.
export function validate(volume: Volume) {
  const { size, key, blockLayersBottomToTop: layers } = volume;
  assert.deepEqual(volume.southWestBottom, { x: 0, y: 0, z: 0 });
  assert(!volume.entities?.length);
  assert(!Object.hasOwn(key, "_"));
  assert.equal(key["."].typeId, "minecraft:air");
  assert.equal(layers.length, size.y);
  for (const layer of layers) {
    assert.equal(layer.length, size.z);
    for (const row of layer) {
      assert.equal(row.length, size.x);
      for (const char of row) {
        assert(char === "_" || Object.hasOwn(key, char), "Unknown symbol: " + char);
      }
    }
  }
}

// Clockwise, viewed from above with north at the top. Limited to this fixture's states.
function rotatedDirection(): Volume {
  const { x: width, y, z: depth } = direction.size;
  const rotated: Volume = structuredClone(direction);
  rotated.size = { x: depth, y, z: width };
  rotated.blockLayersBottomToTop = direction.blockLayersBottomToTop.map(layer =>
    Array.from({ length: width }, (_, x) => layer.map(row => row[x]).reverse().join(""))
  );
  rotated.key.x.properties = { pillar_axis: "z" };
  rotated.key.z.properties = { pillar_axis: "x" };
  rotated.key.P.properties = { "minecraft:cardinal_direction": "south" };
  rotated.key.T.properties = { facing_direction: 5 };
  return rotated;
}

export const fixtures = {
  pavilion: { volume: pavilion, counts: { solid: 281, air: 104, void: 182 } },
  direction: { volume: direction, counts: { solid: 12, air: 1, void: 47 } },
  "direction-90": { volume: rotatedDirection(), counts: { solid: 12, air: 1, void: 47 } }
};
