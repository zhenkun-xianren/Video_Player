"""Build an editable orthographic cutout animation from project PNG layers.
Run with Blender 4.5 in background factory mode; no automatic scripts in the blend.
"""
import bpy
from array import array
import math
from mathutils import Matrix
import json
import sys
from pathlib import Path

base = Path(sys.argv[sys.argv.index('--')+1])
assets = base / 'Models' / 'Daily-v4.3'
out = base / 'Animation' / 'Daily-v6.4'
target = out / '七宫_日常动作.blend'
if target.exists():
    raise FileExistsError(target)
meta = json.loads((assets/'model.json').read_text('utf-8'))
clip = json.loads((out/'performance.json').read_text('utf-8'))
meta['layers'].update(clip['hair']['layers'])
meta['layersOrder']=clip['hair']['order']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.name='七宫 · 全身协调'
scene.frame_start=1
scene.frame_end=len(clip['frames'])-1
scene.render.fps=clip['fps']
track=base/'Motions'/'v6.4'/'conversation.wav'
editor=scene.sequence_editor_create()
strips=editor.strips if hasattr(editor,'strips') else editor.sequences
spoken=strips.new_sound('七宫 · 日语播报',str(track),1,1)
spoken.sound.pack()
scene.sync_mode='AUDIO_SYNC'
scene.render.resolution_x=720
scene.render.resolution_y=1080
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='Standard'
scene.render.film_transparent=True
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=32
scene.cycles.use_adaptive_sampling=False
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
links={'root':None, 'torso':hip, 'head':head}
motions=[(head,'tilt')]
for side,label in [('R','右'),('L','左')]:
    suffix='' if side=='R' else 'L'
    holder=joint(label+'锁骨  |  肩带联动',J['collar'],hip)
    links['collar'+side]=holder
    motions.append((holder,'clav'+side))
    for name,key,title,channel in [('upper','shoulder','肩  |  抬臂','upper'),('fore','elbow','肘  |  屈伸','fore'),('hand','wrist','腕  |  转腕','palm')]:
        holder=joint(label+title,J[key+side],holder)
        motions.append((holder,channel+suffix))
        links[name+suffix]=holder
wrist=links['hand']
# Bind skinned layers to the exact vertex groups sampled by the browser.
# Rest transforms are identity matrices, with the mesh in camera space.
armature=bpy.data.armatures.new('全身联动')
body=bpy.data.objects.new('身体、披肩与发梢',armature)
control.objects.link(body)
bpy.context.view_layer.objects.active=body
body.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name in clip['bones']:
    bone=armature.edit_bones.new(name)
    bone.head=(0,0,0)
    bone.tail=(0,1,0)
bpy.ops.object.mode_set(mode='OBJECT')
body.select_set(False)
for joint_link in body.pose.bones:
    joint_link.rotation_mode='XYZ'
def pose_skin(i):
    for name,(a,b,c,d,u,v) in clip['bindFrames'][i-1].items():
        if name=='root':
            continue
        # Convert from X-right Y-down portrait coordinates to Blender XY.
        tx=(240*a+360*c+u-240)/100
        ty=(360-240*b-360*d-v)/100
        basis=Matrix(((a,-c,0,tx),(-b,d,0,ty),(0,0,1,0),(0,0,0,1)))
        pb=body.pose.bones[name]
        pb.matrix_basis=basis
        for attr in ['location','rotation_euler','scale']:
            pb.keyframe_insert(attr,frame=i)

def sprite(key,title,parent,z):
    x,y,w,h=meta['layers'][key]['box']
    data=clip['meshes'].get(key)
    mesh=bpy.data.meshes.new(key)
    if data:
        parent=None
        verts=[delta([a,b],[240,360]) for a,b,weights in data['verts']]
        uvs=[((a-x)/w,1-(b-y)/h) for a,b,weights in data['verts']]
        mesh.from_pydata(verts,[],[list(reversed(face)) for face in data['tri']])
    else:
        origin=parent['origin'] if parent else [240,360]
        verts=[delta(p,origin) for p in [(x,y+h),(x+w,y+h),(x+w,y),(x,y)]]
        uvs=[(0,0),(1,0),(1,1),(0,1)]
        mesh.from_pydata(verts,[],[(0,1,2,3)])
    mesh.update()
    uv=mesh.uv_layers.new()
    for loop in mesh.loops:
        uv.data[loop.index].uv=uvs[loop.vertex_index]
    obj=bpy.data.objects.new(title,mesh)
    parts.objects.link(obj)
    obj.parent=parent
    obj.location.z=z*.01
    if data:
        groups={name:obj.vertex_groups.new(name=name) for name in clip['bones']}
        for vi,(a,b,weights) in enumerate(data['verts']):
            for name,weight in weights:
                groups[name].add([vi],weight,'REPLACE')
        mod=obj.modifiers.new('全身联动','ARMATURE')
        mod.object=body
    mat=bpy.data.materials.new(title)
    mat.use_nodes=True
    mat.surface_render_method='BLENDED'
    nodes=mat.node_tree.nodes
    nodes.clear()
    tex=nodes.new('ShaderNodeTexImage')
    source=out if key in clip['hair']['layers'] else assets
    tex.image=bpy.data.images.load(str(source/(key+'.png')))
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
    if key in ('blink','mouth1'):
        track=clip['lids' if key=='blink' else 'lips']
        # Same aperture samples as the desktop shader. Hold each UV tile
        # until the next frame so neighbouring cells never bleed through.
        n=track['tiles']
        uv_in=nodes.new('ShaderNodeTexCoord')
        tile=nodes.new('ShaderNodeVectorMath')
        tile.operation='MULTIPLY_ADD'
        wire(uv_in.outputs['UV'],tile.inputs[0])
        tile.inputs[1].default_value=(1/n,1/n,1)
        wire(tile.outputs['Vector'],tex.inputs['Vector'])
        for i,index in enumerate(track['indices'],1):
            tile.inputs[2].default_value=((index%n)/n,1-(1+index//n)/n,0)
            tile.inputs[2].keyframe_insert('default_value',frame=i)
        for curve in mat.node_tree.animation_data.action.fcurves:
            for point in curve.keyframe_points:
                point.interpolation='CONSTANT'
    wire(tex.outputs['Color'],ink.inputs['Color'])
    wire(tex.outputs['Alpha'],mix.inputs[0])
    wire(transparent.outputs[0],mix.inputs[1])
    wire(ink.outputs[0],mix.inputs[2])
    wire(mix.outputs[0],output.inputs['Surface'])
    mesh.materials.append(mat)
    return obj
sprite('dawn','晨光背景',None,-2)
layers={}
for z,(key,link,title,*rest) in enumerate(meta['layersOrder']):
    layers[key]=sprite(key,title,links[link],z)
def add_hand(side,label,wrist):
    data=clip['hands'][side]
    count=data['vertices']
    cache=array('f')
    with (out/f'hand-{side}.bin').open('rb') as f:
        cache.fromfile(f,count*3*data['count'])
    def coordinates(i):
        start=count*3*i
        return [v*.01 for v in cache[start:start+count*3]]
    xyz=coordinates(0)
    mesh=bpy.data.meshes.new(label+'手 · 掌弓及五指')
    mesh.from_pydata(list(zip(xyz[0::3],xyz[1::3],xyz[2::3])),[],data['triangles'])
    mesh.update()
    uv=mesh.uv_layers.new()
    for loop in mesh.loops:
        u,v=data['tex'][loop.vertex_index]
        uv.data[loop.index].uv=(u,1-v)
    for poly in mesh.polygons:
        poly.use_smooth=True
    hand=bpy.data.objects.new(label+'手 · 原画绑定',mesh)
    parts.objects.link(hand)
    hand.parent=wrist
    hand.location.z=1.1
    if side=='L':
        hand.scale.x=-1
    hand.rotation_euler.z=-math.radians(data['angle'])
    for index,name in enumerate(['手掌','小指','无名指','中指','食指','拇指']):
        hand.vertex_groups.new(name=name).add([i for i,v in enumerate(data['parts']) if v==index],1,'REPLACE')
    basis=hand.shape_key_add(name='待机',from_mix=False)
    keys=mesh.shape_keys
    keys.use_relative=False
    for index in range(1,data['count']):
        key=hand.shape_key_add(name=f'手势 {index:03}',from_mix=False)
        key.data.foreach_set('co',coordinates(index))
        key.interpolation='KEY_LINEAR'
    basis.interpolation='KEY_LINEAR'
    for frame,index in enumerate(data['sequence'],1):
        keys.eval_time=keys.key_blocks[index].frame
        keys.keyframe_insert(data_path='eval_time',frame=frame)
    for curve in keys.animation_data.action.fcurves:
        for point in curve.keyframe_points:
            point.interpolation='LINEAR'
    # The same original paint drives all poses; no skin-tone shader.
    mat=bpy.data.materials.new(label+'手 · 原画笔触')
    mat.use_nodes=True
    mat.surface_render_method='BLENDED'
    nodes=mat.node_tree.nodes
    nodes.clear()
    tex=nodes.new('ShaderNodeTexImage')
    tex.image=bpy.data.images.load(str(assets/'handPaint.png'))
    tex.image.pack()
    tex.extension='CLIP'
    tex.location=(-510,0)
    transparent=nodes.new('ShaderNodeBsdfTransparent')
    transparent.location=(-220,80)
    ink=nodes.new('ShaderNodeEmission')
    ink.location=(-220,-70)
    mix=nodes.new('ShaderNodeMixShader')
    mix.location=(40,0)
    output=nodes.new('ShaderNodeOutputMaterial')
    output.location=(250,0)
    wire=mat.node_tree.links.new
    wire(tex.outputs['Color'],ink.inputs['Color'])
    wire(tex.outputs['Alpha'],mix.inputs[0])
    wire(transparent.outputs[0],mix.inputs[1])
    wire(ink.outputs[0],mix.inputs[2])
    wire(mix.outputs[0],output.inputs['Surface'])
    mesh.materials.append(mat)
    print('HAND_MESH',count,len(mesh.polygons),len(keys.key_blocks))
add_hand('R','右',links['hand'])
add_hand('L','左',links['handL'])
def add_locks():
    spec=clip['locks']
    count=spec['vertices']
    cache=array('f')
    with (out/'locks.bin').open('rb') as f:
        cache.fromfile(f,count*3*len(clip['frames']))
    def frame(i):
        start=count*i*3
        return [v*.01 for v in cache[start:start+count*3]]
    faces=[]
    colors=[]
    first=0
    for size in spec['groups']:
        for color in range(len(spec['colors'])):
            for k in range(size-1):
                a=first+2*k
                faces.append((a,a+1,a+3,a+2))
                colors.append(color)
            first+=size*2
    assert first==count
    xyz=frame(0)
    mesh=bpy.data.meshes.new('发束截面')
    mesh.from_pydata(list(zip(xyz[0::3],xyz[1::3],xyz[2::3])),[],faces)
    mesh.update()
    hair=bpy.data.objects.new('七束散发 · 弯曲与扭转',mesh)
    parts.objects.link(hair)
    hair.location.z=-.005
    def linear(byte):
        x=byte/255
        return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
    for title,value in zip(['发丝暗部','发丝中间色','发丝亮部'],spec['colors']):
        mat=bpy.data.materials.new(title)
        mat.use_nodes=True
        color=tuple(linear(c) for c in bytes.fromhex(value[1:]))+(1,)
        mat.diffuse_color=color
        nodes=mat.node_tree.nodes
        nodes.clear()
        ink=nodes.new('ShaderNodeEmission')
        ink.inputs['Color'].default_value=color
        mat.node_tree.links.new(ink.outputs[0],nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
        mesh.materials.append(mat)
    for polygon,index in zip(mesh.polygons,colors):
        polygon.material_index=index
    hair.shape_key_add(name='基准发束',from_mix=False)
    keys=mesh.shape_keys
    keys.use_relative=False
    for i in range(len(clip['frames'])):
        key=hair.shape_key_add(name=f'发束 {i:03}',from_mix=False) if i else keys.key_blocks[0]
        key.data.foreach_set('co',frame(i))
        key.interpolation='KEY_LINEAR'
        keys.eval_time=key.frame
        keys.keyframe_insert(data_path='eval_time',frame=i+1)
    for curve in keys.animation_data.action.fcurves:
        for point in curve.keyframe_points:
            point.interpolation='LINEAR'
    print('LOCK_MESH',count,len(mesh.polygons),len(keys.key_blocks))
add_locks()
eye=layers['blink']
mouths=[layers['mouth'+str(i)] for i in [1,2,3]]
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
    pose_skin(i)
    hip.location=delta([J['hip'][0]+p['weight'],J['hip'][1]+p['drop']],[240,360])
    hip.keyframe_insert('location',frame=i)
    for side,sign in [('R',-1),('L',1)]:
        holder=links['collar'+side]
        rise=sign*p['clav'+side]*1.32
        holder.location=delta([J['collar'][0],J['collar'][1]+rise],J['hip'])
        holder.keyframe_insert('location',frame=i)
        amount=1+sign*p['turn']*.004
        holder.scale=(amount,amount,1)
        holder.keyframe_insert('scale',frame=i)
    d=length-p['bow']
    angular(hip,math.degrees(math.atan2(p['lean'],d)),i)
    hip.scale.y=math.hypot(p['lean'],d)/length
    hip.keyframe_insert('scale',index=1,frame=i)
    for obj,k in motions:
        angular(obj,p[k],i)
    for side,suffix,(dx,dy) in zip(('R','L'),('','L'),clip['wristOffsets'][i-1]):
        obj=links['hand'+suffix]
        x,y=J['wrist'+side]
        obj.location=delta((x+dx,y+dy),J['elbow'+side])
        obj.keyframe_insert('location',frame=i)
    visible(eye,clip['lids']['indices'][i-1]>0,i)
    for k,obj in enumerate(mouths,1):
        visible(obj,k==1 and clip['lips']['active'][i-1],i)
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
scene.frame_set(148)
bpy.context.view_layer.objects.active=wrist
wrist.select_set(True)
bpy.ops.wm.save_as_mainfile(filepath=str(target),compress=True)
print('PACKED_RIG',target,len(parts.objects),len(control.objects))
