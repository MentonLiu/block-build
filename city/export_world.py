"""Stream compiled BuildMC cuboids to Java Anvil or Bedrock LevelDB, one region at a time."""
import json
import struct
import sys
import tempfile
import time
import zipfile
import zlib
from functools import lru_cache
from pathlib import Path

import numpy as np
from amulet_nbt import (NamedTag, CompoundTag as C, ByteTag as B, StringTag as S,
                        IntTag as I, LongTag as L, ListTag as List, LongArrayTag)
from amulet.utils.world_utils import encode_long_array
from leveldb import LevelDB
from bedrock import entry, subchunk, create_bedrock

BASE = 48
DATA_VERSION = 3700
JAVA_NAMES = {"brick_block": "bricks", "nether_brick": "nether_bricks",
              "azalea_leaves_flowered": "flowering_azalea_leaves", "snow": "snow_block"}


def java_block(name):
    block = C({"Name": S("minecraft:" + JAVA_NAMES.get(name, name))})
    if name.endswith("_log"):
        block["Properties"] = C({"axis": S("y")})
    if "_leaves" in name:
        block["Properties"] = C({"persistent": S("true"), "distance": S("7"), "waterlogged": S("false")})
    if name == "grass_block":
        block["Properties"] = C({"snowy": S("false")})
    return block


def java_level(title, spawn):
    dimensions = C()
    for dim, preset in [("overworld", "overworld"), ("the_nether", "nether"), ("the_end", "end")]:
        if dim == "overworld":
            # Outside the authored footprint, generate empty flat chunks.
            settings = C({"biome": S("minecraft:plains"), "features": B(0), "lakes": B(0),
                          "layers": List([C({"height": I(1), "block": S("minecraft:air")})]),
                          "structure_overrides": List([])})
            generator = C({"type": S("minecraft:flat"), "settings": settings})
        else:
            source = C({"type": S("minecraft:the_end" if preset == "end" else "minecraft:multi_noise")})
            if preset == "nether":
                source["preset"] = S("minecraft:nether")
            generator = C({"type": S("minecraft:noise"), "biome_source": source, "settings": S("minecraft:" + preset)})
        dimensions["minecraft:" + dim] = C({"type": S("minecraft:" + dim), "generator": generator})
    data = C({"DataVersion": I(DATA_VERSION), "version": I(19133), "LevelName": S(title),
              "Version": C({"Name": S("1.20.4"), "Id": I(DATA_VERSION), "Series": S("main"), "Snapshot": B(0)}),
              "LastPlayed": L(int(time.time()*1000)), "GameType": I(1), "allowCommands": B(1),
              "SpawnX": I(spawn[0]), "SpawnY": I(spawn[1]), "SpawnZ": I(spawn[2]),
              "initialized": B(1), "Difficulty": B(0), "Time": L(3500), "DayTime": L(3500),
              "GameRules": C({"spawnRadius": S("0"), "doMobSpawning": S("false")}),
              "WorldGenSettings": C({"seed": L(46612), "generate_features": B(0),
                                     "bonus_chest": B(0), "dimensions": dimensions})})
    return NamedTag(C({"Data": data})).save_to(compressed=True)


def java_sections(chunk, palette):
    sections = List()
    for y in range(0, chunk.shape[2], 16):
        # [z,x,y] -> [y,z,x] so X is the fastest-changing coordinate.
        values = chunk[:, :, y:y+16].transpose(2, 0, 1).ravel()
        if not values.any():
            continue
        used, indices = np.unique(values, return_inverse=True)
        states = C({"palette": List([palette[k] for k in used])})
        if len(used) > 1:
            bits = max(4, (len(used)-1).bit_length())
            states["data"] = LongArrayTag(encode_long_array(indices, bits_per_entry=bits, dense=False))
        sections.append(C({"Y": B((BASE+y)//16), "block_states": states,
                           "biomes": C({"palette": List([S("minecraft:plains")])})}))
    return sections


def java_chunk(x, z, sections):
    tag = C({"DataVersion": I(DATA_VERSION), "xPos": I(x), "zPos": I(z), "yPos": I(-4),
             "Status": S("minecraft:full"), "LastUpdate": L(0), "InhabitedTime": L(0),
             "isLightOn": B(0), "sections": sections, "block_entities": List(),
             "structures": C({"starts": C(), "References": C()})})
    compressed = zlib.compress(NamedTag(tag).save_to(compressed=False), 2)
    return struct.pack(">IB", len(compressed)+1, 2) + compressed


def bedrock_chunk(chunk, palette):
    h = chunk.shape[2]
    top = np.where(chunk.any(axis=2), h - np.argmax(chunk[:, :, ::-1] != 0, axis=2) + BASE + 64, 0)
    records = {b",": bytes([40]), b"6": struct.pack("<I", 2),
               b"+": top.astype("<u2").tobytes() + b"\x01\x01\0\0\0" + b"\xff"*24}
    for y in range(0, h, 16):
        arr = chunk[:, :, y:y+16]
        if arr.any():
            sy = (BASE+y)//16
            records[b"/" + bytes([sy])] = subchunk(arr, sy, palette)
    return records


class World:
    def __init__(self, plan, java):
        self.title = plan["name"]
        self.java = java
        w, h, d = plan["size"]
        self.height = (h+15)//16*16
        self.nx, self.nz = (w+15)//16, (d+15)//16
        self.rows = [[] for _ in range(self.nz)]
        names = ["air"]
        nearest = float("inf")
        for box in plan["boxes"]:
            name = box["block"]
            if name == "air":
                continue
            if name not in names:
                names.append(name)
            a, b, c = box["from"]
            u, v, t = box["to"]
            x, z = min(max(w//2, a), u-1), min(max(d//2, c), t-1)
            distance = (x-w//2)**2 + (z-d//2)**2
            if distance < nearest or (distance == nearest and v + BASE > self.spawn[1]):
                nearest = distance
                self.spawn = (x, BASE+v, z)
            record = (a, b, c, u, v, t, names.index(name))
            for cz in range(c//16, (t+15)//16):
                self.rows[cz].append(record)
        self.palette = list(map(java_block if java else entry, names))
        self.encode = lru_cache(maxsize=128)(self.encode)

    def encode(self, spans):
        chunk = np.zeros((16, 16, self.height), dtype="u1")
        for a, b, c, u, v, t, index in spans:
            chunk[c:t, a:u, b:v] = index
        return (java_sections if self.java else bedrock_chunk)(chunk, self.palette)

    def row(self, cz, start, stop):
        z = cz*16
        columns = [[] for _ in range(stop-start)]
        for a, b, c, u, v, t, index in self.rows[cz]:
            for cx in range(max(start, a//16), min(stop, (u+15)//16)):
                x = cx*16
                columns[cx-start].append((max(0, a-x), b, max(0, c-z), min(16, u-x), v, min(16, t-z), index))
        for cx, spans in enumerate(columns, start):
            # Highly fragmented columns need not occupy the repeated-chunk cache.
            yield cx, self.encode(tuple(spans)) if len(spans)<512 else World.encode(self, spans)

    def java_zip(self, archive):
        archive.writestr("BuildMC/level.dat", java_level(self.title, self.spawn))
        stamp = int(time.time())
        done = 0
        for rz in range(0, self.nz, 32):
            for rx in range(0, self.nx, 32):
                region = bytearray(8192)
                for z in range(rz, min(rz+32, self.nz)):
                    for x, sections in self.row(z, rx, min(rx+32, self.nx)):
                        chunk = java_chunk(x, z, sections)
                        sectors = (len(chunk)+4095)//4096
                        if sectors > 255:
                            raise ValueError("Chunk too large")
                        slot = ((x % 32) + 32*(z % 32))*4
                        struct.pack_into(">I", region, slot, (len(region)//4096)*256 + sectors)
                        struct.pack_into(">I", region, slot+4096, stamp)
                        region.extend(chunk)
                        region.extend(bytes((-len(chunk)) % 4096))
                        done += 1
                archive.writestr(f"BuildMC/region/r.{rx//32}.{rz//32}.mca", region)
                print(done, flush=True)

    def bedrock_zip(self, archive, path):
        create_bedrock(path, self.title, self.spawn)
        db = LevelDB(str(path/"db"))
        try:
            for z in range(self.nz):
                batch = {}
                for x, records in self.row(z, 0, self.nx):
                    prefix = struct.pack("<ii", x, z)
                    batch.update({prefix+k: value for k, value in records.items()})
                    if len(batch) > 1024:
                        db.putBatch(batch)
                        batch = {}
                if batch:
                    db.putBatch(batch)
                print((z+1)*self.nx, flush=True)
        finally:
            db.close()
        for file in path.rglob("*"):
            if file.is_file() and file.name not in ("LOCK", "LOG", "LOG.old"):
                archive.write(file, file.relative_to(path).as_posix())


if __name__ == "__main__":
    source, target, fmt = sys.argv[1:]
    world = World(json.loads(Path(source).read_text("utf8")), fmt == "java")
    with tempfile.TemporaryDirectory(dir=Path(target).parent) as temp:
        with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED, compresslevel=4) as archive:
            if world.java:
                world.java_zip(archive)
            else:
                world.bedrock_zip(archive, Path(temp)/"world")
    with zipfile.ZipFile(target) as archive:
        if archive.testzip() is not None:
            raise ValueError("World archive CRC mismatch")

