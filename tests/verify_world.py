"""Independently load exported archives via Amulet's region and LevelDB readers."""
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

import amulet

for archive in sys.argv[1:]:
    with tempfile.TemporaryDirectory() as tmp:
        with ZipFile(archive) as source:
            assert source.testzip() is None
            source.extractall(tmp)
        root = Path(tmp)
        java = (root / "BuildMC").exists()
        world = amulet.load_level(str(root / "BuildMC" if java else root))
        try:
            assert world.level_wrapper.level_name == "存档测试"
            dim = "minecraft:overworld"
            assert set(world.all_chunk_coords(dim)) == {(x, z) for x in range(33) for z in range(2)}
            for x, y, z, name in [(0, 48, 0, "stone"), (15, 48, 16, "stone"),
                                  (16, 48, 15, "air"), (511, 64, 5, "gold_block"),
                                  (512, 303, 18, "gold_block"), (513, 48, 18, "air"),
                                  (512, 48, 19, "air"), (512, 48, 18, "stone")]:
                block = world.get_block(x, y, z, dim)
                assert block.base_name == name, (archive, x, y, z, block)
            # Exercise a palette wider than four bits in a single section.
            for i in range(58):
                block = world.get_block(i % 10, 49, i // 10, dim)
                assert block.base_name != "air", (archive, i)
        finally:
            world.close()

