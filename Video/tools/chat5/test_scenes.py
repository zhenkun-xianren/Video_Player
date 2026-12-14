"""Background, overlay and character checks. Usage: test_scenes.py QIGONG BG20.PAK [EDGE21.PAK]."""
from pathlib import Path
import ctypes as ct
import subprocess
import struct
import sys
import tempfile
import zlib
import numpy as np

project = Path(__file__).resolve().parents[2]
q = Path(sys.argv[1])
index = (q/"INDEX.BIN").read_bytes()
frames = (q/"MOTION.PAK").read_bytes()
atlas = Path(sys.argv[2]).read_bytes()
assert len(atlas)==1376256 and zlib.crc32(atlas)==0x604ee134
assert zlib.crc32(frames)==0x5b2729c8 and len(index)==8704
edges = Path(sys.argv[3]).read_bytes() if len(sys.argv)>3 else None
if edges:
    assert len(edges)==3749888 and zlib.crc32(edges)==0x7ae624d0
    lut=np.frombuffer(edges,np.uint8,count=9*48*256).reshape(9,48,256)
    assert np.all(lut[:,0,:]==np.arange(256))
c = r'''
#include "port_chat_media.h"
#include <stdint.h>
static uint8_t *idx,*pack,*tiles,work[800*480];
#undef CHAT_INDEX
#undef CHAT_PACK
#undef CHAT_SCENES
#undef SCENE_WORK
#define CHAT_INDEX idx
#define CHAT_PACK pack
#define CHAT_SCENES tiles
#define SCENE_WORK work
#include "chat_scene.h"
#include "chat_edges.h"
static uint8_t *edges, scratch[62464];
int prepare(uint8_t *e,unsigned size){
    edges=e;
    return Edge_Prepare(pack,24285696,idx+1664,e,size,scratch,sizeof(scratch));
}
static ChatScene s;
static Portrait p;
void config(uint8_t *i,uint8_t *f,uint8_t *t){idx=i;pack=f;tiles=t;}
int set(unsigned id,uint8_t *lcd,uint32_t *palette){
    if (!Scene_Valid(id))return 0;
    Scene_Prepare(&s,id);
    Scene_Paint(&s,&p,lcd);
    if (edges){
        unsigned tile=s.image ? (unsigned)(s.image-tiles)/SCENE_STRIDE+1U : 0U;
        p.blend=edges+tile*EDGE_TABLE;
    }
    memcpy(palette,s.palette,1024);
    return 1;
}
int paint(uint8_t *lcd,unsigned offset,unsigned n){
    Scene_ClearFx(&s,lcd);
    return Portrait_Frame(&p,lcd,s.plane,pack+offset,n);
}
void animate(uint8_t *lcd,unsigned tick){Scene_Effects(&s,lcd,tick);}
void restore(uint8_t *lcd){Scene_ClearFx(&s,lcd);}
'''
physical=np.zeros((480,800),np.uint8)
screen=np.rot90(physical)
y=(np.arange(800)*2+1)//3
x=(np.arange(480)*2+1)//3
ui=(np.arange(800)[:,None]>=708)|(np.arange(800)[:,None]<56)&((np.arange(480)<126)|(np.arange(480)>=346))
palette=np.empty(256,np.uint32)
fixed=np.frombuffer(index,'<u4',count=256,offset=64)
with tempfile.TemporaryDirectory() as directory:
    temp=Path(directory)
    (temp/'test.c').write_text(c,encoding='utf8')
    binary=temp/'scene.dll'
    subprocess.run(['gcc','-Wall','-Wextra','-Werror','-O3','-std=c11','-shared','-I',str(project/'APP/inc'),
                    '-I',str(project/'Inc'),str(temp/'test.c'),'-o',str(binary)],check=True)
    mod=ct.CDLL(str(binary))
    P,U=ct.c_void_p,ct.c_uint
    mod.config.argtypes=[P,P,P]
    mod.set.argtypes=[U,P,P]
    mod.paint.argtypes=[P,U,U]
    mod.animate.argtypes=[P,U]
    mod.restore.argtypes=[P]
    writable=ct.create_string_buffer(frames)
    mod.config(index,writable,atlas)
    if edges:
        mod.prepare.argtypes=[P,U]
        assert not mod.prepare(edges,110592)
        assert mod.prepare(edges,len(edges))
        frames=writable.raw[:-1]
    dst=physical.ctypes.data
    count=0
    for sid in [1,2,3,4,5,6,7,8,9,10,0]:
        assert mod.set(sid,dst,palette.ctypes.data)
        assert np.array_equal(fixed[:16],palette[:16]) and np.array_equal(fixed[48:],palette[48:])
        if sid:
            pos=({9:5,10:2}.get(sid,sid)-1)*172032
            src=np.frombuffer(atlas,np.uint8,count=320*536,offset=pos+512).reshape(536,320)
            base=src[np.ix_(y,x)]
        else:
            src=np.frombuffer(frames,np.uint8,count=384000).reshape(480,800)[:,240:560]
            base=src[np.ix_(np.minimum(y,479),x)]
        assert np.array_equal(base,screen),sid
        screen[ui]=5
        for j in list(range(sid*39,min(411,sid*39+39)))+[90,119,410,0,206]:
            off,n=struct.unpack_from('<II',index,1664+16*j)
            assert mod.paint(dst,off,n)
            fig=np.zeros((480,320),np.uint8)
            ptr=off+1920
            for row,(left,size) in enumerate(struct.iter_unpack('<HH',frames[off:ptr])):
                fig[row,left:left+size]=np.frombuffer(frames,np.uint8,count=size,offset=ptr)
                ptr+=size
            f=fig[np.ix_(np.minimum(y,479),x)]
            if edges:
                table=lut[{9:5,10:2}.get(sid,sid)]
                reference=np.where(f>=48,f,table[f%48,base])
            else:
                reference=np.where(f>=48,f,base)
            reference[ui]=5
            assert np.array_equal(screen,reference),(sid,j)
            mod.animate(dst,100*j+200)
            assert np.all(screen[ui]==5)
            mod.restore(dst)
            assert np.array_equal(screen,reference)
            count+=1
    assert not mod.set(11,dst,palette.ctypes.data)
    assert not mod.set(32,dst,palette.ctypes.data)
    print('EDGE21' if edges else 'Legacy',count,'composites match, including all 411 poses, 10 scenes and original, effects restored, UI untouched')
    handle=mod._handle
    del mod
    if sys.platform=='win32':
        import _ctypes
        _ctypes.FreeLibrary(handle)
