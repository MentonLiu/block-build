"""Shared Bedrock palette, section encoding and level metadata."""
import struct
import numpy as np
from amulet_nbt import NamedTag, CompoundTag, ByteTag, StringTag, IntTag, LongTag, ListTag
from amulet.level.formats.leveldb_world.format import LevelDBFormat

def entry(name):
    props={}
    if "_leaves" in name:props={"persistent_bit":ByteTag(1),"update_bit":ByteTag(0)}
    if name=="bedrock":props={"infiniburn_bit":ByteTag(0)}
    if name.endswith("_log") or name=="quartz_block":props={"pillar_axis":StringTag("y")}
    if name=="water":props={"liquid_depth":IntTag(0)}
    state=CompoundTag({"name":StringTag("minecraft:"+name),"states":CompoundTag(props),"version":IntTag(18161159)})
    return NamedTag(state).save_to(compressed=False,little_endian=True)

def subchunk(arr,y,palette):
    # X-major, Z middle, Y fastest, little endian, no spanning a 32-bit word.
    blocks=arr.swapaxes(0,1).ravel()
    used=np.flatnonzero(np.bincount(blocks))
    lut=np.zeros(len(palette),dtype="u1")
    lut[used]=np.arange(len(used))
    bits=next(b for b in [1,2,3,4,5,6,8] if 2**b>=len(used))
    per=32//bits
    raw=np.zeros(((4096+per-1)//per)*per,dtype="<u4")
    raw[:4096]=lut[blocks]
    packed=np.bitwise_or.reduce(raw.reshape(-1,per)<<(np.arange(per,dtype="<u4")*bits),axis=1)
    return bytes([9,1,y,bits*2])+packed.tobytes()+struct.pack("<I",len(used))+b"".join(palette[i] for i in used)

def create_bedrock(path, title, spawn):
    wrapper=LevelDBFormat(str(path))
    wrapper.create_and_open("bedrock",(1,21,80))
    root=wrapper.root_tag.compound
    root["LevelName"]=StringTag(title)
    for k,v in {"SpawnX":spawn[0],"SpawnY":spawn[1],"SpawnZ":spawn[2],"GameType":1,"Difficulty":0,"StorageVersion":10,
                "Generator":1,"NetworkVersion":800,"SpawnRadius":0}.items():root[k]=IntTag(v)
    for k,v in {"commandsEnabled":1,"hasBeenLoadedInCreative":1,"doMobSpawning":0,
                "dodaylightcycle":0,"doweathercycle":0,"showcoordinates":1,"domobspawning":0,"CenterMapsToOrigin":0}.items():root[k]=ByteTag(v)
    root["Time"]=LongTag(3500)
    root["RandomSeed"]=LongTag(46612)
    root["MinimumCompatibleClientVersion"]=ListTag([IntTag(i) for i in (1,21,80,0,0)])
    wrapper.save()
    wrapper.close()

