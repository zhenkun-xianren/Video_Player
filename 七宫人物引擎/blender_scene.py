"""Build an editable orthographic cutout animation from project PNG layers.
Run with Blender 4.5 in background factory mode; no automatic scripts in the blend.
"""
import bpy
import math
import json
import sys
from pathlib import Path

base = Path(sys.argv[sys.argv.index('--')+1])
assets = base / 'Models' / 'Daily-v1'
out = base / 'Animation' / 'Daily-v1'
target = out / '七宫_日常动作.blend'
if target.exists():
    raise FileExistsError(target)
meta = json.loads((assets/'model.json').read_text('utf-8'))
clip = json.loads((out/'performance.json').read_text('utf-8'))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.name='七宫 · 基础动作'
scene.frame_start=1
scene.frame_end=len(clip['frames'])-1
scene.render.fps=clip['fps']
scene.render.resolution_x=720
scene.render.resolution_y=1080
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='Standard'
scene.render.film_transparent=True
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=2
scene.cycles.use_denoising=False
scene.cycles.transparent_max_bounces=32
scene.render.filepath='//renders/七宫_'
control=bpy.data.collections.new('01  动作控制')
parts=bpy.data.collections.new('02  日常装图层')
scene.collection.children.link(control)
scene.collection.children.link(parts)
camera=bpy.data.cameras.new('正交相机')
camera.type='ORTHO'
camera.ortho_scale=7.2
view=bpy.data.objects.new('全身预览',camera)
scene.collection.objects.link(view)
view.location=(0,0,12)
scene.camera=view
J=meta['joints']
def xy(v):return ((v[0]-240)/100,(360-v[1])/100)
def delta(at,origin):
    x,y=xy(at)
    a,b=xy(origin)
    return (x-a,y-b,0)
def joint(name,v,parent=None):
    obj=bpy.data.objects.new(name,None)
    control.objects.link(obj)
    obj.empty_display_type='CIRCLE'
    obj.empty_display_size=.087
    obj.show_in_front=True
    obj['origin']=v
    obj.parent=parent
    obj.location=delta(v,parent['origin'] if parent else [240,360])
    return obj
hip=joint('躯干  |  倾斜与点头',J['hip'])
neck=joint('领口  |  颈部连接',J['neck'],hip)
head=joint('头部  |  侧倾',J['neck'])
constraint=head.constraints.new('COPY_LOCATION')
constraint.target=neck
shoulder=joint('右肩  |  抬臂',J['shoulderR'],hip)
elbow=joint('右肘  |  屈伸',J['elbowR'],shoulder)
wrist=joint('右腕  |  挥手',J['wristR'],elbow)
def sprite(key,title,parent,z):
    x,y,w,h=meta['layers'][key]['box']
    origin=parent['origin'] if parent else [240,360]
    verts=[delta(p,origin) for p in [(x,y+h),(x+w,y+h),(x+w,y),(x,y)]]
    mesh=bpy.data.meshes.new(key)
    mesh.from_pydata(verts,[],[(0,1,2,3)])
    mesh.update()
    uv=mesh.uv_layers.new()
    for loop in mesh.loops:
        uv.data[loop.index].uv=[(0,0),(1,0),(1,1),(0,1)][loop.vertex_index]
    obj=bpy.data.objects.new(title,mesh)
    parts.objects.link(obj)
    obj.parent=parent
    obj.location.z=z*.01
    mat=bpy.data.materials.new(title)
    mat.use_nodes=True
    mat.surface_render_method='BLENDED'
    nodes=mat.node_tree.nodes
    nodes.clear()
    tex=nodes.new('ShaderNodeTexImage')
    tex.image=bpy.data.images.load(str(assets/(key+'.png')))
    tex.image.pack()
    tex.extension='CLIP'
    tex.location=(-550,0)
    transparent=nodes.new('ShaderNodeBsdfTransparent')
    transparent.location=(-190,140)
    ink=nodes.new('ShaderNodeEmission')
    ink.location=(-190,-80)
    mix=nodes.new('ShaderNodeMixShader')
    mix.location=(60,80)
    output=nodes.new('ShaderNodeOutputMaterial')
    output.location=(300,80)
    wire=mat.node_tree.links.new
    wire(tex.outputs['Color'],ink.inputs['Color'])
    wire(tex.outputs['Alpha'],mix.inputs[0])
    wire(transparent.outputs[0],mix.inputs[1])
    wire(ink.outputs[0],mix.inputs[2])
    wire(mix.outputs[0],output.inputs['Surface'])
    mesh.materials.append(mat)
    return obj
sprite('dawn','晨光背景',None,-2)
sprite('legs','下肢',None,0)
sprite('head','头部和双马尾',head,1)
eye=sprite('blink','闭眼',head,2)
mouths=[sprite('mouth'+str(i),'口型 '+str(i),head,3+i) for i in [1,2,3]]
sprite('coat','日常装与扶领手',hip,7)
sprite('upperR','右上臂',shoulder,8)
sprite('capeR','披肩',hip,9)
sprite('foreR','右前臂',elbow,10)
sprite('handR','右手掌',wrist,11)
for t,label in clip['markers']:
    scene.timeline_markers.new(label,frame=1+round(t*clip['fps']))
def angular(obj,v,i):
    obj.rotation_euler.z=-math.radians(v)
    obj.keyframe_insert('rotation_euler',index=2,frame=i)
def visible(obj,show,i):
    size=1 if show else 0
    obj.scale=(size,size,size)
    obj.keyframe_insert('scale',frame=i)
length=J['hip'][1]-J['neck'][1]
for i,p in enumerate(clip['frames'],1):
    d=length-p['bow']
    angular(hip,math.degrees(math.atan2(p['lean'],d)),i)
    hip.scale.y=math.hypot(p['lean'],d)/length
    hip.keyframe_insert('scale',index=1,frame=i)
    for obj,k in [(head,'tilt'),(shoulder,'upper'),(elbow,'fore'),(wrist,'palm')]:
        angular(obj,p[k],i)
    visible(eye,p['eyes'],i)
    for k,obj in enumerate(mouths,1):
        visible(obj,p['mouth']==k,i)
for obj in list(control.objects)+list(parts.objects):
    if obj.animation_data:
        for curve in obj.animation_data.action.fcurves:
            for k in curve.keyframe_points:
                k.interpolation='CONSTANT' if obj in [eye]+mouths else 'LINEAR'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.region_3d.view_perspective='CAMERA'
            space.overlay.show_overlays=False
            space.shading.type='MATERIAL'
scene.frame_set(46)
bpy.context.view_layer.objects.active=wrist
wrist.select_set(True)
bpy.ops.wm.save_as_mainfile(filepath=str(target),compress=True)
print('PACKED_RIG',target,len(parts.objects),len(control.objects))
