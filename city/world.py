"""Write a Bedrock world from the BuildMC voxel cache; reopen it with Amulet."""
import json,struct,tempfile,zipfile
from pathlib import Path
import numpy as np
from leveldb import LevelDB
from bedrock import entry, subchunk, create_bedrock
from amulet.level.formats.leveldb_world.format import LevelDBFormat

OUT=Path(__file__).resolve().parents[1]/"out"/"tidebay"
meta=json.loads((OUT/"city.json").read_text("utf8"))
names=meta["palette"]
data=np.memmap(OUT/"blocks.raw",mode="r",dtype="u1",shape=(2048,2048,176))
palette=list(map(entry,names))

def make_world(path):
    create_bedrock(path, "BuildMC · 潮汐湾 2048", (1064,65,1091))
    db=LevelDB(str(path/"db"))
    count=0
    for cz in range(128):
        batch={}
        for cx in range(128):
            chunk=data[cz*16:cz*16+16,cx*16:cx*16+16,:]
            k=struct.pack("<ii",cx,cz)
            batch[k+b","]=bytes([40])
            batch[k+b"6"]=struct.pack("<I",2)
            top=(176-np.argmax(chunk[:,:,::-1]!=0,axis=2))
            batch[k+b"+"]=(112+top).astype("<u2").tobytes()+b"\x01\x01\0\0\0"+b"\xff"*24
            for i in range((int(top.max())+15)//16):
                arr=chunk[:,:,i*16:i*16+16]
                if not arr.any():continue
                batch[k+b"/"+bytes([i+3])]=subchunk(arr,i+3,palette)
                count+=1
        db.putBatch(batch)
        if cz%32==31:print("written",128*(cz+1),"chunks",count,"sections",flush=True)
    db.close()
    return count

def check(path):
    # Amulet decodes the stored palette and indices independently of our serializer.
    from amulet.level.formats.leveldb_world.interface.chunk.leveldb_40 import LevelDB40Interface
    world=LevelDBFormat(str(path))
    world.open()
    coords=set(world.all_chunk_coords("minecraft:overworld"))
    assert coords=={(x,z) for x in range(128) for z in range(128)}
    print("Level",world.version,world.level_name,len(coords))
    codec=LevelDB40Interface()
    seen=0
    for x,z in sorted(coords):
        raw=world.get_raw_chunk_data(x,z,"minecraft:overworld")
        chunk=data[z*16:z*16+16,x*16:x*16+16,:]
        for i in range(11):
            arr=chunk[:,:,i*16:i*16+16]
            key=b"/"+bytes([i+3])
            if key not in raw:
                assert not arr.any()
                continue
            buf=raw[key]
            assert buf[:3]==bytes([9,1,i+3])
            blocks,pal,rest=codec._load_palette_blocks(buf[3:])
            values=np.array([names.index(b.compound["name"].py_str[10:]) for b in pal],dtype="u1")
            assert not rest and np.array_equal(values[blocks].transpose(2,0,1),arr),(x,z,i)
            seen+=1
    world.close()
    return seen

if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=OUT) as folder:
        path=Path(folder)/"world"
        count=make_world(path)
        file=OUT/"Tidebay-2048.mcworld"
        with zipfile.ZipFile(file,"w",zipfile.ZIP_DEFLATED,compresslevel=4) as archive:
            for f in path.rglob("*"):
                if f.is_file() and f.name not in ("LOCK","LOG","LOG.old"):
                    archive.write(f,f.relative_to(path).as_posix())
        with zipfile.ZipFile(file) as archive:
            assert archive.testzip() is None
            archive.extractall(Path(folder)/"verify")
        assert check(Path(folder)/"verify")==count
        print("Verified",count,"sections",file.stat().st_size,flush=True)
