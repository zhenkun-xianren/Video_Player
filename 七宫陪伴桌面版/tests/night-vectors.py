"""Measure bidirectional motion between adjacent V22 poses. No model or network.
Invoked by build-night.cjs. The only output is temporary signed motion vectors.
"""
import sys
import json
from pathlib import Path
import numpy as np
import cv2 as cv

cv.setNumThreads(4)
folder=Path(sys.argv[1])
plan=json.loads((folder/'plan.json').read_text(encoding='utf8'))
flow=cv.DISOpticalFlow_create(cv.DISOPTICAL_FLOW_PRESET_MEDIUM)
flow.setFinestScale(0)
flow.setPatchSize(8)
flow.setPatchStride(3)
flow.setGradientDescentIterations(24)
flow.setVariationalRefinementIterations(7)
cache={}

def signal(cell):
    name,x,y=cell
    if name not in cache:
        pixels=cv.imdecode(np.fromfile(name,dtype=np.uint8),cv.IMREAD_UNCHANGED)
        # Give the silhouette an edge even where the source RGB is dark.
        alpha=pixels[:,:,3].astype(np.float32)/255
        luminance=cv.cvtColor(pixels,cv.COLOR_BGRA2GRAY)
        cache[name]=np.rint((34+.86*luminance)*alpha).astype(np.uint8)
    return cache[name][y:y+480,x:x+320].copy()

for i,item in enumerate(plan):
    a,b=signal(item['from']),signal(item['to'])
    with (folder/('%03d.bin'%i)).open('wb') as out:
        for left,right in [(a,b),(b,a)]:
            d=flow.calc(left,right,None)
            np.rint(d*64).clip(-32767,32767).astype('<i2').tofile(out)
print('Measured',len(plan),'bidirectional paths')
