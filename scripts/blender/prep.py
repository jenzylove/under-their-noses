# Prepare one generated bust for the game: find the neck, split the head off as its
# own part (pivot at the neck), reduce both, shrink the texture, export one glb with
# nodes "body" and "head". Face points -Y in Blender, +Z in the game.
import bpy, bmesh, sys, math
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
NECK_F, EYE_F = float(argv[2]), float(argv[3])
CUT_F = float(argv[4]) if len(argv) > 4 else 0.0
BODY_TRIS, HEAD_TRIS, TEX = 5000, 6000, 1024
# far rows: a lighter copy that shares the near copy's texture
if len(argv) > 6: BODY_TRIS, HEAD_TRIS = int(argv[5]), int(argv[6])
NO_TEX = len(argv) > 7 and argv[7] == 'notex'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
o = [x for x in bpy.context.scene.objects if x.type == 'MESH'][0]
bpy.context.view_layer.objects.active = o
o.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = o.data
# weld the seams first, or the reduction tears holes along them
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0002)
bpy.ops.object.mode_set(mode='OBJECT')
zs = [v.co.z for v in me.vertices]
z0, z1 = min(zs), max(zs)
H = z1 - z0
neck = z0 + H * NECK_F
print('NECK', round(neck, 3), 'of', round(z0, 3), round(z1, 3))
# seated figures: drop the legs and stool below the lap, the seat hides them
if CUT_F > 0:
    bpy.ops.object.mode_set(mode='EDIT')
    bm = bmesh.from_edit_mesh(me)
    cut = z0 + H * CUT_F
    gone = [f for f in bm.faces if f.calc_center_median().z < cut]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.update_edit_mesh(me)
    bpy.ops.object.mode_set(mode='OBJECT')
# split by face centre
bpy.ops.object.mode_set(mode='EDIT')
bm = bmesh.from_edit_mesh(me)
for f in bm.faces:
    f.select = f.calc_center_median().z > neck
bmesh.update_edit_mesh(me)
bpy.ops.mesh.separate(type='SELECTED')
bpy.ops.object.mode_set(mode='OBJECT')
parts = [x for x in bpy.context.scene.objects if x.type == 'MESH']
head = [p for p in parts if p != o][0]
body = o
body.name = 'body'; head.name = 'head'
def tris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)
for ob, target in ((body, BODY_TRIS), (head, HEAD_TRIS)):
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = min(1.0, target / max(1, tris(ob)))
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='dec')
    bpy.ops.object.shade_smooth()
print('TRIS body', tris(body), 'head', tris(head))
# the head turns about the neck: origin at the neck, centred front to back
hv = [head.matrix_world @ v.co for v in head.data.vertices]
cx = sum(v.x for v in hv) / len(hv); cy = sum(v.y for v in hv) / len(hv)
bpy.context.scene.cursor.location = Vector((cx, cy, neck))
bpy.context.view_layer.objects.active = head
bpy.ops.object.select_all(action='DESELECT'); head.select_set(True)
bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
# eyes: about 60% of the way from the neck to the top of the head, at the front
top = max(v.z for v in hv)
front = min(v.y for v in hv)
print('EYE', round(z0 + H * EYE_F - neck, 3), 'HEIGHT', round(H, 3), 'NECKZ', round(neck - z0, 3))
# shrink the texture
for img in bpy.data.images:
    if img.size[0] > TEX:
        img.scale(TEX, TEX)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=82, export_apply=True, export_materials='NONE' if NO_TEX else 'EXPORT')
import os
print('SIZE', os.path.getsize(out))
