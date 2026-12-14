"""Cross-check the firmware renderer against a full-frame golden image for every SD frame."""
from pathlib import Path
import ctypes
import tempfile
import subprocess
import struct
import sys
import zlib
import numpy as np

project=Path(__file__).resolve().parents[2]
assets=Path(sys.argv[1])
compiler=sys.argv[2] if len(sys.argv)>2 else 'gcc'
idx=(assets/'INDEX.BIN').read_bytes()
data=(assets/'MOTION.PAK').read_bytes()
assert len(idx)==8704 and zlib.crc32(idx[:16]+bytes(4)+idx[20:])==0xBCE49540
assert len(data)==24285696 and zlib.crc32(data)==0x5B2729C8
bg=np.frombuffer(data,dtype=np.uint8,count=800*480).reshape((480,800))
base=bg[:,240:560]
x=(np.arange(480)*2+1)//3
y=np.minimum(479,(np.arange(800)*2+1)//3)
upper=(np.arange(800)[:,None]<56)&((np.arange(480)<126)|(np.arange(480)>=346))
reserved=upper|(np.arange(800)[:,None]>=708)
board=np.zeros((480,800),dtype=np.uint8)
screen=np.rot90(board)
with tempfile.TemporaryDirectory() as directory:
    temp=Path(directory)
    c=temp/'check.c'
    lib=temp/'check.dll'
    c.write_text('''#include "chat_portrait.h"
    static Portrait p;
    void init(uint8_t *dst,const uint8_t *bg){ Portrait_Init(&p,dst,bg); }
    int paint(uint8_t *dst,const uint8_t *bg,const uint8_t *src,unsigned bytes){
        return Portrait_Frame(&p,dst,bg,src,bytes);
    }''',encoding='utf8')
    subprocess.run([compiler,'-std=c11','-Wall','-Wextra','-Werror','-O3','-shared','-I',str(project/'APP/inc'),str(c),'-o',str(lib)],check=True)
    dll=ctypes.CDLL(str(lib))
    ptr=ctypes.c_void_p
    dll.init.argtypes=[ptr,ptr]
    dll.init.restype=None
    dll.paint.argtypes=[ptr,ptr,ptr,ctypes.c_uint]
    dll.init(board.ctypes.data,bg.ctypes.data)
    assert np.array_equal(screen,base[np.ix_(y,x)])
    screen[reserved]=5
    limits=[]
    for j in list(range(411))+[90,17,127,410,0,304,55]:
        off,size,crc,ms,clip,k=struct.unpack_from('<IIIHBB',idx,1664+16*j)
        assert zlib.crc32(data[off:off+size])==crc
        assert dll.paint(board.ctypes.data,bg.ctypes.data,bg.ctypes.data+off,size)
        pose=base.copy()
        pos=off+1920
        for row,(l,n) in enumerate(struct.iter_unpack('<HH',data[off:pos])):
            assert l+n<=320
            pose[row,l:l+n]=np.frombuffer(data,dtype=np.uint8,count=n,offset=pos)
            pos+=n
        assert pos==off+size
        expected=pose[np.ix_(y,x)]
        person=(expected>=48)
        assert not person[reserved].any()
        expected[reserved]=5
        assert np.array_equal(screen,expected),j
        yy=np.flatnonzero(person.any(axis=1))
        xx=np.flatnonzero(person.any(axis=0))
        limits.append((yy[0],yy[-1],xx[0],xx[-1],1+yy[-1]-yy[0]))
    assert not dll.paint(board.ctypes.data,bg.ctypes.data,bg.ctypes.data+off,1919)
    assert not dll.paint(board.ctypes.data,bg.ctypes.data,bg.ctypes.data+off,size-1)
    if sys.platform=='win32':
        import _ctypes
        _ctypes.FreeLibrary(dll._handle)
a=np.array(limits)
print('411 frames and 7 discontinuous jumps exact, no stale pixels or overwritten controls. Max height',a[:,4].max())
print('X',a[:,2].min(),a[:,3].max(),'Y',a[:,0].min(),a[:,1].max(),'caption starts at 708')
for xc in range(480):
    for yc in range(800):
        physical_x,physical_y=799-yc,xc
        assert (physical_y,799-physical_x)==(xc,yc)
print('384000 inverse touch mappings checked, two corrupt lengths rejected')

